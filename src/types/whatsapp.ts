export type WhatsAppNotificationMode = 'present_only' | 'absent_only' | 'both';

export type WhatsAppAttendanceStatus = 'present' | 'late' | 'absent';

export type WhatsAppNotificationType = 'present' | 'absent';

export type WhatsAppDeliveryStatus = 'sent' | 'failed' | 'not_configured';

export interface WhatsAppSchoolSettings {
  schoolId: string;
  schoolName: string;
  enabled: boolean;
  mode: WhatsAppNotificationMode;
  senderLabel: string;
  templatePresent: string;
  templateAbsent: string;
  updatedAtIso: string;
}

export interface WhatsAppNotificationLog {
  id: string;
  schoolId: string;
  schoolName: string;
  studentId: string;
  studentName: string;
  className: string;
  rollNumber: string;
  parentPhone: string;
  attendanceDate: string;
  attendanceStatus: WhatsAppAttendanceStatus;
  notificationType: WhatsAppNotificationType;
  messageText: string;
  templateName: string;
  deliveryStatus: WhatsAppDeliveryStatus;
  metaMessageId: string;
  errorMessage: string;
  triggeredByUid: string;
  createdAtIso: string;
}

export interface WhatsAppApiStatus {
  ok: boolean;
  configured: boolean;
  apiVersion: string;
  templatePresent: string;
  templateAbsent: string;
  templateLang: string;
  error?: string;
}

export interface WhatsAppSendRequest {
  action: 'send' | 'test';
  schoolId: string;
  schoolName: string;
  studentId: string;
  studentName: string;
  className: string;
  rollNumber: string;
  parentPhone: string;
  attendanceDate: string;
  attendanceStatus: WhatsAppAttendanceStatus;
  notificationType: WhatsAppNotificationType;
  markedTimeLocal: string;
  templateName?: string;
  senderLabel?: string;
}

export interface WhatsAppSendResponse {
  ok: boolean;
  status: WhatsAppDeliveryStatus | 'skipped' | 'unauthorized' | 'invalid_phone' | 'disabled';
  error?: string;
  metaMessageId?: string;
  templateName?: string;
  messageText?: string;
  parentPhone?: string;
}
