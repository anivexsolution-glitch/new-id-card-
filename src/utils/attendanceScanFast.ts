import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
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
  makeSessionId,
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
  const classSlug = normalizeClassSlug(classKey);
  if (
    input.operator.role === 'teacher' &&
    input.operator.assignedClassSlugs !== undefined &&
    !isTeacherAllowedForClass(input.operator, classSlug)
  ) {
    return fail('FORBIDDEN_ROLE', `Access denied: You are not assigned as class teacher for ${classKey}.`);
  }

  const sessionId = makeSessionId(dateKey, classKey);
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
    markedByEmail: input.operator.email,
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
    try {
      const recordRef = doc(db, 'users', ownerId, 'attendanceRecords', record.id);
      const sessionRef = doc(db, 'users', ownerId, 'attendanceSessions', session.id);
      const [recordSnap, sessionSnap] = await Promise.all([
        getDoc(recordRef),
        input.teacherMode ? Promise.resolve(null) : getDoc(sessionRef),
      ]);
      if (recordSnap.exists()) {
        return fail('DUPLICATE_SCAN', 'Already marked. Duplicate scan ignored.', { student: summary });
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
          markedByEmail: String(record.markedByEmail || '').slice(0, 254),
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

      const auditId = makeAuditId('qr', dateKey, student.id);
      batch.set(doc(db, 'users', ownerId, 'attendanceAuditLogs', auditId), {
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
        actorEmail: String(input.operator.email || '').slice(0, 254),
        actorRole: input.teacherMode ? 'teacher' : input.operator.role,
        source: input.source,
        occurredAtIso: nowIso,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      return result;
    } catch (err) {
      const code = typeof err === 'object' && err && 'code' in err ? String((err as { code?: string }).code || '') : '';
      const msg = err instanceof Error ? err.message : String(err);
      if (code === 'already-exists' || /already exists/i.test(msg)) {
        return fail(
          'DUPLICATE_SCAN',
          'Already marked. Duplicate scan ignored.',
          { student: summary }
        );
      }
      if (code === 'permission-denied' || /permission/i.test(msg) || /insufficient/i.test(msg)) {
        return fail('CROSS_TENANT_DENIED', 'Access denied by school isolation rules.');
      }
      return fail('STORAGE_ERROR', `Could not record attendance: ${msg}`);
    }
  };

  return { result, persist };
}

export function isFastScanPrepared(
  value: AttendanceScanResult | FastScanPrepared
): value is FastScanPrepared {
  return Boolean(value && typeof value === 'object' && 'persist' in value && 'result' in value);
}
