import { doc, getDoc, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { auth, db } from '../firebase';
import type { Student } from '../types';
import type {
  AttendanceConfig,
  AttendanceOperatorContext,
  AttendanceRecord,
  AttendanceScanResult,
  AttendanceSession,
  TeacherQrTokenEntry,
  TeacherRosterEntry,
  TeacherScheduleDoc,
} from '../types/attendance';
import { isValidAttendanceToken, parseAttendanceQrPayload } from './attendanceQr';
import {
  canMarkAttendance,
  computeSessionCounts,
  DEFAULT_ATTENDANCE_TIMEZONE,
  evaluateScanPunctuality,
  getLocalDateKey,
  getLocalTimeHHMM,
  getLocalTimeHHMMSS,
  isTeacherAllowedForClass,
  isValidDateKey,
  isWorkingDay,
  makeAuditId,
  makeRecordId,
  normalizeClassSlug,
  parseClassSection,
  rosterEntryToStudent,
  toStudentScanSummary,
} from './attendanceCore';
import { ensureAttendanceTokenIndexForStudent } from './firestoreSync';

const teacherTokenCache = new Map<string, TeacherQrTokenEntry>();

export function rememberTeacherQrToken(entry: TeacherQrTokenEntry): void {
  teacherTokenCache.set(entry.token, entry);
}

export function clearTeacherQrTokenCache(): void {
  teacherTokenCache.clear();
}

function fail(
  code: Extract<AttendanceScanResult, { ok: false }>['code'],
  message: string,
  extra?: { existingRecord?: AttendanceRecord; student?: Extract<AttendanceScanResult, { ok: true }>['student'] }
): AttendanceScanResult {
  return { ok: false, code, message, ...extra };
}

function scheduleConfig(ownerId: string, schedule: TeacherScheduleDoc | null, fallback: AttendanceConfig): AttendanceConfig {
  if (!schedule) return fallback.ownerId === ownerId ? fallback : { ...fallback, ownerId };
  return {
    ...fallback,
    ownerId,
    timezone: schedule.timezone || fallback.timezone || DEFAULT_ATTENDANCE_TIMEZONE,
    workingDays: schedule.workingDays?.length ? schedule.workingDays : fallback.workingDays,
    holidays: schedule.holidays || [],
    entryStartTime: schedule.entryStartTime || fallback.entryStartTime,
    lateCutoffTime: schedule.lateCutoffTime || fallback.lateCutoffTime,
    notificationPref: 'off',
    updatedAtIso: schedule.updatedAtIso || fallback.updatedAtIso,
  };
}

async function lookupTeacherToken(token: string): Promise<TeacherQrTokenEntry | null> {
  const cached = teacherTokenCache.get(token);
  if (cached) return cached;
  const snap = await getDoc(doc(db, 'teacherQrTokens', token));
  if (!snap.exists()) return null;
  const data = snap.data() as Record<string, unknown>;
  const entry: TeacherQrTokenEntry = {
    token: String(data.token || token),
    ownerId: String(data.ownerId || ''),
    studentId: String(data.studentId || ''),
    classSlug: String(data.classSlug || ''),
    status: data.status === 'revoked' ? 'revoked' : 'active',
  };
  teacherTokenCache.set(token, entry);
  return entry;
}

function findAdminStudentByToken(students: ReadonlyArray<Student>, token: string): Student | null {
  return students.find((student) => student.attendanceToken === token) || null;
}

function signedInEmail(fallback: string): string {
  return String(auth.currentUser?.email || fallback || '').slice(0, 254);
}

async function signedInAuthEmail(fallback: string): Promise<string> {
  const user = auth.currentUser;
  if (!user) return signedInEmail(fallback);
  try {
    const token = await user.getIdTokenResult();
    const claimEmail = typeof token.claims.email === 'string' ? token.claims.email : '';
    return String(claimEmail || user.email || fallback || '').slice(0, 254);
  } catch {
    return signedInEmail(fallback);
  }
}

function firestoreErrorCode(err: unknown): string {
  if (typeof err === 'object' && err && 'code' in err) {
    return String((err as { code?: string }).code || '').replace(/^firestore\//, '');
  }
  return '';
}

function storageFailureMessage(err: unknown, step: string): string {
  const code = firestoreErrorCode(err) || 'error';
  const raw = err instanceof Error ? err.message : String(err);
  const detail = raw.replace(/\s+/g, ' ').trim().slice(0, 120);
  return `Could not record attendance [${code} · ${step}]${detail ? `. ${detail}` : ''}`;
}

function duplicateMessage(record: { status?: string; markedTimeLocal?: string } | null | undefined): string {
  const status = String(record?.status || '').trim().toUpperCase();
  const time = String(record?.markedTimeLocal || '').trim();
  if (status && time) return `Already marked ${status} at ${time}. Duplicate scan ignored.`;
  if (time) return `Already marked at ${time}. Duplicate scan ignored.`;
  return 'Already marked today. Duplicate scan ignored.';
}

function recordFromSnap(id: string, data: Record<string, unknown>): AttendanceRecord {
  return {
    id,
    ownerId: String(data.ownerId || ''),
    studentId: String(data.studentId || ''),
    sessionId: String(data.sessionId || ''),
    dateKey: String(data.dateKey || ''),
    classSlug: String(data.classSlug || ''),
    classKey: String(data.classKey || ''),
    className: String(data.className || ''),
    section: String(data.section || ''),
    status: (data.status as AttendanceRecord['status']) || 'present',
    source: (data.source as AttendanceRecord['source']) || 'qr_camera',
    markedAtIso: String(data.markedAtIso || ''),
    markedTimeLocal: String(data.markedTimeLocal || ''),
    markedByUid: String(data.markedByUid || ''),
    markedByEmail: String(data.markedByEmail || ''),
    note: String(data.note || ''),
    isCorrected: Boolean(data.isCorrected),
    correctionCount: Number(data.correctionCount || 0),
  };
}

export interface FastScanPrepareInput {
  ownerId: string;
  operator: AttendanceOperatorContext;
  rawPayload: string;
  source: 'qr_camera' | 'qr_usb' | 'qr_image' | 'qr_manual';
  dateKey?: string;
  allowHolidayOverride?: boolean;
  schoolName: string;
  config: AttendanceConfig;
  students: ReadonlyArray<Student>;
  records: ReadonlyArray<AttendanceRecord>;
  sessions: ReadonlyArray<AttendanceSession>;
  teacherMode: boolean;
  teacherRoster?: ReadonlyArray<TeacherRosterEntry>;
  teacherSchedule?: TeacherScheduleDoc | null;
}

export interface FastScanPrepared {
  result: Extract<AttendanceScanResult, { ok: true }>;
  persist: () => Promise<AttendanceScanResult>;
}

export async function prepareFastQrAttendanceScan(
  input: FastScanPrepareInput
): Promise<AttendanceScanResult | FastScanPrepared> {
  const ownerId = String(input.ownerId || '').trim();
  if (!ownerId || !input.operator?.uid) {
    return fail('UNAUTHENTICATED', 'Authentication is required to record attendance.');
  }
  if (!canMarkAttendance(input.operator.role)) {
    return fail('FORBIDDEN_ROLE', 'Your role does not permit recording attendance.');
  }
  if (input.operator.role === 'teacher' && input.source !== 'qr_camera') {
    return fail('FORBIDDEN_ROLE', 'Teachers must use the live QR camera.');
  }
  if (input.operator.role === 'teacher' && input.operator.emailVerified === false) {
    return fail('UNAUTHENTICATED', 'Verified email is required for teacher attendance access.');
  }

  const parsed = parseAttendanceQrPayload(input.rawPayload);
  if (!parsed.ok) {
    return fail(parsed.code === 'UNSUPPORTED_VERSION' ? 'UNSUPPORTED_VERSION' : 'INVALID_PAYLOAD', parsed.message);
  }

  const config = input.teacherMode
    ? scheduleConfig(ownerId, input.teacherSchedule || null, input.config)
    : input.config;
  const nowDate = new Date();
  const nowIso = nowDate.toISOString();
  const dateKey =
    input.dateKey && isValidDateKey(input.dateKey) ? input.dateKey : getLocalDateKey(nowDate, config.timezone);

  if (input.operator.role === 'teacher' && (dateKey !== getLocalDateKey(nowDate, config.timezone) || input.allowHolidayOverride)) {
    return fail('FORBIDDEN_ROLE', 'Teachers can scan only today on a working day.');
  }

  let student: Student | null = null;
  let teacherClassSlug = '';
  if (input.teacherMode) {
    const tokenEntry = await lookupTeacherToken(parsed.value.token);
    if (!tokenEntry) return fail('TOKEN_NOT_FOUND', 'Unknown QR card token. Not registered in this school.');
    if (tokenEntry.ownerId !== ownerId) {
      return fail('CROSS_TENANT_DENIED', 'Access denied: This ID card belongs to a different school.');
    }
    if (tokenEntry.status !== 'active') {
      return fail('TOKEN_REVOKED', 'This QR card token has been revoked or deactivated.');
    }
    const rosterRow = (input.teacherRoster || []).find((row) => row.studentId === tokenEntry.studentId);
    if (!rosterRow) return fail('STUDENT_NOT_FOUND', 'Linked student record could not be found.');
    student = rosterEntryToStudent(rosterRow);
    teacherClassSlug = String(rosterRow.classSlug || tokenEntry.classSlug || '').trim();
  } else {
    student = findAdminStudentByToken(input.students, parsed.value.token);
    if (!student) {
      return fail('TOKEN_NOT_FOUND', 'Unknown QR card token. Not registered in this school.');
    }
    if (student.cardStatus && student.cardStatus !== 'active') {
      // Card status is checked below via summary.
    }
    if (isValidAttendanceToken(student.attendanceToken)) {
      void ensureAttendanceTokenIndexForStudent(
        ownerId,
        student.id,
        student.attendanceToken,
        student.attendanceTokenAssignedAt || nowIso
      ).catch(() => undefined);
    }
  }

  const summary = toStudentScanSummary(student);
  if (summary.cardStatus !== 'active') {
    return fail('CARD_INACTIVE', `Card cannot be scanned because status is "${summary.cardStatus.toUpperCase()}".`, {
      student: summary,
    });
  }

  const dayInfo = isWorkingDay(dateKey, config);
  if (!dayInfo.isWorking && !input.allowHolidayOverride) {
    return fail(
      'HOLIDAY_BLOCKED',
      `Today (${dateKey}) is marked as ${dayInfo.reason}. Enable holiday override only if school is open.`,
      { student: summary }
    );
  }

  const { classKey, className, section } = parseClassSection(student.classGrade);
  const classSlug = teacherClassSlug || normalizeClassSlug(classKey);
  if (
    input.operator.role === 'teacher' &&
    input.operator.assignedClassSlugs !== undefined &&
    !isTeacherAllowedForClass(input.operator, classSlug)
  ) {
    return fail('FORBIDDEN_ROLE', `Access denied: You are not assigned as class teacher for ${classKey}.`);
  }

  const sessionId = `ses_${dateKey.replace(/-/g, '').slice(0, 8)}_${classSlug}`;
  const recordId = makeRecordId(dateKey, student.id);
  const existingRecord = input.records.find((record) => record.id === recordId) || null;
  const existingSession = input.sessions.find((session) => session.id === sessionId) || null;

  if (existingSession && existingSession.status === 'finalized') {
    return fail(
      'SESSION_FINALIZED',
      `Attendance for ${classKey} on ${dateKey} is finalized. Use an authorized audited correction.`,
      { existingRecord: existingRecord || undefined, student: summary }
    );
  }
  if (existingRecord) {
    return fail(
      'DUPLICATE_SCAN',
      `Already marked ${existingRecord.status.toUpperCase()} at ${existingRecord.markedTimeLocal}. Duplicate scan ignored.`,
      { existingRecord, student: summary }
    );
  }

  const localHHMM = getLocalTimeHHMM(nowDate, config.timezone);
  const localHHMMSS = getLocalTimeHHMMSS(nowDate, config.timezone);
  const punctuality = evaluateScanPunctuality(localHHMM, config);
  const record: AttendanceRecord = {
    id: recordId,
    ownerId,
    studentId: student.id,
    sessionId,
    dateKey,
    classSlug,
    classKey,
    className,
    section,
    status: punctuality,
    source: input.source,
    markedAtIso: nowIso,
    markedTimeLocal: localHHMMSS,
    markedByUid: input.operator.uid,
    markedByEmail: signedInEmail(input.operator.email),
    note: dayInfo.isHoliday ? `Holiday override: ${dayInfo.reason}` : '',
    isCorrected: false,
    correctionCount: 0,
  };

  const classRecords = input.records.filter((row) => row.dateKey === dateKey && row.classKey === classKey);
  const classStudents = input.teacherMode
    ? (input.teacherRoster || []).filter((row) => row.classSlug === classSlug)
    : input.students.filter((row) => parseClassSection(row.classGrade).classKey === classKey);
  const counts = computeSessionCounts([...classRecords, record], Math.max(classStudents.length, classRecords.length + 1));
  const session: AttendanceSession = existingSession
    ? { ...existingSession, classSlug, ...counts }
    : {
        id: sessionId,
        ownerId,
        dateKey,
        classSlug,
        classKey,
        className,
        section,
        timezone: config.timezone,
        status: 'open',
        isHoliday: dayInfo.isHoliday,
        holidayReason: dayInfo.reason,
        entryStartTime: config.entryStartTime,
        lateCutoffTime: config.lateCutoffTime,
        finalizedAtIso: '',
        finalizedByUid: '',
        finalizedByEmail: '',
        ...counts,
      };

  const result: Extract<AttendanceScanResult, { ok: true }> = {
    ok: true,
    outcome: 'marked',
    status: punctuality,
    record,
    student: summary,
    isHolidayWarning: !dayInfo.isWorking,
    holidayReason: dayInfo.reason,
    simulatedNotification: null,
  };

  const persist = async (): Promise<AttendanceScanResult> => {
    const recordRef = doc(db, 'users', ownerId, 'attendanceRecords', record.id);
    const sessionRef = doc(db, 'users', ownerId, 'attendanceSessions', session.id);
    const authEmail = await signedInAuthEmail(input.operator.email);
    try {
      let recordSnap: Awaited<ReturnType<typeof getDoc>> | null = null;
      try {
        recordSnap = await getDoc(recordRef);
      } catch (readErr) {
        // Teachers can be denied a missing-record read on some rule evaluations.
        // Continue to the guarded create instead of treating that as tenant isolation.
        if (!input.teacherMode) {
          return fail('STORAGE_ERROR', storageFailureMessage(readErr, 'record-read'));
        }
      }
      const sessionSnap = input.teacherMode ? null : await getDoc(sessionRef);
      if (recordSnap?.exists()) {
        const existing = recordFromSnap(record.id, recordSnap.data() as Record<string, unknown>);
        return fail('DUPLICATE_SCAN', duplicateMessage(existing), { existingRecord: existing, student: summary });
      }
      if (sessionSnap && sessionSnap.exists() && String((sessionSnap.data() as Record<string, unknown>).status || '') === 'finalized') {
        return fail(
          'SESSION_FINALIZED',
          `Attendance for ${classKey} on ${dateKey} is finalized. Use an authorized audited correction.`,
          { student: summary }
        );
      }

      const batch = writeBatch(db);
      if (input.teacherMode) {
        batch.set(doc(db, 'users', ownerId, 'teacherScanProofs', record.id), {
          token: parsed.value.token,
          createdAt: serverTimestamp(),
        });
        batch.set(recordRef, {
          id: record.id,
          ownerId: record.ownerId,
          studentId: record.studentId,
          sessionId: record.sessionId,
          dateKey: record.dateKey,
          classSlug,
          classKey: String(record.classKey || 'Unassigned').slice(0, 80),
          className: String(record.className || 'Unassigned').slice(0, 60),
          section: String(record.section || '').slice(0, 40),
          status: record.status,
          source: 'qr_camera',
          markedAtIso: record.markedAtIso,
          markedTimeLocal: String(record.markedTimeLocal || '').slice(0, 16),
          markedByUid: record.markedByUid,
          markedByEmail: authEmail || signedInEmail(record.markedByEmail),
          note: '',
          isCorrected: false,
          correctionCount: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        if (existingSession || (sessionSnap && sessionSnap.exists())) {
          batch.update(sessionRef, {
            classSlug,
            status: session.status,
            isHoliday: session.isHoliday,
            holidayReason: String(session.holidayReason || '').slice(0, 160),
            finalizedAtIso: session.finalizedAtIso || '',
            finalizedByUid: session.finalizedByUid || '',
            finalizedByEmail: session.finalizedByEmail || '',
            presentCount: Math.max(0, Math.floor(session.presentCount)),
            lateCount: Math.max(0, Math.floor(session.lateCount)),
            absentCount: Math.max(0, Math.floor(session.absentCount)),
            leaveCount: Math.max(0, Math.floor(session.leaveCount)),
            totalStudents: Math.max(0, Math.floor(session.totalStudents)),
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(sessionRef, {
            id: session.id,
            ownerId: session.ownerId,
            dateKey: session.dateKey,
            classSlug,
            classKey: String(session.classKey || 'Unassigned').slice(0, 80),
            className: String(session.className || 'Unassigned').slice(0, 60),
            section: String(session.section || '').slice(0, 40),
            timezone: String(session.timezone || DEFAULT_ATTENDANCE_TIMEZONE).slice(0, 64),
            status: session.status,
            isHoliday: Boolean(session.isHoliday),
            holidayReason: String(session.holidayReason || '').slice(0, 160),
            entryStartTime: String(session.entryStartTime || '07:30').slice(0, 8),
            lateCutoffTime: String(session.lateCutoffTime || '08:15').slice(0, 8),
            finalizedAtIso: session.finalizedAtIso || '',
            finalizedByUid: session.finalizedByUid || '',
            finalizedByEmail: session.finalizedByEmail || '',
            presentCount: Math.max(0, Math.floor(session.presentCount)),
            lateCount: Math.max(0, Math.floor(session.lateCount)),
            absentCount: Math.max(0, Math.floor(session.absentCount)),
            leaveCount: Math.max(0, Math.floor(session.leaveCount)),
            totalStudents: Math.max(0, Math.floor(session.totalStudents)),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        batch.set(recordRef, {
          id: record.id,
          ownerId: record.ownerId,
          studentId: record.studentId,
          sessionId: record.sessionId,
          dateKey: record.dateKey,
          classSlug,
          classKey: String(record.classKey || 'Unassigned').slice(0, 80),
          className: String(record.className || 'Unassigned').slice(0, 60),
          section: String(record.section || '').slice(0, 40),
          status: record.status,
          source: record.source,
          markedAtIso: record.markedAtIso,
          markedTimeLocal: String(record.markedTimeLocal || '').slice(0, 16),
          markedByUid: record.markedByUid,
          markedByEmail: String(record.markedByEmail || '').slice(0, 254),
          note: String(record.note || '').slice(0, 240),
          isCorrected: false,
          correctionCount: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      try {
        await batch.commit();
      } catch (writeErr) {
        const writeCode = firestoreErrorCode(writeErr);
        const writeMsg = writeErr instanceof Error ? writeErr.message : String(writeErr);
        if (writeCode === 'already-exists' || /already exists/i.test(writeMsg)) {
          return fail('DUPLICATE_SCAN', duplicateMessage(record), { existingRecord: record, student: summary });
        }
        if (writeCode === 'permission-denied' || /permission/i.test(writeMsg) || /insufficient/i.test(writeMsg)) {
          try {
            const existingSnap = await getDoc(recordRef);
            if (existingSnap.exists()) {
              const existing = recordFromSnap(record.id, existingSnap.data() as Record<string, unknown>);
              return fail('DUPLICATE_SCAN', duplicateMessage(existing), { existingRecord: existing, student: summary });
            }
          } catch {
            // Existing-record reads can also be denied; keep the original write error.
          }
        }
        return fail('STORAGE_ERROR', storageFailureMessage(writeErr, input.teacherMode ? 'proof/record' : 'record'));
      }

      const auditId = makeAuditId('qr', dateKey, student.id);
      try {
        await setDoc(doc(db, 'users', ownerId, 'attendanceAuditLogs', auditId), {
          id: auditId,
          ownerId,
          dateKey,
          studentId: student.id,
          recordId: record.id,
          sessionId,
          action: 'mark_qr',
          previousStatus: 'not_marked',
          newStatus: punctuality,
          reason: `QR scan (${input.source}) at ${localHHMMSS} ${config.timezone}`.slice(0, 240),
          actorUid: input.operator.uid,
          actorEmail: authEmail || signedInEmail(input.operator.email),
          actorRole: input.teacherMode ? 'teacher' : input.operator.role,
          source: input.source,
          occurredAtIso: nowIso,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (auditErr) {
        console.warn('Attendance audit write skipped after a successful mark:', auditErr);
      }
      return result;
    } catch (err) {
      const code = firestoreErrorCode(err);
      const msg = err instanceof Error ? err.message : String(err);
      if (code === 'already-exists' || /already exists/i.test(msg)) {
        return fail('DUPLICATE_SCAN', duplicateMessage(record), { existingRecord: record, student: summary });
      }
      if (code === 'permission-denied' || /permission/i.test(msg) || /insufficient/i.test(msg)) {
        try {
          const existingSnap = await getDoc(recordRef);
          if (existingSnap.exists()) {
            const existing = recordFromSnap(record.id, existingSnap.data() as Record<string, unknown>);
            return fail('DUPLICATE_SCAN', duplicateMessage(existing), { existingRecord: existing, student: summary });
          }
        } catch {
          // Existing-record reads can also be denied; keep the original write error.
        }
      }
      return fail('STORAGE_ERROR', storageFailureMessage(err, input.teacherMode ? 'proof/record' : 'record'));
    }
  };

  return { result, persist };
}

export function isFastScanPrepared(
  value: AttendanceScanResult | FastScanPrepared
): value is FastScanPrepared {
  return Boolean(value && typeof value === 'object' && 'persist' in value && 'result' in value);
}
