/**
 * Comprehensive isolated automated verification suite for the core Student Attendance System.
 * Uses synthetic students and an isolated in-memory atomic adapter — ZERO live DB writes,
 * ZERO real guardian phone numbers, ZERO external Meta/WhatsApp API calls.
 */
import assert from 'node:assert/strict';
import type { Student } from '../src/types';
import type { AttendanceOperatorContext } from '../src/types/attendance';
import {
  ATTENDANCE_QR_VERSION,
  encodeAttendanceQrPayload,
  generateOpaqueAttendanceToken,
} from '../src/utils/attendanceQr';
import {
  buildCsvDocument,
  buildDailyClassReport,
  buildDailyStudentReport,
  buildMonthlyClassReport,
  buildMonthlyStudentReport,
  listWorkingDateKeysInMonth,
  createAttendanceEngine,
  createDefaultAttendanceConfig,
  createInMemoryAttendanceAdapter,
  createInMemoryAttendanceStore,
  csvEscapeCell,
  evaluateScanPunctuality,
  AUTO_ABSENT_NOTE,
  getLocalDateKey,
  getLocalTimeHHMM,
  getLocalTimeHHMMSS,
  makeRecordId,
  makeSessionId,
  maskRecipientPhone,
  shouldRunAutoAbsentCatchUp,
  isWorkingDay,
  FORGOT_ID_NOTE,
} from '../src/utils/attendanceCore';
import {
  buildMonthlyAttendanceMatrix,
  renderAttendanceMatrixHtml,
} from '../src/utils/attendanceMatrix';
import type { AttendanceRecord } from '../src/types/attendance';

const SCHOOL_A = 'school_alpha_test';
const SCHOOL_B = 'school_beta_test';

const ADMIN_A: AttendanceOperatorContext = {
  uid: 'uid_admin_a',
  email: 'admin@alpha.test',
  role: 'admin',
};
const TEACHER_A: AttendanceOperatorContext = {
  uid: 'uid_teacher_a',
  email: 'teacher@alpha.test',
  role: 'teacher',
};
const OPERATOR_A: AttendanceOperatorContext = {
  uid: 'uid_op_a',
  email: 'gate@alpha.test',
  role: 'operator',
};
const ADMIN_B: AttendanceOperatorContext = {
  uid: 'uid_admin_b',
  email: 'admin@beta.test',
  role: 'admin',
};

function makeSyntheticStudent(
  id: string,
  name: string,
  classGrade: string,
  rollNo: string,
  overrides?: Partial<Student>
): { student: Student; token: string; payload: string } {
  const token = generateOpaqueAttendanceToken();
  const payload = encodeAttendanceQrPayload(token);
  const student: Student = {
    id,
    name,
    fatherName: 'Synthetic Guardian',
    motherName: 'Synthetic Parent',
    contactNumber: '9000012345',
    dob: '2012-05-10',
    address: 'Synthetic Campus Lane',
    conveyance: 'No',
    session: '2026-27',
    rollNo,
    classGrade,
    cardStatus: 'active',
    attendanceToken: token,
    attendanceTokenVersion: ATTENDANCE_QR_VERSION,
    attendanceTokenAssignedAt: '2026-12-01T00:00:00.000Z',
    createdAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
  return { student, token, payload };
}

function seedStudent(
  store: ReturnType<typeof createInMemoryAttendanceStore>,
  ownerId: string,
  item: { student: Student; token: string; payload: string },
  tokenStatus: 'active' | 'revoked' = 'active'
) {
  store.students.set(`${ownerId}::${item.student.id}`, item.student);
  store.tokens.set(item.token, {
    token: item.token,
    version: ATTENDANCE_QR_VERSION,
    payload: item.payload,
    ownerId,
    studentId: item.student.id,
    status: tokenStatus,
    assignedAt: '2026-12-01T00:00:00.000Z',
  });
}

async function run() {
  let passed = 0;
  async function test(name: string, fn: () => Promise<void> | void) {
    await fn();
    passed += 1;
    console.log(`PASS [${passed}] ${name}`);
  }

  // 1. Timezone Asia/Kolkata rollover & cutoff punctuality
  await test('Asia/Kolkata midnight rollover (UTC 19:00 -> IST next day 00:30)', () => {
    const dt = new Date('2026-12-22T19:00:00.000Z');
    assert.equal(getLocalDateKey(dt, 'Asia/Kolkata'), '2026-12-23');
    assert.equal(getLocalDateKey(new Date('2026-12-30T20:00:00.000Z'), 'Asia/Kolkata'), '2026-12-31');
    assert.notEqual(new Date('2026-12-30T20:00:00.000Z').toISOString().slice(0, 10), '2026-12-31');
    assert.equal(getLocalTimeHHMM(dt, 'Asia/Kolkata'), '00:30');
    assert.equal(getLocalTimeHHMMSS(dt, 'Asia/Kolkata'), '00:30:00');
  });

  await test('Entry/late cutoff boundary (08:15 present, 08:16 late)', () => {
    const cfg = createDefaultAttendanceConfig(SCHOOL_A);
    cfg.lateCutoffTime = '08:15';
    assert.equal(evaluateScanPunctuality('08:15', cfg), 'present');
    assert.equal(evaluateScanPunctuality('07:45', cfg), 'present');
    assert.equal(evaluateScanPunctuality('08:16', cfg), 'late');
  });

  // 2. Malformed / unknown / revoked / inactive / cross-tenant rejections
  await test('Rejects unauthenticated, malformed, unsupported-version, unknown, revoked, and inactive cards', async () => {
    const store = createInMemoryAttendanceStore();
    const engine = createAttendanceEngine(createInMemoryAttendanceAdapter(store), {
      now: () => new Date('2026-12-23T02:30:00.000Z'), // Wed 08:00 IST
      schoolName: 'Alpha Academy',
    });

    const sActive = makeSyntheticStudent('st_1', 'Aarav Test', 'Class 5 - A', '1');
    const sRevoked = makeSyntheticStudent('st_2', 'Riya Test', 'Class 5 - A', '2');
    const sLost = makeSyntheticStudent('st_3', 'Kabir Test', 'Class 5 - A', '3', { cardStatus: 'lost' });
    const sExpired = makeSyntheticStudent('st_4', 'Neha Test', 'Class 5 - A', '4', { cardStatus: 'expired' });
    const sSuspended = makeSyntheticStudent('st_5', 'Dev Test', 'Class 5 - A', '5', { cardStatus: 'suspended' });
    seedStudent(store, SCHOOL_A, sActive, 'active');
    seedStudent(store, SCHOOL_A, sRevoked, 'revoked');
    seedStudent(store, SCHOOL_A, sLost, 'active');
    seedStudent(store, SCHOOL_A, sExpired, 'active');
    seedStudent(store, SCHOOL_A, sSuspended, 'active');

    const unauth = await engine.scanQr({
      ownerId: SCHOOL_A,
      operator: { uid: '', email: '', role: 'operator' },
      rawPayload: sActive.payload,
      source: 'qr_camera',
    });
    assert.equal(unauth.ok, false);
    if (!unauth.ok) assert.equal(unauth.code, 'UNAUTHENTICATED');

    const malformed = await engine.scanQr({
      ownerId: SCHOOL_A,
      operator: OPERATOR_A,
      rawPayload: 'not-a-valid-qr',
      source: 'qr_manual',
    });
    assert.equal(malformed.ok, false);
    if (!malformed.ok) assert.equal(malformed.code, 'INVALID_PAYLOAD');

    const badVer = await engine.scanQr({
      ownerId: SCHOOL_A,
      operator: OPERATOR_A,
      rawPayload: `ANIVEX:ATTENDANCE:99:${sActive.token}`,
      source: 'qr_manual',
    });
    assert.equal(badVer.ok, false);
    if (!badVer.ok) assert.equal(badVer.code, 'UNSUPPORTED_VERSION');

    const unknownTok = generateOpaqueAttendanceToken();
    const unknown = await engine.scanQr({
      ownerId: SCHOOL_A,
      operator: OPERATOR_A,
      rawPayload: encodeAttendanceQrPayload(unknownTok),
      source: 'qr_usb',
    });
    assert.equal(unknown.ok, false);
    if (!unknown.ok) assert.equal(unknown.code, 'TOKEN_NOT_FOUND');

    const revoked = await engine.scanQr({
      ownerId: SCHOOL_A,
      operator: OPERATOR_A,
      rawPayload: sRevoked.payload,
      source: 'qr_image',
    });
    assert.equal(revoked.ok, false);
    if (!revoked.ok) assert.equal(revoked.code, 'TOKEN_REVOKED');

    for (const inactive of [sLost, sExpired, sSuspended]) {
      const res = await engine.scanQr({
        ownerId: SCHOOL_A,
        operator: OPERATOR_A,
        rawPayload: inactive.payload,
        source: 'qr_camera',
      });
      assert.equal(res.ok, false);
      if (!res.ok) assert.equal(res.code, 'CARD_INACTIVE');
    }
  });

  // 3. Cross-school tenant isolation
  await test('Cross-school isolation blocks School B from scanning School A card', async () => {
    const store = createInMemoryAttendanceStore();
    const engine = createAttendanceEngine(createInMemoryAttendanceAdapter(store), {
      now: () => new Date('2026-12-23T02:30:00.000Z'),
    });
    const stA = makeSyntheticStudent('st_a1', 'Student A', 'Class 6 - A', '1');
    seedStudent(store, SCHOOL_A, stA);

    const cross = await engine.scanQr({
      ownerId: SCHOOL_B,
      operator: ADMIN_B,
      rawPayload: stA.payload,
      source: 'qr_camera',
    });
    assert.equal(cross.ok, false);
    if (!cross.ok) assert.equal(cross.code, 'CROSS_TENANT_DENIED');
    assert.equal(store.records.size, 0);
  });

  // 4. Duplicate & 25x concurrent race test
  await test('25 concurrent scans on same student yield exactly 1 marked + 24 DUPLICATE_SCAN', async () => {
    const store = createInMemoryAttendanceStore();
    const engine = createAttendanceEngine(createInMemoryAttendanceAdapter(store), {
      now: () => new Date('2026-12-23T02:40:00.000Z'), // Wed 08:10 IST -> present
    });
    const st = makeSyntheticStudent('st_race', 'Race Student', 'Class 7 - B', '12');
    seedStudent(store, SCHOOL_A, st);

    const results = await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        engine.scanQr({
          ownerId: SCHOOL_A,
          operator: OPERATOR_A,
          rawPayload: st.payload,
          source: i % 2 === 0 ? 'qr_camera' : 'qr_usb',
        })
      )
    );

    const okCount = results.filter((r) => r.ok).length;
    const dupCount = results.filter((r) => !r.ok && r.code === 'DUPLICATE_SCAN').length;
    assert.equal(okCount, 1);
    assert.equal(dupCount, 24);
    assert.equal(store.records.size, 1);
    assert.equal(store.records.get(`${SCHOOL_A}::${makeRecordId('2026-12-23', 'st_race')}`)?.status, 'present');
  });

  // 5. Working days & holiday block / override
  await test('Sunday and declared holidays block scans unless explicit override is enabled', async () => {
    const store = createInMemoryAttendanceStore();
    const cfg = createDefaultAttendanceConfig(SCHOOL_A);
    cfg.holidays = [{ dateKey: '2026-12-25', label: 'Christmas' }];
    store.configs.set(SCHOOL_A, cfg);
    const st = makeSyntheticStudent('st_hol', 'Holiday Student', 'Class 4 - A', '1');
    seedStudent(store, SCHOOL_A, st);

    // Sunday 2026-12-27 08:00 IST
    const sundayEngine = createAttendanceEngine(createInMemoryAttendanceAdapter(store), {
      now: () => new Date('2026-12-27T02:30:00.000Z'),
    });
    const sunBlocked = await sundayEngine.scanQr({
      ownerId: SCHOOL_A,
      operator: OPERATOR_A,
      rawPayload: st.payload,
      source: 'qr_camera',
    });
    assert.equal(sunBlocked.ok, false);
    if (!sunBlocked.ok) assert.equal(sunBlocked.code, 'HOLIDAY_BLOCKED');

    // Holiday 2026-12-25 08:20 IST -> late with override
    const holEngine = createAttendanceEngine(createInMemoryAttendanceAdapter(store), {
      now: () => new Date('2026-12-25T02:50:00.000Z'),
    });
    const holBlocked = await holEngine.scanQr({
      ownerId: SCHOOL_A,
      operator: OPERATOR_A,
      rawPayload: st.payload,
      source: 'qr_camera',
    });
    assert.equal(holBlocked.ok, false);

    const holOverride = await holEngine.scanQr({
      ownerId: SCHOOL_A,
      operator: OPERATOR_A,
      rawPayload: st.payload,
      source: 'qr_camera',
      allowHolidayOverride: true,
    });
    assert.equal(holOverride.ok, true);
    if (holOverride.ok) {
      assert.equal(holOverride.status, 'late');
      assert.equal(holOverride.isHolidayWarning, true);
    }
  });

  // 6. Explicit finalize review (never infer absent) + role locks + audited corrections
  await test('Finalize respects keep_not_marked vs mark_absent, locks session, and enforces admin audited edits', async () => {
    const store = createInMemoryAttendanceStore();
    const engine = createAttendanceEngine(createInMemoryAttendanceAdapter(store), {
      now: () => new Date('2026-12-23T02:30:00.000Z'),
    });
    const s1 = makeSyntheticStudent('s1', 'One', 'Class 8 - A', '1');
    const s2 = makeSyntheticStudent('s2', 'Two', 'Class 8 - A', '2');
    const s3 = makeSyntheticStudent('s3', 'Three', 'Class 8 - B', '1');
    const s4 = makeSyntheticStudent('s4', 'Four', 'Class 8 - B', '2');
    [s1, s2, s3, s4].forEach((s) => seedStudent(store, SCHOOL_A, s));

    await engine.scanQr({ ownerId: SCHOOL_A, operator: OPERATOR_A, rawPayload: s1.payload, source: 'qr_camera' });

    // Operator cannot finalize
    const opFin = await engine.finalizeSession({
      ownerId: SCHOOL_A,
      operator: OPERATOR_A,
      input: { dateKey: '2026-12-23', classKey: 'Class 8 - A', unmarkedAction: 'keep_not_marked' },
    });
    assert.equal(opFin.ok, false);
    if (!opFin.ok) assert.equal(opFin.code, 'FORBIDDEN_ROLE');

    // Unassigned teacher context without class slugs can still be denied when slugs are present.
    const tFin = await engine.finalizeSession({
      ownerId: SCHOOL_A,
      operator: { ...TEACHER_A, assignedClassSlugs: ['class_8_b'], emailVerified: true },
      input: { dateKey: '2026-12-23', classKey: 'Class 8 - A', unmarkedAction: 'mark_absent' },
    });
    assert.equal(tFin.ok, false);
    if (!tFin.ok) assert.equal(tFin.code, 'FORBIDDEN_ROLE');
    const adminFin = await engine.finalizeSession({
      ownerId: SCHOOL_A, operator: ADMIN_A,
      input: { dateKey: '2026-12-23', classKey: 'Class 8 - A', unmarkedAction: 'keep_not_marked' },
    });
    assert.equal(adminFin.ok, true);
    if (adminFin.ok) assert.equal(adminFin.markedAbsentCount, 0);
    assert.equal(store.records.get(`${SCHOOL_A}::${makeRecordId('2026-12-23', 's2')}`), undefined);

    // Locked session rejects QR scan & manual mark
    const lockedScan = await engine.scanQr({
      ownerId: SCHOOL_A,
      operator: ADMIN_A,
      rawPayload: s2.payload,
      source: 'qr_camera',
    });
    assert.equal(lockedScan.ok, false);
    if (!lockedScan.ok) assert.equal(lockedScan.code, 'SESSION_FINALIZED');

    // Teacher cannot perform audited correction on finalized session
    const tCor = await engine.correctAttendance({
      ownerId: SCHOOL_A,
      operator: TEACHER_A,
      input: { dateKey: '2026-12-23', studentId: 's2', newStatus: 'leave', reason: 'Doctor note' },
    });
    assert.equal(tCor.ok, false);
    if (!tCor.ok) assert.equal(tCor.code, 'FORBIDDEN_ROLE');

    // Admin short reason rejected
    const badReason = await engine.correctAttendance({
      ownerId: SCHOOL_A,
      operator: ADMIN_A,
      input: { dateKey: '2026-12-23', studentId: 's2', newStatus: 'leave', reason: 'ok' },
    });
    assert.equal(badReason.ok, false);

    // Admin valid correction creates immutable audit log & updates session counts
    const adminCor = await engine.correctAttendance({
      ownerId: SCHOOL_A,
      operator: ADMIN_A,
      input: {
        dateKey: '2026-12-23',
        studentId: 's2',
        newStatus: 'leave',
        reason: 'Medical leave approved by principal',
      },
    });
    assert.equal(adminCor.ok, true);
    if (adminCor.ok) {
      assert.equal(adminCor.record.isCorrected, true);
      assert.equal(adminCor.record.correctionCount, 1);
      assert.equal(adminCor.audit.previousStatus, 'not_marked');
      assert.equal(adminCor.audit.newStatus, 'leave');
    }
    const sesA = store.sessions.get(`${SCHOOL_A}::${makeSessionId('2026-12-23', 'Class 8 - A')}`);
    assert.equal(sesA?.leaveCount, 1);
    assert.equal(sesA?.presentCount, 1);

    // Class 8 - B explicit mark_absent marks remaining s3 & s4 absent
    const bFin = await engine.finalizeSession({
      ownerId: SCHOOL_A,
      operator: ADMIN_A,
      input: { dateKey: '2026-12-23', classKey: 'Class 8 - B', unmarkedAction: 'mark_absent' },
    });
    assert.equal(bFin.ok, true);
    if (bFin.ok) assert.equal(bFin.markedAbsentCount, 2);
  });

  await test('Assigned teacher can finalize own class; auto-absent catch-up skips holidays and already-marked students', async () => {
    const store = createInMemoryAttendanceStore();
    const cfg = createDefaultAttendanceConfig(SCHOOL_A);
    cfg.autoAbsentEnabled = true;
    cfg.autoAbsentCutoffTime = '11:00';
    store.configs.set(SCHOOL_A, cfg);
    const engineMorning = createAttendanceEngine(createInMemoryAttendanceAdapter(store), {
      now: () => new Date('2026-12-23T02:30:00.000Z'),
    });
    const s1 = makeSyntheticStudent('s1', 'One', 'Class 8 - A', '1');
    const s2 = makeSyntheticStudent('s2', 'Two', 'Class 8 - A', '2');
    seedStudent(store, SCHOOL_A, s1);
    seedStudent(store, SCHOOL_A, s2);
    await engineMorning.scanQr({ ownerId: SCHOOL_A, operator: ADMIN_A, rawPayload: s1.payload, source: 'qr_camera' });

    const teacher: AttendanceOperatorContext = {
      uid: 'uid_teacher_a',
      email: 'teacher@alpha.test',
      role: 'teacher',
      emailVerified: true,
      assignedClassSlugs: ['class_8_a'],
    };
    const teacherFin = await engineMorning.finalizeSession({
      ownerId: SCHOOL_A,
      operator: teacher,
      input: { dateKey: '2026-12-23', classKey: 'Class 8 - A', unmarkedAction: 'mark_absent' },
    });
    assert.equal(teacherFin.ok, true);
    if (teacherFin.ok) assert.equal(teacherFin.markedAbsentCount, 1);
    const kept = store.records.get(`${SCHOOL_A}::${makeRecordId('2026-12-23', 's1')}`);
    assert.equal(kept?.status, 'present');
    const auto = store.records.get(`${SCHOOL_A}::${makeRecordId('2026-12-23', 's2')}`);
    assert.equal(auto?.status, 'absent');
    assert.equal(auto?.source, 'finalize');

    const again = await engineMorning.finalizeSession({
      ownerId: SCHOOL_A,
      operator: teacher,
      input: { dateKey: '2026-12-23', classKey: 'Class 8 - A', unmarkedAction: 'mark_absent' },
    });
    assert.equal(again.ok, false);

    assert.equal(createDefaultAttendanceConfig(SCHOOL_A).autoAbsentEnabled, false);
    assert.equal(createDefaultAttendanceConfig(SCHOOL_A).autoAbsentCutoffTime, '11:00');
    assert.equal(shouldRunAutoAbsentCatchUp('2026-12-23', cfg, new Date('2026-12-23T04:00:00.000Z')), false); // 09:30 IST
    assert.equal(shouldRunAutoAbsentCatchUp('2026-12-23', cfg, new Date('2026-12-23T05:30:00.000Z')), true); // 11:00 IST
    cfg.holidays = [{ dateKey: '2026-12-23', label: 'Holiday' }];
    assert.equal(shouldRunAutoAbsentCatchUp('2026-12-23', cfg, new Date('2026-12-23T06:00:00.000Z')), false);
    assert.equal(AUTO_ABSENT_NOTE.includes('cutoff'), true);
  });

  await test('Holiday calendar blocks attendance; exam and half-day dates stay working days', async () => {
    const cfg = createDefaultAttendanceConfig(SCHOOL_A);
    cfg.holidays = [
      { dateKey: '2026-12-25', label: 'Christmas' },
      { dateKey: '2026-12-23', label: 'Half-Yearly Exam', type: 'exam' },
      { dateKey: '2026-12-24', label: 'Sports Day', type: 'half_day' },
    ];
    const holiday = isWorkingDay('2026-12-25', cfg);
    assert.equal(holiday.isWorking, false);
    assert.equal(holiday.isHoliday, true);
    assert.equal(holiday.reason, 'Christmas');
    const exam = isWorkingDay('2026-12-23', cfg);
    assert.equal(exam.isWorking, true);
    assert.equal(exam.isHoliday, false);
    assert.equal(exam.calendarType, 'exam');
    const half = isWorkingDay('2026-12-24', cfg);
    assert.equal(half.isWorking, true);
    assert.equal(half.calendarType, 'half_day');
    cfg.autoAbsentEnabled = true;
    assert.equal(shouldRunAutoAbsentCatchUp('2026-12-25', cfg, new Date('2026-12-25T06:00:00.000Z')), false);
    assert.equal(shouldRunAutoAbsentCatchUp('2026-12-23', cfg, new Date('2026-12-23T06:00:00.000Z')), true);
  });

  await test('Teacher Forgot ID Card marks unmarked assigned students and never overwrites', async () => {
    const store = createInMemoryAttendanceStore();
    const cfg = createDefaultAttendanceConfig(SCHOOL_A);
    store.configs.set(SCHOOL_A, cfg);
    const engine = createAttendanceEngine(createInMemoryAttendanceAdapter(store), {
      now: () => new Date('2026-12-23T03:00:00.000Z'), // 08:30 IST, after 08:15 cutoff -> late
    });
    const student = makeSyntheticStudent('st_fid', 'Forgot Card Student', 'Class 8 - A', '9');
    seedStudent(store, SCHOOL_A, student);
    const teacher: AttendanceOperatorContext = {
      uid: 'uid_teacher_a',
      email: 'teacher@alpha.test',
      role: 'teacher',
      emailVerified: true,
      assignedClassSlugs: ['class_8_a'],
    };
    const marked = await engine.markForgotIdCard({
      ownerId: SCHOOL_A,
      operator: teacher,
      studentId: student.student.id,
    });
    assert.equal(marked.ok, true);
    if (marked.ok) {
      assert.equal(marked.record.source, 'forgot_id');
      assert.equal(marked.record.note, FORGOT_ID_NOTE);
      assert.equal(marked.record.status, 'late');
    }
    assert.equal(store.audits.some((log) => log.action === 'mark_forgot_id' && log.source === 'forgot_id'), true);
    const again = await engine.markForgotIdCard({
      ownerId: SCHOOL_A,
      operator: teacher,
      studentId: student.student.id,
    });
    assert.equal(again.ok, false);
    if (!again.ok) assert.equal(again.code, 'DUPLICATE_SCAN');
    const otherClassTeacher: AttendanceOperatorContext = {
      ...teacher,
      assignedClassSlugs: ['class_9_b'],
    };
    const denied = await engine.markForgotIdCard({
      ownerId: SCHOOL_A,
      operator: otherClassTeacher,
      studentId: student.student.id,
    });
    assert.equal(denied.ok, false);
  });

  // 7. Simulated notifications & phone masking
  await test('Simulated notifications respect off/present/absent/both, consent, and mask guardian phone', async () => {
    assert.equal(maskRecipientPhone('+91 9876543210'), '+91 ******3210');
    assert.equal(maskRecipientPhone('9000012345'), '******2345');

    const store = createInMemoryAttendanceStore();
    const cfg = createDefaultAttendanceConfig(SCHOOL_A);
    cfg.notificationPref = 'both';
    cfg.guardianConsentRequired = true;
    cfg.defaultGuardianConsent = false;
    store.configs.set(SCHOOL_A, cfg);

    const st = makeSyntheticStudent('st_ntf', 'Notif Student', 'Class 3 - A', '1');
    seedStudent(store, SCHOOL_A, st);

    const engine = createAttendanceEngine(createInMemoryAttendanceAdapter(store), {
      now: () => new Date('2026-12-23T02:30:00.000Z'),
    });
    const res1 = await engine.scanQr({
      ownerId: SCHOOL_A,
      operator: OPERATOR_A,
      rawPayload: st.payload,
      source: 'qr_camera',
    });
    assert.equal(res1.ok, true);
    if (res1.ok) {
      assert.equal(res1.simulatedNotification?.deliveryStatus, 'skipped_no_consent');
      assert.equal(res1.simulatedNotification?.providerStatus, 'NOT_CONNECTED');
      assert.equal(res1.simulatedNotification?.channel, 'simulated_whatsapp');
      assert.ok(!res1.simulatedNotification?.maskedRecipient.includes('90000'));
    }

    // With consent verified -> simulated_queued (still NOT CONNECTED)
    cfg.defaultGuardianConsent = true;
    const st2 = makeSyntheticStudent('st_ntf2', 'Consent Student', 'Class 3 - A', '2');
    seedStudent(store, SCHOOL_A, st2);
    const res2 = await engine.scanQr({
      ownerId: SCHOOL_A,
      operator: OPERATOR_A,
      rawPayload: st2.payload,
      source: 'qr_camera',
    });
    assert.equal(res2.ok, true);
    if (res2.ok) {
      assert.equal(res2.simulatedNotification?.deliveryStatus, 'simulated_queued');
      assert.equal(res2.simulatedNotification?.providerStatus, 'NOT_CONNECTED');
    }

    // Pref off -> zero simulated notifications created on scan
    cfg.notificationPref = 'off';
    const st3 = makeSyntheticStudent('st_ntf3', 'Off Student', 'Class 3 - A', '3');
    seedStudent(store, SCHOOL_A, st3);
    const countBefore = store.notifications.length;
    await engine.scanQr({
      ownerId: SCHOOL_A,
      operator: OPERATOR_A,
      rawPayload: st3.payload,
      source: 'qr_camera',
    });
    assert.equal(store.notifications.length, countBefore);
  });

  // 8. CSV formula-injection neutralization
  await test('CSV export neutralizes spreadsheet formula injection', () => {
    assert.equal(csvEscapeCell('=CMD|\' /C calc\'!A0'), "'=CMD|' /C calc'!A0");
    assert.equal(csvEscapeCell('+SUM(A1:A2)'), "'+SUM(A1:A2)");
    assert.equal(csvEscapeCell('@evil'), "'@evil");
    const doc = buildCsvDocument(['Name', 'Note'], [['=HACK()', 'Safe, value']]);
    assert.ok(doc.includes("'=HACK()"));
    assert.ok(doc.includes('"Safe, value"'));
  });

  // 9. 500-student performance & correctness load test
  await test('500-student multi-class scan, finalize, and report load test', async () => {
    const start = Date.now();
    const store = createInMemoryAttendanceStore();
    const cfg = createDefaultAttendanceConfig(SCHOOL_A);
    cfg.notificationPref = 'both';
    cfg.defaultGuardianConsent = true;
    store.configs.set(SCHOOL_A, cfg);

    const students500: Student[] = [];
    const payloads500: string[] = [];
    const tokenSet = new Set<string>();

    for (let i = 0; i < 500; i++) {
      const classNum = (i % 10) + 1;
      const item = makeSyntheticStudent(
        `std500_${String(i + 1).padStart(3, '0')}`,
        `Synthetic Student ${i + 1}`,
        `Class ${classNum} - A`,
        String(Math.floor(i / 10) + 1)
      );
      assert.equal(tokenSet.has(item.token), false, 'All 500 tokens must be unique');
      tokenSet.add(item.token);
      seedStudent(store, SCHOOL_A, item);
      students500.push(item.student);
      payloads500.push(item.payload);
    }

    const enginePresent = createAttendanceEngine(createInMemoryAttendanceAdapter(store), {
      now: () => new Date('2026-12-23T02:35:00.000Z'), // Wed 08:05 IST (present)
    });
    const engineLate = createAttendanceEngine(createInMemoryAttendanceAdapter(store), {
      now: () => new Date('2026-12-23T02:55:00.000Z'), // Wed 08:25 IST (late)
    });

    // Scan first 350 on-time, next 50 late, leave 100 unmarked (10 per class)
    const presentRes = await Promise.all(
      payloads500.slice(0, 350).map((p) =>
        enginePresent.scanQr({
          ownerId: SCHOOL_A,
          operator: OPERATOR_A,
          rawPayload: p,
          source: 'qr_usb',
        })
      )
    );
    const lateRes = await Promise.all(
      payloads500.slice(350, 400).map((p) =>
        engineLate.scanQr({
          ownerId: SCHOOL_A,
          operator: OPERATOR_A,
          rawPayload: p,
          source: 'qr_camera',
        })
      )
    );
    assert.equal(presentRes.filter((r) => r.ok && r.status === 'present').length, 350);
    assert.equal(lateRes.filter((r) => r.ok && r.status === 'late').length, 50);

    // Finalize all 10 classes with explicit mark_absent
    for (let c = 1; c <= 10; c++) {
      const fin = await engineLate.finalizeSession({
        ownerId: SCHOOL_A,
        operator: ADMIN_A,
        input: {
          dateKey: '2026-12-23',
          classKey: `Class ${c} - A`,
          unmarkedAction: 'mark_absent',
        },
      });
      assert.equal(fin.ok, true);
      if (fin.ok) assert.equal(fin.markedAbsentCount, 10);
    }

    const allRecords = Array.from(store.records.values());
    const allSessions = Array.from(store.sessions.values());
    assert.equal(allRecords.length, 500);
    assert.equal(allSessions.length, 10);
    assert.equal(store.notifications.length, 500); // 400 present/late + 100 absent simulated

    const dailyClass = buildDailyClassReport(students500, allRecords, allSessions, '2026-12-23');
    assert.equal(dailyClass.length, 10);
    assert.equal(dailyClass.reduce((s, r) => s + r.present, 0), 350);
    assert.equal(dailyClass.reduce((s, r) => s + r.late, 0), 50);
    assert.equal(dailyClass.reduce((s, r) => s + r.absent, 0), 100);
    assert.equal(dailyClass.reduce((s, r) => s + r.notMarked, 0), 0);

    const dailyStudent = buildDailyStudentReport(students500, allRecords, '2026-12-23');
    assert.equal(dailyStudent.length, 500);

    const monthlyStudent = buildMonthlyStudentReport(students500, allRecords, '2026-12', cfg);
    assert.equal(monthlyStudent.length, 500);

    const monthlyClass = buildMonthlyClassReport(monthlyStudent);
    assert.equal(monthlyClass.length, 10);

    const elapsedMs = Date.now() - start;
    console.log(`   -> 500-student load test completed in ${elapsedMs}ms (500 records, 10 finalized sessions, 500 simulated outbox entries)`);
  });

  await test('Monthly Attendance Matrix maps days 1-31, Sundays, holidays, P/L/A/Lv counts, daily present totals, and percent math', () => {
    const cfg = createDefaultAttendanceConfig(SCHOOL_A);
    cfg.holidays = [{ dateKey: '2026-12-25', label: 'Christmas' }];
    const studentA = makeSyntheticStudent('mx_a', 'Matrix Student A', '8 - A', '01').student;
    const studentB = makeSyntheticStudent('mx_b', 'Matrix Student B', '8 - A', '02').student;
    const studentC = makeSyntheticStudent('mx_c', 'Other Class Student', '9 - B', '01').student;
    const makeRecord = (
      student: Student,
      dateKey: string,
      status: AttendanceRecord['status']
    ): AttendanceRecord => ({
      id: makeRecordId(dateKey, student.id),
      ownerId: SCHOOL_A,
      studentId: student.id,
      sessionId: makeSessionId(dateKey, student.classGrade || '8 - A'),
      dateKey,
      classKey: student.classGrade || '8 - A',
      className: '8',
      section: 'A',
      status,
      source: 'manual',
      markedAtIso: `${dateKey}T03:00:00.000Z`,
      markedTimeLocal: '08:30:00',
      markedByUid: 'uid_admin_a',
      markedByEmail: 'admin@alpha.test',
      note: '',
      isCorrected: false,
      correctionCount: 0,
    });
    const records: AttendanceRecord[] = [
      makeRecord(studentA, '2026-12-01', 'present'),
      makeRecord(studentA, '2026-12-02', 'late'),
      makeRecord(studentA, '2026-12-03', 'absent'),
      makeRecord(studentA, '2026-12-04', 'leave'),
      makeRecord(studentB, '2026-12-01', 'present'),
      makeRecord(studentB, '2026-12-02', 'present'),
      makeRecord(studentC, '2026-12-01', 'late'),
    ];
    const matrix = buildMonthlyAttendanceMatrix({
      students: [studentA, studentB, studentC],
      records,
      config: cfg,
      yearMonth: '2026-12',
      classKeyFilter: 'ALL',
      schoolName: 'DIAMOND JUBILEE',
      todayKey: '2026-12-10',
      now: new Date('2026-12-10T06:30:00.000Z'),
    });
    assert.equal(matrix.sheets.length, 2);
    const classA = matrix.sheets.find((sheet) => sheet.classKey === '8 - A');
    const classB = matrix.sheets.find((sheet) => sheet.classKey === '9 - B');
    assert.ok(classA && classB);
    assert.equal(classA.days.length, 31);
    assert.deepEqual(classA.days.map((day) => day.day), Array.from({ length: 31 }, (_, i) => i + 1));
    assert.equal(classA.days[5].kind, 'off'); // 6 Dec 2026 is Sunday
    assert.equal(classA.days[24].kind, 'holiday'); // 25 Dec Christmas
    assert.equal(classA.workingDays, listWorkingDateKeysInMonth('2026-12', cfg).length);
    const rowA = classA.students.find((row) => row.studentId === 'mx_a');
    const rowB = classA.students.find((row) => row.studentId === 'mx_b');
    assert.ok(rowA && rowB);
    assert.equal(rowA.cells[0], 'P');
    assert.equal(rowA.cells[1], 'L');
    assert.equal(rowA.cells[2], 'A');
    assert.equal(rowA.cells[3], 'Lv');
    assert.equal(rowA.cells[5], 'S');
    assert.equal(rowA.cells[24], 'H');
    assert.equal(rowA.cells[10], '-'); // 11 Dec is after todayKey
    assert.equal(rowB.cells[2], '-'); // unmarked working day
    assert.equal(rowA.present, 1);
    assert.equal(rowA.late, 1);
    assert.equal(rowA.absent, 1);
    assert.equal(rowA.leave, 1);
    const denom = classA.workingDays - rowA.leave;
    assert.equal(rowA.attendanceRatePct, Math.round(((rowA.present + rowA.late) / denom) * 1000) / 10);
    const monthly = buildMonthlyStudentReport([studentA], records, '2026-12', cfg, '8 - A')[0];
    assert.equal(rowA.present, monthly.present);
    assert.equal(rowA.late, monthly.late);
    assert.equal(rowA.absent, monthly.absent);
    assert.equal(rowA.leave, monthly.leave);
    assert.equal(rowA.attendanceRatePct, monthly.attendanceRatePct);
    assert.equal(classA.dailyPresentCounts[0], 2);
    assert.equal(classA.dailyPresentCounts[1], 2);
    assert.equal(classA.dailyPresentCounts[5], 0);
    assert.equal(classA.presentTotal, 3);
    assert.equal(classA.lateTotal, 1);
    const html = renderAttendanceMatrixHtml(matrix);
    assert.match(html, /@page \{ size: A4 landscape; margin: 8mm; \}/);
    assert.match(html, /MONTHLY ATTENDANCE MATRIX — DECEMBER 2026/);
    assert.match(html, /ScholarCard Pro · Official Attendance Register/);
    assert.match(html, /Daily Present Count/);
    assert.match(html, /Class Teacher Signature/);
    assert.match(html, /Principal Signature &amp; Seal/);
    assert.match(html, /thead \{ display: table-header-group; \}/);
    assert.match(html, /tr \{ break-inside: avoid; page-break-inside: avoid; \}/);
    assert.match(html, /Class: 8 - A/);
    assert.match(html, /Class: 9 - B/);
    const feb = buildMonthlyAttendanceMatrix({
      students: [studentA],
      records: [],
      config: cfg,
      yearMonth: '2026-02',
      classKeyFilter: '8 - A',
      schoolName: 'DIAMOND JUBILEE',
      todayKey: '2026-02-28',
    });
    assert.equal(feb.sheets[0].days.length, 28);
    assert.equal(feb.sheets[0].days[27].day, 28);
  });

  console.log(`\nALL ${passed}/${passed} ATTENDANCE SYSTEM TESTS PASSED.`);
}

run().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
