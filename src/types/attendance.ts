export type AttendanceStatus = 'present' | 'late' | 'absent' | 'leave';

export type AttendanceDisplayStatus = AttendanceStatus | 'not_marked';

export type AttendanceSource =
  | 'qr_camera'
  | 'qr_usb'
  | 'qr_image'
  | 'qr_manual'
  | 'manual'
  | 'finalize'
  | 'correction'
  | 'forgot_id';

export type AttendanceRole = 'admin' | 'teacher' | 'operator';

export type AttendanceNotificationPref = 'off' | 'present' | 'absent' | 'both';

export type WhatsAppNotificationMode = 'present_only' | 'absent_only' | 'both';

export type AttendanceDeliveryStatus =
  | 'simulated_queued'
  | 'simulated_delivered'
  | 'skipped_no_consent'
  | 'skipped_pref_off'
  | 'skipped_no_contact';

export type AttendanceCalendarEventType = 'holiday' | 'exam' | 'half_day';

export interface AttendanceHoliday {
  dateKey: string; // YYYY-MM-DD
  label: string;
  type?: AttendanceCalendarEventType; // Legacy configs omit this and are treated as holidays
}

export interface AttendanceConfig {
  ownerId: string;
  timezone: string; // Default: 'Asia/Kolkata'
  workingDays: number[]; // 0=Sun .. 6=Sat, default [1,2,3,4,5,6]
  holidays: AttendanceHoliday[];
  entryStartTime: string; // HH:MM (24h local), default '07:30'
  lateCutoffTime: string; // HH:MM (24h local), default '08:15'
  autoPresentEnabled: boolean;
  autoAbsentEnabled: boolean;
  autoAbsentCutoffTime: string; // HH:MM (24h local school timezone), default '11:00'
  allowManualAttendance: boolean;
  notificationPref: AttendanceNotificationPref;
  guardianConsentRequired: boolean;
  defaultGuardianConsent: boolean;
  includeTeacherPhotos?: boolean; // Optional: include portrait in minimal teacher roster projection
  whatsappEnabled: boolean;
  whatsappMode: WhatsAppNotificationMode;
  whatsappSenderLabel: string;
  whatsappTemplatePresent: string;
  whatsappTemplateAbsent: string;
  updatedAtIso: string;
}

export interface AttendanceSession {
  id: string; // ses_YYYYMMDD_<classSlug>
  ownerId: string;
  dateKey: string; // YYYY-MM-DD
  classSlug?: string; // Deterministic normalized class+section slug
  classKey: string; // Normalized classGrade label, e.g. 'Class 10 - A'
  className: string;
  section: string;
  timezone: string;
  status: 'open' | 'finalized';
  isHoliday: boolean;
  holidayReason: string;
  entryStartTime: string;
  lateCutoffTime: string;
  finalizedAtIso: string;
  finalizedByUid: string;
  finalizedByEmail: string;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  leaveCount: number;
  totalStudents: number;
}

export interface AttendanceRecord {
  id: string; // att_YYYYMMDD_<safeStudentId>
  ownerId: string;
  studentId: string;
  sessionId: string;
  dateKey: string; // YYYY-MM-DD
  classSlug?: string; // Deterministic normalized class+section slug
  classKey: string;
  className: string;
  section: string;
  status: AttendanceStatus;
  source: AttendanceSource;
  markedAtIso: string;
  markedTimeLocal: string; // HH:MM:SS in configured timezone
  markedByUid: string;
  markedByEmail: string;
  note: string;
  isCorrected: boolean;
  correctionCount: number;
}

export type AttendanceAuditAction =
  | 'mark_qr'
  | 'mark_manual'
  | 'mark_forgot_id'
  | 'finalize_session'
  | 'correction'
  | 'config_update'
  | 'holiday_update'
  | 'operator_update'
  | 'teacher_invited'
  | 'teacher_accepted'
  | 'teacher_approved'
  | 'teacher_rejected'
  | 'teacher_assigned'
  | 'teacher_reassigned'
  | 'teacher_revoked'
  | 'projection_synced'
  | 'notification_simulated';

export interface AttendanceAuditLog {
  id: string;
  ownerId: string;
  dateKey: string;
  studentId: string;
  recordId: string;
  sessionId: string;
  action: AttendanceAuditAction;
  previousStatus: AttendanceDisplayStatus | '';
  newStatus: AttendanceDisplayStatus | '';
  reason: string;
  actorUid: string;
  actorEmail: string;
  actorRole: AttendanceRole;
  source: string;
  occurredAtIso: string;
}

export interface AttendanceNotificationOutboxItem {
  id: string;
  ownerId: string;
  dateKey: string;
  studentId: string;
  studentName: string;
  eventType: 'present' | 'late' | 'absent';
  channel: 'simulated_whatsapp';
  deliveryStatus: AttendanceDeliveryStatus;
  maskedRecipient: string;
  consentVerified: boolean;
  templateSummary: string;
  providerStatus: 'NOT_CONNECTED';
  createdAtIso: string;
}

export interface AttendanceOperator {
  uid: string;
  ownerId: string;
  email: string;
  displayName: string;
  role: AttendanceRole;
  active: boolean;
  addedAtIso: string;
}

export interface AttendanceOperatorContext {
  uid: string;
  email: string;
  role: AttendanceRole;
  emailVerified?: boolean;
  assignedClassSlugs?: string[];
}

export type SchoolWorkspaceAccessMode = 'admin' | 'teacher';

export interface TeacherInvite {
  inviteCode: string; // CSPRNG opaque single-use code (32-64 chars)
  ownerId: string;
  schoolName: string;
  emailLower: string; // Verified lowercase email required to redeem
  displayName: string;
  role: 'teacher';
  intendedClassSlugs: string[]; // Bounded <= 25 class slugs intended at invite time
  status: 'pending' | 'accepted' | 'revoked';
  acceptedByUid: string;
  acceptedAtIso: string;
  expiresAtIso: string; // Display mirror of authoritative Firestore Timestamp expiresAt
  createdByUid: string;
  createdAtIso: string;
}

export type TeacherMembershipStatus = 'pending' | 'active' | 'rejected' | 'revoked';

export type TeacherJoinMethod = 'invite' | 'school_code';

export interface TeacherMembership {
  uid: string;
  ownerId: string;
  inviteCode: string;
  schoolCodeLower?: string;
  subject?: string;
  joinMethod?: TeacherJoinMethod;
  email: string;
  emailLower: string;
  displayName: string;
  role: 'teacher';
  status: TeacherMembershipStatus;
  requestedClassSlugs?: string[]; // Immutable copy of invite's intendedClassSlugs (cannot be forged)
  joinedAtIso: string;
  reviewedAtIso?: string;
  reviewedByUid?: string;
  reviewNote?: string;
}

export interface TeacherDirectoryEntry {
  uid: string;
  ownerId: string;
  schoolName: string;
  inviteCode: string;
  schoolCodeLower?: string;
  subject?: string;
  joinMethod?: TeacherJoinMethod;
  emailLower: string;
  status: TeacherMembershipStatus;
  joinedAtIso: string;
}

export interface ClassTeacherAssignment {
  classSlug: string; // Deterministic doc ID — guarantees ONE class teacher per class+section
  classKey: string;
  className: string;
  section: string;
  ownerId: string;
  teacherUid: string; // Bound Auth UID once accepted ('' when pending invite)
  teacherEmailLower: string;
  teacherName: string;
  inviteCode: string;
  status: 'active' | 'pending' | 'revoked';
  assignedAtIso: string;
  assignedByUid: string;
}

/**
 * Assigned-class student projection for class teachers.
 * Includes the contact fields a class teacher needs on the student detail card.
 * Address, DOB, blood group, emergency contact, and opaque QR tokens stay excluded.
 */
export interface TeacherRosterEntry {
  studentId: string;
  ownerId: string;
  classSlug: string;
  classKey: string;
  className: string;
  section: string;
  name: string;
  rollNo: string;
  idCardNumber: string;
  cardStatus: 'active' | 'lost' | 'expired' | 'suspended';
  photoUrl: string;
  tokenStatus: 'active' | 'revoked';
  fatherName: string;
  motherName: string;
  contactNumber: string;
  dob?: string;
  bloodGroup?: string;
  address?: string;
  emergencyContact?: string;
  session?: string;
  admissionNo?: string;
}

/**
 * Minimal non-PII QR lookup mapping for teachers (mirrors existing opaque token strings
 * without modifying /attendanceTokens or rotating any existing tokens).
 */
export interface TeacherQrTokenEntry {
  token: string;
  ownerId: string;
  studentId: string;
  classSlug: string;
  status: 'active' | 'revoked';
}

/**
 * Minimal non-PII school schedule projection readable by active teachers
 * (keeps notification preferences and delivery logs strictly admin-only).
 */
export interface TeacherScheduleDoc {
  ownerId: string;
  schoolName: string;
  timezone: string;
  workingDays: number[];
  holidays: AttendanceHoliday[];
  entryStartTime: string;
  lateCutoffTime: string;
  autoAbsentEnabled: boolean;
  autoAbsentCutoffTime: string;
  allowManualAttendance: boolean;
  updatedAtIso: string;
}

export interface StudentScanSummary {
  id: string;
  name: string;
  classGrade: string;
  section: string;
  rollNo: string;
  idCardNumber: string;
  photoUrl: string;
  cardStatus: 'active' | 'lost' | 'expired' | 'suspended';
}

export type AttendanceScanErrorCode =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN_ROLE'
  | 'INVALID_PAYLOAD'
  | 'UNSUPPORTED_VERSION'
  | 'TOKEN_NOT_FOUND'
  | 'CROSS_TENANT_DENIED'
  | 'TOKEN_REVOKED'
  | 'STUDENT_NOT_FOUND'
  | 'CARD_INACTIVE'
  | 'SESSION_FINALIZED'
  | 'DUPLICATE_SCAN'
  | 'HOLIDAY_BLOCKED'
  | 'STORAGE_ERROR';

export interface AttendanceScanResultOk {
  ok: true;
  outcome: 'marked';
  status: 'present' | 'late';
  record: AttendanceRecord;
  student: StudentScanSummary;
  isHolidayWarning: boolean;
  holidayReason: string;
  simulatedNotification: AttendanceNotificationOutboxItem | null;
}

export interface AttendanceScanResultError {
  ok: false;
  code: AttendanceScanErrorCode;
  message: string;
  existingRecord?: AttendanceRecord;
  student?: StudentScanSummary;
}

export type AttendanceScanResult = AttendanceScanResultOk | AttendanceScanResultError;

export interface AttendanceFinalizeInput {
  dateKey: string;
  classKey: string;
  unmarkedAction: 'mark_absent' | 'keep_not_marked';
  reason?: string;
}

export interface AttendanceCorrectionInput {
  studentId: string;
  dateKey: string;
  newStatus: AttendanceStatus;
  reason: string;
}

export interface DailyClassReportRow {
  classKey: string;
  className: string;
  section: string;
  totalStudents: number;
  present: number;
  late: number;
  absent: number;
  leave: number;
  notMarked: number;
  attendanceRatePct: number;
  sessionStatus: 'open' | 'finalized';
}

export interface DailyStudentReportRow {
  studentId: string;
  name: string;
  rollNo: string;
  classKey: string;
  status: AttendanceDisplayStatus;
  markedTimeLocal: string;
  source: string;
  isCorrected: boolean;
  note: string;
}

export interface MonthlyStudentReportRow {
  studentId: string;
  name: string;
  rollNo: string;
  classKey: string;
  workingDaysCount: number;
  present: number;
  late: number;
  absent: number;
  leave: number;
  notMarked: number;
  attendanceRatePct: number;
}

export interface MonthlyClassReportRow {
  classKey: string;
  studentCount: number;
  workingDaysCount: number;
  presentTotal: number;
  lateTotal: number;
  absentTotal: number;
  leaveTotal: number;
  averageAttendancePct: number;
}
