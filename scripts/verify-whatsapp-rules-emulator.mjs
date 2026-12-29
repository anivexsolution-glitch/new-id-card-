/**
 * LOCAL Firestore emulator checks for Parent WhatsApp settings and logs.
 * Refuses any non-loopback emulator host.
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, query, setDoc, updateDoc, where, serverTimestamp } from 'firebase/firestore';

if (process.env.FIRESTORE_EMULATOR_HOST && process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080') {
  throw new Error('Refusing non-local Firestore emulator host');
}

const env = await initializeTestEnvironment({
  projectId: 'demo-scholarcardpro',
  firestore: { host: '127.0.0.1', port: 8080, rules: fs.readFileSync('firestore.rules', 'utf8') },
});

const ctx = (uid, verified = true, extra = {}) =>
  env.authenticatedContext(uid, { email: `${uid}@qa.example`, email_verified: verified, ...extra }).firestore();

const schoolA = ctx('school_a');
const schoolB = ctx('school_b');
const teacher = ctx('teacher_a');
const superAdmin = ctx('platform_ops', true, { superAdmin: true });
const outsider = ctx('outsider');

const settings = (schoolId, extra = {}) => ({
  schoolId,
  schoolName: schoolId === 'school_a' ? 'School A' : 'School B',
  enabled: true,
  mode: 'both',
  senderLabel: 'Office',
  templatePresent: 'attendance_present',
  templateAbsent: 'attendance_absent',
  updatedAtIso: new Date().toISOString(),
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  ...extra,
});

const logDoc = (id, schoolId, extra = {}) => ({
  id,
  schoolId,
  schoolName: schoolId === 'school_a' ? 'School A' : 'School B',
  studentId: 'std_001',
  studentName: 'Synthetic Student',
  className: '8 - A',
  rollNumber: '01',
  parentPhone: '919876543210',
  attendanceDate: '2026-12-29',
  attendanceStatus: 'present',
  notificationType: 'present',
  messageText: 'Synthetic Student was marked Present.',
  templateName: 'attendance_present',
  deliveryStatus: 'sent',
  metaMessageId: 'wamid.TEST',
  errorMessage: '',
  triggeredByUid: schoolId,
  createdAtIso: new Date().toISOString(),
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  ...extra,
});

let count = 0;
async function test(label, fn) {
  await fn();
  count += 1;
  console.log('PASS', label);
}

try {
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    for (const uid of ['school_a', 'school_b']) {
      await setDoc(doc(db, 'users', uid), { uid });
      await setDoc(doc(db, 'schoolSummaries', uid), {
        schoolId: uid,
        ownerId: uid,
        status: 'active',
        enabledModules: { idMaker: true, attendance: true },
      });
    }
    await setDoc(doc(db, 'users', 'school_a', 'teacherMemberships', 'teacher_a'), {
      ownerId: 'school_a',
      role: 'teacher',
      status: 'active',
      emailLower: 'teacher_a@qa.example',
    });
  });

  await test('School admin can save own WhatsApp settings', async () => {
    await assertSucceeds(setDoc(doc(schoolA, 'whatsappSchoolSettings', 'school_a'), settings('school_a')));
  });

  await test('School admin cannot write another school WhatsApp settings', async () => {
    await assertFails(setDoc(doc(schoolA, 'whatsappSchoolSettings', 'school_b'), settings('school_b')));
    await assertFails(setDoc(doc(schoolB, 'whatsappSchoolSettings', 'school_a'), settings('school_a')));
  });

  await test('Teacher can read own school WhatsApp settings and cannot list all schools', async () => {
    await assertSucceeds(getDoc(doc(teacher, 'whatsappSchoolSettings', 'school_a')));
    await assertFails(getDoc(doc(teacher, 'whatsappSchoolSettings', 'school_b')));
    await assertFails(getDocs(collection(teacher, 'whatsappSchoolSettings')));
  });

  await test('School can create own WhatsApp log and cannot write another school log', async () => {
    await assertSucceeds(
      setDoc(doc(schoolA, 'whatsappNotificationLogs', 'wa_school_a_20261229_std_001_present'), logDoc('wa_school_a_20261229_std_001_present', 'school_a'))
    );
    await assertFails(
      setDoc(
        doc(schoolA, 'whatsappNotificationLogs', 'wa_school_b_20261229_std_001_present'),
        logDoc('wa_school_b_20261229_std_001_present', 'school_b', { triggeredByUid: 'school_a' })
      )
    );
  });

  await test('Teacher can create a log for the assigned school', async () => {
    await assertSucceeds(
      setDoc(
        doc(teacher, 'whatsappNotificationLogs', 'wa_school_a_20261229_std_002_absent'),
        logDoc('wa_school_a_20261229_std_002_absent', 'school_a', {
          studentId: 'std_002',
          attendanceStatus: 'absent',
          notificationType: 'absent',
          triggeredByUid: 'teacher_a',
        })
      )
    );
  });

  await test('School list is isolated; Super Admin can list every school log', async () => {
    const ownQuery = query(collection(schoolA, 'whatsappNotificationLogs'), where('schoolId', '==', 'school_a'));
    await assertSucceeds(getDocs(ownQuery));
    const own = await getDocs(ownQuery);
    assert.ok(own.docs.every((item) => item.data().schoolId === 'school_a'));
    await assertFails(getDocs(collection(schoolA, 'whatsappNotificationLogs')));
    await assertFails(getDocs(query(collection(schoolB, 'whatsappNotificationLogs'), where('schoolId', '==', 'school_a'))));
    await assertFails(getDocs(collection(outsider, 'whatsappNotificationLogs')));
    const all = await assertSucceeds(getDocs(collection(superAdmin, 'whatsappNotificationLogs')));
    assert.ok(all.docs.length >= 2);
    await assertSucceeds(getDocs(collection(superAdmin, 'whatsappSchoolSettings')));
  });

  await test('Sent logs stay immutable and ghost fields are rejected', async () => {
    await assertFails(
      updateDoc(doc(schoolA, 'whatsappNotificationLogs', 'wa_school_a_20261229_std_001_present'), {
        deliveryStatus: 'failed',
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(schoolA, 'whatsappNotificationLogs', 'wa_school_a_bad'), {
        ...logDoc('wa_school_a_bad', 'school_a'),
        isAdmin: true,
      })
    );
  });

  console.log(`PASS ${count} WhatsApp Firestore emulator test groups.`);
} finally {
  await env.cleanup();
}
