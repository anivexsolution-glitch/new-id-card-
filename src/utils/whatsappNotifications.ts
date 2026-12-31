import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { TEACHER_ANDROID } from '../teacherAndroid';
import type { AttendanceConfig } from '../types/attendance';
import type {
  WhatsAppApiStatus,
  WhatsAppNotificationLog,
  WhatsAppSchoolSettings,
  WhatsAppSendRequest,
  WhatsAppSendResponse,
} from '../types/whatsapp';
import {
  buildWhatsAppMessagePreview,
  defaultWhatsAppSchoolSettings,
  hydrateWhatsAppSchoolSettings,
  makeWhatsAppLogId,
  normalizeIndianWhatsAppPhone,
  notificationTypeForStatus,
  shouldSendWhatsAppForMode,
  whatsappSettingsFromConfig,
} from './whatsappCore';
import { getLocalDateKey } from './attendanceCore';

const SETTINGS_COLLECTION = 'whatsappSchoolSettings';
const LOGS_COLLECTION = 'whatsappNotificationLogs';

function endpointUrl(): string {
  if (import.meta.env.DEV) return '/api/send-attendance-whatsapp';
  // Teacher APK assets are served from https://appassets.androidplatform.net,
  // so a relative Netlify function URL would miss the real backend.
  if (TEACHER_ANDROID) return 'https://theidmaker.netlify.app/.netlify/functions/send-attendance-whatsapp';
  return '/.netlify/functions/send-attendance-whatsapp';
}

async function authHeader(): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;
  const token = await user.getIdToken();
  return `Bearer ${token}`;
}

async function postWhatsAppApi(body: Record<string, unknown>): Promise<WhatsAppSendResponse> {
  const authorization = await authHeader();
  if (!authorization) {
    return { ok: false, status: 'unauthorized', error: 'Please sign in first.' };
  }
  try {
    const resp = await fetch(endpointUrl(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authorization,
      },
      body: JSON.stringify(body),
    });
    const data = (await resp.json().catch(() => ({}))) as WhatsAppSendResponse;
    if (!data || typeof data !== 'object') {
      return { ok: false, status: 'failed', error: 'WhatsApp service returned an invalid response.' };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      status: 'failed',
      error: err instanceof Error ? err.message : 'WhatsApp service is unreachable.',
    };
  }
}

export async function fetchWhatsAppApiStatus(): Promise<WhatsAppApiStatus> {
  const authorization = await authHeader();
  if (!authorization) {
    return {
      ok: false,
      configured: false,
      apiVersion: 'v21.0',
      templatePresent: 'attendance_present',
      templateAbsent: 'attendance_absent',
      templateLang: 'en',
      error: 'Please sign in first.',
    };
  }
  try {
    const resp = await fetch(endpointUrl(), {
      method: 'GET',
      headers: { Authorization: authorization },
    });
    const data = (await resp.json().catch(() => ({}))) as WhatsAppApiStatus;
    return {
      ok: Boolean(data?.ok),
      configured: Boolean(data?.configured),
      apiVersion: String(data?.apiVersion || 'v21.0'),
      templatePresent: String(data?.templatePresent || 'attendance_present'),
      templateAbsent: String(data?.templateAbsent || 'attendance_absent'),
      templateLang: String(data?.templateLang || 'en'),
      error: data?.error,
    };
  } catch {
    return {
      ok: false,
      configured: false,
      apiVersion: 'v21.0',
      templatePresent: 'attendance_present',
      templateAbsent: 'attendance_absent',
      templateLang: 'en',
      error: 'WhatsApp status is unavailable in this environment.',
    };
  }
}

export async function saveWhatsAppSchoolSettingsCloud(
  settings: WhatsAppSchoolSettings
): Promise<void> {
  const ref = doc(db, SETTINGS_COLLECTION, settings.schoolId);
  const snap = await getDoc(ref);
  const payload = {
    schoolId: settings.schoolId,
    schoolName: settings.schoolName.slice(0, 180),
    enabled: Boolean(settings.enabled),
    mode: settings.mode,
    senderLabel: settings.senderLabel.slice(0, 80),
    templatePresent: settings.templatePresent.slice(0, 80),
    templateAbsent: settings.templateAbsent.slice(0, 80),
    updatedAtIso: new Date().toISOString(),
    updatedAt: serverTimestamp(),
  };
  if (snap.exists()) {
    await updateDoc(ref, payload);
  } else {
    await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
  }
}

export function subscribeWhatsAppSchoolSettings(
  schoolId: string,
  onData: (settings: WhatsAppSchoolSettings) => void,
  onError?: (err: unknown) => void
): () => void {
  return onSnapshot(
    doc(db, SETTINGS_COLLECTION, schoolId),
    (snap) => {
      onData(
        snap.exists()
          ? hydrateWhatsAppSchoolSettings(schoolId, snap.data() as Record<string, unknown>)
          : defaultWhatsAppSchoolSettings(schoolId)
      );
    },
    (err) => onError?.(err)
  );
}

export function subscribeAllWhatsAppSchoolSettings(
  onData: (settings: WhatsAppSchoolSettings[]) => void,
  onError?: (err: unknown) => void
): () => void {
  return onSnapshot(
    collection(db, SETTINGS_COLLECTION),
    (snap) => {
      onData(
        snap.docs.map((item) =>
          hydrateWhatsAppSchoolSettings(item.id, item.data() as Record<string, unknown>)
        )
      );
    },
    (err) => onError?.(err)
  );
}

function hydrateLog(id: string, raw: Record<string, unknown>): WhatsAppNotificationLog {
  return {
    id: String(raw.id || id),
    schoolId: String(raw.schoolId || ''),
    schoolName: String(raw.schoolName || ''),
    studentId: String(raw.studentId || ''),
    studentName: String(raw.studentName || ''),
    className: String(raw.className || ''),
    rollNumber: String(raw.rollNumber || ''),
    parentPhone: String(raw.parentPhone || ''),
    attendanceDate: String(raw.attendanceDate || ''),
    attendanceStatus:
      raw.attendanceStatus === 'late' || raw.attendanceStatus === 'absent'
        ? raw.attendanceStatus
        : 'present',
    notificationType: raw.notificationType === 'absent' ? 'absent' : 'present',
    messageText: String(raw.messageText || ''),
    templateName: String(raw.templateName || ''),
    deliveryStatus:
      raw.deliveryStatus === 'failed' || raw.deliveryStatus === 'not_configured'
        ? raw.deliveryStatus
        : 'sent',
    metaMessageId: String(raw.metaMessageId || ''),
    errorMessage: String(raw.errorMessage || ''),
    triggeredByUid: String(raw.triggeredByUid || ''),
    createdAtIso: String(raw.createdAtIso || ''),
  };
}

export function subscribeSchoolWhatsAppLogs(
  schoolId: string,
  onData: (logs: WhatsAppNotificationLog[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const q = query(collection(db, LOGS_COLLECTION), where('schoolId', '==', schoolId), limit(400));
  return onSnapshot(
    q,
    (snap) => {
      const logs = snap.docs
        .map((item) => hydrateLog(item.id, item.data() as Record<string, unknown>))
        .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
      onData(logs);
    },
    (err) => onError?.(err)
  );
}

export function subscribeAllWhatsAppLogs(
  onData: (logs: WhatsAppNotificationLog[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const q = query(collection(db, LOGS_COLLECTION), limit(1000));
  return onSnapshot(
    q,
    (snap) => {
      const logs = snap.docs
        .map((item) => hydrateLog(item.id, item.data() as Record<string, unknown>))
        .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
      onData(logs);
    },
    (err) => onError?.(err)
  );
}

async function writeWhatsAppLog(log: WhatsAppNotificationLog): Promise<void> {
  const ref = doc(db, LOGS_COLLECTION, log.id);
  const existing = await getDoc(ref);
  const payload = {
    id: log.id,
    schoolId: log.schoolId,
    schoolName: log.schoolName.slice(0, 180),
    studentId: log.studentId,
    studentName: log.studentName.slice(0, 140),
    className: log.className.slice(0, 80),
    rollNumber: log.rollNumber.slice(0, 40),
    parentPhone: log.parentPhone.slice(0, 20),
    attendanceDate: log.attendanceDate,
    attendanceStatus: log.attendanceStatus,
    notificationType: log.notificationType,
    messageText: log.messageText.slice(0, 500),
    templateName: log.templateName.slice(0, 80),
    deliveryStatus: log.deliveryStatus,
    metaMessageId: log.metaMessageId.slice(0, 128),
    errorMessage: log.errorMessage.slice(0, 320),
    triggeredByUid: log.triggeredByUid,
    createdAtIso: log.createdAtIso,
    updatedAt: serverTimestamp(),
  };
  if (existing.exists()) {
    if (existing.data()?.deliveryStatus === 'sent') return;
    await updateDoc(ref, {
      deliveryStatus: payload.deliveryStatus,
      metaMessageId: payload.metaMessageId,
      errorMessage: payload.errorMessage,
      messageText: payload.messageText,
      templateName: payload.templateName,
      parentPhone: payload.parentPhone,
      createdAtIso: payload.createdAtIso,
      updatedAt: payload.updatedAt,
    });
    return;
  }
  await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
}

export async function sendWhatsAppTestMessage(params: {
  schoolId: string;
  schoolName: string;
  parentPhone: string;
  senderLabel?: string;
}): Promise<WhatsAppSendResponse> {
  return postWhatsAppApi({
    action: 'test',
    schoolId: params.schoolId,
    schoolName: params.schoolName,
    studentId: 'test_student',
    studentName: 'Test Student',
    className: 'Test Class',
    rollNumber: '00',
    parentPhone: params.parentPhone,
    attendanceDate: getLocalDateKey(new Date(), 'Asia/Kolkata'),
    attendanceStatus: 'present',
    notificationType: 'present',
    markedTimeLocal: '',
    senderLabel: params.senderLabel || '',
  });
}

export async function dispatchAttendanceWhatsApp(params: {
  schoolId: string;
  schoolName: string;
  settings: WhatsAppSchoolSettings | AttendanceConfig;
  studentId: string;
  studentName: string;
  className: string;
  rollNumber: string;
  parentPhone: string;
  attendanceDate: string;
  attendanceStatus: 'present' | 'late' | 'absent';
  markedTimeLocal: string;
  triggeredByUid: string;
}): Promise<void> {
  const enabled =
    'whatsappEnabled' in params.settings
      ? Boolean(params.settings.whatsappEnabled)
      : Boolean((params.settings as WhatsAppSchoolSettings).enabled);
  const mode =
    'whatsappMode' in params.settings
      ? params.settings.whatsappMode || 'both'
      : (params.settings as WhatsAppSchoolSettings).mode;
  if (!shouldSendWhatsAppForMode(enabled, mode, params.attendanceStatus)) return;

  const notificationType = notificationTypeForStatus(params.attendanceStatus);
  const logId = makeWhatsAppLogId(
    params.schoolId,
    params.attendanceDate,
    params.studentId,
    notificationType
  );

  try {
    const existing = await getDoc(doc(db, LOGS_COLLECTION, logId));
    if (existing.exists() && existing.data()?.deliveryStatus === 'sent') return;
  } catch {
    // Dedup lookup failure must never block attendance.
  }

  const senderLabel =
    'whatsappSenderLabel' in params.settings
      ? String(params.settings.whatsappSenderLabel || '')
      : String((params.settings as WhatsAppSchoolSettings).senderLabel || '');
  const templateOverride =
    notificationType === 'absent'
      ? 'whatsappTemplateAbsent' in params.settings
        ? String(params.settings.whatsappTemplateAbsent || '')
        : String((params.settings as WhatsAppSchoolSettings).templateAbsent || '')
      : 'whatsappTemplatePresent' in params.settings
        ? String(params.settings.whatsappTemplatePresent || '')
        : String((params.settings as WhatsAppSchoolSettings).templatePresent || '');

  const preview = buildWhatsAppMessagePreview({
    studentName: params.studentName,
    className: params.className,
    attendanceStatus: params.attendanceStatus,
    attendanceDate: params.attendanceDate,
    markedTimeLocal: params.markedTimeLocal,
    schoolName: params.schoolName,
    senderLabel,
  });

  const normalized = normalizeIndianWhatsAppPhone(params.parentPhone);
  const request: WhatsAppSendRequest = {
    action: 'send',
    schoolId: params.schoolId,
    schoolName: params.schoolName,
    studentId: params.studentId,
    studentName: params.studentName,
    className: params.className,
    rollNumber: params.rollNumber,
    parentPhone: params.parentPhone,
    attendanceDate: params.attendanceDate,
    attendanceStatus: params.attendanceStatus,
    notificationType,
    markedTimeLocal: params.markedTimeLocal,
    templateName: templateOverride,
    senderLabel,
  };

  let result: WhatsAppSendResponse;
  if (!normalized) {
    result = {
      ok: false,
      status: 'failed',
      error: 'Parent mobile number is missing or invalid.',
      messageText: preview,
      templateName: templateOverride,
    };
  } else {
    result = await postWhatsAppApi({ ...request, parentPhone: normalized });
  }

  const deliveryStatus =
    result.status === 'sent' || result.status === 'not_configured' ? result.status : 'failed';

  try {
    await writeWhatsAppLog({
      id: logId,
      schoolId: params.schoolId,
      schoolName: params.schoolName,
      studentId: params.studentId,
      studentName: params.studentName,
      className: params.className,
      rollNumber: params.rollNumber,
      parentPhone: normalized || String(params.parentPhone || '').slice(0, 20),
      attendanceDate: params.attendanceDate,
      attendanceStatus: params.attendanceStatus,
      notificationType,
      messageText: result.messageText || preview,
      templateName: result.templateName || templateOverride || '',
      deliveryStatus,
      metaMessageId: result.metaMessageId || '',
      errorMessage: result.ok ? '' : String(result.error || 'WhatsApp send failed.'),
      triggeredByUid: params.triggeredByUid,
      createdAtIso: new Date().toISOString(),
    });
  } catch (err) {
    console.warn('WhatsApp notification log write failed:', err);
  }
}

export function queueAttendanceWhatsApp(
  params: Parameters<typeof dispatchAttendanceWhatsApp>[0]
): void {
  void dispatchAttendanceWhatsApp(params).catch((err) => {
    console.warn('WhatsApp attendance notification failed:', err);
  });
}

export { whatsappSettingsFromConfig };
