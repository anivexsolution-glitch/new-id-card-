import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getDocsFromServer,
  getDocFromServer,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import type { Student } from '../types';
import type {
  AttendanceAuditLog,
  AttendanceConfig,
  AttendanceNotificationOutboxItem,
  AttendanceOperator,
  AttendanceOperatorContext,
  AttendanceRecord,
  AttendanceSession,
  ClassTeacherAssignment,
  TeacherDirectoryEntry,
  TeacherInvite,
  TeacherMembership,
  TeacherQrTokenEntry,
  TeacherRosterEntry,
  TeacherScheduleDoc,
} from '../types/attendance';
import {
  ATTENDANCE_QR_VERSION,
  AttendanceTokenRecord,
  generateOpaqueAttendanceToken,
  isValidAttendanceToken,
} from './attendanceQr';
import {
  AttendanceEngineAdapter,
  AttendanceTransactionContext,
  createAttendanceEngine,
  AUTO_ABSENT_NOTE,
  createDefaultAttendanceConfig,
  DEFAULT_ATTENDANCE_TIMEZONE,
  FORGOT_ID_NOTE,
  getLocalDateKey,
  normalizeAttendanceHoliday,
  normalizeClassSlug,
  parseClassSection,
  shouldRunAutoAbsentCatchUp,
  projectQrTokenForTeacher,
  projectScheduleForTeacher,
  projectStudentForTeacher,
  rosterEntryToStudent,
  sanitizeAttDocId,
} from './attendanceCore';
import { normalizeSchoolCode } from './saasCore';

export interface AttendanceWorkspaceSnapshot {
  config: AttendanceConfig;
  sessions: AttendanceSession[];
  records: AttendanceRecord[];
  auditLogs: AttendanceAuditLog[];
  notifications: AttendanceNotificationOutboxItem[];
  operators: AttendanceOperator[];
}

export interface AttendanceWorkspaceCallbacks {
  onConfig: (config: AttendanceConfig) => void;
  onSessions: (sessions: AttendanceSession[]) => void;
  onRecords: (records: AttendanceRecord[]) => void;
  onAuditLogs: (logs: AttendanceAuditLog[]) => void;
  onNotifications: (items: AttendanceNotificationOutboxItem[]) => void;
  onOperators: (operators: AttendanceOperator[]) => void;
  onError?: (label: string, err: unknown) => void;
}

export interface AdminTeacherDataCallbacks {
  onMemberships: (list: TeacherMembership[]) => void;
  onAssignments: (list: ClassTeacherAssignment[]) => void;
  onInvites: (list: TeacherInvite[]) => void;
  onError?: (label: string, err: unknown) => void;
}

export interface TeacherWorkspaceCallbacks {
  onSchedule: (schedule: TeacherScheduleDoc | null) => void;
  onMembership: (membership: TeacherMembership | null) => void;
  onAssignments: (assignments: ClassTeacherAssignment[]) => void;
  onRoster: (roster: TeacherRosterEntry[]) => void;
  onSessions: (sessions: AttendanceSession[]) => void;
  onRecords: (records: AttendanceRecord[]) => void;
  onError?: (label: string, err: unknown) => void;
}

export interface TeacherLookupResult {
  directory: TeacherDirectoryEntry | null;
  membership: TeacherMembership | null;
  status: 'none' | 'pending' | 'active' | 'rejected' | 'revoked';
  lookupError?: {
    code: string;
    path: string;
    message: string;
  } | null;
}

const ATTENDANCE_CONFIG_ID = 'default';
const TEACHER_SCHEDULE_ID = 'default';
const INVITE_TTL_DAYS = 7;

function toCleanConfig(ownerId: string, raw: Record<string, unknown> | undefined): AttendanceConfig {
  const base = createDefaultAttendanceConfig(ownerId);
  if (!raw) return base;
  const workingDays = Array.isArray(raw.workingDays)
    ? raw.workingDays.filter((d): d is number => typeof d === 'number' && d >= 0 && d <= 6)
    : base.workingDays;
  const holidays = Array.isArray(raw.holidays)
    ? raw.holidays.map((h) => normalizeAttendanceHoliday(h)).filter((h): h is NonNullable<typeof h> => Boolean(h))
    : [];
  const pref = raw.notificationPref;
  const notificationPref =
    pref === 'off' || pref === 'present' || pref === 'absent' || pref === 'both' ? pref : 'off';
  return {
    ownerId,
    timezone: typeof raw.timezone === 'string' && raw.timezone ? raw.timezone : DEFAULT_ATTENDANCE_TIMEZONE,
    workingDays: workingDays.length > 0 ? workingDays : base.workingDays,
    holidays,
    entryStartTime:
      typeof raw.entryStartTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.entryStartTime)
        ? raw.entryStartTime
        : base.entryStartTime,
    lateCutoffTime:
      typeof raw.lateCutoffTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.lateCutoffTime)
        ? raw.lateCutoffTime
        : base.lateCutoffTime,
    autoPresentEnabled: typeof raw.autoPresentEnabled === 'boolean' ? raw.autoPresentEnabled : true,
    autoAbsentEnabled: raw.autoAbsentEnabled === true,
    autoAbsentCutoffTime:
      typeof raw.autoAbsentCutoffTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.autoAbsentCutoffTime)
        ? raw.autoAbsentCutoffTime
        : base.autoAbsentCutoffTime,
    allowManualAttendance: raw.allowManualAttendance === true,
    notificationPref,
    guardianConsentRequired:
      typeof raw.guardianConsentRequired === 'boolean' ? raw.guardianConsentRequired : true,
    defaultGuardianConsent:
      typeof raw.defaultGuardianConsent === 'boolean' ? raw.defaultGuardianConsent : false,
    includeTeacherPhotos:
      typeof raw.includeTeacherPhotos === 'boolean' ? raw.includeTeacherPhotos : true,
    whatsappEnabled: raw.whatsappEnabled === true,
    whatsappMode:
      raw.whatsappMode === 'present_only' || raw.whatsappMode === 'absent_only' || raw.whatsappMode === 'both'
        ? raw.whatsappMode
        : 'both',
    whatsappSenderLabel: typeof raw.whatsappSenderLabel === 'string' ? raw.whatsappSenderLabel.slice(0, 80) : '',
    whatsappTemplatePresent:
      typeof raw.whatsappTemplatePresent === 'string' ? raw.whatsappTemplatePresent.slice(0, 80) : '',
    whatsappTemplateAbsent:
      typeof raw.whatsappTemplateAbsent === 'string' ? raw.whatsappTemplateAbsent.slice(0, 80) : '',
    updatedAtIso: typeof raw.updatedAtIso === 'string' ? raw.updatedAtIso : base.updatedAtIso,
  };
}

function stripTimestamps<T>(raw: Record<string, unknown>): T {
  const { createdAt: _c, updatedAt: _u, ...rest } = raw;
  return rest as T;
}

function normalizeTeacherRosterEntry(
  studentId: string,
  ownerId: string,
  raw: Record<string, unknown>
): TeacherRosterEntry {
  const entry = stripTimestamps<TeacherRosterEntry>(raw);
  return {
    ...entry,
    studentId: entry.studentId || studentId,
    ownerId: entry.ownerId || ownerId,
    fatherName: typeof entry.fatherName === 'string' ? entry.fatherName : '',
    motherName: typeof entry.motherName === 'string' ? entry.motherName : '',
    contactNumber: typeof entry.contactNumber === 'string' ? entry.contactNumber : '',
    cardStatus: entry.cardStatus || 'active',
    tokenStatus: entry.tokenStatus === 'revoked' ? 'revoked' : 'active',
    dob: typeof entry.dob === 'string' ? entry.dob : '',
    bloodGroup: typeof entry.bloodGroup === 'string' ? entry.bloodGroup : '',
    address: typeof entry.address === 'string' ? entry.address : '',
    emergencyContact: typeof entry.emergencyContact === 'string' ? entry.emergencyContact : '',
    session: typeof entry.session === 'string' ? entry.session : '',
    admissionNo: typeof entry.admissionNo === 'string' ? entry.admissionNo : (entry.idCardNumber || ''),
  };
}

function scheduleToConfig(ownerId: string, schedule: TeacherScheduleDoc | null): AttendanceConfig {
  const base = createDefaultAttendanceConfig(ownerId);
  if (!schedule) return base;
  return {
    ...base,
    ownerId,
    timezone: schedule.timezone || base.timezone,
    workingDays:
      Array.isArray(schedule.workingDays) && schedule.workingDays.length > 0
        ? schedule.workingDays
        : base.workingDays,
    holidays: Array.isArray(schedule.holidays)
      ? schedule.holidays.map((h) => normalizeAttendanceHoliday(h)).filter((h): h is NonNullable<typeof h> => Boolean(h))
      : [],
    entryStartTime: schedule.entryStartTime || base.entryStartTime,
    lateCutoffTime: schedule.lateCutoffTime || base.lateCutoffTime,
    autoAbsentEnabled: schedule.autoAbsentEnabled === true,
    autoAbsentCutoffTime:
      typeof schedule.autoAbsentCutoffTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(schedule.autoAbsentCutoffTime)
        ? schedule.autoAbsentCutoffTime
        : base.autoAbsentCutoffTime,
    allowManualAttendance: schedule.allowManualAttendance === true,
    notificationPref: 'off',
    updatedAtIso: schedule.updatedAtIso || base.updatedAtIso,
  };
}

function makeAuditDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return sanitizeAttDocId(`aud_${prefix}_${Date.now().toString(36)}_${rand}`, `aud_${prefix}`);
}

/**
 * Creates a real Firestore runTransaction adapter implementing AttendanceEngineAdapter
 * for verified school owners/admins.
 */
export function createFirestoreAttendanceAdapter(
  getSnapshotContext: () => {
    ownerId: string;
    students: ReadonlyArray<Student>;
    records: ReadonlyArray<AttendanceRecord>;
  }
): AttendanceEngineAdapter {
  return {
    async runAtomic<T>(fn: (tx: AttendanceTransactionContext) => Promise<T>): Promise<T> {
      const ctx = getSnapshotContext();
      return runTransaction(db, async (fsTx) => {
        const existingSessionIds = new Set<string>();
        const existingRecordIds = new Set<string>();
        const pendingWrites: Array<() => void> = [];

        const tx: AttendanceTransactionContext = {
          async getConfig(ownerId) {
            const ref = doc(db, 'users', ownerId, 'attendanceConfig', ATTENDANCE_CONFIG_ID);
            const snap = await fsTx.get(ref);
            return snap.exists()
              ? toCleanConfig(ownerId, snap.data() as Record<string, unknown>)
              : createDefaultAttendanceConfig(ownerId);
          },
          async getTokenRecord(token) {
            const ref = doc(db, 'attendanceTokens', token);
            const snap = await fsTx.get(ref);
            if (snap.exists()) {
              const record = stripTimestamps<AttendanceTokenRecord>(snap.data() as Record<string, unknown>);
              return {
                ...record,
                token: record.token || token,
                status: record.status === 'revoked' ? 'revoked' : 'active',
              };
            }
            // Printed cards encode the student token even if the lookup index was never written.
            const fallback = ctx.students.find((student) => student.attendanceToken === token);
            if (!fallback) return null;
            return {
              token,
              version: ATTENDANCE_QR_VERSION,
              payload: `ANIVEX:ATTENDANCE:1:${token}`,
              ownerId: ctx.ownerId,
              studentId: fallback.id,
              status: fallback.cardStatus && fallback.cardStatus !== 'active' ? 'revoked' : 'active',
              assignedAt: fallback.attendanceTokenAssignedAt || '',
            };
          },
          async getStudent(ownerId, studentId) {
            const ref = doc(db, 'users', ownerId, 'students', studentId);
            const snap = await fsTx.get(ref);
            if (!snap.exists()) return null;
            return stripTimestamps<Student>(snap.data() as Record<string, unknown>);
          },
          async getStudentsByClass(ownerId, classKey) {
            if (ctx.ownerId !== ownerId) return [];
            const target = parseClassSection(classKey).classKey;
            return ctx.students.filter((s) => parseClassSection(s.classGrade).classKey === target);
          },
          async getSession(ownerId, sessionId) {
            const ref = doc(db, 'users', ownerId, 'attendanceSessions', sessionId);
            const snap = await fsTx.get(ref);
            if (!snap.exists()) return null;
            existingSessionIds.add(sessionId);
            return stripTimestamps<AttendanceSession>(snap.data() as Record<string, unknown>);
          },
          async getRecord(ownerId, recordId) {
            const ref = doc(db, 'users', ownerId, 'attendanceRecords', recordId);
            const snap = await fsTx.get(ref);
            if (!snap.exists()) return null;
            existingRecordIds.add(recordId);
            return stripTimestamps<AttendanceRecord>(snap.data() as Record<string, unknown>);
          },
          async getRecordsBySession(ownerId, dateKey, classKey) {
            if (ctx.ownerId !== ownerId) return [];
            return ctx.records.filter((r) => r.dateKey === dateKey && r.classKey === classKey);
          },
          putSession(session) {
            const slug = session.classSlug || normalizeClassSlug(session.classKey);
            const ref = doc(db, 'users', session.ownerId, 'attendanceSessions', session.id);
            if (existingSessionIds.has(session.id)) {
              pendingWrites.push(() => {
                fsTx.update(ref, {
                  classSlug: slug,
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
              });
            } else {
              pendingWrites.push(() => {
                fsTx.set(ref, {
                  id: session.id,
                  ownerId: session.ownerId,
                  dateKey: session.dateKey,
                  classSlug: slug,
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
              });
            }
          },
          putRecord(record) {
            const slug = record.classSlug || normalizeClassSlug(record.classKey);
            const ref = doc(db, 'users', record.ownerId, 'attendanceRecords', record.id);
            if (existingRecordIds.has(record.id)) {
              const safeSource =
                record.source === 'correction' || record.source === 'manual' ? record.source : 'manual';
              pendingWrites.push(() => {
                fsTx.update(ref, {
                  classSlug: slug,
                  status: record.status,
                  source: safeSource,
                  markedAtIso: record.markedAtIso,
                  markedTimeLocal: String(record.markedTimeLocal || '').slice(0, 16),
                  markedByUid: record.markedByUid,
                  markedByEmail: String(record.markedByEmail || '').slice(0, 254),
                  note: String(record.note || '').slice(0, 240),
                  isCorrected: Boolean(record.isCorrected),
                  correctionCount: Math.max(0, Math.floor(record.correctionCount || 0)),
                  updatedAt: serverTimestamp(),
                });
              });
            } else {
              pendingWrites.push(() => {
                fsTx.set(ref, {
                  id: record.id,
                  ownerId: record.ownerId,
                  studentId: record.studentId,
                  sessionId: record.sessionId,
                  dateKey: record.dateKey,
                  classSlug: slug,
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
                  isCorrected: Boolean(record.isCorrected),
                  correctionCount: Math.max(0, Math.floor(record.correctionCount || 0)),
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
              });
            }
          },
          putAudit(log) {
            const ref = doc(db, 'users', log.ownerId, 'attendanceAuditLogs', log.id);
            pendingWrites.push(() => {
              fsTx.set(ref, {
                id: log.id,
                ownerId: log.ownerId,
                dateKey: String(log.dateKey || '').slice(0, 16),
                studentId: String(log.studentId || '').slice(0, 128),
                recordId: String(log.recordId || '').slice(0, 128),
                sessionId: String(log.sessionId || '').slice(0, 128),
                action: log.action,
                previousStatus: String(log.previousStatus || '').slice(0, 32),
                newStatus: String(log.newStatus || '').slice(0, 32),
                reason: String(log.reason || '').slice(0, 240),
                actorUid: log.actorUid,
                actorEmail: String(log.actorEmail || '').slice(0, 254),
                actorRole: log.actorRole,
                source: String(log.source || '').slice(0, 32),
                occurredAtIso: String(log.occurredAtIso || '').slice(0, 64),
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            });
          },
          putNotification(item) {
            const ref = doc(db, 'users', item.ownerId, 'attendanceNotifications', item.id);
            pendingWrites.push(() => {
              fsTx.set(ref, {
                id: item.id,
                ownerId: item.ownerId,
                dateKey: item.dateKey,
                studentId: item.studentId,
                studentName: String(item.studentName || '').slice(0, 140),
                eventType: item.eventType,
                channel: 'simulated_whatsapp',
                deliveryStatus: item.deliveryStatus,
                maskedRecipient: String(item.maskedRecipient || 'No contact').slice(0, 32),
                consentVerified: Boolean(item.consentVerified),
                templateSummary: String(item.templateSummary || '').slice(0, 320),
                providerStatus: 'NOT_CONNECTED',
                createdAtIso: String(item.createdAtIso || '').slice(0, 64),
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            });
          },
        };

        const result = await fn(tx);
        for (const write of pendingWrites) {
          write();
        }
        return result;
      });
    },
  };
}

export function createFirestoreAttendanceEngine(
  getSnapshotContext: () => {
    ownerId: string;
    students: ReadonlyArray<Student>;
    records: ReadonlyArray<AttendanceRecord>;
  },
  schoolName: string
) {
  return createAttendanceEngine(createFirestoreAttendanceAdapter(getSnapshotContext), {
    schoolName,
  });
}

/**
 * Creates a least-privilege Firestore adapter for verified assigned class teachers.
 * Reads ONLY non-PII /teacherQrTokens/{token}, /users/{ownerId}/teacherRoster/{studentId},
 * and /users/{ownerId}/teacherSchedule/default — ZERO access to /students, /attendanceTokens,
 * /attendanceConfig, or /attendanceNotifications.
 */
export function createFirestoreTeacherAttendanceAdapter(
  schoolOwnerId: string,
  getSnapshotContext: () => {
    roster: ReadonlyArray<TeacherRosterEntry>;
    records: ReadonlyArray<AttendanceRecord>;
    schedule: TeacherScheduleDoc | null;
  }
): AttendanceEngineAdapter {
  return {
    async runAtomic<T>(fn: (tx: AttendanceTransactionContext) => Promise<T>): Promise<T> {
      const ctx = getSnapshotContext();
      return runTransaction(db, async (fsTx) => {
        const existingSessionIds = new Set<string>();
        const existingRecordIds = new Set<string>();
        const pendingWrites: Array<() => void> = [];
        let scannedToken: string | null = null;

        const tx: AttendanceTransactionContext = {
          async getConfig(ownerId) {
            if (ownerId !== schoolOwnerId) return createDefaultAttendanceConfig(ownerId);
            const ref = doc(db, 'users', ownerId, 'teacherSchedule', TEACHER_SCHEDULE_ID);
            const snap = await fsTx.get(ref);
            const sched = snap.exists()
              ? stripTimestamps<TeacherScheduleDoc>(snap.data() as Record<string, unknown>)
              : ctx.schedule;
            return scheduleToConfig(ownerId, sched);
          },
          async getTokenRecord(token) {
            scannedToken = token;
            const ref = doc(db, 'teacherQrTokens', token);
            const snap = await fsTx.get(ref);
            if (!snap.exists()) return null;
            const entry = stripTimestamps<TeacherQrTokenEntry>(
              snap.data() as Record<string, unknown>
            );
            return {
              token: entry.token,
              version: ATTENDANCE_QR_VERSION,
              payload: `ANIVEX:ATTENDANCE:1:${entry.token}`,
              ownerId: entry.ownerId,
              studentId: entry.studentId,
              status: entry.status,
              assignedAt: '',
            };
          },
          async getStudent(ownerId, studentId) {
            if (ownerId !== schoolOwnerId) return null;
            const ref = doc(db, 'users', ownerId, 'teacherRoster', studentId);
            const snap = await fsTx.get(ref);
            if (!snap.exists()) return null;
            const entry = stripTimestamps<TeacherRosterEntry>(
              snap.data() as Record<string, unknown>
            );
            return rosterEntryToStudent(entry);
          },
          async getStudentsByClass(ownerId, classKey) {
            if (ownerId !== schoolOwnerId) return [];
            const slug = normalizeClassSlug(classKey);
            return ctx.roster
              .filter((r) => r.classSlug === slug)
              .map(rosterEntryToStudent);
          },
          async getSession(ownerId, sessionId) {
            const ref = doc(db, 'users', ownerId, 'attendanceSessions', sessionId);
            const snap = await fsTx.get(ref);
            if (!snap.exists()) return null;
            existingSessionIds.add(sessionId);
            return stripTimestamps<AttendanceSession>(snap.data() as Record<string, unknown>);
          },
          async getRecord(ownerId, recordId) {
            const ref = doc(db, 'users', ownerId, 'attendanceRecords', recordId);
            const snap = await fsTx.get(ref);
            if (!snap.exists()) return null;
            existingRecordIds.add(recordId);
            return stripTimestamps<AttendanceRecord>(snap.data() as Record<string, unknown>);
          },
          async getRecordsBySession(ownerId, dateKey, classKey) {
            if (ownerId !== schoolOwnerId) return [];
            const slug = normalizeClassSlug(classKey);
            return ctx.records.filter(
              (r) =>
                r.dateKey === dateKey &&
                (r.classKey === classKey || normalizeClassSlug(r.classSlug || r.classKey) === slug)
            );
          },
          putSession(session) {
            if (session.status !== 'finalized') {
              // Teachers do not own open-session aggregates created by QR scans.
              return;
            }
            const slug = session.classSlug || normalizeClassSlug(session.classKey);
            const ref = doc(db, 'users', session.ownerId, 'attendanceSessions', session.id);
            if (existingSessionIds.has(session.id)) {
              pendingWrites.push(() => {
                fsTx.update(ref, {
                  classSlug: slug,
                  status: 'finalized',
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
              });
            } else {
              pendingWrites.push(() => {
                fsTx.set(ref, {
                  id: session.id,
                  ownerId: session.ownerId,
                  dateKey: session.dateKey,
                  classSlug: slug,
                  classKey: String(session.classKey || 'Unassigned').slice(0, 80),
                  className: String(session.className || 'Unassigned').slice(0, 60),
                  section: String(session.section || '').slice(0, 40),
                  timezone: String(session.timezone || DEFAULT_ATTENDANCE_TIMEZONE).slice(0, 64),
                  status: 'finalized',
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
              });
            }
          },
          putRecord(record) {
            const slug = record.classSlug || normalizeClassSlug(record.classKey);
            const ref = doc(db, 'users', record.ownerId, 'attendanceRecords', record.id);
            if (record.source === 'finalize' && record.status === 'absent' && !existingRecordIds.has(record.id)) {
              pendingWrites.push(() => {
                fsTx.set(ref, {
                  id: record.id,
                  ownerId: record.ownerId,
                  studentId: record.studentId,
                  sessionId: record.sessionId,
                  dateKey: record.dateKey,
                  classSlug: slug,
                  classKey: String(record.classKey || 'Unassigned').slice(0, 80),
                  className: String(record.className || 'Unassigned').slice(0, 60),
                  section: String(record.section || '').slice(0, 40),
                  status: 'absent',
                  source: 'finalize',
                  markedAtIso: record.markedAtIso,
                  markedTimeLocal: String(record.markedTimeLocal || '').slice(0, 16),
                  markedByUid: record.markedByUid,
                  markedByEmail: String(auth.currentUser?.email || record.markedByEmail || '').slice(0, 254),
                  note: String(record.note || '').slice(0, 240),
                  isCorrected: false,
                  correctionCount: 0,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
              });
              return;
            }
            if (record.source === 'manual' && (record.status === 'present' || record.status === 'late' || record.status === 'absent')) {
              pendingWrites.push(() => {
                const markedByEmail = String(auth.currentUser?.email || record.markedByEmail || '').slice(0, 254);
                if (existingRecordIds.has(record.id)) {
                  fsTx.update(ref, {
                    classSlug: slug,
                    status: record.status,
                    source: 'manual',
                    markedAtIso: record.markedAtIso,
                    markedTimeLocal: String(record.markedTimeLocal || '').slice(0, 16),
                    markedByUid: record.markedByUid,
                    markedByEmail,
                    note: String(record.note || 'Manual attendance').slice(0, 240),
                    isCorrected: false,
                    correctionCount: Math.max(0, Math.floor(record.correctionCount || 0)),
                    updatedAt: serverTimestamp(),
                  });
                } else {
                  fsTx.set(ref, {
                    id: record.id,
                    ownerId: record.ownerId,
                    studentId: record.studentId,
                    sessionId: record.sessionId,
                    dateKey: record.dateKey,
                    classSlug: slug,
                    classKey: String(record.classKey || 'Unassigned').slice(0, 80),
                    className: String(record.className || 'Unassigned').slice(0, 60),
                    section: String(record.section || '').slice(0, 40),
                    status: record.status,
                    source: 'manual',
                    markedAtIso: record.markedAtIso,
                    markedTimeLocal: String(record.markedTimeLocal || '').slice(0, 16),
                    markedByUid: record.markedByUid,
                    markedByEmail,
                    note: String(record.note || 'Manual attendance').slice(0, 240),
                    isCorrected: false,
                    correctionCount: 0,
                    createdAt: serverTimestamp(),
                    updatedAt: serverTimestamp(),
                  });
                }
              });
              return;
            }
            if (record.source === 'forgot_id' && (record.status === 'present' || record.status === 'late') && !existingRecordIds.has(record.id)) {
              pendingWrites.push(() => {
                fsTx.set(ref, {
                  id: record.id,
                  ownerId: record.ownerId,
                  studentId: record.studentId,
                  sessionId: record.sessionId,
                  dateKey: record.dateKey,
                  classSlug: slug,
                  classKey: String(record.classKey || 'Unassigned').slice(0, 80),
                  className: String(record.className || 'Unassigned').slice(0, 60),
                  section: String(record.section || '').slice(0, 40),
                  status: record.status,
                  source: 'forgot_id',
                  markedAtIso: record.markedAtIso,
                  markedTimeLocal: String(record.markedTimeLocal || '').slice(0, 16),
                  markedByUid: record.markedByUid,
                  markedByEmail: String(auth.currentUser?.email || record.markedByEmail || '').slice(0, 254),
                  note: FORGOT_ID_NOTE,
                  isCorrected: false,
                  correctionCount: 0,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
              });
              return;
            }
            if (existingRecordIds.has(record.id) || record.source !== 'qr_camera' || !scannedToken) {
              throw new Error('Teacher attendance requires a new camera QR scan.');
            }
            const token = scannedToken;
            pendingWrites.push(() => {
              fsTx.set(doc(db, 'users', record.ownerId, 'teacherScanProofs', record.id), {
                token, createdAt: serverTimestamp(),
              });
            });
            {

              pendingWrites.push(() => {
                fsTx.set(ref, {
                  id: record.id,
                  ownerId: record.ownerId,
                  studentId: record.studentId,
                  sessionId: record.sessionId,
                  dateKey: record.dateKey,
                  classSlug: slug,
                  classKey: String(record.classKey || 'Unassigned').slice(0, 80),
                  className: String(record.className || 'Unassigned').slice(0, 60),
                  section: String(record.section || '').slice(0, 40),
                  status: record.status,
                  source: record.source,
                  markedAtIso: record.markedAtIso,
                  markedTimeLocal: String(record.markedTimeLocal || '').slice(0, 16),
                  markedByUid: record.markedByUid,
                  markedByEmail: String(auth.currentUser?.email || record.markedByEmail || '').slice(0, 254),
                  note: '',
                  isCorrected: false,
                  correctionCount: 0,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
              });
            }
          },
          putAudit(log) {
            if (
              log.action !== 'mark_qr' && log.action !== 'finalize_session' && log.action !== 'mark_forgot_id' && log.action !== 'mark_manual'
            ) {
              return;
            }
            const ref = doc(db, 'users', log.ownerId, 'attendanceAuditLogs', log.id);
            pendingWrites.push(() => {
              fsTx.set(ref, {
                id: log.id,
                ownerId: log.ownerId,
                dateKey: String(log.dateKey || '').slice(0, 16),
                studentId: String(log.studentId || '').slice(0, 128),
                recordId: String(log.recordId || '').slice(0, 128),
                sessionId: String(log.sessionId || '').slice(0, 128),
                action: log.action,
                previousStatus: String(log.previousStatus || '').slice(0, 32),
                newStatus: String(log.newStatus || '').slice(0, 32),
                reason: String(log.reason || '').slice(0, 240),
                actorUid: log.actorUid,
                actorEmail: String(log.actorEmail || '').slice(0, 254),
                actorRole: 'teacher',
                source: String(log.source || '').slice(0, 32),
                occurredAtIso: String(log.occurredAtIso || '').slice(0, 64),
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            });
          },
          putNotification() {
            // Teachers NEVER write or read notification outbox/preferences
          },
        };

        const result = await fn(tx);
        for (const write of pendingWrites) {
          write();
        }
        return result;
      });
    },
  };
}

export function createFirestoreTeacherAttendanceEngine(
  schoolOwnerId: string,
  schoolName: string,
  getSnapshotContext: () => {
    roster: ReadonlyArray<TeacherRosterEntry>;
    records: ReadonlyArray<AttendanceRecord>;
    schedule: TeacherScheduleDoc | null;
  }
) {
  return createAttendanceEngine(
    createFirestoreTeacherAttendanceAdapter(schoolOwnerId, getSnapshotContext),
    { schoolName }
  );
}

/**
 * Fetches authoritative fresh records for a school owner before finalization.
 */
export async function fetchFreshAttendanceRecordsForOwner(
  ownerId: string,
  maxDocs = 3000
): Promise<AttendanceRecord[]> {
  try {
    const q = query(
      collection(db, 'users', ownerId, 'attendanceRecords'),
      where('ownerId', '==', ownerId),
      limit(maxDocs)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => stripTimestamps<AttendanceRecord>(d.data() as Record<string, unknown>));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `users/${ownerId}/attendanceRecords`);
  }
}

/**
 * Fetches fresh records strictly for a teacher's active assigned class slugs.
 */
export async function fetchFreshTeacherRecordsForClasses(
  schoolOwnerId: string,
  assignedClassSlugs: ReadonlyArray<string>
): Promise<AttendanceRecord[]> {
  const results: AttendanceRecord[] = [];
  for (const slug of assignedClassSlugs) {
    const q = query(
      collection(db, 'users', schoolOwnerId, 'attendanceRecords'),
      where('ownerId', '==', schoolOwnerId),
      where('classSlug', '==', slug),
      limit(500)
    );
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      results.push(stripTimestamps<AttendanceRecord>(d.data() as Record<string, unknown>));
    }
  }
  return results;
}

export interface AutoAbsentCatchUpResult {
  ran: boolean;
  finalizedClassKeys: string[];
  markedAbsentCount: number;
}

/**
 * Idempotent catch-up: after the school cutoff on a working day, finalize any
 * still-open class sessions and mark remaining unmarked students absent.
 * Already-marked students and already-finalized sessions are left unchanged.
 */
export async function runAutoAbsentCatchUp(params: {
  ownerId: string;
  operator: AttendanceOperatorContext;
  config: AttendanceConfig;
  classKeys: ReadonlyArray<string>;
  sessions: ReadonlyArray<AttendanceSession>;
  schoolName: string;
  teacherMode?: boolean;
  teacherRoster?: ReadonlyArray<TeacherRosterEntry>;
  teacherSchedule?: TeacherScheduleDoc | null;
  students?: ReadonlyArray<Student>;
  now?: Date;
}): Promise<AutoAbsentCatchUpResult> {
  const now = params.now || new Date();
  const dateKey = getLocalDateKey(now, params.config.timezone);
  if (!shouldRunAutoAbsentCatchUp(dateKey, params.config, now)) {
    return { ran: false, finalizedClassKeys: [], markedAbsentCount: 0 };
  }

  const uniqueClassKeys = Array.from(
    new Set(params.classKeys.map((key) => parseClassSection(key).classKey).filter(Boolean))
  );
  const finalizedClassKeys: string[] = [];
  let markedAbsentCount = 0;

  for (const classKey of uniqueClassKeys) {
    const slug = normalizeClassSlug(classKey);
    const existing = params.sessions.find(
      (session) =>
        session.dateKey === dateKey &&
        (session.classKey === classKey || normalizeClassSlug(session.classSlug || session.classKey) === slug)
    );
    if (existing?.status === 'finalized') continue;

    const freshRecords = params.teacherMode
      ? await fetchFreshTeacherRecordsForClasses(params.ownerId, [slug])
      : await fetchFreshAttendanceRecordsForOwner(params.ownerId);

    const engine = params.teacherMode
      ? createFirestoreTeacherAttendanceEngine(params.ownerId, params.schoolName, () => ({
          roster: params.teacherRoster || [],
          records: freshRecords,
          schedule: params.teacherSchedule || null,
        }))
      : createFirestoreAttendanceEngine(
          () => ({
            ownerId: params.ownerId,
            students: params.students || [],
            records: freshRecords,
          }),
          params.schoolName
        );

    const res = await engine.finalizeSession({
      ownerId: params.ownerId,
      operator: params.operator,
      input: {
        dateKey,
        classKey,
        unmarkedAction: 'mark_absent',
        reason: AUTO_ABSENT_NOTE,
      },
      overrideSchoolName: params.schoolName,
    });
    if (res.ok) {
      finalizedClassKeys.push(classKey);
      markedAbsentCount += res.markedAbsentCount;
    }
  }

  return { ran: true, finalizedClassKeys, markedAbsentCount };
}

/**
 * Bounded real-time subscriptions strictly scoped to the verified owner's UID.
 */
export function subscribeAttendanceWorkspace(
  ownerId: string,
  callbacks: AttendanceWorkspaceCallbacks
): () => void {
  const reportError = (label: string, err: unknown) => {
    console.warn(`Attendance listener warning (${label}):`, err);
    callbacks.onError?.(label, err);
  };

  const configRef = doc(db, 'users', ownerId, 'attendanceConfig', ATTENDANCE_CONFIG_ID);
  const unsubConfig = onSnapshot(
    configRef,
    (snap) => {
      if (snap.exists()) {
        callbacks.onConfig(toCleanConfig(ownerId, snap.data() as Record<string, unknown>));
      } else {
        callbacks.onConfig(createDefaultAttendanceConfig(ownerId));
      }
    },
    (err) => reportError('attendanceConfig', err)
  );

  const sessionsQuery = query(
    collection(db, 'users', ownerId, 'attendanceSessions'),
    where('ownerId', '==', ownerId),
    limit(500)
  );
  const unsubSessions = onSnapshot(
    sessionsQuery,
    (snap) => {
      const list = snap.docs
        .map((d) => stripTimestamps<AttendanceSession>(d.data() as Record<string, unknown>))
        .sort((a, b) => b.dateKey.localeCompare(a.dateKey) || a.classKey.localeCompare(b.classKey));
      callbacks.onSessions(list);
    },
    (err) => reportError('attendanceSessions', err)
  );

  const recordsQuery = query(
    collection(db, 'users', ownerId, 'attendanceRecords'),
    where('ownerId', '==', ownerId),
    limit(3000)
  );
  const unsubRecords = onSnapshot(
    recordsQuery,
    (snap) => {
      const list = snap.docs
        .map((d) => stripTimestamps<AttendanceRecord>(d.data() as Record<string, unknown>))
        .sort((a, b) => b.markedAtIso.localeCompare(a.markedAtIso));
      callbacks.onRecords(list);
    },
    (err) => reportError('attendanceRecords', err)
  );

  const auditsQuery = query(
    collection(db, 'users', ownerId, 'attendanceAuditLogs'),
    where('ownerId', '==', ownerId),
    limit(200)
  );
  const unsubAudits = onSnapshot(
    auditsQuery,
    (snap) => {
      const list = snap.docs
        .map((d) => stripTimestamps<AttendanceAuditLog>(d.data() as Record<string, unknown>))
        .sort((a, b) => b.occurredAtIso.localeCompare(a.occurredAtIso));
      callbacks.onAuditLogs(list);
    },
    (err) => reportError('attendanceAuditLogs', err)
  );

  const notifQuery = query(
    collection(db, 'users', ownerId, 'attendanceNotifications'),
    where('ownerId', '==', ownerId),
    limit(200)
  );
  const unsubNotifs = onSnapshot(
    notifQuery,
    (snap) => {
      const list = snap.docs
        .map((d) => stripTimestamps<AttendanceNotificationOutboxItem>(d.data() as Record<string, unknown>))
        .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
      callbacks.onNotifications(list);
    },
    (err) => reportError('attendanceNotifications', err)
  );

  const operatorsQuery = query(
    collection(db, 'users', ownerId, 'attendanceOperators'),
    where('ownerId', '==', ownerId),
    limit(100)
  );
  const unsubOperators = onSnapshot(
    operatorsQuery,
    (snap) => {
      const list = snap.docs
        .map((d) => stripTimestamps<AttendanceOperator>(d.data() as Record<string, unknown>))
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
      callbacks.onOperators(list);
    },
    (err) => reportError('attendanceOperators', err)
  );

  return () => {
    unsubConfig();
    unsubSessions();
    unsubRecords();
    unsubAudits();
    unsubNotifs();
    unsubOperators();
  };
}

export async function saveAttendanceConfigCloud(
  ownerId: string,
  config: AttendanceConfig,
  actor: AttendanceOperatorContext,
  reason = 'Updated school attendance configuration',
  schoolName?: string
): Promise<void> {
  const path = `users/${ownerId}/attendanceConfig/${ATTENDANCE_CONFIG_ID}`;
  const ref = doc(db, 'users', ownerId, 'attendanceConfig', ATTENDANCE_CONFIG_ID);
  const scheduleRef = doc(db, 'users', ownerId, 'teacherSchedule', TEACHER_SCHEDULE_ID);
  const nowIso = new Date().toISOString();
  const cleanWorkingDays = Array.from(new Set(config.workingDays.filter((d) => d >= 0 && d <= 6))).sort();
  const cleanHolidays = config.holidays
    .slice(0, 120)
    .map((h) => normalizeAttendanceHoliday(h))
    .filter((h): h is NonNullable<typeof h> => Boolean(h));
  const payload = {
    ownerId,
    timezone: String(config.timezone || DEFAULT_ATTENDANCE_TIMEZONE).slice(0, 64),
    workingDays: cleanWorkingDays,
    holidays: cleanHolidays,
    entryStartTime: config.entryStartTime,
    lateCutoffTime: config.lateCutoffTime,
    autoPresentEnabled: Boolean(config.autoPresentEnabled),
    autoAbsentEnabled: Boolean(config.autoAbsentEnabled),
    autoAbsentCutoffTime:
      typeof config.autoAbsentCutoffTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(config.autoAbsentCutoffTime)
        ? config.autoAbsentCutoffTime
        : '11:00',
    allowManualAttendance: Boolean(config.allowManualAttendance),
    notificationPref: config.notificationPref,
    guardianConsentRequired: Boolean(config.guardianConsentRequired),
    defaultGuardianConsent: Boolean(config.defaultGuardianConsent),
    includeTeacherPhotos: config.includeTeacherPhotos !== false,
    whatsappEnabled: Boolean(config.whatsappEnabled),
    whatsappMode:
      config.whatsappMode === 'present_only' || config.whatsappMode === 'absent_only' || config.whatsappMode === 'both'
        ? config.whatsappMode
        : 'both',
    whatsappSenderLabel: String(config.whatsappSenderLabel || '').trim().slice(0, 80),
    whatsappTemplatePresent: String(config.whatsappTemplatePresent || '').trim().slice(0, 80),
    whatsappTemplateAbsent: String(config.whatsappTemplateAbsent || '').trim().slice(0, 80),
    updatedAtIso: nowIso,
  };

  try {
    await runTransaction(db, async (tx) => {
      const [snap, schedSnap] = await Promise.all([tx.get(ref), tx.get(scheduleRef)]);
      if (snap.exists()) {
        const { ownerId: _o, ...mutable } = payload;
        tx.update(ref, { ...mutable, updatedAt: serverTimestamp() });
      } else {
        tx.set(ref, { ...payload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }

      if (schoolName || schedSnap.exists()) {
        const proj = projectScheduleForTeacher(
          ownerId,
          schoolName || (schedSnap.exists() ? String((schedSnap.data() as Record<string, unknown>).schoolName || 'School') : 'School'),
          { ...config, workingDays: cleanWorkingDays, holidays: cleanHolidays }
        );
        if (schedSnap.exists()) {
          tx.update(scheduleRef, {
            schoolName: proj.schoolName,
            timezone: proj.timezone,
            workingDays: proj.workingDays,
            holidays: proj.holidays,
            entryStartTime: proj.entryStartTime,
            lateCutoffTime: proj.lateCutoffTime,
            autoAbsentEnabled: proj.autoAbsentEnabled,
            autoAbsentCutoffTime: proj.autoAbsentCutoffTime,
            allowManualAttendance: proj.allowManualAttendance === true,
            updatedAtIso: nowIso,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(scheduleRef, {
            ...proj,
            updatedAtIso: nowIso,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      const auditId = makeAuditDocId('cfg');
      const auditRef = doc(db, 'users', ownerId, 'attendanceAuditLogs', auditId);
      tx.set(auditRef, {
        id: auditId,
        ownerId,
        dateKey: nowIso.slice(0, 10),
        studentId: 'CONFIG',
        recordId: ATTENDANCE_CONFIG_ID,
        sessionId: '',
        action: reason.toLowerCase().includes('holiday') ? 'holiday_update' : 'config_update',
        previousStatus: 'config',
        newStatus: config.notificationPref,
        reason: reason.slice(0, 240),
        actorUid: actor.uid,
        actorEmail: actor.email.slice(0, 254),
        actorRole: actor.role,
        source: 'manual',
        occurredAtIso: nowIso,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function upsertAttendanceOperatorCloud(
  ownerId: string,
  operator: AttendanceOperator,
  actor: AttendanceOperatorContext
): Promise<void> {
  const safeUid = sanitizeAttDocId(operator.uid, 'op');
  const ref = doc(db, 'users', ownerId, 'attendanceOperators', safeUid);
  const nowIso = new Date().toISOString();
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists()) {
        tx.update(ref, {
          role: operator.role,
          active: Boolean(operator.active),
          displayName: String(operator.displayName || operator.email || 'Operator').slice(0, 120),
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(ref, {
          uid: safeUid,
          ownerId,
          email: String(operator.email || '').trim().slice(0, 254),
          displayName: String(operator.displayName || operator.email || 'Operator').trim().slice(0, 120),
          role: operator.role,
          active: Boolean(operator.active),
          addedAtIso: operator.addedAtIso || nowIso,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const auditId = makeAuditDocId('op');
      const auditRef = doc(db, 'users', ownerId, 'attendanceAuditLogs', auditId);
      tx.set(auditRef, {
        id: auditId,
        ownerId,
        dateKey: nowIso.slice(0, 10),
        studentId: 'OPERATOR',
        recordId: safeUid,
        sessionId: '',
        action: 'operator_update',
        previousStatus: snap.exists() ? String((snap.data() as Record<string, unknown>).role || '') : 'none',
        newStatus: operator.role,
        reason: `${snap.exists() ? 'Updated' : 'Added'} operator ${operator.email} (${operator.role})`.slice(0, 240),
        actorUid: actor.uid,
        actorEmail: actor.email.slice(0, 254),
        actorRole: actor.role,
        source: 'manual',
        occurredAtIso: nowIso,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${ownerId}/attendanceOperators/${safeUid}`);
  }
}

export async function deleteAttendanceOperatorCloud(
  ownerId: string,
  operatorUid: string
): Promise<void> {
  const safeUid = sanitizeAttDocId(operatorUid, 'op');
  const ref = doc(db, 'users', ownerId, 'attendanceOperators', safeUid);
  try {
    await deleteDoc(ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${ownerId}/attendanceOperators/${safeUid}`);
  }
}

export async function ensureOwnerOperatorRecord(
  ownerId: string,
  email: string,
  displayName: string
): Promise<void> {
  const ref = doc(db, 'users', ownerId, 'attendanceOperators', ownerId);
  try {
    await setDoc(
      ref,
      {
        uid: ownerId,
        ownerId,
        email: email.slice(0, 254),
        displayName: (displayName || email || 'School Admin').slice(0, 120),
        role: 'admin',
        active: true,
        addedAtIso: new Date().toISOString(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: false }
    );
  } catch {
    try {
      await updateDoc(ref, {
        role: 'admin',
        active: true,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Ignore if offline or rule prevents redundant update
    }
  }
}

// ---------------------------------------------------------------------------
// Admin Teacher Management, Exclusive Class Assignment & Single-Use Invites
// ---------------------------------------------------------------------------

/**
 * Generates a single-use CSPRNG teacher invite for a verified email address.
 * Optionally creates pending classAssignments (exclusive 1 teacher per class+section)
 * and throws a structured conflict error if an active/pending assignment exists and replaceExisting is false.
 * NOTE: Does NOT send emails automatically. Admin copies the invite code or URL.
 */
export async function createTeacherInviteCloud(params: {
  ownerId: string;
  schoolName: string;
  email: string;
  displayName: string;
  intendedClassKeys: string[];
  actor: AttendanceOperatorContext;
  replaceExisting?: boolean;
}): Promise<{ invite: TeacherInvite; assignedSlugs: string[] }> {
  const emailLower = params.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLower)) {
    throw new Error('Please enter a valid teacher email address.');
  }
  const cleanName = params.displayName.trim().slice(0, 120) || emailLower.split('@')[0];
  const uniqueClasses = Array.from(
    new Set(params.intendedClassKeys.map((k) => parseClassSection(k).classKey).filter(Boolean))
  ).slice(0, 25);
  const intendedClassSlugs = uniqueClasses.map((ck) => normalizeClassSlug(ck));
  const inviteCode = generateOpaqueAttendanceToken();
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresDate = new Date(now.getTime() + INVITE_TTL_DAYS * 86400_000);
  const expiresAtIso = expiresDate.toISOString();

  const invite: TeacherInvite = {
    inviteCode,
    ownerId: params.ownerId,
    schoolName: String(params.schoolName || 'School').trim().slice(0, 180) || 'School',
    emailLower,
    displayName: cleanName,
    role: 'teacher',
    intendedClassSlugs,
    status: 'pending',
    acceptedByUid: '',
    acceptedAtIso: '',
    expiresAtIso,
    createdByUid: params.actor.uid,
    createdAtIso: nowIso,
  };

  try {
    await runTransaction(db, async (tx) => {
      // Phase 1: ALL reads before writes
      const existingAssignSnaps = await Promise.all(
        uniqueClasses.map((classKey) => {
          const slug = normalizeClassSlug(classKey);
          return tx.get(doc(db, 'users', params.ownerId, 'classAssignments', slug));
        })
      );

      for (let i = 0; i < existingAssignSnaps.length; i++) {
        const snap = existingAssignSnaps[i];
        if (!snap.exists()) continue;
        const cur = snap.data() as Record<string, unknown>;
        const curStatus = String(cur.status || '');
        const curEmail = String(cur.teacherEmailLower || '');
        if ((curStatus === 'active' || curStatus === 'pending') && curEmail !== emailLower && !params.replaceExisting) {
          throw new Error(
            `CONFLICT: ${uniqueClasses[i]} is already assigned to ${String(cur.teacherName || curEmail)} (${curStatus}). Enable reassignment confirmation to replace them.`
          );
        }
      }

      // Phase 2: Writes
      const inviteRef = doc(db, 'teacherInvites', inviteCode);
      tx.set(inviteRef, {
        ...invite,
        expiresAt: Timestamp.fromDate(expiresDate),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      for (let i = 0; i < uniqueClasses.length; i++) {
        const classKey = uniqueClasses[i];
        const { className, section } = parseClassSection(classKey);
        const slug = normalizeClassSlug(classKey);
        const assignRef = doc(db, 'users', params.ownerId, 'classAssignments', slug);
        const snap = existingAssignSnaps[i];
        const assignmentData = {
          classSlug: slug,
          classKey,
          className,
          section,
          ownerId: params.ownerId,
          teacherUid: '',
          teacherEmailLower: emailLower,
          teacherName: cleanName,
          inviteCode,
          status: 'pending' as const,
          assignedAtIso: nowIso,
          assignedByUid: params.actor.uid,
        };
        if (snap.exists()) {
          const { classSlug: _s, ownerId: _o, ...mutable } = assignmentData;
          tx.update(assignRef, { ...mutable, updatedAt: serverTimestamp() });
        } else {
          tx.set(assignRef, {
            ...assignmentData,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      const auditId = makeAuditDocId('tinv');
      tx.set(doc(db, 'users', params.ownerId, 'attendanceAuditLogs', auditId), {
        id: auditId,
        ownerId: params.ownerId,
        dateKey: nowIso.slice(0, 10),
        studentId: 'TEACHER_INVITE',
        recordId: inviteCode.slice(0, 24),
        sessionId: '',
        action: 'teacher_invited',
        previousStatus: 'none',
        newStatus: 'pending',
        reason: `Invited ${cleanName} (${emailLower})${uniqueClasses.length > 0 ? ` for ${uniqueClasses.join(', ')}` : ''}`.slice(0, 240),
        actorUid: params.actor.uid,
        actorEmail: params.actor.email.slice(0, 254),
        actorRole: params.actor.role,
        source: 'manual',
        occurredAtIso: nowIso,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    return { invite, assignedSlugs: intendedClassSlugs };
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('CONFLICT:')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, 'teacherInvites');
  }
}

/**
 * Assigns or reassigns ONE exclusive class teacher for a class+section.
 * Blocks conflicting active/pending assignments unless replaceExisting === true.
 */
export async function assignClassTeacherCloud(params: {
  ownerId: string;
  classKey: string;
  teacherUid: string;
  teacherEmail: string;
  teacherName: string;
  inviteCode?: string;
  status: 'active' | 'pending';
  actor: AttendanceOperatorContext;
  replaceExisting?: boolean;
}): Promise<ClassTeacherAssignment> {
  const { classKey, className, section } = parseClassSection(params.classKey);
  const classSlug = normalizeClassSlug(classKey);
  const emailLower = params.teacherEmail.trim().toLowerCase();
  const cleanName = params.teacherName.trim().slice(0, 120) || emailLower.split('@')[0];
  const nowIso = new Date().toISOString();
  const ref = doc(db, 'users', params.ownerId, 'classAssignments', classSlug);

  const assignment: ClassTeacherAssignment = {
    classSlug,
    classKey,
    className,
    section,
    ownerId: params.ownerId,
    teacherUid: params.status === 'active' ? params.teacherUid : '',
    teacherEmailLower: emailLower,
    teacherName: cleanName,
    inviteCode: params.inviteCode || '',
    status: params.status,
    assignedAtIso: nowIso,
    assignedByUid: params.actor.uid,
  };

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      let isReassign = false;
      let prevTeacher = 'none';
      if (snap.exists()) {
        const cur = snap.data() as Record<string, unknown>;
        const curStatus = String(cur.status || '');
        const curEmail = String(cur.teacherEmailLower || '');
        prevTeacher = String(cur.teacherName || curEmail || 'previous');
        if (
          (curStatus === 'active' || curStatus === 'pending') &&
          curEmail !== emailLower &&
          !params.replaceExisting
        ) {
          throw new Error(
            `CONFLICT: ${classKey} is already assigned to ${prevTeacher} (${curStatus}). Confirm reassignment to replace them.`
          );
        }
        if (curStatus === 'active' || curStatus === 'pending') {
          isReassign = curEmail !== emailLower;
        }
        const { classSlug: _s, ownerId: _o, ...mutable } = assignment;
        tx.update(ref, { ...mutable, updatedAt: serverTimestamp() });
      } else {
        tx.set(ref, {
          ...assignment,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const auditId = makeAuditDocId(isReassign ? 'trasgn' : 'tasgn');
      tx.set(doc(db, 'users', params.ownerId, 'attendanceAuditLogs', auditId), {
        id: auditId,
        ownerId: params.ownerId,
        dateKey: nowIso.slice(0, 10),
        studentId: 'CLASS_ASSIGNMENT',
        recordId: classSlug,
        sessionId: '',
        action: isReassign ? 'teacher_reassigned' : 'teacher_assigned',
        previousStatus: prevTeacher.slice(0, 32),
        newStatus: params.status,
        reason: `${isReassign ? `Reassigned ${classKey} from ${prevTeacher} to` : `Assigned ${classKey} to`} ${cleanName} (${emailLower})`.slice(0, 240),
        actorUid: params.actor.uid,
        actorEmail: params.actor.email.slice(0, 254),
        actorRole: params.actor.role,
        source: 'manual',
        occurredAtIso: nowIso,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    return assignment;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('CONFLICT:')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `users/${params.ownerId}/classAssignments/${classSlug}`);
  }
}

export async function revokeClassAssignmentCloud(
  ownerId: string,
  classSlug: string,
  actor: AttendanceOperatorContext,
  reason = 'Class assignment revoked by school admin'
): Promise<void> {
  const safeSlug = normalizeClassSlug(classSlug);
  const ref = doc(db, 'users', ownerId, 'classAssignments', safeSlug);
  const nowIso = new Date().toISOString();
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) return;
      const cur = snap.data() as Record<string, unknown>;
      tx.update(ref, {
        status: 'revoked',
        teacherUid: '',
        updatedAt: serverTimestamp(),
      });
      const auditId = makeAuditDocId('trev');
      tx.set(doc(db, 'users', ownerId, 'attendanceAuditLogs', auditId), {
        id: auditId,
        ownerId,
        dateKey: nowIso.slice(0, 10),
        studentId: 'CLASS_ASSIGNMENT',
        recordId: safeSlug,
        sessionId: '',
        action: 'teacher_revoked',
        previousStatus: String(cur.status || 'active').slice(0, 32),
        newStatus: 'revoked',
        reason: `${reason} — ${String(cur.classKey || safeSlug)} (${String(cur.teacherEmailLower || '')})`.slice(0, 240),
        actorUid: actor.uid,
        actorEmail: actor.email.slice(0, 254),
        actorRole: actor.role,
        source: 'manual',
        occurredAtIso: nowIso,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${ownerId}/classAssignments/${safeSlug}`);
  }
}

export async function revokeTeacherMembershipCloud(
  ownerId: string,
  teacherUid: string,
  assignments: ReadonlyArray<ClassTeacherAssignment>,
  actor: AttendanceOperatorContext,
  reason = 'Teacher access revoked by school admin'
): Promise<void> {
  const nowIso = new Date().toISOString();
  const memberRef = doc(db, 'users', ownerId, 'teacherMemberships', teacherUid);
  const dirRef = doc(db, 'teacherDirectory', teacherUid);
  const activeForTeacher = assignments.filter(
    (a) => a.teacherUid === teacherUid && a.status === 'active'
  );

  try {
    await runTransaction(db, async (tx) => {
      const [mSnap, dSnap] = await Promise.all([tx.get(memberRef), tx.get(dirRef)]);
      if (!mSnap.exists()) return;
      const cur = mSnap.data() as Record<string, unknown>;
      tx.update(memberRef, {
        status: 'revoked',
        updatedAt: serverTimestamp(),
      });
      if (dSnap.exists()) {
        tx.update(dirRef, {
          status: 'revoked',
          updatedAt: serverTimestamp(),
        });
      }
      for (const a of activeForTeacher) {
        tx.update(doc(db, 'users', ownerId, 'classAssignments', a.classSlug), {
          status: 'revoked',
          teacherUid: '',
          updatedAt: serverTimestamp(),
        });
      }
      const auditId = makeAuditDocId('mrev');
      tx.set(doc(db, 'users', ownerId, 'attendanceAuditLogs', auditId), {
        id: auditId,
        ownerId,
        dateKey: nowIso.slice(0, 10),
        studentId: 'TEACHER_MEMBERSHIP',
        recordId: teacherUid,
        sessionId: '',
        action: 'teacher_revoked',
        previousStatus: String(cur.status || 'active').slice(0, 32),
        newStatus: 'revoked',
        reason: `${reason} — ${String(cur.emailLower || teacherUid)} (${activeForTeacher.length} class assignments cleared)`.slice(0, 240),
        actorUid: actor.uid,
        actorEmail: actor.email.slice(0, 254),
        actorRole: actor.role,
        source: 'manual',
        occurredAtIso: nowIso,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${ownerId}/teacherMemberships/${teacherUid}`);
  }
}

export async function revokeTeacherInviteCloud(
  ownerId: string,
  inviteCode: string,
  intendedClassSlugs: ReadonlyArray<string>,
  actor: AttendanceOperatorContext
): Promise<void> {
  const nowIso = new Date().toISOString();
  const inviteRef = doc(db, 'teacherInvites', inviteCode);
  try {
    await runTransaction(db, async (tx) => {
      const [invSnap, ...assignSnaps] = await Promise.all([
        tx.get(inviteRef),
        ...intendedClassSlugs.map((slug) =>
          tx.get(doc(db, 'users', ownerId, 'classAssignments', slug))
        ),
      ]);
      if (!invSnap.exists()) return;
      const cur = invSnap.data() as Record<string, unknown>;
      tx.update(inviteRef, {
        status: 'revoked',
        updatedAt: serverTimestamp(),
      });
      for (let i = 0; i < assignSnaps.length; i++) {
        const aSnap = assignSnaps[i];
        if (!aSnap.exists()) continue;
        const aData = aSnap.data() as Record<string, unknown>;
        if (aData.status === 'pending' && aData.inviteCode === inviteCode) {
          tx.update(doc(db, 'users', ownerId, 'classAssignments', intendedClassSlugs[i]), {
            status: 'revoked',
            updatedAt: serverTimestamp(),
          });
        }
      }
      const auditId = makeAuditDocId('irev');
      tx.set(doc(db, 'users', ownerId, 'attendanceAuditLogs', auditId), {
        id: auditId,
        ownerId,
        dateKey: nowIso.slice(0, 10),
        studentId: 'TEACHER_INVITE',
        recordId: inviteCode.slice(0, 24),
        sessionId: '',
        action: 'teacher_revoked',
        previousStatus: String(cur.status || 'pending').slice(0, 32),
        newStatus: 'revoked',
        reason: `Revoked pending teacher invite for ${String(cur.emailLower || '')}`.slice(0, 240),
        actorUid: actor.uid,
        actorEmail: actor.email.slice(0, 254),
        actorRole: actor.role,
        source: 'manual',
        occurredAtIso: nowIso,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `teacherInvites/${inviteCode.slice(0, 8)}...`);
  }
}

/**
 * Admin explicitly approves a verified pending teacher request AND assigns >= 1 class/section.
 * Enforces exclusive 1 class teacher per class+section (unless replaceExisting === true).
 */
export async function approveTeacherAndAssignClassesCloud(params: {
  ownerId: string;
  teacherUid: string;
  classKeys: string[];
  actor: AttendanceOperatorContext;
  replaceExisting?: boolean;
  note?: string;
}): Promise<{ assignedClasses: string[] }> {
  const uniqueClasses = Array.from(
    new Set(params.classKeys.map((k) => parseClassSection(k).classKey).filter(Boolean))
  ).slice(0, 25);
  if (uniqueClasses.length === 0) {
    throw new Error('Select at least one class/section before approving this teacher.');
  }

  const nowIso = new Date().toISOString();
  const memberRef = doc(db, 'users', params.ownerId, 'teacherMemberships', params.teacherUid);
  const dirRef = doc(db, 'teacherDirectory', params.teacherUid);
  const cleanNote = String(params.note || '').trim().slice(0, 240);

  try {
    await runTransaction(db, async (tx) => {
      // Phase 1: ALL reads before writes
      const [mSnap, dSnap, ...assignSnaps] = await Promise.all([
        tx.get(memberRef),
        tx.get(dirRef),
        ...uniqueClasses.map((ck) =>
          tx.get(doc(db, 'users', params.ownerId, 'classAssignments', normalizeClassSlug(ck)))
        ),
      ]);

      if (!mSnap.exists()) {
        throw new Error('Teacher request not found.');
      }
      const member = mSnap.data() as Record<string, unknown>;
      const teacherEmailLower = String(member.emailLower || '').trim().toLowerCase();
      const teacherName = String(member.displayName || teacherEmailLower || 'Teacher').slice(0, 120);
      const inviteCode = String(member.inviteCode || '');

      const conflicts: string[] = [];
      for (let i = 0; i < assignSnaps.length; i++) {
        const snap = assignSnaps[i];
        if (!snap.exists()) continue;
        const cur = snap.data() as Record<string, unknown>;
        const curStatus = String(cur.status || '');
        const curEmail = String(cur.teacherEmailLower || '').toLowerCase();
        const curUid = String(cur.teacherUid || '');
        if (
          (curStatus === 'active' || curStatus === 'pending') &&
          curUid !== params.teacherUid &&
          curEmail !== teacherEmailLower &&
          !params.replaceExisting
        ) {
          conflicts.push(
            `${uniqueClasses[i]} (${String(cur.teacherName || curEmail)}, ${curStatus})`
          );
        }
      }
      if (conflicts.length > 0) {
        throw new Error(
          `CONFLICT: Already assigned — ${conflicts.join(', ')}. Confirm reassignment to replace existing teacher(s).`
        );
      }

      // Phase 2: Writes
      tx.update(memberRef, {
        status: 'active',
        reviewedAtIso: nowIso,
        reviewedByUid: params.actor.uid,
        reviewNote: cleanNote || `Approved and assigned ${uniqueClasses.join(', ')}`.slice(0, 240),
        updatedAt: serverTimestamp(),
      });

      if (dSnap.exists()) {
        tx.update(dirRef, {
          status: 'active',
          updatedAt: serverTimestamp(),
        });
      }

      for (let i = 0; i < uniqueClasses.length; i++) {
        const classKey = uniqueClasses[i];
        const { className, section } = parseClassSection(classKey);
        const classSlug = normalizeClassSlug(classKey);
        const assignRef = doc(db, 'users', params.ownerId, 'classAssignments', classSlug);
        const snap = assignSnaps[i];
        let isReassign = false;
        let prevTeacher = 'none';
        if (snap.exists()) {
          const cur = snap.data() as Record<string, unknown>;
          const curStatus = String(cur.status || '');
          const curEmail = String(cur.teacherEmailLower || '').toLowerCase();
          prevTeacher = String(cur.teacherName || curEmail || 'previous');
          isReassign = (curStatus === 'active' || curStatus === 'pending') && curEmail !== teacherEmailLower;
          tx.update(assignRef, {
            classKey,
            className,
            section,
            teacherUid: params.teacherUid,
            teacherEmailLower,
            teacherName,
            inviteCode,
            status: 'active',
            assignedAtIso: nowIso,
            assignedByUid: params.actor.uid,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(assignRef, {
            classSlug,
            classKey,
            className,
            section,
            ownerId: params.ownerId,
            teacherUid: params.teacherUid,
            teacherEmailLower,
            teacherName,
            inviteCode,
            status: 'active',
            assignedAtIso: nowIso,
            assignedByUid: params.actor.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        const assignAuditId = makeAuditDocId(isReassign ? 'trasgn' : 'tasgn');
        tx.set(doc(db, 'users', params.ownerId, 'attendanceAuditLogs', assignAuditId), {
          id: assignAuditId,
          ownerId: params.ownerId,
          dateKey: nowIso.slice(0, 10),
          studentId: 'CLASS_ASSIGNMENT',
          recordId: classSlug,
          sessionId: '',
          action: isReassign ? 'teacher_reassigned' : 'teacher_assigned',
          previousStatus: prevTeacher.slice(0, 32),
          newStatus: 'active',
          reason: `${isReassign ? `Reassigned ${classKey} from ${prevTeacher} to` : `Assigned ${classKey} to`} ${teacherName} (${teacherEmailLower})`.slice(0, 240),
          actorUid: params.actor.uid,
          actorEmail: params.actor.email.slice(0, 254),
          actorRole: params.actor.role,
          source: 'manual',
          occurredAtIso: nowIso,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const approveAuditId = makeAuditDocId('tappr');
      tx.set(doc(db, 'users', params.ownerId, 'attendanceAuditLogs', approveAuditId), {
        id: approveAuditId,
        ownerId: params.ownerId,
        dateKey: nowIso.slice(0, 10),
        studentId: 'TEACHER_MEMBERSHIP',
        recordId: params.teacherUid,
        sessionId: '',
        action: 'teacher_approved',
        previousStatus: String(member.status || 'pending').slice(0, 32),
        newStatus: 'active',
        reason: `Approved ${teacherName} (${teacherEmailLower}) with ${uniqueClasses.join(', ')}${cleanNote ? ` — ${cleanNote}` : ''}`.slice(0, 240),
        actorUid: params.actor.uid,
        actorEmail: params.actor.email.slice(0, 254),
        actorRole: params.actor.role,
        source: 'manual',
        occurredAtIso: nowIso,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    return { assignedClasses: uniqueClasses };
  } catch (err) {
    if (err instanceof Error && (err.message.startsWith('CONFLICT:') || err.message.startsWith('Select at least'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `users/${params.ownerId}/teacherMemberships/${params.teacherUid}`);
  }
}

/**
 * Admin explicitly rejects a pending verified teacher request.
 * Revokes any matching pending classAssignments tied to that invite.
 */
export async function rejectTeacherRequestCloud(
  ownerId: string,
  teacherUid: string,
  assignments: ReadonlyArray<ClassTeacherAssignment>,
  actor: AttendanceOperatorContext,
  reason = 'Request rejected by school administrator'
): Promise<void> {
  const nowIso = new Date().toISOString();
  const memberRef = doc(db, 'users', ownerId, 'teacherMemberships', teacherUid);
  const dirRef = doc(db, 'teacherDirectory', teacherUid);
  const cleanReason = String(reason || 'Request rejected by school administrator').trim().slice(0, 240);

  try {
    await runTransaction(db, async (tx) => {
      const [mSnap, dSnap] = await Promise.all([tx.get(memberRef), tx.get(dirRef)]);
      if (!mSnap.exists()) return;
      const cur = mSnap.data() as Record<string, unknown>;
      const inviteCode = String(cur.inviteCode || '');
      const emailLower = String(cur.emailLower || '').toLowerCase();

      tx.update(memberRef, {
        status: 'rejected',
        reviewedAtIso: nowIso,
        reviewedByUid: actor.uid,
        reviewNote: cleanReason,
        updatedAt: serverTimestamp(),
      });

      if (dSnap.exists()) {
        tx.update(dirRef, {
          status: 'rejected',
          updatedAt: serverTimestamp(),
        });
      }

      const pendingMatching = assignments.filter(
        (a) =>
          a.status === 'pending' &&
          (a.teacherUid === teacherUid ||
            (inviteCode && a.inviteCode === inviteCode) ||
            (emailLower && a.teacherEmailLower.toLowerCase() === emailLower))
      );
      for (const a of pendingMatching) {
        tx.update(doc(db, 'users', ownerId, 'classAssignments', a.classSlug), {
          status: 'revoked',
          teacherUid: '',
          updatedAt: serverTimestamp(),
        });
      }

      const auditId = makeAuditDocId('trej');
      tx.set(doc(db, 'users', ownerId, 'attendanceAuditLogs', auditId), {
        id: auditId,
        ownerId,
        dateKey: nowIso.slice(0, 10),
        studentId: 'TEACHER_MEMBERSHIP',
        recordId: teacherUid,
        sessionId: '',
        action: 'teacher_rejected',
        previousStatus: String(cur.status || 'pending').slice(0, 32),
        newStatus: 'rejected',
        reason: `${cleanReason} — ${emailLower || teacherUid}`.slice(0, 240),
        actorUid: actor.uid,
        actorEmail: actor.email.slice(0, 254),
        actorRole: actor.role,
        source: 'manual',
        occurredAtIso: nowIso,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${ownerId}/teacherMemberships/${teacherUid}`);
  }
}

/**
 * Single-use verified-email invite redemption executed atomically inside runTransaction.
 * ALWAYS creates the membership and directory entry in `status: 'pending'` (ZERO automatic access).
 * Does NOT read or touch `classAssignments` — school admin must explicitly approve AND assign classes.
 * Firestore security rules independently enforce email_verified, emailLower match,
 * server request.time < invite.expiresAt, requestedClassSlugs == intendedClassSlugs,
 * and cross-document getAfter consistency.
 */
export async function acceptTeacherInviteCloud(
  firebaseUser: User,
  rawInviteCode: string
): Promise<{ ownerId: string; schoolName: string; status: 'pending'; requestedClassSlugs: string[] }> {
  const inviteCode = rawInviteCode.trim();
  if (!isValidAttendanceToken(inviteCode)) {
    throw new Error('Invalid invite code format. Please paste the full invite code provided by your school administrator.');
  }
  if (!firebaseUser.emailVerified || !firebaseUser.email) {
    throw new Error('Please verify your email address before submitting a teacher access request.');
  }
  const emailLower = firebaseUser.email.trim().toLowerCase();
  const uid = firebaseUser.uid;
  const nowIso = new Date().toISOString();

  return runTransaction(db, async (tx) => {
    const inviteRef = doc(db, 'teacherInvites', inviteCode);
    const inviteSnap = await tx.get(inviteRef);
    if (!inviteSnap.exists()) {
      throw new Error('Invitation not found, expired, or does not match your signed-in email address.');
    }
    const rawInvite = inviteSnap.data() as Record<string, unknown>;
    const invite = stripTimestamps<TeacherInvite>(rawInvite);
    if (invite.status !== 'pending') {
      throw new Error(
        invite.status === 'accepted'
          ? 'This invitation has already been used.'
          : 'This invitation has been revoked by the school administrator.'
      );
    }
    if (invite.emailLower !== emailLower) {
      throw new Error(
        `This invitation is reserved for ${invite.emailLower}. Please sign in with that verified email.`
      );
    }
    const serverTs = rawInvite.expiresAt;
    const expiryMs =
      serverTs instanceof Timestamp
        ? serverTs.toMillis()
        : invite.expiresAtIso
          ? Date.parse(invite.expiresAtIso)
          : NaN;
    if (!Number.isFinite(expiryMs) || Date.now() > expiryMs) {
      throw new Error('This invitation has expired. Ask your school administrator for a fresh invite.');
    }

    const requestedClassSlugs = Array.isArray(invite.intendedClassSlugs)
      ? invite.intendedClassSlugs.slice(0, 25)
      : [];
    const memberRef = doc(db, 'users', invite.ownerId, 'teacherMemberships', uid);
    const dirRef = doc(db, 'teacherDirectory', uid);
    const displayName =
      (firebaseUser.displayName || invite.displayName || emailLower.split('@')[0]).slice(0, 120);

    // 1. Mark invite accepted (single-use bound to this UID)
    tx.update(inviteRef, {
      status: 'accepted',
      acceptedByUid: uid,
      acceptedAtIso: nowIso,
      updatedAt: serverTimestamp(),
    });

    // 2. Create PENDING teacher membership (ZERO auto-access; admin must approve & assign classes)
    tx.set(memberRef, {
      uid,
      ownerId: invite.ownerId,
      inviteCode,
      email: firebaseUser.email!.slice(0, 254),
      emailLower,
      displayName,
      role: 'teacher',
      status: 'pending',
      requestedClassSlugs,
      joinedAtIso: nowIso,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 3. Create PENDING self-directory pointer so teacher remains on Pending Approval on refresh
    tx.set(dirRef, {
      uid,
      ownerId: invite.ownerId,
      schoolName: invite.schoolName,
      inviteCode,
      emailLower,
      status: 'pending',
      joinedAtIso: nowIso,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      ownerId: invite.ownerId,
      schoolName: invite.schoolName,
      status: 'pending',
      requestedClassSlugs,
    };
  });
}

/**
 * School-code-based verified-email teacher join request executed atomically inside runTransaction.
 * Resolves the canonical tenant `schoolId` strictly from `/schoolCodes/{codeLower}` — NEVER accepts
 * a client-supplied `schoolId`.
 *
 * SECURITY BOUNDARY:
 * - Does NOT read `/schoolSummaries/{schoolId}` from the teacher client (no school metadata leak).
 * - Firestore security rules authoritatively verify `exists(/schoolSummaries/{schoolId}) && status == 'active'`
 *   plus canonical `ownerId`/`schoolId` match before allowing the pending membership & directory writes.
 * - Always creates membership in `status: 'pending'` with zero access until same-school admin approves
 *   AND assigns at least one class/section.
 */
export async function requestTeacherJoinBySchoolCodeCloud(
  firebaseUser: User,
  input: {
    schoolCode: string;
    displayName: string;
    subject: string;
  }
): Promise<{
  ownerId: string;
  schoolCodeLower: string;
  schoolName: string;
  subject: string;
  status: 'pending';
}> {
  if (!firebaseUser.emailVerified || !firebaseUser.email) {
    throw new Error('Please verify your email address before submitting a teacher join request.');
  }

  const schoolCodeLower = normalizeSchoolCode(input.schoolCode);
  if (schoolCodeLower.length < 3 || schoolCodeLower.length > 40) {
    throw new Error('Please enter a valid school code (3 to 40 letters, numbers, or hyphens).');
  }

  const displayName = input.displayName.trim().slice(0, 120);
  if (displayName.length < 2) {
    throw new Error('Please enter your full name.');
  }

  const subject = input.subject.trim().slice(0, 80);
  if (subject.length < 2) {
    throw new Error('Please enter the subject you teach.');
  }

  const emailLower = firebaseUser.email.trim().toLowerCase();
  const uid = firebaseUser.uid;
  const nowIso = new Date().toISOString();
  const schoolCodeDisplay = schoolCodeLower.toUpperCase();

  try {
    return await runTransaction(db, async (tx) => {
      // Phase 1: Reads
      const codeRef = doc(db, 'schoolCodes', schoolCodeLower);
      const dirRef = doc(db, 'teacherDirectory', uid);
      const [codeSnap, existingDirSnap] = await Promise.all([
        tx.get(codeRef),
        tx.get(dirRef),
      ]);

      if (!codeSnap.exists()) {
        throw new Error('Invalid or inactive school code. Please confirm the code with your school administrator.');
      }

      const codeData = codeSnap.data() as Record<string, unknown>;
      const canonicalSchoolId = String(codeData.schoolId || codeData.ownerId || '').trim();
      const canonicalOwnerId = String(codeData.ownerId || '').trim();
      if (!canonicalSchoolId || canonicalSchoolId !== canonicalOwnerId) {
        throw new Error('Invalid or inactive school code. Please confirm the code with your school administrator.');
      }
      if (canonicalSchoolId === uid) {
        throw new Error('School administrator accounts cannot join their own school as a teacher.');
      }

      if (existingDirSnap.exists()) {
        const existingDir = existingDirSnap.data() as Record<string, unknown>;
        const existingOwner = String(existingDir.ownerId || '');
        if (existingOwner && existingOwner !== canonicalSchoolId) {
          throw new Error('This teacher account is already linked to another school workspace.');
        }
        throw new Error('A join request already exists for this account. Please refresh status or contact your school administrator.');
      }

      const memberRef = doc(db, 'users', canonicalSchoolId, 'teacherMemberships', uid);

      // Phase 2: Atomic pending-only writes (ZERO access granted here)
      tx.set(memberRef, {
        uid,
        ownerId: canonicalSchoolId,
        inviteCode: '',
        schoolCodeLower,
        subject,
        joinMethod: 'school_code',
        email: firebaseUser.email!.slice(0, 254),
        emailLower,
        displayName,
        role: 'teacher',
        status: 'pending',
        requestedClassSlugs: [],
        joinedAtIso: nowIso,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(dirRef, {
        uid,
        ownerId: canonicalSchoolId,
        schoolName: schoolCodeDisplay,
        inviteCode: '',
        schoolCodeLower,
        subject,
        joinMethod: 'school_code',
        emailLower,
        status: 'pending',
        joinedAtIso: nowIso,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      return {
        ownerId: canonicalSchoolId,
        schoolCodeLower,
        schoolName: schoolCodeDisplay,
        subject,
        status: 'pending' as const,
      };
    });
  } catch (err: any) {
    const code = err?.code || '';
    const msg = typeof err?.message === 'string' ? err.message : '';
    if (code === 'permission-denied' || /Missing or insufficient permissions/i.test(msg)) {
      throw new Error(
        'This school code is invalid, pending approval, or inactive. Please confirm with your school administrator that the school is active.'
      );
    }
    throw err;
  }
}

/**
 * Checks whether the signed-in verified-email user is registered as a teacher in a school.
 */
export async function lookupTeacherDirectoryCloud(
  teacherUid: string
): Promise<TeacherLookupResult> {
  try {
    const dirSnap = await getDoc(doc(db, 'teacherDirectory', teacherUid));
    if (!dirSnap.exists()) {
      return { directory: null, membership: null, status: 'none' };
    }
    const directory = stripTimestamps<TeacherDirectoryEntry>(
      dirSnap.data() as Record<string, unknown>
    );
    if (!directory.ownerId || directory.ownerId === teacherUid) {
      return { directory, membership: null, status: 'none' };
    }
    const memberSnap = await getDoc(
      doc(db, 'users', directory.ownerId, 'teacherMemberships', teacherUid)
    );
    if (!memberSnap.exists()) {
      return { directory, membership: null, status: 'revoked' };
    }
    const membership = stripTimestamps<TeacherMembership>(
      memberSnap.data() as Record<string, unknown>
    );
    const status: TeacherLookupResult['status'] =
      membership.status === 'active'
        ? 'active'
        : membership.status === 'pending'
          ? 'pending'
          : membership.status === 'rejected'
            ? 'rejected'
            : 'revoked';
    return { directory, membership, status };
  } catch (err: any) {
    const code = typeof err?.code === 'string' ? err.code : 'unknown';
    const path = `teacherDirectory/${teacherUid}`;
    console.warn('Teacher directory lookup error:', JSON.stringify({ code, path }));
    return {
      directory: null,
      membership: null,
      status: 'none',
      lookupError: {
        code,
        path,
        message:
          code === 'permission-denied'
            ? 'Database permission denied while checking teacher membership. Ensure the latest Firestore security rules are deployed.'
            : 'Could not check teacher membership status right now.',
      },
    };
  }
}

/**
 * Publishes minimal non-PII teacher projections for the owner's school:
 * - /users/{ownerId}/teacherSchedule/default
 * - /users/{ownerId}/teacherRoster/{studentId} (class-teacher contact fields; ZERO address, DOB, tokens)
 * - /teacherQrTokens/{existingOpaqueToken} (mirrors existing tokens — ZERO rotation or writes to /attendanceTokens)
 * Chunks safely at <= 350 ops per writeBatch.
 */
type TeacherProjectionSync = {
  ownerId: string;
  schoolName: string;
  students: ReadonlyArray<Student>;
  config?: AttendanceConfig;
  actor: AttendanceOperatorContext;
};
type ProjectionSyncResult = { rosterCount: number; qrMirrorCount: number; removedRosterCount: number };
const projectionSyncQueues = new Map<string, Promise<ProjectionSyncResult>>();

export async function syncTeacherProjectionsCloud(params: TeacherProjectionSync): Promise<ProjectionSyncResult> {
  const previous = projectionSyncQueues.get(params.ownerId);
  const run = (previous ? previous.catch(() => undefined) : Promise.resolve()).then(() => syncTeacherProjectionsNow(params));
  projectionSyncQueues.set(params.ownerId, run);
  try { return await run; }
  finally { if (projectionSyncQueues.get(params.ownerId) === run) projectionSyncQueues.delete(params.ownerId); }
}

async function syncTeacherProjectionsNow(params: TeacherProjectionSync): Promise<ProjectionSyncResult> {
  // Read the full authoritative roster from server, not a potentially partial cached UI snapshot.
  // Never remove any projection if this fetch fails.
  const source = await getDocsFromServer(query(
    collection(db, 'users', params.ownerId, 'students'),
    where('ownerId', '==', params.ownerId)
  ));
  const students = source.docs.map(item => ({ ...item.data(), id: item.id }) as Student);
  const storedConfig = await getDocFromServer(doc(db, 'users', params.ownerId, 'attendanceConfig', 'default'));
  const config = storedConfig.exists()
    ? stripTimestamps<AttendanceConfig>(storedConfig.data() as Record<string, unknown>)
    : createDefaultAttendanceConfig(params.ownerId);
  const includePhotos = config.includeTeacherPhotos !== false;
  const nowIso = new Date().toISOString();
  const schedule = projectScheduleForTeacher(params.ownerId, params.schoolName, config);

  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

  // 1. Schedule doc
  const schedRef = doc(db, 'users', params.ownerId, 'teacherSchedule', TEACHER_SCHEDULE_ID);
  const existingSched = await getDoc(schedRef);
  ops.push((batch) => {
    if (existingSched.exists()) {
      batch.update(schedRef, {
        schoolName: schedule.schoolName,
        timezone: schedule.timezone,
        workingDays: schedule.workingDays,
        holidays: schedule.holidays,
        entryStartTime: schedule.entryStartTime,
        lateCutoffTime: schedule.lateCutoffTime,
        autoAbsentEnabled: schedule.autoAbsentEnabled,
        autoAbsentCutoffTime: schedule.autoAbsentCutoffTime,
        updatedAtIso: nowIso,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(schedRef, {
        ...schedule,
        updatedAtIso: nowIso,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  });

  // Remove stale projection rows without altering ID Maker student records or printed QR tokens.
  const currentStudentIds = new Set(students.map(student => student.id));
  const projectionDocs = await getDocsFromServer(query(
    collection(db, 'users', params.ownerId, 'teacherRoster'),
    where('ownerId', '==', params.ownerId)
  ));
  const staleProjectionDocs = projectionDocs.docs.filter(item => !currentStudentIds.has(item.id));
  const removedRosterCount = staleProjectionDocs.length;
  for (const item of staleProjectionDocs) {
    ops.push(batch => batch.delete(item.ref));
  }
  let qrMirrorCount = 0;
  for (const student of students) {
    const rosterEntry = projectStudentForTeacher(params.ownerId, student, includePhotos);
    const rosterRef = doc(db, 'users', params.ownerId, 'teacherRoster', student.id);
    const existingRoster = projectionDocs.docs.find(item => item.id === student.id);
    ops.push((batch) => {
      if (existingRoster) {
        const { studentId: _sid, ownerId: _oid, ...mutable } = rosterEntry;
        const existingData = existingRoster.data();
        const missingTeacherContact =
          typeof existingData.fatherName !== 'string' ||
          typeof existingData.motherName !== 'string' ||
          typeof existingData.contactNumber !== 'string';
        if (missingTeacherContact || Object.entries(mutable).some(([key,value]) => existingData[key] !== value)) {
          batch.update(rosterRef, { ...mutable, updatedAt: serverTimestamp() });
        }
      } else {
        batch.set(rosterRef, {
          ...rosterEntry,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });

    const tokenMirror = projectQrTokenForTeacher(params.ownerId, student);
    if (tokenMirror) {
      qrMirrorCount += 1;
      const mirrorRef = doc(db, 'teacherQrTokens', tokenMirror.token);
      const existingMirror = await getDoc(mirrorRef).catch(() => null);
      ops.push((batch) => {
        if (existingMirror && existingMirror.exists()) {
          batch.update(mirrorRef, {
            classSlug: tokenMirror.classSlug,
            status: tokenMirror.status,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(mirrorRef, {
            ...tokenMirror,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      });
    }
  }

  // Audit log entry
  const auditId = makeAuditDocId('proj');
  ops.push((batch) => {
    batch.set(doc(db, 'users', params.ownerId, 'attendanceAuditLogs', auditId), {
      id: auditId,
      ownerId: params.ownerId,
      dateKey: nowIso.slice(0, 10),
      studentId: 'PROJECTION_SYNC',
      recordId: 'default',
      sessionId: '',
      action: 'projection_synced',
      previousStatus: '',
      newStatus: 'synced',
      reason: `Synced ${students.length} non-PII roster rows, removed ${removedRosterCount} stale rows, and ${qrMirrorCount} QR lookup mirrors (photos ${includePhotos ? 'on' : 'off'})`.slice(0, 240),
      actorUid: params.actor.uid,
      actorEmail: params.actor.email.slice(0, 254),
      actorRole: params.actor.role,
      source: 'manual',
      occurredAtIso: nowIso,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  const CHUNK_SIZE = 350;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    for (const apply of ops.slice(i, i + CHUNK_SIZE)) {
      apply(batch);
    }
    await batch.commit();
  }

  return { rosterCount: students.length, qrMirrorCount, removedRosterCount };
}

/**
 * Admin real-time subscriptions for teacher memberships & class assignments.
 * Note: /teacherInvites has `allow list: if false` by security policy, so invites created
 * during the session are returned directly, and pending classAssignments show invite status.
 */
export function subscribeAdminTeacherData(
  ownerId: string,
  callbacks: AdminTeacherDataCallbacks
): () => void {
  const report = (label: string, err: unknown) => {
    console.warn(`Admin teacher listener warning (${label}):`, err);
    callbacks.onError?.(label, err);
  };

  const unsubMembers = onSnapshot(
    query(
      collection(db, 'users', ownerId, 'teacherMemberships'),
      where('ownerId', '==', ownerId),
      limit(200)
    ),
    (snap) => {
      const list = snap.docs
        .map((d) => stripTimestamps<TeacherMembership>(d.data() as Record<string, unknown>))
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
      callbacks.onMemberships(list);
    },
    (err) => report('teacherMemberships', err)
  );

  const unsubAssigns = onSnapshot(
    query(
      collection(db, 'users', ownerId, 'classAssignments'),
      where('ownerId', '==', ownerId),
      limit(200)
    ),
    (snap) => {
      const list = snap.docs
        .map((d) => stripTimestamps<ClassTeacherAssignment>(d.data() as Record<string, unknown>))
        .sort((a, b) => a.classKey.localeCompare(b.classKey));
      callbacks.onAssignments(list);
    },
    (err) => report('classAssignments', err)
  );

  return () => {
    unsubMembers();
    unsubAssigns();
  };
}

/**
 * Real-time least-privilege subscriptions for an active invited Teacher.
 * Queries ONLY:
 * - /users/{schoolOwnerId}/teacherMemberships/{teacherUid}
 * - /users/{schoolOwnerId}/teacherSchedule/default
 * - /users/{schoolOwnerId}/classAssignments where ownerId==schoolOwnerId && teacherUid==uid && status=='active'
 * - For each assigned active classSlug: teacherRoster, attendanceSessions, attendanceRecords
 *   filtered strictly by where('ownerId', '==', schoolOwnerId) AND where('classSlug', '==', slug).
 */
export function subscribeTeacherWorkspace(
  schoolOwnerId: string,
  teacherUid: string,
  callbacks: TeacherWorkspaceCallbacks
): () => void {
  const report = (label: string, err: unknown) => {
    console.warn(`Teacher listener warning (${label}):`, err);
    callbacks.onError?.(label, err);
  };

  let perClassUnsubs: Array<() => void> = [];
  let activeSlugsSignature = '';
  let unsubSchedule: (() => void) | null = null;
  let unsubAssignments: (() => void) | null = null;

  const rosterBySlug = new Map<string, TeacherRosterEntry[]>();
  const sessionsBySlug = new Map<string, AttendanceSession[]>();
  const recordsBySlug = new Map<string, AttendanceRecord[]>();

  const emitCombined = () => {
    const roster: TeacherRosterEntry[] = [];
    for (const arr of rosterBySlug.values()) roster.push(...arr);
    roster.sort((a, b) => a.classKey.localeCompare(b.classKey) || a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true }));
    callbacks.onRoster(roster);

    const sessions: AttendanceSession[] = [];
    for (const arr of sessionsBySlug.values()) sessions.push(...arr);
    sessions.sort((a, b) => b.dateKey.localeCompare(a.dateKey) || a.classKey.localeCompare(b.classKey));
    callbacks.onSessions(sessions);

    const records: AttendanceRecord[] = [];
    for (const arr of recordsBySlug.values()) records.push(...arr);
    records.sort((a, b) => b.markedAtIso.localeCompare(a.markedAtIso));
    callbacks.onRecords(records);
  };

  const clearClassListeners = () => {
    for (const u of perClassUnsubs) u();
    perClassUnsubs = [];
  };

  const detachActiveDataListeners = () => {
    if (unsubSchedule) {
      unsubSchedule();
      unsubSchedule = null;
    }
    if (unsubAssignments) {
      unsubAssignments();
      unsubAssignments = null;
    }
    clearClassListeners();
    activeSlugsSignature = '';
    rosterBySlug.clear();
    sessionsBySlug.clear();
    recordsBySlug.clear();
    callbacks.onSchedule(null);
    callbacks.onAssignments([]);
    emitCombined();
  };

  const attachActiveDataListeners = () => {
    if (unsubSchedule || unsubAssignments) return;

    unsubSchedule = onSnapshot(
      doc(db, 'users', schoolOwnerId, 'teacherSchedule', TEACHER_SCHEDULE_ID),
      (snap) => {
        callbacks.onSchedule(
          snap.exists()
            ? stripTimestamps<TeacherScheduleDoc>(snap.data() as Record<string, unknown>)
            : null
        );
      },
      (err) => report('teacherSchedule', err)
    );

    const assignsQuery = query(
      collection(db, 'users', schoolOwnerId, 'classAssignments'),
      where('ownerId', '==', schoolOwnerId),
      where('teacherUid', '==', teacherUid),
      where('status', '==', 'active'),
      limit(50)
    );
    unsubAssignments = onSnapshot(
      assignsQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => stripTimestamps<ClassTeacherAssignment>(d.data() as Record<string, unknown>))
          .sort((a, b) => a.classKey.localeCompare(b.classKey));
        callbacks.onAssignments(list);

        const slugs = list.map((a) => a.classSlug).sort();
        const sig = slugs.join('|');
        if (sig === activeSlugsSignature) return;
        activeSlugsSignature = sig;

        clearClassListeners();
        rosterBySlug.clear();
        sessionsBySlug.clear();
        recordsBySlug.clear();

        if (slugs.length === 0) {
          emitCombined();
          return;
        }

        for (const slug of slugs) {
          const uRoster = onSnapshot(
            query(
              collection(db, 'users', schoolOwnerId, 'teacherRoster'),
              where('ownerId', '==', schoolOwnerId),
              where('classSlug', '==', slug),
              limit(500)
            ),
            (rs) => {
              rosterBySlug.set(
                slug,
                rs.docs.map((d) => normalizeTeacherRosterEntry(d.id, schoolOwnerId, d.data() as Record<string, unknown>))
              );
              emitCombined();
            },
            (err) => report(`teacherRoster:${slug}`, err)
          );

          const uSessions = onSnapshot(
            query(
              collection(db, 'users', schoolOwnerId, 'attendanceSessions'),
              where('ownerId', '==', schoolOwnerId),
              where('classSlug', '==', slug),
              limit(200)
            ),
            (ss) => {
              sessionsBySlug.set(
                slug,
                ss.docs.map((d) => stripTimestamps<AttendanceSession>(d.data() as Record<string, unknown>))
              );
              emitCombined();
            },
            (err) => report(`attendanceSessions:${slug}`, err)
          );

          const uRecords = onSnapshot(
            query(
              collection(db, 'users', schoolOwnerId, 'attendanceRecords'),
              where('ownerId', '==', schoolOwnerId),
              where('classSlug', '==', slug),
              limit(1000)
            ),
            (rcs) => {
              recordsBySlug.set(
                slug,
                rcs.docs.map((d) => stripTimestamps<AttendanceRecord>(d.data() as Record<string, unknown>))
              );
              emitCombined();
            },
            (err) => report(`attendanceRecords:${slug}`, err)
          );

          perClassUnsubs.push(uRoster, uSessions, uRecords);
        }
      },
      (err) => report('teacherClassAssignments', err)
    );
  };

  const unsubMembership = onSnapshot(
    doc(db, 'users', schoolOwnerId, 'teacherMemberships', teacherUid),
    (snap) => {
      if (!snap.exists()) {
        callbacks.onMembership(null);
        detachActiveDataListeners();
        return;
      }
      const member = stripTimestamps<TeacherMembership>(snap.data() as Record<string, unknown>);
      callbacks.onMembership(member);
      if (member.status === 'active') {
        attachActiveDataListeners();
      } else {
        detachActiveDataListeners();
      }
    },
    (err) => report('teacherMembership', err)
  );

  return () => {
    unsubMembership();
    detachActiveDataListeners();
  };
}
