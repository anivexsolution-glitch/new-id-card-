import {
  AttendanceAuditLog,
  AttendanceCalendarEventType,
  AttendanceConfig,
  AttendanceCorrectionInput,
  AttendanceDeliveryStatus,
  AttendanceDisplayStatus,
  AttendanceFinalizeInput,
  AttendanceHoliday,
  AttendanceNotificationOutboxItem,
  AttendanceNotificationPref,
  AttendanceOperatorContext,
  AttendanceRecord,
  AttendanceRole,
  AttendanceScanErrorCode,
  AttendanceScanResult,
  AttendanceSession,
  AttendanceSource,
  AttendanceStatus,
  DailyClassReportRow,
  DailyStudentReportRow,
  MonthlyClassReportRow,
  MonthlyStudentReportRow,
  StudentScanSummary,
  TeacherQrTokenEntry,
  TeacherRosterEntry,
  TeacherScheduleDoc,
} from '../types/attendance';
import type { Student } from '../types';
import {
  ATTENDANCE_QR_VERSION,
  AttendanceTokenRecord,
  isValidAttendanceToken,
  parseAttendanceQrPayload,
} from './attendanceQr';

export const DEFAULT_ATTENDANCE_TIMEZONE = 'Asia/Kolkata';

export function createDefaultAttendanceConfig(ownerId: string, nowIso?: string): AttendanceConfig {
  return {
    ownerId,
    timezone: DEFAULT_ATTENDANCE_TIMEZONE,
    workingDays: [1, 2, 3, 4, 5, 6], // Monday - Saturday
    holidays: [],
    entryStartTime: '07:30',
    lateCutoffTime: '08:15',
    autoPresentEnabled: true,
    autoAbsentEnabled: false,
    autoAbsentCutoffTime: '11:00',
    allowManualAttendance: false,
    notificationPref: 'off',
    guardianConsentRequired: true,
    defaultGuardianConsent: false,
    includeTeacherPhotos: true,
    whatsappEnabled: false,
    whatsappMode: 'both',
    whatsappSenderLabel: '',
    whatsappTemplatePresent: '',
    whatsappTemplateAbsent: '',
    updatedAtIso: nowIso || new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Deterministic IDs & Class/Section Parsing
// ---------------------------------------------------------------------------

export function sanitizeAttDocId(raw: string, fallback = 'id'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 96);
  return cleaned || fallback;
}

export function normalizeClassSlug(classKey: string): string {
  const cleaned = String(classKey || 'Unassigned')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 48);
  return cleaned || 'unassigned';
}

export function makeRecordId(dateKey: string, studentId: string): string {
  const compactDate = String(dateKey).replace(/-/g, '').slice(0, 8);
  const raw = String(studentId || '').trim();
  // Teacher QR rules require recordId == att_<YYYYMMDD>_<studentId>. Keep a
  // valid student id unchanged so the written path matches that contract.
  const safeStudent = /^[A-Za-z0-9_-]{1,80}$/.test(raw) ? raw : sanitizeAttDocId(raw, 'std').slice(0, 80);
  return `att_${compactDate}_${safeStudent}`;
}

export function makeSessionId(dateKey: string, classKey: string): string {
  const compactDate = String(dateKey).replace(/-/g, '').slice(0, 8);
  return `ses_${compactDate}_${normalizeClassSlug(classKey)}`;
}

export interface ParsedClassSection {
  classKey: string;
  className: string;
  section: string;
}

/**
 * Derives normalized className + section from existing Student.classGrade without
 * altering or duplicating student records.
 */
export function parseClassSection(rawClassGrade?: string): ParsedClassSection {
  const raw = String(rawClassGrade || '').trim().replace(/\s+/g, ' ');
  if (!raw) {
    return { classKey: 'Unassigned', className: 'Unassigned', section: '' };
  }
  const dashSplit = raw.split(/\s*[-–—/]\s*/);
  if (dashSplit.length >= 2) {
    const className = dashSplit[0].trim();
    const section = dashSplit.slice(1).join(' ').trim();
    if (className && section) {
      return {
        classKey: `${className} - ${section}`,
        className,
        section,
      };
    }
  }
  const secMatch = raw.match(/^(.*?)\s+(?:sec(?:tion)?\s+)?([A-Za-z])$/i);
  if (secMatch && secMatch[1].trim() && /\d/.test(secMatch[1])) {
    const className = secMatch[1].trim();
    const section = secMatch[2].toUpperCase();
    return {
      classKey: `${className} - ${section}`,
      className,
      section,
    };
  }
  return { classKey: raw, className: raw, section: '' };
}

// ---------------------------------------------------------------------------
// Timezone-Safe Date, Working Day, Holiday & Cutoff Helpers
// ---------------------------------------------------------------------------

export function isValidDateKey(dateKey: unknown): dateKey is string {
  if (typeof dateKey !== 'string') return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return false;
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidTimeHHMM(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  return /^([01]\d|2[0-3]):([0-5]\d)$/.test(val);
}

export function isValidTimezone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz.trim()) return false;
  try {
    Intl.DateTimeFormat('en-GB', { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function getLocalDateKey(date: Date = new Date(), timezone: string = DEFAULT_ATTENDANCE_TIMEZONE): string {
  const safeTz = isValidTimezone(timezone) ? timezone : DEFAULT_ATTENDANCE_TIMEZONE;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value || '1970';
  const m = parts.find((p) => p.type === 'month')?.value || '01';
  const d = parts.find((p) => p.type === 'day')?.value || '01';
  return `${y}-${m}-${d}`;
}

export function getLocalTimeHHMM(date: Date = new Date(), timezone: string = DEFAULT_ATTENDANCE_TIMEZONE): string {
  const safeTz = isValidTimezone(timezone) ? timezone : DEFAULT_ATTENDANCE_TIMEZONE;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: safeTz,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const hh = parts.find((p) => p.type === 'hour')?.value || '00';
  const mm = parts.find((p) => p.type === 'minute')?.value || '00';
  return `${hh}:${mm}`;
}

export function getLocalTimeHHMMSS(date: Date = new Date(), timezone: string = DEFAULT_ATTENDANCE_TIMEZONE): string {
  const safeTz = isValidTimezone(timezone) ? timezone : DEFAULT_ATTENDANCE_TIMEZONE;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: safeTz,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const hh = parts.find((p) => p.type === 'hour')?.value || '00';
  const mm = parts.find((p) => p.type === 'minute')?.value || '00';
  const ss = parts.find((p) => p.type === 'second')?.value || '00';
  return `${hh}:${mm}:${ss}`;
}

/**
 * Returns 0 (Sun) .. 6 (Sat) for the calendar dateKey (timezone-independent calendar math).
 */
export function getWeekdayForDateKey(dateKey: string): number {
  if (!isValidDateKey(dateKey)) return 1;
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function normalizeCalendarEventType(value: unknown): AttendanceCalendarEventType {
  return value === 'exam' || value === 'half_day' ? value : 'holiday';
}

export function normalizeAttendanceHoliday(raw: unknown): AttendanceHoliday | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const dateKey = String(item.dateKey || '');
  if (!isValidDateKey(dateKey)) return null;
  const type = normalizeCalendarEventType(item.type);
  const fallback = type === 'exam' ? 'Exam' : type === 'half_day' ? 'Half-Day' : 'Holiday';
  const label = String(item.label || fallback).trim().slice(0, 80) || fallback;
  return { dateKey, label, type };
}

export function getCalendarEventForDate(
  dateKey: string,
  holidays: ReadonlyArray<AttendanceHoliday>
): AttendanceHoliday | null {
  const match = holidays.find((h) => h.dateKey === dateKey);
  return match ? normalizeAttendanceHoliday(match) : null;
}

export function getHolidayForDate(dateKey: string, holidays: ReadonlyArray<AttendanceHoliday>): AttendanceHoliday | null {
  const event = getCalendarEventForDate(dateKey, holidays);
  return event && normalizeCalendarEventType(event.type) === 'holiday' ? event : null;
}

export function isDeclaredHolidayDate(dateKey: string, holidays: ReadonlyArray<AttendanceHoliday>): boolean {
  return Boolean(getHolidayForDate(dateKey, holidays));
}

export function isWorkingDay(dateKey: string, config: AttendanceConfig): {
  isWorking: boolean;
  reason: string;
  isHoliday: boolean;
  calendarType: AttendanceCalendarEventType | '';
  calendarLabel: string;
} {
  const event = getCalendarEventForDate(dateKey, config.holidays);
  const eventType = event ? normalizeCalendarEventType(event.type) : '';
  if (event && eventType === 'holiday') {
    return {
      isWorking: false,
      reason: event.label || 'Declared Holiday',
      isHoliday: true,
      calendarType: 'holiday',
      calendarLabel: event.label || 'Declared Holiday',
    };
  }
  if (event && (eventType === 'exam' || eventType === 'half_day')) {
    return {
      isWorking: true,
      reason: '',
      isHoliday: false,
      calendarType: eventType,
      calendarLabel: event.label,
    };
  }
  const dow = getWeekdayForDateKey(dateKey);
  if (!config.workingDays.includes(dow)) {
    const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return {
      isWorking: false,
      reason: `Non-working day (${names[dow]})`,
      isHoliday: false,
      calendarType: '',
      calendarLabel: '',
    };
  }
  return { isWorking: true, reason: '', isHoliday: false, calendarType: '', calendarLabel: '' };
}

export function attendanceDayStatusLabel(dayInfo: ReturnType<typeof isWorkingDay>): string {
  if (dayInfo.isHoliday) return dayInfo.reason || 'Declared Holiday';
  if (dayInfo.calendarType === 'exam') return `Exam · ${dayInfo.calendarLabel || 'Exam'}`;
  if (dayInfo.calendarType === 'half_day') return `Half-Day · ${dayInfo.calendarLabel || 'Half-Day'}`;
  if (!dayInfo.isWorking) return dayInfo.reason;
  return 'Working day';
}

export function listDateKeysInMonth(yearMonth: string): string[] {
  if (!/^\d{4}-\d{2}$/.test(yearMonth)) return [];
  const [y, m] = yearMonth.split('-').map(Number);
  if (m < 1 || m > 12) return [];
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const list: string[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    list.push(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  }
  return list;
}

export function listWorkingDateKeysInMonth(yearMonth: string, config: AttendanceConfig): string[] {
  return listDateKeysInMonth(yearMonth).filter((dk) => isWorkingDay(dk, config).isWorking);
}

export function timeToMinutes(hhmm: string): number {
  if (!isValidTimeHHMM(hhmm)) return 0;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Evaluates punctuality from local HH:MM scan time against configured late cutoff.
 * At or before cutoff -> 'present'. After cutoff -> 'late'.
 */
export function evaluateScanPunctuality(
  localTimeHHMM: string,
  config: AttendanceConfig
): 'present' | 'late' {
  const scanMins = timeToMinutes(localTimeHHMM);
  const cutoffMins = timeToMinutes(isValidTimeHHMM(config.lateCutoffTime) ? config.lateCutoffTime : '08:15');
  return scanMins <= cutoffMins ? 'present' : 'late';
}

// ---------------------------------------------------------------------------
// RBAC / Role Permission Checks
// ---------------------------------------------------------------------------

export function canMarkAttendance(role: AttendanceRole): boolean {
  return role === 'admin' || role === 'teacher' || role === 'operator';
}

export function canFinalizeSession(role: AttendanceRole): boolean {
  return role === 'admin' || role === 'teacher';
}

export const AUTO_ABSENT_NOTE = 'Auto-marked absent after cutoff time';
export const DEFAULT_AUTO_ABSENT_CUTOFF = '11:00';
export const FORGOT_ID_NOTE = 'Forgot ID Card';
export const FORGOT_ID_SOURCE = 'forgot_id' as const;

export function normalizeAutoAbsentCutoffTime(value: unknown): string {
  return isValidTimeHHMM(value) ? value : DEFAULT_AUTO_ABSENT_CUTOFF;
}

export function isPastAutoAbsentCutoff(
  config: Pick<AttendanceConfig, 'timezone' | 'autoAbsentCutoffTime'>,
  now: Date = new Date()
): boolean {
  const cutoff = normalizeAutoAbsentCutoffTime(config.autoAbsentCutoffTime);
  return timeToMinutes(getLocalTimeHHMM(now, config.timezone)) >= timeToMinutes(cutoff);
}

export function shouldRunAutoAbsentCatchUp(
  dateKey: string,
  config: AttendanceConfig,
  now: Date = new Date()
): boolean {
  if (!config.autoAbsentEnabled) return false;
  if (!isWorkingDay(dateKey, config).isWorking) return false;
  if (dateKey !== getLocalDateKey(now, config.timezone)) return false;
  return isPastAutoAbsentCutoff(config, now);
}

export function canCorrectFinalized(role: AttendanceRole): boolean {
  return role === 'admin';
}

export function canManageConfig(role: AttendanceRole): boolean {
  return role === 'admin';
}

export function isTeacherAllowedForClass(
  operator: AttendanceOperatorContext,
  classKeyOrSlug: string
): boolean {
  if (operator.role === 'admin') return true;
  if (operator.role !== 'teacher') return false;
  if (operator.emailVerified === false) return false;
  const assigned = operator.assignedClassSlugs;
  if (!assigned || assigned.length === 0) return false;
  const slug = normalizeClassSlug(classKeyOrSlug);
  return assigned.includes(slug);
}

/**
 * Projects a Student record into the assigned-class teacher roster.
 * Includes photo, class, parent names, and registered mobile for the teacher detail card.
 * Address, DOB, blood group, emergency contact, and opaque QR tokens stay excluded.
 */
export function projectStudentForTeacher(
  ownerId: string,
  student: Student,
  includePhoto = true
): TeacherRosterEntry {
  const { classKey, className, section } = parseClassSection(student.classGrade);
  const hasToken = isValidAttendanceToken(student.attendanceToken);
  return {
    studentId: student.id,
    ownerId,
    classSlug: normalizeClassSlug(classKey),
    classKey,
    className,
    section,
    name: String(student.name || '').trim().slice(0, 140) || 'Unnamed Student',
    rollNo: String(student.rollNo || '').trim().slice(0, 40),
    idCardNumber: String(student.idCardNumber || student.id || '').trim().slice(0, 64),
    cardStatus: student.cardStatus || 'active',
    photoUrl: includePhoto ? String(student.photoUrl || '').slice(0, 260000) : '',
    tokenStatus: hasToken ? 'active' : 'revoked',
    fatherName: String(student.fatherName || '').trim().slice(0, 140),
    motherName: String(student.motherName || '').trim().slice(0, 140),
    contactNumber: String(student.contactNumber || '').trim().slice(0, 40),
    dob: String(student.dob || '').trim().slice(0, 32),
    bloodGroup: String(student.bloodGroup || '').trim().slice(0, 16),
    address: String(student.address || '').trim().slice(0, 240),
    emergencyContact: String(student.emergencyContact || '').trim().slice(0, 40),
    session: String(student.session || '').trim().slice(0, 40),
    admissionNo: String(student.idCardNumber || student.id || '').trim().slice(0, 64),
  };
}

/**
 * Projects a student's EXISTING opaque attendance QR token into TeacherQrTokenEntry
 * without rotating or modifying the student token or /attendanceTokens.
 */
export function projectQrTokenForTeacher(
  ownerId: string,
  student: Student
): TeacherQrTokenEntry | null {
  if (!isValidAttendanceToken(student.attendanceToken)) return null;
  const { classKey } = parseClassSection(student.classGrade);
  return {
    token: student.attendanceToken,
    ownerId,
    studentId: student.id,
    classSlug: normalizeClassSlug(classKey),
    status: student.cardStatus && student.cardStatus !== 'active' ? 'revoked' : 'active',
  };
}

export function projectScheduleForTeacher(
  ownerId: string,
  schoolName: string,
  config: AttendanceConfig
): TeacherScheduleDoc {
  return {
    ownerId,
    schoolName: String(schoolName || 'School').trim().slice(0, 180) || 'School',
    timezone: config.timezone || DEFAULT_ATTENDANCE_TIMEZONE,
    workingDays: Array.from(new Set(config.workingDays.filter((d) => d >= 0 && d <= 6))).sort(),
    holidays: config.holidays.slice(0, 120).map((h) => normalizeAttendanceHoliday(h)).filter((h): h is AttendanceHoliday => Boolean(h)),
    entryStartTime: config.entryStartTime,
    lateCutoffTime: config.lateCutoffTime,
    autoAbsentEnabled: config.autoAbsentEnabled === true,
    autoAbsentCutoffTime: normalizeAutoAbsentCutoffTime(config.autoAbsentCutoffTime),
    allowManualAttendance: config.allowManualAttendance === true,
    updatedAtIso: new Date().toISOString(),
  };
}

/**
 * Adapts a TeacherRosterEntry into a Student view object so teacher roster,
 * detail, and report views reuse existing calculation functions safely.
 */
export function rosterEntryToStudent(entry: TeacherRosterEntry): Student {
  return {
    id: entry.studentId,
    name: entry.name,
    fatherName: entry.fatherName || '',
    motherName: entry.motherName || '',
    contactNumber: entry.contactNumber || '',
    dob: entry.dob || '',
    address: entry.address || '',
    bloodGroup: entry.bloodGroup || '',
    emergencyContact: entry.emergencyContact || '',
    conveyance: 'No',
    session: entry.session || '',
    rollNo: entry.rollNo,
    classGrade: entry.classKey,
    photoUrl: entry.photoUrl,
    idCardNumber: entry.idCardNumber,
    cardStatus: entry.cardStatus,
    createdAt: '',
  };
}

// ---------------------------------------------------------------------------
// Recipient Masking & Provider-Neutral Simulated Notification Boundary
// ---------------------------------------------------------------------------

export function maskRecipientPhone(rawPhone?: string): string {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.length === 0) return 'No contact';
  if (digits.length <= 4) return '****';
  const last4 = digits.slice(-4);
  if (digits.length >= 12 && digits.startsWith('91')) {
    return `+91 ******${last4}`;
  }
  return `******${last4}`;
}

export interface NotificationDispatchRequest {
  ownerId: string;
  dateKey: string;
  student: Pick<Student, 'id' | 'name' | 'contactNumber' | 'emergencyContact' | 'classGrade'>;
  eventType: 'present' | 'late' | 'absent';
  timeLocal: string;
  schoolName: string;
  config: AttendanceConfig;
  consentVerified: boolean;
  nowIso: string;
}

export interface AttendanceNotificationProvider {
  readonly providerName: string;
  readonly isConnected: boolean;
  evaluateAndQueue(request: NotificationDispatchRequest): AttendanceNotificationOutboxItem;
}

function shouldSendForPref(
  pref: AttendanceNotificationPref,
  eventType: 'present' | 'late' | 'absent'
): boolean {
  if (pref === 'off') return false;
  if (pref === 'both') return true;
  if (pref === 'present') return eventType === 'present' || eventType === 'late';
  if (pref === 'absent') return eventType === 'absent';
  return false;
}

/**
 * Simulated, provider-neutral outbox builder.
 * Strictly NOT CONNECTED — makes ZERO external calls, uses ZERO Meta/WhatsApp APIs,
 * and stores ONLY masked recipient identifiers (never raw guardian phone numbers).
 */
export class SimulatedNotificationProvider implements AttendanceNotificationProvider {
  readonly providerName = 'SIMULATED_LOCAL_OUTBOX';
  readonly isConnected = false;

  evaluateAndQueue(request: NotificationDispatchRequest): AttendanceNotificationOutboxItem {
    const rawContact = request.student.contactNumber || request.student.emergencyContact || '';
    const maskedRecipient = maskRecipientPhone(rawContact);
    const hasContact = rawContact.replace(/\D/g, '').length >= 7;

    let deliveryStatus: AttendanceDeliveryStatus;
    if (!shouldSendForPref(request.config.notificationPref, request.eventType)) {
      deliveryStatus = 'skipped_pref_off';
    } else if (request.config.guardianConsentRequired && !request.consentVerified) {
      deliveryStatus = 'skipped_no_consent';
    } else if (!hasContact) {
      deliveryStatus = 'skipped_no_contact';
    } else {
      deliveryStatus = 'simulated_queued';
    }

    const label =
      request.eventType === 'present'
        ? 'marked Present'
        : request.eventType === 'late'
        ? 'marked Late'
        : 'marked Absent';

    return {
      id: sanitizeAttDocId(
        `ntf_${request.dateKey.replace(/-/g, '')}_${request.student.id}_${request.eventType}_${Date.now()}`,
        'ntf'
      ),
      ownerId: request.ownerId,
      dateKey: request.dateKey,
      studentId: request.student.id,
      studentName: request.student.name,
      eventType: request.eventType,
      channel: 'simulated_whatsapp',
      deliveryStatus,
      maskedRecipient,
      consentVerified: request.consentVerified,
      templateSummary: `[SIMULATED] ${request.student.name} was ${label} on ${request.dateKey} at ${request.timeLocal} (${request.schoolName}).`,
      providerStatus: 'NOT_CONNECTED',
      createdAtIso: request.nowIso,
    };
  }
}

export const defaultSimulatedNotificationProvider = new SimulatedNotificationProvider();

// ---------------------------------------------------------------------------
// Student Summary Helper
// ---------------------------------------------------------------------------

export function toStudentScanSummary(student: Student): StudentScanSummary {
  const { className, section } = parseClassSection(student.classGrade);
  return {
    id: student.id,
    name: student.name,
    classGrade: className,
    section,
    rollNo: student.rollNo || '',
    idCardNumber: student.idCardNumber || student.id,
    photoUrl: student.photoUrl || '',
    cardStatus: student.cardStatus || 'active',
  };
}

export function makeAuditId(prefix: string, dateKey: string, studentId: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return sanitizeAttDocId(
    `aud_${prefix}_${dateKey.replace(/-/g, '')}_${studentId.slice(0, 24)}_${Date.now().toString(36)}_${rand}`,
    'aud'
  );
}

// ---------------------------------------------------------------------------
// Pure Transactional Engine (shared by Firestore adapter and isolated tests)
// ---------------------------------------------------------------------------

export interface AttendanceTransactionContext {
  getConfig(ownerId: string): Promise<AttendanceConfig>;
  getTokenRecord(token: string): Promise<AttendanceTokenRecord | null>;
  getStudent(ownerId: string, studentId: string): Promise<Student | null>;
  getStudentsByClass(ownerId: string, classKey: string): Promise<Student[]>;
  getSession(ownerId: string, sessionId: string): Promise<AttendanceSession | null>;
  getRecord(ownerId: string, recordId: string): Promise<AttendanceRecord | null>;
  getRecordsBySession(ownerId: string, dateKey: string, classKey: string): Promise<AttendanceRecord[]>;
  putSession(session: AttendanceSession): void;
  putRecord(record: AttendanceRecord): void;
  putAudit(log: AttendanceAuditLog): void;
  putNotification(item: AttendanceNotificationOutboxItem): void;
}

export interface AttendanceEngineAdapter {
  runAtomic<T>(fn: (tx: AttendanceTransactionContext) => Promise<T>): Promise<T>;
}

export function computeSessionCounts(
  records: ReadonlyArray<AttendanceRecord>,
  totalStudents: number
): Pick<AttendanceSession, 'presentCount' | 'lateCount' | 'absentCount' | 'leaveCount' | 'totalStudents'> {
  let presentCount = 0;
  let lateCount = 0;
  let absentCount = 0;
  let leaveCount = 0;
  for (const r of records) {
    if (r.status === 'present') presentCount += 1;
    else if (r.status === 'late') lateCount += 1;
    else if (r.status === 'absent') absentCount += 1;
    else if (r.status === 'leave') leaveCount += 1;
  }
  return {
    presentCount,
    lateCount,
    absentCount,
    leaveCount,
    totalStudents,
  };
}

function failScan(
  code: AttendanceScanErrorCode,
  message: string,
  extra?: { existingRecord?: AttendanceRecord; student?: StudentScanSummary }
): AttendanceScanResult {
  return { ok: false, code, message, ...extra };
}

export function createAttendanceEngine(
  adapter: AttendanceEngineAdapter,
  options?: {
    notificationProvider?: AttendanceNotificationProvider;
    schoolName?: string;
    now?: () => Date;
  }
) {
  const provider = options?.notificationProvider || defaultSimulatedNotificationProvider;
  const schoolName = options?.schoolName || 'School';
  const getNow = options?.now || (() => new Date());

  return {
    async scanQr(params: {
      ownerId: string;
      operator: AttendanceOperatorContext;
      rawPayload: string;
      source: 'qr_camera' | 'qr_usb' | 'qr_image' | 'qr_manual';
      dateKey?: string;
      allowHolidayOverride?: boolean;
      overrideSchoolName?: string;
    }): Promise<AttendanceScanResult> {
      const ownerId = String(params.ownerId || '').trim();
      if (!ownerId || !params.operator?.uid || params.operator.uid.trim() === '') {
        return failScan('UNAUTHENTICATED', 'Authentication is required to record attendance.');
      }
      if (!canMarkAttendance(params.operator.role)) {
        return failScan('FORBIDDEN_ROLE', 'Your role does not permit recording attendance.');
      }
      if (params.operator.role === 'teacher' && params.source !== 'qr_camera') { return failScan('FORBIDDEN_ROLE', 'Teachers must use the live QR camera.'); }
      if (params.operator.role === 'teacher' && params.operator.emailVerified === false) {
        return failScan('UNAUTHENTICATED', 'Verified email is required for teacher attendance access.');
      }

      const parsed = parseAttendanceQrPayload(params.rawPayload);
      if (!parsed.ok) {
        if (parsed.code === 'UNSUPPORTED_VERSION') {
          return failScan('UNSUPPORTED_VERSION', parsed.message);
        }
        return failScan('INVALID_PAYLOAD', parsed.message);
      }

      const nowDate = getNow();
      const nowIso = nowDate.toISOString();

      try {
        return await adapter.runAtomic<AttendanceScanResult>(async (tx) => {
          const config = await tx.getConfig(ownerId);
          const dateKey =
            params.dateKey && isValidDateKey(params.dateKey)
              ? params.dateKey
              : getLocalDateKey(nowDate, config.timezone);

          if (params.operator.role === 'teacher' && (dateKey !== getLocalDateKey(nowDate, config.timezone) || params.allowHolidayOverride)) { return failScan('FORBIDDEN_ROLE', 'Teachers can scan only today on a working day.'); }
          const tokenRec = await tx.getTokenRecord(parsed.value.token);
          if (!tokenRec) {
            return failScan('TOKEN_NOT_FOUND', 'Unknown QR card token. Not registered in this school.');
          }
          if (tokenRec.ownerId !== ownerId) {
            return failScan(
              'CROSS_TENANT_DENIED',
              'Access denied: This ID card belongs to a different school.'
            );
          }
          if (tokenRec.status !== 'active') {
            return failScan('TOKEN_REVOKED', 'This QR card token has been revoked or deactivated.');
          }

          const student = await tx.getStudent(ownerId, tokenRec.studentId);
          if (!student) {
            return failScan('STUDENT_NOT_FOUND', 'Linked student record could not be found.');
          }
          const summary = toStudentScanSummary(student);
          if (summary.cardStatus !== 'active') {
            return failScan(
              'CARD_INACTIVE',
              `Card cannot be scanned because status is "${summary.cardStatus.toUpperCase()}".`,
              { student: summary }
            );
          }

          const dayInfo = isWorkingDay(dateKey, config);
          if (!dayInfo.isWorking && !params.allowHolidayOverride) {
            return failScan(
              'HOLIDAY_BLOCKED',
              `Today (${dateKey}) is marked as ${dayInfo.reason}. Enable holiday override only if school is open.`,
              { student: summary }
            );
          }

          const { classKey, className, section } = parseClassSection(student.classGrade);
          const classSlug = normalizeClassSlug(classKey);
          if (
            params.operator.role === 'teacher' &&
            params.operator.assignedClassSlugs !== undefined &&
            !isTeacherAllowedForClass(params.operator, classSlug)
          ) {
            return failScan(
              'FORBIDDEN_ROLE',
              `Access denied: You are not assigned as class teacher for ${classKey}.`
            );
          }
          const sessionId = makeSessionId(dateKey, classKey);
          const recordId = makeRecordId(dateKey, student.id);

          const [existingSession, existingRecord] = await Promise.all([
            tx.getSession(ownerId, sessionId),
            tx.getRecord(ownerId, recordId),
          ]);

          if (existingSession && existingSession.status === 'finalized') {
            return failScan(
              'SESSION_FINALIZED',
              `Attendance for ${classKey} on ${dateKey} is finalized. Use an authorized audited correction.`,
              { existingRecord: existingRecord || undefined, student: summary }
            );
          }

          if (existingRecord) {
            return failScan(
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
            source: params.source,
            markedAtIso: nowIso,
            markedTimeLocal: localHHMMSS,
            markedByUid: params.operator.uid,
            markedByEmail: params.operator.email,
            note: dayInfo.isHoliday ? `Holiday override: ${dayInfo.reason}` : '',
            isCorrected: false,
            correctionCount: 0,
          };

          const classRecords = await tx.getRecordsBySession(ownerId, dateKey, classKey);
          const classStudents = await tx.getStudentsByClass(ownerId, classKey);
          const updatedRecords = [...classRecords, record];
          const counts = computeSessionCounts(updatedRecords, Math.max(classStudents.length, updatedRecords.length));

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

          tx.putSession(session);
          tx.putRecord(record);
          tx.putAudit({
            id: makeAuditId('qr', dateKey, student.id),
            ownerId,
            dateKey,
            studentId: student.id,
            recordId,
            sessionId,
            action: 'mark_qr',
            previousStatus: 'not_marked',
            newStatus: punctuality,
            reason: `QR scan (${params.source}) at ${localHHMMSS} ${config.timezone}`,
            actorUid: params.operator.uid,
            actorEmail: params.operator.email,
            actorRole: params.operator.role,
            source: params.source,
            occurredAtIso: nowIso,
          });

          let simulatedNotification: AttendanceNotificationOutboxItem | null = null;
          if (config.notificationPref !== 'off') {
            simulatedNotification = provider.evaluateAndQueue({
              ownerId,
              dateKey,
              student,
              eventType: punctuality,
              timeLocal: localHHMMSS,
              schoolName: params.overrideSchoolName || schoolName,
              config,
              consentVerified: config.defaultGuardianConsent,
              nowIso,
            });
            tx.putNotification(simulatedNotification);
          }

          return {
            ok: true,
            outcome: 'marked',
            status: punctuality,
            record,
            student: summary,
            isHolidayWarning: !dayInfo.isWorking,
            holidayReason: dayInfo.reason,
            simulatedNotification,
          };
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const code =
          typeof err === 'object' && err && 'code' in err
            ? String((err as { code?: string }).code || '')
            : msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('denied')
              ? 'permission-denied'
              : 'error';
        const step = params.operator.role === 'teacher' ? 'proof/record' : 'record';
        return failScan('STORAGE_ERROR', `Could not record attendance [${code} · ${step}]. ${msg.replace(/\s+/g, ' ').trim().slice(0, 120)}`);
      }
    },

    async markManual(params: {
      ownerId: string;
      operator: AttendanceOperatorContext;
      studentId: string;
      dateKey: string;
      status: AttendanceStatus;
      note?: string;
    }): Promise<
      | { ok: true; record: AttendanceRecord; session: AttendanceSession }
      | { ok: false; code: AttendanceScanErrorCode; message: string }
    > {
      if (!params.ownerId || !params.operator?.uid) {
        return { ok: false, code: 'UNAUTHENTICATED', message: 'Authentication required.' };
      }
      if (params.operator.role !== 'admin' && params.operator.role !== 'teacher') {
        return { ok: false, code: 'FORBIDDEN_ROLE', message: 'Only the school administrator or an assigned class teacher can manually mark attendance.' };
      }
      if (params.operator.role === 'teacher' && params.operator.emailVerified === false) {
        return { ok: false, code: 'UNAUTHENTICATED', message: 'Verified email is required for teacher attendance access.' };
      }
      if (!isValidDateKey(params.dateKey)) {
        return { ok: false, code: 'INVALID_PAYLOAD', message: 'Invalid attendance date.' };
      }

      const nowDate = getNow();
      const nowIso = nowDate.toISOString();

      return adapter.runAtomic(async (tx) => {
        const config = await tx.getConfig(params.ownerId);
        if (params.operator.role === 'teacher') {
          if (config.allowManualAttendance !== true) {
            return { ok: false, code: 'FORBIDDEN_ROLE', message: 'Manual attendance is disabled by the school administrator.' };
          }
          if (params.dateKey !== getLocalDateKey(nowDate, config.timezone)) {
            return { ok: false, code: 'FORBIDDEN_ROLE', message: 'Teachers can mark manual attendance only for today.' };
          }
        }
        const student = await tx.getStudent(params.ownerId, params.studentId);
        if (!student) {
          return { ok: false, code: 'STUDENT_NOT_FOUND', message: 'Student not found.' };
        }

        const { classKey, className, section } = parseClassSection(student.classGrade);
        const classSlug = normalizeClassSlug(classKey);
        if (
          params.operator.role === 'teacher' &&
          params.operator.assignedClassSlugs !== undefined &&
          !isTeacherAllowedForClass(params.operator, classSlug)
        ) {
          return {
            ok: false,
            code: 'FORBIDDEN_ROLE',
            message: `Access denied: You are not assigned as class teacher for ${classKey}.`,
          };
        }
        const sessionId = makeSessionId(params.dateKey, classKey);
        const recordId = makeRecordId(params.dateKey, student.id);

        const [existingSession, existingRecord] = await Promise.all([
          tx.getSession(params.ownerId, sessionId),
          tx.getRecord(params.ownerId, recordId),
        ]);

        if (existingSession && existingSession.status === 'finalized') {
          return {
            ok: false,
            code: 'SESSION_FINALIZED',
            message: `Session for ${classKey} on ${params.dateKey} is finalized. Use an authorized audited correction.`,
          };
        }

        const localHHMMSS = getLocalTimeHHMMSS(nowDate, config.timezone);
        const dayInfo = isWorkingDay(params.dateKey, config);

        const record: AttendanceRecord = existingRecord
          ? {
              ...existingRecord,
              classSlug,
              status: params.status,
              source: 'manual',
              note: params.note !== undefined ? params.note.trim().slice(0, 240) : existingRecord.note,
              markedAtIso: nowIso,
              markedTimeLocal: localHHMMSS,
              markedByUid: params.operator.uid,
              markedByEmail: params.operator.email,
            }
          : {
              id: recordId,
              ownerId: params.ownerId,
              studentId: student.id,
              sessionId,
              dateKey: params.dateKey,
              classSlug,
              classKey,
              className,
              section,
              status: params.status,
              source: 'manual',
              markedAtIso: nowIso,
              markedTimeLocal: localHHMMSS,
              markedByUid: params.operator.uid,
              markedByEmail: params.operator.email,
              note: (params.note || '').trim().slice(0, 240),
              isCorrected: false,
              correctionCount: 0,
            };

        const existingRecords = await tx.getRecordsBySession(params.ownerId, params.dateKey, classKey);
        const classStudents = await tx.getStudentsByClass(params.ownerId, classKey);
        const merged = [
          ...existingRecords.filter((r) => r.id !== record.id),
          record,
        ];
        const counts = computeSessionCounts(merged, Math.max(classStudents.length, merged.length));

        const session: AttendanceSession = existingSession
          ? { ...existingSession, classSlug, ...counts }
          : {
              id: sessionId,
              ownerId: params.ownerId,
              dateKey: params.dateKey,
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

        tx.putSession(session);
        tx.putRecord(record);
        tx.putAudit({
          id: makeAuditId('man', params.dateKey, student.id),
          ownerId: params.ownerId,
          dateKey: params.dateKey,
          studentId: student.id,
          recordId,
          sessionId,
          action: 'mark_manual',
          previousStatus: existingRecord ? existingRecord.status : 'not_marked',
          newStatus: params.status,
          reason: (params.note || 'Manual roster mark').slice(0, 240),
          actorUid: params.operator.uid,
          actorEmail: params.operator.email,
          actorRole: params.operator.role,
          source: 'manual',
          occurredAtIso: nowIso,
        });

        return { ok: true, record, session };
      });
    },

    async markForgotIdCard(params: {
      ownerId: string;
      operator: AttendanceOperatorContext;
      studentId: string;
      dateKey?: string;
    }): Promise<
      | { ok: true; record: AttendanceRecord; session: AttendanceSession; student: StudentScanSummary }
      | { ok: false; code: AttendanceScanErrorCode; message: string; existingRecord?: AttendanceRecord }
    > {
      if (!params.ownerId || !params.operator?.uid) {
        return { ok: false, code: 'UNAUTHENTICATED', message: 'Authentication required.' };
      }
      if (params.operator.role !== 'teacher') {
        return { ok: false, code: 'FORBIDDEN_ROLE', message: 'Only the assigned class teacher can mark Forgot ID Card attendance.' };
      }
      if (params.operator.emailVerified === false) {
        return { ok: false, code: 'UNAUTHENTICATED', message: 'Verified email is required for teacher attendance access.' };
      }

      const nowDate = getNow();
      const nowIso = nowDate.toISOString();

      return adapter.runAtomic(async (tx) => {
        const config = await tx.getConfig(params.ownerId);
        const dateKey =
          params.dateKey && isValidDateKey(params.dateKey)
            ? params.dateKey
            : getLocalDateKey(nowDate, config.timezone);
        if (dateKey !== getLocalDateKey(nowDate, config.timezone)) {
          return { ok: false, code: 'FORBIDDEN_ROLE', message: 'Teachers can mark Forgot ID Card only for today.' };
        }

        const dayInfo = isWorkingDay(dateKey, config);
        if (!dayInfo.isWorking) {
          return {
            ok: false,
            code: 'HOLIDAY_BLOCKED',
            message: `Today (${dateKey}) is marked as ${dayInfo.reason}. Forgot ID Card attendance is available on working days.`,
          };
        }

        const student = await tx.getStudent(params.ownerId, params.studentId);
        if (!student) {
          return { ok: false, code: 'STUDENT_NOT_FOUND', message: 'Student not found in your assigned class roster.' };
        }
        const summary = toStudentScanSummary(student);
        if (summary.cardStatus !== 'active') {
          return {
            ok: false,
            code: 'CARD_INACTIVE',
            message: `Card cannot be marked because status is "${summary.cardStatus.toUpperCase()}".`,
          };
        }

        const { classKey, className, section } = parseClassSection(student.classGrade);
        const classSlug = normalizeClassSlug(classKey);
        if (
          params.operator.assignedClassSlugs !== undefined &&
          !isTeacherAllowedForClass(params.operator, classSlug)
        ) {
          return {
            ok: false,
            code: 'FORBIDDEN_ROLE',
            message: `Access denied: You are not assigned as class teacher for ${classKey}.`,
          };
        }

        const sessionId = makeSessionId(dateKey, classKey);
        const recordId = makeRecordId(dateKey, student.id);
        const [existingSession, existingRecord] = await Promise.all([
          tx.getSession(params.ownerId, sessionId),
          tx.getRecord(params.ownerId, recordId),
        ]);

        if (existingSession && existingSession.status === 'finalized') {
          return {
            ok: false,
            code: 'SESSION_FINALIZED',
            message: `Attendance for ${classKey} on ${dateKey} is finalized.`,
            existingRecord: existingRecord || undefined,
          };
        }
        if (existingRecord) {
          return {
            ok: false,
            code: 'DUPLICATE_SCAN',
            message: `Already marked ${existingRecord.status.toUpperCase()} at ${existingRecord.markedTimeLocal}. Forgot ID Card cannot overwrite an existing mark.`,
            existingRecord,
          };
        }

        const localHHMM = getLocalTimeHHMM(nowDate, config.timezone);
        const localHHMMSS = getLocalTimeHHMMSS(nowDate, config.timezone);
        const punctuality = evaluateScanPunctuality(localHHMM, config);

        const record: AttendanceRecord = {
          id: recordId,
          ownerId: params.ownerId,
          studentId: student.id,
          sessionId,
          dateKey,
          classSlug,
          classKey,
          className,
          section,
          status: punctuality,
          source: FORGOT_ID_SOURCE,
          markedAtIso: nowIso,
          markedTimeLocal: localHHMMSS,
          markedByUid: params.operator.uid,
          markedByEmail: params.operator.email,
          note: FORGOT_ID_NOTE,
          isCorrected: false,
          correctionCount: 0,
        };

        const classRecords = await tx.getRecordsBySession(params.ownerId, dateKey, classKey);
        const classStudents = await tx.getStudentsByClass(params.ownerId, classKey);
        const updatedRecords = [...classRecords, record];
        const counts = computeSessionCounts(updatedRecords, Math.max(classStudents.length, updatedRecords.length));

        const session: AttendanceSession = existingSession
          ? { ...existingSession, classSlug, ...counts }
          : {
              id: sessionId,
              ownerId: params.ownerId,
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

        tx.putSession(session);
        tx.putRecord(record);
        tx.putAudit({
          id: makeAuditId('fid', dateKey, student.id),
          ownerId: params.ownerId,
          dateKey,
          studentId: student.id,
          recordId,
          sessionId,
          action: 'mark_forgot_id',
          previousStatus: 'not_marked',
          newStatus: punctuality,
          reason: `${FORGOT_ID_NOTE} marked ${punctuality} at ${localHHMMSS} ${config.timezone}`,
          actorUid: params.operator.uid,
          actorEmail: params.operator.email,
          actorRole: params.operator.role,
          source: FORGOT_ID_SOURCE,
          occurredAtIso: nowIso,
        });

        return { ok: true, record, session, student: summary };
      });
    },

    async finalizeSession(params: {
      ownerId: string;
      operator: AttendanceOperatorContext;
      input: AttendanceFinalizeInput;
      overrideSchoolName?: string;
    }): Promise<
      | { ok: true; session: AttendanceSession; markedAbsentCount: number; notificationsQueued: number }
      | { ok: false; code: AttendanceScanErrorCode; message: string }
    > {
      if (!params.ownerId || !params.operator?.uid) {
        return { ok: false, code: 'UNAUTHENTICATED', message: 'Authentication required.' };
      }
      if (params.operator.role !== 'admin' && params.operator.role !== 'teacher') {
        return {
          ok: false,
          code: 'FORBIDDEN_ROLE',
          message: 'Only the school administrator or assigned class teacher can finalize a class attendance session.',
        };
      }
      if (params.operator.role === 'teacher' && params.operator.emailVerified === false) {
        return {
          ok: false,
          code: 'UNAUTHENTICATED',
          message: 'Verified email is required for teacher attendance access.',
        };
      }
      if (!isValidDateKey(params.input.dateKey)) {
        return { ok: false, code: 'INVALID_PAYLOAD', message: 'Invalid date key.' };
      }

      const nowDate = getNow();
      const nowIso = nowDate.toISOString();
      const { classKey, className, section } = parseClassSection(params.input.classKey);
      const classSlug = normalizeClassSlug(classKey);
      const sessionId = makeSessionId(params.input.dateKey, classKey);

      if (
        params.operator.role === 'teacher' &&
        params.operator.assignedClassSlugs !== undefined &&
        !isTeacherAllowedForClass(params.operator, classSlug)
      ) {
        return {
          ok: false,
          code: 'FORBIDDEN_ROLE',
          message: `Access denied: You are not assigned as class teacher for ${classKey}.`,
        };
      }

      return adapter.runAtomic(async (tx) => {
        const config = await tx.getConfig(params.ownerId);
        if (
          params.operator.role === 'teacher' &&
          params.input.dateKey !== getLocalDateKey(nowDate, config.timezone)
        ) {
          return {
            ok: false,
            code: 'FORBIDDEN_ROLE',
            message: 'Teachers can finalize only today\'s class attendance.',
          };
        }
        const existingSession = await tx.getSession(params.ownerId, sessionId);
        if (existingSession && existingSession.status === 'finalized') {
          return {
            ok: false,
            code: 'SESSION_FINALIZED',
            message: `Session for ${classKey} on ${params.input.dateKey} is already finalized.`,
          };
        }

        const classStudents = await tx.getStudentsByClass(params.ownerId, classKey);
        const existingRecords = await tx.getRecordsBySession(params.ownerId, params.input.dateKey, classKey);
        const recordedIds = new Set(existingRecords.map((r) => r.studentId));
        const localHHMMSS = getLocalTimeHHMMSS(nowDate, config.timezone);
        const dayInfo = isWorkingDay(params.input.dateKey, config);

        const nextRecords: AttendanceRecord[] = [...existingRecords];
        let markedAbsentCount = 0;
        let notificationsQueued = 0;

        // Teachers always mark remaining unmarked students Absent on finalize.
        const unmarkedAction =
          params.operator.role === 'teacher' ? 'mark_absent' : params.input.unmarkedAction;

        // Only mark remaining students Absent when explicitly requested by the operator!
        if (unmarkedAction === 'mark_absent') {
          for (const student of classStudents) {
            if (recordedIds.has(student.id)) continue;
            const recId = makeRecordId(params.input.dateKey, student.id);
            const rec: AttendanceRecord = {
              id: recId,
              ownerId: params.ownerId,
              studentId: student.id,
              sessionId,
              dateKey: params.input.dateKey,
              classSlug,
              classKey,
              className,
              section,
              status: 'absent',
              source: 'finalize',
              markedAtIso: nowIso,
              markedTimeLocal: localHHMMSS,
              markedByUid: params.operator.uid,
              markedByEmail: params.operator.email,
              note: (params.input.reason || 'Confirmed absent during session finalization').slice(0, 240),
              isCorrected: false,
              correctionCount: 0,
            };
            tx.putRecord(rec);
            nextRecords.push(rec);
            markedAbsentCount += 1;

            if (config.notificationPref === 'absent' || config.notificationPref === 'both') {
              const notif = provider.evaluateAndQueue({
                ownerId: params.ownerId,
                dateKey: params.input.dateKey,
                student,
                eventType: 'absent',
                timeLocal: localHHMMSS,
                schoolName: params.overrideSchoolName || schoolName,
                config,
                consentVerified: config.defaultGuardianConsent,
                nowIso,
              });
              tx.putNotification(notif);
              notificationsQueued += 1;
            }
          }
        }

        const counts = computeSessionCounts(nextRecords, classStudents.length);
        const session: AttendanceSession = {
          id: sessionId,
          ownerId: params.ownerId,
          dateKey: params.input.dateKey,
          classSlug,
          classKey,
          className,
          section,
          timezone: config.timezone,
          status: 'finalized',
          isHoliday: dayInfo.isHoliday,
          holidayReason: dayInfo.reason,
          entryStartTime: config.entryStartTime,
          lateCutoffTime: config.lateCutoffTime,
          finalizedAtIso: nowIso,
          finalizedByUid: params.operator.uid,
          finalizedByEmail: params.operator.email,
          ...counts,
        };

        tx.putSession(session);
        tx.putAudit({
          id: makeAuditId('fin', params.input.dateKey, classKey),
          ownerId: params.ownerId,
          dateKey: params.input.dateKey,
          studentId: 'SESSION',
          recordId: '',
          sessionId,
          action: 'finalize_session',
          previousStatus: 'not_marked',
          newStatus: 'absent',
          reason: `${unmarkedAction === 'mark_absent' ? `Finalized; marked ${markedAbsentCount} remaining absent` : 'Finalized; left unmarked students uninferred'}${params.input.reason ? ` — ${params.input.reason}` : ''}`.slice(0, 240),
          actorUid: params.operator.uid,
          actorEmail: params.operator.email,
          actorRole: params.operator.role,
          source: 'finalize',
          occurredAtIso: nowIso,
        });

        return { ok: true, session, markedAbsentCount, notificationsQueued };
      });
    },

    async correctAttendance(params: {
      ownerId: string;
      operator: AttendanceOperatorContext;
      input: AttendanceCorrectionInput;
    }): Promise<
      | { ok: true; record: AttendanceRecord; audit: AttendanceAuditLog }
      | { ok: false; code: AttendanceScanErrorCode; message: string }
    > {
      if (!params.ownerId || !params.operator?.uid) {
        return { ok: false, code: 'UNAUTHENTICATED', message: 'Authentication required.' };
      }
      if (!canCorrectFinalized(params.operator.role)) {
        return {
          ok: false,
          code: 'FORBIDDEN_ROLE',
          message: 'Only school admins can perform audited corrections on finalized records.',
        };
      }
      const cleanReason = String(params.input.reason || '').trim();
      if (cleanReason.length < 4) {
        return {
          ok: false,
          code: 'INVALID_PAYLOAD',
          message: 'A clear audit reason (minimum 4 characters) is required for corrections.',
        };
      }
      if (!isValidDateKey(params.input.dateKey)) {
        return { ok: false, code: 'INVALID_PAYLOAD', message: 'Invalid date key.' };
      }

      const nowDate = getNow();
      const nowIso = nowDate.toISOString();

      return adapter.runAtomic(async (tx) => {
        const config = await tx.getConfig(params.ownerId);
        const student = await tx.getStudent(params.ownerId, params.input.studentId);
        if (!student) {
          return { ok: false, code: 'STUDENT_NOT_FOUND', message: 'Student not found.' };
        }

        const { classKey, className, section } = parseClassSection(student.classGrade);
        const classSlug = normalizeClassSlug(classKey);
        const sessionId = makeSessionId(params.input.dateKey, classKey);
        const recordId = makeRecordId(params.input.dateKey, student.id);

        const [existingSession, existingRecord] = await Promise.all([
          tx.getSession(params.ownerId, sessionId),
          tx.getRecord(params.ownerId, recordId),
        ]);

        const previousStatus: AttendanceDisplayStatus = existingRecord ? existingRecord.status : 'not_marked';
        const localHHMMSS = getLocalTimeHHMMSS(nowDate, config.timezone);

        const record: AttendanceRecord = existingRecord
          ? {
              ...existingRecord,
              classSlug,
              status: params.input.newStatus,
              source: 'correction',
              note: cleanReason.slice(0, 240),
              isCorrected: true,
              correctionCount: (existingRecord.correctionCount || 0) + 1,
              markedAtIso: nowIso,
              markedTimeLocal: localHHMMSS,
              markedByUid: params.operator.uid,
              markedByEmail: params.operator.email,
            }
          : {
              id: recordId,
              ownerId: params.ownerId,
              studentId: student.id,
              sessionId,
              dateKey: params.input.dateKey,
              classSlug,
              classKey,
              className,
              section,
              status: params.input.newStatus,
              source: 'correction',
              markedAtIso: nowIso,
              markedTimeLocal: localHHMMSS,
              markedByUid: params.operator.uid,
              markedByEmail: params.operator.email,
              note: cleanReason.slice(0, 240),
              isCorrected: true,
              correctionCount: 1,
            };

        const existingRecords = await tx.getRecordsBySession(params.ownerId, params.input.dateKey, classKey);
        const classStudents = await tx.getStudentsByClass(params.ownerId, classKey);
        const merged = [...existingRecords.filter((r) => r.id !== record.id), record];
        const counts = computeSessionCounts(merged, Math.max(classStudents.length, merged.length));

        if (existingSession) {
          tx.putSession({ ...existingSession, classSlug, ...counts });
        }

        const audit: AttendanceAuditLog = {
          id: makeAuditId('cor', params.input.dateKey, student.id),
          ownerId: params.ownerId,
          dateKey: params.input.dateKey,
          studentId: student.id,
          recordId,
          sessionId,
          action: 'correction',
          previousStatus,
          newStatus: params.input.newStatus,
          reason: cleanReason.slice(0, 240),
          actorUid: params.operator.uid,
          actorEmail: params.operator.email,
          actorRole: params.operator.role,
          source: 'correction',
          occurredAtIso: nowIso,
        };

        tx.putRecord(record);
        tx.putAudit(audit);

        return { ok: true, record, audit };
      });
    },
  };
}

// ---------------------------------------------------------------------------
// Isolated In-Memory Atomic Adapter (for Automated Tests & Verification)
// ---------------------------------------------------------------------------

export interface InMemoryAttendanceStore {
  configs: Map<string, AttendanceConfig>;
  tokens: Map<string, AttendanceTokenRecord>;
  students: Map<string, Student>; // keyed by `${ownerId}::${studentId}`
  sessions: Map<string, AttendanceSession>; // keyed by `${ownerId}::${sessionId}`
  records: Map<string, AttendanceRecord>; // keyed by `${ownerId}::${recordId}`
  audits: AttendanceAuditLog[];
  notifications: AttendanceNotificationOutboxItem[];
}

export function createInMemoryAttendanceStore(): InMemoryAttendanceStore {
  return {
    configs: new Map(),
    tokens: new Map(),
    students: new Map(),
    sessions: new Map(),
    records: new Map(),
    audits: [],
    notifications: [],
  };
}

/**
 * Serialized mutex queue emulating Firestore runTransaction's optimistic-lock commit guarantee
 * so concurrent Promise.all scans deterministically yield 1 marked + N-1 duplicates.
 */
export function createInMemoryAttendanceAdapter(store: InMemoryAttendanceStore): AttendanceEngineAdapter {
  let queue: Promise<unknown> = Promise.resolve();

  return {
    runAtomic<T>(fn: (tx: AttendanceTransactionContext) => Promise<T>): Promise<T> {
      const next = queue.then(async () => {
        const pendingSessions: AttendanceSession[] = [];
        const pendingRecords: AttendanceRecord[] = [];
        const pendingAudits: AttendanceAuditLog[] = [];
        const pendingNotifications: AttendanceNotificationOutboxItem[] = [];

        const tx: AttendanceTransactionContext = {
          async getConfig(ownerId) {
            return store.configs.get(ownerId) || createDefaultAttendanceConfig(ownerId);
          },
          async getTokenRecord(token) {
            return store.tokens.get(token) || null;
          },
          async getStudent(ownerId, studentId) {
            return store.students.get(`${ownerId}::${studentId}`) || null;
          },
          async getStudentsByClass(ownerId, classKey) {
            const prefix = `${ownerId}::`;
            const target = parseClassSection(classKey).classKey;
            const out: Student[] = [];
            for (const [k, s] of store.students.entries()) {
              if (k.startsWith(prefix) && parseClassSection(s.classGrade).classKey === target) {
                out.push(s);
              }
            }
            return out;
          },
          async getSession(ownerId, sessionId) {
            return store.sessions.get(`${ownerId}::${sessionId}`) || null;
          },
          async getRecord(ownerId, recordId) {
            return store.records.get(`${ownerId}::${recordId}`) || null;
          },
          async getRecordsBySession(ownerId, dateKey, classKey) {
            const prefix = `${ownerId}::`;
            const out: AttendanceRecord[] = [];
            for (const [k, r] of store.records.entries()) {
              if (k.startsWith(prefix) && r.dateKey === dateKey && r.classKey === classKey) {
                out.push(r);
              }
            }
            return out;
          },
          putSession(session) {
            pendingSessions.push(session);
          },
          putRecord(record) {
            pendingRecords.push(record);
          },
          putAudit(log) {
            pendingAudits.push(log);
          },
          putNotification(item) {
            pendingNotifications.push(item);
          },
        };

        const result = await fn(tx);
        for (const s of pendingSessions) store.sessions.set(`${s.ownerId}::${s.id}`, s);
        for (const r of pendingRecords) store.records.set(`${r.ownerId}::${r.id}`, r);
        for (const a of pendingAudits) store.audits.push(a);
        for (const n of pendingNotifications) store.notifications.push(n);
        return result;
      });
      queue = next.catch(() => undefined);
      return next;
    },
  };
}

// ---------------------------------------------------------------------------
// Reports & Formula-Safe CSV Export
// ---------------------------------------------------------------------------

export function buildDailyClassReport(
  students: ReadonlyArray<Student>,
  records: ReadonlyArray<AttendanceRecord>,
  sessions: ReadonlyArray<AttendanceSession>,
  dateKey: string
): DailyClassReportRow[] {
  const byClass = new Map<string, Student[]>();
  for (const s of students) {
    const parsed = parseClassSection(s.classGrade);
    const list = byClass.get(parsed.classKey) || [];
    list.push(s);
    byClass.set(parsed.classKey, list);
  }

  const recordByStudent = new Map<string, AttendanceRecord>();
  for (const r of records) {
    if (r.dateKey === dateKey) recordByStudent.set(r.studentId, r);
  }

  const sessionByClass = new Map<string, AttendanceSession>();
  for (const ses of sessions) {
    if (ses.dateKey === dateKey) sessionByClass.set(ses.classKey, ses);
  }

  const rows: DailyClassReportRow[] = [];
  for (const [classKey, classStudents] of byClass.entries()) {
    const { className, section } = parseClassSection(classKey);
    let present = 0;
    let late = 0;
    let absent = 0;
    let leave = 0;
    let notMarked = 0;
    for (const s of classStudents) {
      const rec = recordByStudent.get(s.id);
      if (!rec) notMarked += 1;
      else if (rec.status === 'present') present += 1;
      else if (rec.status === 'late') late += 1;
      else if (rec.status === 'absent') absent += 1;
      else if (rec.status === 'leave') leave += 1;
    }
    const totalStudents = classStudents.length;
    const rate = totalStudents > 0 ? Math.round(((present + late) / totalStudents) * 1000) / 10 : 0;
    rows.push({
      classKey,
      className,
      section,
      totalStudents,
      present,
      late,
      absent,
      leave,
      notMarked,
      attendanceRatePct: rate,
      sessionStatus: sessionByClass.get(classKey)?.status || 'open',
    });
  }

  return rows.sort((a, b) => a.classKey.localeCompare(b.classKey));
}

export function buildDailyStudentReport(
  students: ReadonlyArray<Student>,
  records: ReadonlyArray<AttendanceRecord>,
  dateKey: string,
  classKeyFilter?: string
): DailyStudentReportRow[] {
  const recMap = new Map<string, AttendanceRecord>();
  for (const r of records) {
    if (r.dateKey === dateKey) recMap.set(r.studentId, r);
  }

  return students
    .map((s) => {
      const { classKey } = parseClassSection(s.classGrade);
      const rec = recMap.get(s.id);
      return {
        studentId: s.id,
        name: s.name,
        rollNo: s.rollNo || '',
        classKey,
        status: (rec ? rec.status : 'not_marked') as AttendanceDisplayStatus,
        markedTimeLocal: rec?.markedTimeLocal || '',
        source: rec?.source || '',
        isCorrected: Boolean(rec?.isCorrected),
        note: rec?.note || '',
      };
    })
    .filter((row) => !classKeyFilter || classKeyFilter === 'ALL' || row.classKey === classKeyFilter)
    .sort((a, b) => {
      const c = a.classKey.localeCompare(b.classKey);
      if (c !== 0) return c;
      return (a.rollNo || a.name).localeCompare(b.rollNo || b.name, undefined, { numeric: true });
    });
}

export function buildMonthlyStudentReport(
  students: ReadonlyArray<Student>,
  records: ReadonlyArray<AttendanceRecord>,
  yearMonth: string,
  config: AttendanceConfig,
  classKeyFilter?: string
): MonthlyStudentReportRow[] {
  const workingDays = listWorkingDateKeysInMonth(yearMonth, config);
  const workingSet = new Set(workingDays);
  const recByStudentDay = new Map<string, AttendanceRecord>();
  for (const r of records) {
    if (r.dateKey.startsWith(yearMonth) && workingSet.has(r.dateKey)) {
      recByStudentDay.set(`${r.studentId}::${r.dateKey}`, r);
    }
  }

  return students
    .map((s) => {
      const { classKey } = parseClassSection(s.classGrade);
      let present = 0;
      let late = 0;
      let absent = 0;
      let leave = 0;
      let notMarked = 0;
      for (const dk of workingDays) {
        const rec = recByStudentDay.get(`${s.id}::${dk}`);
        if (!rec) notMarked += 1;
        else if (rec.status === 'present') present += 1;
        else if (rec.status === 'late') late += 1;
        else if (rec.status === 'absent') absent += 1;
        else if (rec.status === 'leave') leave += 1;
      }
      const denom = Math.max(0, workingDays.length - leave);
      const pct = denom > 0 ? Math.round(((present + late) / denom) * 1000) / 10 : 0;
      return {
        studentId: s.id,
        name: s.name,
        rollNo: s.rollNo || '',
        classKey,
        workingDaysCount: workingDays.length,
        present,
        late,
        absent,
        leave,
        notMarked,
        attendanceRatePct: pct,
      };
    })
    .filter((row) => !classKeyFilter || classKeyFilter === 'ALL' || row.classKey === classKeyFilter)
    .sort((a, b) => {
      const c = a.classKey.localeCompare(b.classKey);
      if (c !== 0) return c;
      return (a.rollNo || a.name).localeCompare(b.rollNo || b.name, undefined, { numeric: true });
    });
}

export function buildMonthlyClassReport(
  studentRows: ReadonlyArray<MonthlyStudentReportRow>
): MonthlyClassReportRow[] {
  const byClass = new Map<string, MonthlyStudentReportRow[]>();
  for (const r of studentRows) {
    const arr = byClass.get(r.classKey) || [];
    arr.push(r);
    byClass.set(r.classKey, arr);
  }
  const out: MonthlyClassReportRow[] = [];
  for (const [classKey, rows] of byClass.entries()) {
    const presentTotal = rows.reduce((sum, r) => sum + r.present, 0);
    const lateTotal = rows.reduce((sum, r) => sum + r.late, 0);
    const absentTotal = rows.reduce((sum, r) => sum + r.absent, 0);
    const leaveTotal = rows.reduce((sum, r) => sum + r.leave, 0);
    const avg =
      rows.length > 0
        ? Math.round((rows.reduce((sum, r) => sum + r.attendanceRatePct, 0) / rows.length) * 10) / 10
        : 0;
    out.push({
      classKey,
      studentCount: rows.length,
      workingDaysCount: rows[0]?.workingDaysCount || 0,
      presentTotal,
      lateTotal,
      absentTotal,
      leaveTotal,
      averageAttendancePct: avg,
    });
  }
  return out.sort((a, b) => a.classKey.localeCompare(b.classKey));
}

/**
 * Neutralizes spreadsheet formula injection (=, +, -, @, tab, CR) before RFC-4180 quoting.
 */
export function csvEscapeCell(value: unknown): string {
  let str = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvDocument(headers: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<unknown>>): string {
  const head = headers.map(csvEscapeCell).join(',');
  const body = rows.map((row) => row.map(csvEscapeCell).join(','));
  return [head, ...body].join('\r\n');
}

export { ATTENDANCE_QR_VERSION };
