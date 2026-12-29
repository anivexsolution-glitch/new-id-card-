import type { AttendanceConfig } from '../types/attendance';
import type {
  WhatsAppAttendanceStatus,
  WhatsAppNotificationMode,
  WhatsAppNotificationType,
  WhatsAppSchoolSettings,
} from '../types/whatsapp';
import { sanitizeAttDocId } from './attendanceCore';

export const DEFAULT_WHATSAPP_MODE: WhatsAppNotificationMode = 'both';

export function isWhatsAppNotificationMode(value: unknown): value is WhatsAppNotificationMode {
  return value === 'present_only' || value === 'absent_only' || value === 'both';
}

export function notificationTypeForStatus(
  status: WhatsAppAttendanceStatus
): WhatsAppNotificationType {
  return status === 'absent' ? 'absent' : 'present';
}

export function shouldSendWhatsAppForMode(
  enabled: boolean,
  mode: WhatsAppNotificationMode,
  status: WhatsAppAttendanceStatus
): boolean {
  if (!enabled) return false;
  if (mode === 'both') return status === 'present' || status === 'late' || status === 'absent';
  if (mode === 'present_only') return status === 'present' || status === 'late';
  if (mode === 'absent_only') return status === 'absent';
  return false;
}

export function whatsappChatHref(raw: string): string | null {
  const normalized = normalizeIndianWhatsAppPhone(raw);
  if (normalized) return `https://wa.me/${normalized}`;
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10) return `https://wa.me/91${digits}`;
  if (digits.length >= 11 && digits.length <= 15) return `https://wa.me/${digits}`;
  return null;
}

export function normalizeIndianWhatsAppPhone(raw: string): string | null {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]/.test(digits.slice(1))) {
    return `91${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) {
    return digits;
  }
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return null;
}

export function makeWhatsAppLogId(
  schoolId: string,
  attendanceDate: string,
  studentId: string,
  notificationType: WhatsAppNotificationType
): string {
  const school = sanitizeAttDocId(schoolId, 'sch').slice(0, 40);
  const compact = String(attendanceDate || '').replace(/-/g, '').slice(0, 8);
  const student = sanitizeAttDocId(studentId, 'std').slice(0, 48);
  return sanitizeAttDocId(`wa_${school}_${compact}_${student}_${notificationType}`, 'wa').slice(0, 128);
}

export function buildWhatsAppMessagePreview(params: {
  studentName: string;
  className: string;
  attendanceStatus: WhatsAppAttendanceStatus;
  attendanceDate: string;
  markedTimeLocal: string;
  schoolName: string;
  senderLabel?: string;
}): string {
  const statusLabel =
    params.attendanceStatus === 'late'
      ? 'Late'
      : params.attendanceStatus === 'absent'
        ? 'Absent'
        : 'Present';
  const school = String(params.senderLabel || params.schoolName || 'School').trim() || 'School';
  const time = String(params.markedTimeLocal || '').trim();
  const when = time ? `${params.attendanceDate} ${time}` : params.attendanceDate;
  return `${params.studentName} (${params.className}) was marked ${statusLabel} on ${when} at ${school}.`;
}

export function defaultWhatsAppSchoolSettings(
  schoolId: string,
  schoolName = 'School'
): WhatsAppSchoolSettings {
  return {
    schoolId,
    schoolName: String(schoolName || 'School').trim().slice(0, 180) || 'School',
    enabled: false,
    mode: DEFAULT_WHATSAPP_MODE,
    senderLabel: '',
    templatePresent: '',
    templateAbsent: '',
    updatedAtIso: '',
  };
}

export function whatsappSettingsFromConfig(
  schoolId: string,
  schoolName: string,
  config: Pick<
    AttendanceConfig,
    | 'whatsappEnabled'
    | 'whatsappMode'
    | 'whatsappSenderLabel'
    | 'whatsappTemplatePresent'
    | 'whatsappTemplateAbsent'
  >
): WhatsAppSchoolSettings {
  return {
    schoolId,
    schoolName: String(schoolName || 'School').trim().slice(0, 180) || 'School',
    enabled: Boolean(config.whatsappEnabled),
    mode: isWhatsAppNotificationMode(config.whatsappMode) ? config.whatsappMode : DEFAULT_WHATSAPP_MODE,
    senderLabel: String(config.whatsappSenderLabel || '').trim().slice(0, 80),
    templatePresent: String(config.whatsappTemplatePresent || '').trim().slice(0, 80),
    templateAbsent: String(config.whatsappTemplateAbsent || '').trim().slice(0, 80),
    updatedAtIso: new Date().toISOString(),
  };
}

export function hydrateWhatsAppSchoolSettings(
  schoolId: string,
  raw: Record<string, unknown> | undefined
): WhatsAppSchoolSettings {
  const base = defaultWhatsAppSchoolSettings(schoolId);
  if (!raw) return base;
  return {
    schoolId,
    schoolName:
      typeof raw.schoolName === 'string' && raw.schoolName.trim()
        ? raw.schoolName.trim().slice(0, 180)
        : base.schoolName,
    enabled: raw.enabled === true,
    mode: isWhatsAppNotificationMode(raw.mode) ? raw.mode : base.mode,
    senderLabel: typeof raw.senderLabel === 'string' ? raw.senderLabel.slice(0, 80) : '',
    templatePresent: typeof raw.templatePresent === 'string' ? raw.templatePresent.slice(0, 80) : '',
    templateAbsent: typeof raw.templateAbsent === 'string' ? raw.templateAbsent.slice(0, 80) : '',
    updatedAtIso: typeof raw.updatedAtIso === 'string' ? raw.updatedAtIso : '',
  };
}
