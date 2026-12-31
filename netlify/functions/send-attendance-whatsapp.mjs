import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function allowedOrigin(origin) {
  const value = String(origin || '').trim();
  if (!value) return '';
  if (value === 'https://theidmaker.netlify.app') return value;
  if (value === 'https://appassets.androidplatform.net') return value;
  if (/^https:\/\/[a-z0-9-]+--theidmaker\.netlify\.app$/i.test(value)) return value;
  if (/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(value)) return value;
  return '';
}

function json(statusCode, body, origin = '') {
  const allowOrigin = allowedOrigin(origin);
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json',
      ...(allowOrigin
        ? {
            'Access-Control-Allow-Origin': allowOrigin,
            'Access-Control-Allow-Headers': 'Authorization, Content-Type',
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
            Vary: 'Origin',
          }
        : {}),
    },
    body: JSON.stringify(body),
  };
}

function readFirebaseConfig() {
  const candidates = [
    path.join(process.cwd(), 'firebase-applet-config.json'),
    path.join(__dirname, '../../firebase-applet-config.json'),
  ];
  for (const candidate of candidates) {
    try {
      return JSON.parse(fs.readFileSync(candidate, 'utf8'));
    } catch {
      // Continue to the next candidate.
    }
  }
  return {};
}

function env(name, fallback = '') {
  return String(process.env[name] || fallback).trim();
}

function whatsappEnv() {
  const token = env('WHATSAPP_TOKEN');
  const phoneNumberId = env('WHATSAPP_PHONE_NUMBER_ID');
  return {
    token,
    phoneNumberId,
    templatePresent: env('WHATSAPP_TEMPLATE_PRESENT', 'attendance_present'),
    templateAbsent: env('WHATSAPP_TEMPLATE_ABSENT', 'attendance_absent'),
    templateLang: env('WHATSAPP_TEMPLATE_LANG', 'en'),
    apiVersion: env('WHATSAPP_API_VERSION', 'v21.0'),
    configured: Boolean(token && phoneNumberId),
  };
}

function normalizeIndianWhatsAppPhone(raw) {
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

function messagePreview(body) {
  const status =
    body.attendanceStatus === 'late' ? 'Late' : body.attendanceStatus === 'absent' ? 'Absent' : 'Present';
  const school = String(body.senderLabel || body.schoolName || 'School').trim() || 'School';
  const time = String(body.markedTimeLocal || '').trim();
  const when = time ? `${body.attendanceDate} ${time}` : body.attendanceDate;
  return `${body.studentName} (${body.className}) was marked ${status} on ${when} at ${school}.`;
}

async function verifyFirebaseIdToken(authHeader) {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken) return null;

  const config = readFirebaseConfig();
  const apiKey = env('FIREBASE_API_KEY', config.apiKey || '');
  if (!apiKey) return null;

  const emulator = env('FIREBASE_AUTH_EMULATOR_HOST');
  const lookupUrl = emulator
    ? `http://${emulator}/identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`
    : `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`;

  try {
    const resp = await fetch(lookupUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    const user = Array.isArray(data.users) ? data.users[0] : null;
    if (!user?.localId) return null;
    return {
      uid: String(user.localId),
      email: String(user.email || ''),
      emailVerified: Boolean(user.emailVerified),
      idToken,
    };
  } catch {
    return null;
  }
}

function firestoreBase() {
  const config = readFirebaseConfig();
  const projectId = env('FIREBASE_PROJECT_ID', config.projectId || '');
  const databaseId = env(
    'FIREBASE_DATABASE_ID',
    config.firestoreDatabaseId || '(default)'
  );
  const emulator = env('FIRESTORE_EMULATOR_HOST');
  if (emulator) {
    return `http://${emulator}/v1/projects/${projectId}/databases/${databaseId}/documents`;
  }
  return `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents`;
}

function readStringField(fields, key) {
  const value = fields?.[key];
  if (!value) return '';
  if (typeof value.stringValue === 'string') return value.stringValue;
  if (typeof value.booleanValue === 'boolean') return value.booleanValue;
  return '';
}

function isValidSchoolId(schoolId) {
  return /^[a-zA-Z0-9_-]{1,128}$/.test(schoolId);
}

async function readFirestoreDoc(path, idToken) {
  const resp = await fetch(`${firestoreBase()}/${path}`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (resp.status === 404) return null;
  if (!resp.ok) return undefined;
  return resp.json();
}

async function callerCanAccessSchool(schoolId, user) {
  if (user.uid === schoolId) return true;
  try {
    const directory = await readFirestoreDoc(`teacherDirectory/${encodeURIComponent(user.uid)}`, user.idToken);
    if (!directory?.fields) return false;
    const ownerId = String(directory.fields.ownerId?.stringValue || '');
    const status = String(directory.fields.status?.stringValue || '');
    return ownerId === schoolId && status === 'active';
  } catch {
    return false;
  }
}

async function readSchoolWhatsAppSettings(schoolId, idToken) {
  try {
    const resp = await fetch(`${firestoreBase()}/whatsappSchoolSettings/${encodeURIComponent(schoolId)}`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (resp.status === 404) return { enabled: false, mode: 'both' };
    if (!resp.ok) return null;
    const data = await resp.json();
    const fields = data.fields || {};
    return {
      enabled: fields.enabled?.booleanValue === true,
      mode: String(readStringField(fields, 'mode') || 'both'),
      senderLabel: String(readStringField(fields, 'senderLabel') || ''),
      templatePresent: String(readStringField(fields, 'templatePresent') || ''),
      templateAbsent: String(readStringField(fields, 'templateAbsent') || ''),
      schoolName: String(readStringField(fields, 'schoolName') || ''),
    };
  } catch {
    return null;
  }
}

function templatePayload({ to, templateName, lang, body, useHelloWorld }) {
  if (useHelloWorld || templateName === 'hello_world') {
    return {
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: {
        name: 'hello_world',
        language: { code: lang === 'en' ? 'en_US' : lang },
      },
    };
  }
  const status =
    body.attendanceStatus === 'late' ? 'Late' : body.attendanceStatus === 'absent' ? 'Absent' : 'Present';
  const when = body.markedTimeLocal
    ? `${body.attendanceDate} ${body.markedTimeLocal}`
    : body.attendanceDate;
  return {
    messaging_product: 'whatsapp',
    to,
    type: 'template',
    template: {
      name: templateName,
      language: { code: lang },
      components: [
        {
          type: 'body',
          parameters: [
            { type: 'text', text: String(body.studentName || 'Student').slice(0, 60) },
            { type: 'text', text: String(body.className || 'Class').slice(0, 60) },
            { type: 'text', text: status },
            { type: 'text', text: String(when || '').slice(0, 60) },
            { type: 'text', text: String(body.senderLabel || body.schoolName || 'School').slice(0, 60) },
          ],
        },
      ],
    },
  };
}

async function sendMetaTemplate(cfg, payload) {
  const url = `https://graph.facebook.com/${cfg.apiVersion}/${cfg.phoneNumberId}/messages`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const error =
      data?.error?.message || data?.error?.error_user_msg || `Meta API returned HTTP ${resp.status}`;
    return { ok: false, error: String(error).slice(0, 320) };
  }
  const metaMessageId = data?.messages?.[0]?.id ? String(data.messages[0].id) : '';
  return { ok: true, metaMessageId };
}

function parseBody(event) {
  if (!event?.body) return {};
  try {
    return JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body);
  } catch {
    return {};
  }
}

export async function handler(event) {
  const origin = event.headers?.origin || event.headers?.Origin || '';
  if (event.httpMethod === 'OPTIONS') {
    return json(204, {}, origin);
  }

  const cfg = whatsappEnv();
  const authHeader = event.headers?.authorization || event.headers?.Authorization || '';
  const user = await verifyFirebaseIdToken(authHeader);
  if (!user) {
    return json(401, { ok: false, status: 'unauthorized', error: 'Valid Firebase ID token required.' }, origin);
  }

  if (event.httpMethod === 'GET') {
    return json(200, {
      ok: true,
      configured: cfg.configured,
      apiVersion: cfg.apiVersion,
      templatePresent: cfg.templatePresent,
      templateAbsent: cfg.templateAbsent,
      templateLang: cfg.templateLang,
    }, origin);
  }

  if (event.httpMethod !== 'POST') {
    return json(405, { ok: false, status: 'failed', error: 'Method not allowed.' }, origin);
  }

  const body = parseBody(event);
  const action = body.action === 'test' ? 'test' : 'send';
  const schoolId = String(body.schoolId || '').trim();
  if (!schoolId || !isValidSchoolId(schoolId)) {
    return json(200, { ok: false, status: 'failed', error: 'schoolId is required.' }, origin);
  }

  if (!(await callerCanAccessSchool(schoolId, user))) {
    return json(403, {
      ok: false,
      status: 'unauthorized',
      error: 'You can send WhatsApp alerts only for your own school.',
    }, origin);
  }

  const preview = messagePreview(body);
  const phone = normalizeIndianWhatsAppPhone(body.parentPhone);
  if (!phone) {
    return json(200, {
      ok: false,
      status: 'invalid_phone',
      error: 'Parent mobile number is missing or invalid.',
      messageText: preview,
    }, origin);
  }

  let schoolSettings = null;
  if (action === 'send') {
    schoolSettings = await readSchoolWhatsAppSettings(schoolId, user.idToken);
    if (!schoolSettings || schoolSettings.enabled !== true) {
      return json(200, {
        ok: false,
        status: schoolSettings ? 'disabled' : 'failed',
        error: schoolSettings
          ? 'Parent WhatsApp notifications are turned off for this school.'
          : 'Could not read WhatsApp settings for this school.',
        messageText: preview,
      }, origin);
    }
  } else if (user.uid !== schoolId) {
    return json(403, {
      ok: false,
      status: 'unauthorized',
      error: 'Only the school administrator can send a WhatsApp test message.',
    }, origin);
  }

  if (!cfg.configured) {
    return json(200, {
      ok: false,
      status: 'not_configured',
      error: 'WhatsApp Cloud API is not configured on Netlify. Set WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID.',
      messageText: preview,
      parentPhone: phone,
    }, origin);
  }

  const notificationType = body.notificationType === 'absent' || body.attendanceStatus === 'absent' ? 'absent' : 'present';
  const requestedTemplate = String(body.templateName || '').trim();
  const allowedTemplates = new Set(
    [
      cfg.templatePresent,
      cfg.templateAbsent,
      schoolSettings?.templatePresent,
      schoolSettings?.templateAbsent,
      'hello_world',
      'attendance_present',
      'attendance_absent',
    ].filter(Boolean)
  );
  const templateName =
    action === 'test'
      ? 'hello_world'
      : allowedTemplates.has(requestedTemplate)
        ? requestedTemplate
        : notificationType === 'absent'
          ? cfg.templateAbsent
          : cfg.templatePresent;
  const payload = templatePayload({
    to: phone,
    templateName,
    lang: cfg.templateLang,
    body,
    useHelloWorld: action === 'test',
  });

  try {
    const sent = await sendMetaTemplate(cfg, payload);
    if (!sent.ok) {
      return json(200, {
        ok: false,
        status: 'failed',
        error: sent.error,
        templateName,
        messageText: preview,
        parentPhone: phone,
      }, origin);
    }
    return json(200, {
      ok: true,
      status: 'sent',
      metaMessageId: sent.metaMessageId,
      templateName,
      messageText: preview,
      parentPhone: phone,
    }, origin);
  } catch (err) {
    return json(200, {
      ok: false,
      status: 'failed',
      error: err instanceof Error ? err.message : 'WhatsApp send failed.',
      templateName,
      messageText: preview,
      parentPhone: phone,
    }, origin);
  }
}

export { handler as default };
