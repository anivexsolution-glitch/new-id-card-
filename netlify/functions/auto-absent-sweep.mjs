/**
 * Optional hourly Auto-Absent backup sweep.
 *
 * Safe by default: if Firebase Admin credentials or firebase-admin are missing,
 * the function exits successfully without writing attendance. Client catch-up
 * on School Admin / Teacher App load remains the primary path.
 *
 * Optional Netlify env:
 *   FIREBASE_SERVICE_ACCOUNT_JSON  — service-account JSON with Firestore access
 */

function json(statusCode, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

function env(name, fallback = '') {
  return String(process.env[name] || fallback).trim();
}

function parseServiceAccount() {
  const raw = env('FIREBASE_SERVICE_ACCOUNT_JSON');
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && parsed.project_id && parsed.client_email && parsed.private_key) return parsed;
  } catch {
    return null;
  }
  return null;
}

function localParts(timeZone) {
  const now = new Date();
  const dateKey = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(now);
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(now);
  const dow = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[weekday] ?? 1;
  return { now, dateKey, time, dow };
}

function minutes(hhmm) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm || ''));
  if (!match) return 11 * 60;
  return Number(match[1]) * 60 + Number(match[2]);
}

function classSlug(classKey) {
  return String(classKey || 'Unassigned')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 48) || 'unassigned';
}

function parseClassKey(raw) {
  const value = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!value) return 'Unassigned';
  const dash = value.split(/\s*[-–—/]\s*/);
  if (dash.length >= 2 && dash[0].trim() && dash.slice(1).join(' ').trim()) {
    return `${dash[0].trim()} - ${dash.slice(1).join(' ').trim()}`;
  }
  return value;
}

async function loadAdmin() {
  try {
    return await import('firebase-admin');
  } catch {
    return null;
  }
}

async function sweepSchool(db, ownerId) {
  const configSnap = await db.doc(`users/${ownerId}/attendanceConfig/default`).get();
  const config = configSnap.exists ? configSnap.data() || {} : {};
  if (config.autoAbsentEnabled !== true) return { ownerId, skipped: 'disabled' };

  const timezone = typeof config.timezone === 'string' && config.timezone ? config.timezone : 'Asia/Kolkata';
  const { now, dateKey, time, dow } = localParts(timezone);
  const workingDays = Array.isArray(config.workingDays) ? config.workingDays : [1, 2, 3, 4, 5, 6];
  const holidays = Array.isArray(config.holidays) ? config.holidays : [];
  const calendarEvent = holidays.find((h) => h && h.dateKey === dateKey);
  const calendarType = calendarEvent && (calendarEvent.type === 'exam' || calendarEvent.type === 'half_day')
    ? calendarEvent.type
    : calendarEvent
      ? 'holiday'
      : '';
  if (calendarType === 'holiday' || (!calendarType && !workingDays.includes(dow))) {
    return { ownerId, skipped: 'non_working_day' };
  }
  const cutoff = typeof config.autoAbsentCutoffTime === 'string' ? config.autoAbsentCutoffTime : '11:00';
  if (minutes(time) < minutes(cutoff)) return { ownerId, skipped: 'before_cutoff' };

  const [studentsSnap, recordsSnap, sessionsSnap] = await Promise.all([
    db.collection(`users/${ownerId}/students`).get(),
    db.collection(`users/${ownerId}/attendanceRecords`).where('dateKey', '==', dateKey).get(),
    db.collection(`users/${ownerId}/attendanceSessions`).where('dateKey', '==', dateKey).get(),
  ]);

  const recordsByStudent = new Map(recordsSnap.docs.map((d) => [d.data().studentId, d.data()]));
  const sessionsBySlug = new Map(sessionsSnap.docs.map((d) => [d.data().classSlug || classSlug(d.data().classKey), d]));
  const studentsByClass = new Map();
  for (const docSnap of studentsSnap.docs) {
    const student = { id: docSnap.id, ...docSnap.data() };
    const key = parseClassKey(student.classGrade);
    if (!studentsByClass.has(key)) studentsByClass.set(key, []);
    studentsByClass.get(key).push(student);
  }

  let finalized = 0;
  let markedAbsent = 0;
  const compact = dateKey.replace(/-/g, '');
  const nowIso = now.toISOString();

  for (const [classKey, students] of studentsByClass.entries()) {
    const slug = classSlug(classKey);
    const sessionDoc = sessionsBySlug.get(slug);
    if (sessionDoc && sessionDoc.data().status === 'finalized') continue;

    const unmarked = students.filter((student) => !recordsByStudent.has(student.id));
    const batch = db.batch();
    for (const student of unmarked) {
      const recordId = `att_${compact}_${String(student.id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80)}`;
      const recordRef = db.doc(`users/${ownerId}/attendanceRecords/${recordId}`);
      batch.set(recordRef, {
        id: recordId,
        ownerId,
        studentId: student.id,
        sessionId: `ses_${compact}_${slug}`,
        dateKey,
        classSlug: slug,
        classKey,
        className: classKey.split(' - ')[0] || classKey,
        section: classKey.includes(' - ') ? classKey.split(' - ').slice(1).join(' - ') : '',
        status: 'absent',
        source: 'finalize',
        markedAtIso: nowIso,
        markedTimeLocal: `${time}:00`,
        markedByUid: ownerId,
        markedByEmail: 'auto-absent@system',
        note: 'Auto-marked absent after cutoff time',
        isCorrected: false,
        correctionCount: 0,
        createdAt: now,
        updatedAt: now,
      });
      markedAbsent += 1;
    }

    const classRecords = students
      .map((student) => recordsByStudent.get(student.id))
      .filter(Boolean);
    const counts = {
      presentCount: classRecords.filter((r) => r.status === 'present').length,
      lateCount: classRecords.filter((r) => r.status === 'late').length,
      absentCount: classRecords.filter((r) => r.status === 'absent').length + unmarked.length,
      leaveCount: classRecords.filter((r) => r.status === 'leave').length,
      totalStudents: students.length,
    };
    const sessionId = `ses_${compact}_${slug}`;
    const sessionRef = db.doc(`users/${ownerId}/attendanceSessions/${sessionId}`);
    const sessionPayload = {
      id: sessionId,
      ownerId,
      dateKey,
      classSlug: slug,
      classKey,
      className: classKey.split(' - ')[0] || classKey,
      section: classKey.includes(' - ') ? classKey.split(' - ').slice(1).join(' - ') : '',
      timezone,
      status: 'finalized',
      isHoliday: false,
      holidayReason: '',
      entryStartTime: config.entryStartTime || '07:30',
      lateCutoffTime: config.lateCutoffTime || '08:15',
      finalizedAtIso: nowIso,
      finalizedByUid: ownerId,
      finalizedByEmail: 'auto-absent@system',
      ...counts,
      updatedAt: now,
    };
    if (sessionDoc) batch.update(sessionRef, sessionPayload);
    else batch.set(sessionRef, { ...sessionPayload, createdAt: now });
    await batch.commit();
    finalized += 1;
  }

  return { ownerId, finalized, markedAbsent };
}

export async function handler(event = {}) {
  const scheduled = String(event.headers?.['x-nf-event'] || event.headers?.['X-Nf-Event'] || '') === 'schedule'
    || event.httpMethod == null;
  const provided = String(event.headers?.['x-auto-absent-secret'] || event.headers?.['X-Auto-Absent-Secret'] || '');
  const expected = env('AUTO_ABSENT_SWEEP_SECRET');
  if (!scheduled && (!expected || provided !== expected)) {
    return json(401, { ok: false, error: 'Unauthorized.' });
  }

  const serviceAccount = parseServiceAccount();
  if (!serviceAccount) {
    return json(200, {
      ok: true,
      skipped: true,
      reason: 'FIREBASE_SERVICE_ACCOUNT_JSON is not configured. Auto-absent still runs from the School Admin dashboard and Teacher App after cutoff.',
    });
  }

  const admin = await loadAdmin();
  if (!admin) {
    return json(200, {
      ok: true,
      skipped: true,
      reason: 'firebase-admin is not available in this deploy. Auto-absent still runs from the School Admin dashboard and Teacher App after cutoff.',
    });
  }

  try {
    if (!admin.apps.length) {
      admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
    }
    const db = admin.firestore();
    const schools = await db.collection('schoolSummaries').where('status', '==', 'active').get();
    const results = [];
    for (const school of schools.docs) {
      results.push(await sweepSchool(db, school.id));
    }
    return json(200, { ok: true, skipped: false, schools: results.length, results });
  } catch (err) {
    return json(200, {
      ok: false,
      skipped: true,
      reason: err instanceof Error ? err.message : 'Auto-absent sweep failed safely.',
    });
  }
}

export { handler as default };
