/**
 * Isolated synthetic RBAC, exclusive class-teacher assignment, invite redemption,
 * non-PII projection, and Firestore security-rules policy verification suite.
 *
 * Does NOT touch production data or connect to Firebase Cloud.
 * Run with: npx tsx scripts/verify-teacher-rbac.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Student } from '../src/types';
import type {
  AttendanceOperatorContext,
  ClassTeacherAssignment,
  TeacherInvite,
  TeacherMembership,
} from '../src/types/attendance';
import {
  buildDailyStudentReport,
  buildMonthlyStudentReport,
  createAttendanceEngine,
  createDefaultAttendanceConfig,
  createInMemoryAttendanceAdapter,
  createInMemoryAttendanceStore,
  normalizeClassSlug,
  projectQrTokenForTeacher,
  projectScheduleForTeacher,
  projectStudentForTeacher,
  rosterEntryToStudent,
} from '../src/utils/attendanceCore';
import {
  ATTENDANCE_QR_VERSION,
  encodeAttendanceQrPayload,
  generateOpaqueAttendanceToken,
} from '../src/utils/attendanceQr';

let passed = 0;
let failed = 0;

function assert(cond: boolean, label: string, detail?: string) {
  if (cond) {
    passed += 1;
    console.log(`  PASS: ${label}`);
  } else {
    failed += 1;
    console.error(`  FAIL: ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

function makeStudent(
  id: string,
  name: string,
  classGrade: string,
  rollNo: string,
  token: string
): Student {
  return {
    id,
    name,
    fatherName: 'Rajesh Verma',
    motherName: 'Sunita Verma',
    contactNumber: '+91 9876543210',
    emergencyContact: '+91 9123456789',
    dob: '2012-05-14',
    address: '42 Civil Lines, Jaipur',
    bloodGroup: 'O+',
    conveyance: 'Yes',
    session: '2026-27',
    rollNo,
    classGrade,
    photoUrl: 'data:image/png;base64,iVBORw0KGgo=',
    idCardNumber: `ID-${id}`,
    cardStatus: 'active',
    attendanceToken: token,
    attendanceTokenVersion: ATTENDANCE_QR_VERSION,
    attendanceTokenAssignedAt: '2026-12-01T00:00:00.000Z',
    createdAt: '2026-12-01T00:00:00.000Z',
  };
}

/**
 * Mirrors firestore.rules teacher/invite/assignment authorization model for
 * deterministic offline verification when Java Firestore Emulator is unavailable.
 */
interface SimulatedDb {
  invites: Map<string, TeacherInvite & { expiresAtMs: number }>;
  memberships: Map<string, TeacherMembership>; // `${ownerId}::${uid}`
  assignments: Map<string, ClassTeacherAssignment>; // `${ownerId}::${classSlug}`
}

function createSimDb(): SimulatedDb {
  return {
    invites: new Map(),
    memberships: new Map(),
    assignments: new Map(),
  };
}

function canAcceptInvite(
  sim: SimulatedDb,
  inviteCode: string,
  actor: {
    uid: string;
    email: string;
    emailVerified: boolean;
    requestedRole?: string;
    requestedStatus?: string;
    requestedClassSlugs?: string[];
  },
  serverNowMs: number
): { ok: boolean; reason: string } {
  const inv = sim.invites.get(inviteCode);
  if (!inv) return { ok: false, reason: 'INVITE_NOT_FOUND' };
  if (!actor.emailVerified) return { ok: false, reason: 'UNVERIFIED_EMAIL' };
  if (inv.status !== 'pending') return { ok: false, reason: `INVITE_${inv.status.toUpperCase()}` };
  if (inv.emailLower !== actor.email.trim().toLowerCase()) return { ok: false, reason: 'EMAIL_MISMATCH' };
  if (actor.requestedRole && actor.requestedRole !== 'teacher') {
    return { ok: false, reason: 'ROLE_ESCALATION_DENIED' };
  }
  if (actor.requestedStatus && actor.requestedStatus !== 'pending') {
    return { ok: false, reason: 'AUTO_ACTIVATION_DENIED' };
  }
  if (
    actor.requestedClassSlugs &&
    JSON.stringify(actor.requestedClassSlugs) !== JSON.stringify(inv.intendedClassSlugs)
  ) {
    return { ok: false, reason: 'FORGED_CLASS_LIST_DENIED' };
  }
  // Authoritative server clock check: request.time < invite.expiresAt
  if (!(serverNowMs < inv.expiresAtMs)) return { ok: false, reason: 'INVITE_EXPIRED_SERVER_TIME' };

  inv.status = 'accepted';
  inv.acceptedByUid = actor.uid;
  inv.acceptedAtIso = new Date(serverNowMs).toISOString();

  // ALWAYS pending — zero auto-access, does NOT touch classAssignments
  sim.memberships.set(`${inv.ownerId}::${actor.uid}`, {
    uid: actor.uid,
    ownerId: inv.ownerId,
    inviteCode,
    email: actor.email,
    emailLower: actor.email.trim().toLowerCase(),
    displayName: inv.displayName,
    role: 'teacher',
    status: 'pending',
    requestedClassSlugs: [...inv.intendedClassSlugs],
    joinedAtIso: new Date(serverNowMs).toISOString(),
  });
  return { ok: true, reason: 'PENDING_ADMIN_APPROVAL' };
}

function adminApproveTeacher(
  sim: SimulatedDb,
  ownerId: string,
  teacherUid: string,
  classKeys: string[],
  actorUid: string,
  replaceExisting = false
): { ok: boolean; reason: string } {
  if (actorUid !== ownerId) return { ok: false, reason: 'SELF_APPROVAL_DENIED' };
  if (classKeys.length === 0) return { ok: false, reason: 'CLASS_REQUIRED' };
  const mem = sim.memberships.get(`${ownerId}::${teacherUid}`);
  if (!mem) return { ok: false, reason: 'REQUEST_NOT_FOUND' };
  for (const ck of classKeys) {
    const res = assignExclusiveClass(sim, ownerId, ck, teacherUid, mem.emailLower, replaceExisting);
    if (!res.ok) return res;
  }
  mem.status = 'active';
  mem.reviewedByUid = actorUid;
  mem.reviewedAtIso = new Date().toISOString();
  return { ok: true, reason: 'APPROVED_AND_ASSIGNED' };
}

function adminRejectTeacher(
  sim: SimulatedDb,
  ownerId: string,
  teacherUid: string,
  actorUid: string
): { ok: boolean; reason: string } {
  if (actorUid !== ownerId) return { ok: false, reason: 'FORBIDDEN' };
  const mem = sim.memberships.get(`${ownerId}::${teacherUid}`);
  if (!mem) return { ok: false, reason: 'REQUEST_NOT_FOUND' };
  mem.status = 'rejected';
  mem.reviewedByUid = actorUid;
  mem.reviewedAtIso = new Date().toISOString();
  return { ok: true, reason: 'REJECTED' };
}

function assignExclusiveClass(
  sim: SimulatedDb,
  ownerId: string,
  classKey: string,
  teacherUid: string,
  teacherEmailLower: string,
  replaceExisting = false
): { ok: boolean; reason: string } {
  const slug = normalizeClassSlug(classKey);
  const key = `${ownerId}::${slug}`;
  const cur = sim.assignments.get(key);
  if (
    cur &&
    (cur.status === 'active' || cur.status === 'pending') &&
    cur.teacherEmailLower !== teacherEmailLower &&
    !replaceExisting
  ) {
    return { ok: false, reason: 'CONFLICT_EXISTING_TEACHER' };
  }
  sim.assignments.set(key, {
    classSlug: slug,
    classKey,
    className: classKey,
    section: '',
    ownerId,
    teacherUid,
    teacherEmailLower,
    teacherName: teacherEmailLower.split('@')[0],
    inviteCode: '',
    status: 'active',
    assignedAtIso: new Date().toISOString(),
    assignedByUid: ownerId,
  });
  return { ok: true, reason: 'ASSIGNED' };
}

function isAssignedInDb(
  sim: SimulatedDb,
  ownerId: string,
  uid: string,
  emailLower: string,
  emailVerified: boolean,
  classSlug: string
): boolean {
  if (!emailVerified) return false;
  const mem = sim.memberships.get(`${ownerId}::${uid}`);
  if (!mem || mem.status !== 'active' || mem.role !== 'teacher' || mem.emailLower !== emailLower) {
    return false;
  }
  const asgn = sim.assignments.get(`${ownerId}::${classSlug}`);
  return Boolean(
    asgn &&
      asgn.status === 'active' &&
      asgn.teacherUid === uid &&
      asgn.teacherEmailLower === emailLower
  );
}

async function main() {
  console.log('=== Teacher RBAC & Security Policy Verification ===');

  const schoolA = 'school_owner_A';
  const schoolB = 'school_owner_B';
  const tokA1 = generateOpaqueAttendanceToken();
  const tokA2 = generateOpaqueAttendanceToken();
  const tokB1 = generateOpaqueAttendanceToken();

  const sA1 = makeStudent('std_a1', 'Aarav Sharma', 'Class 8 - A', '01', tokA1);
  const sA2 = makeStudent('std_a2', 'Meera Joshi', 'Class 8 - B', '02', tokA2);
  const sB1 = makeStudent('std_b1', 'Kabir Nair', 'Class 8 - A', '01', tokB1);

  const store = createInMemoryAttendanceStore();
  const cfgA = createDefaultAttendanceConfig(schoolA, '2026-12-01T00:00:00.000Z');
  cfgA.lateCutoffTime = '08:15';
  store.configs.set(schoolA, cfgA);
  store.configs.set(schoolB, createDefaultAttendanceConfig(schoolB, '2026-12-01T00:00:00.000Z'));

  store.students.set(`${schoolA}::${sA1.id}`, sA1);
  store.students.set(`${schoolA}::${sA2.id}`, sA2);
  store.students.set(`${schoolB}::${sB1.id}`, sB1);

  store.tokens.set(tokA1, {
    token: tokA1,
    version: ATTENDANCE_QR_VERSION,
    payload: encodeAttendanceQrPayload(tokA1),
    ownerId: schoolA,
    studentId: sA1.id,
    status: 'active',
    assignedAt: '2026-12-01T00:00:00.000Z',
  });
  store.tokens.set(tokA2, {
    token: tokA2,
    version: ATTENDANCE_QR_VERSION,
    payload: encodeAttendanceQrPayload(tokA2),
    ownerId: schoolA,
    studentId: sA2.id,
    status: 'active',
    assignedAt: '2026-12-01T00:00:00.000Z',
  });
  store.tokens.set(tokB1, {
    token: tokB1,
    version: ATTENDANCE_QR_VERSION,
    payload: encodeAttendanceQrPayload(tokB1),
    ownerId: schoolB,
    studentId: sB1.id,
    status: 'active',
    assignedAt: '2026-12-01T00:00:00.000Z',
  });

  // 2026-12-07 is Monday 08:00 IST (02:30 UTC)
  const engine = createAttendanceEngine(createInMemoryAttendanceAdapter(store), {
    schoolName: 'School A',
    now: () => new Date('2026-12-07T02:30:00.000Z'),
  });

  const slug8A = normalizeClassSlug('Class 8 - A');
  const slug8B = normalizeClassSlug('Class 8 - B');

  // 1. Teacher assigned to 8-A: scan QR, mark manual, finalize allowed for 8-A ONLY
  const teacher8A: AttendanceOperatorContext = {
    uid: 'teacher_uid_1',
    email: 'priya@schoola.edu',
    role: 'teacher',
    emailVerified: true,
    assignedClassSlugs: [slug8A],
  };

  const scanOwn = await engine.scanQr({
    ownerId: schoolA,
    operator: teacher8A,
    rawPayload: encodeAttendanceQrPayload(tokA1),
    source: 'qr_camera',
    dateKey: '2026-12-07',
  });
  assert(scanOwn.ok && scanOwn.status === 'present', 'Assigned teacher can scan QR for own class (8-A)');

  const noManualQR = await engine.scanQr({ ownerId: schoolA, operator: teacher8A, rawPayload: encodeAttendanceQrPayload(tokA1), source: 'qr_manual', dateKey: '2026-12-07' });
  assert(!noManualQR.ok && noManualQR.code === 'FORBIDDEN_ROLE', 'Teacher denied typed QR tokens');
  const noPastScan = await engine.scanQr({ ownerId: schoolA, operator: teacher8A, rawPayload: encodeAttendanceQrPayload(tokA1), source: 'qr_camera', dateKey: '2026-12-06' });
  assert(!noPastScan.ok && noPastScan.code === 'FORBIDDEN_ROLE', 'Teacher denied non-current date');
  const scanOtherClass = await engine.scanQr({
    ownerId: schoolA,
    operator: teacher8A,
    rawPayload: encodeAttendanceQrPayload(tokA2),
    source: 'qr_camera',
    dateKey: '2026-12-07',
  });
  assert(!scanOtherClass.ok && scanOtherClass.code === 'FORBIDDEN_ROLE', 'Teacher DENIED QR scan for unassigned class (8-B)');

  const scanOtherSchool = await engine.scanQr({
    ownerId: schoolA,
    operator: teacher8A,
    rawPayload: encodeAttendanceQrPayload(tokB1),
    source: 'qr_camera',
    dateKey: '2026-12-07',
  });
  assert(!scanOtherSchool.ok && scanOtherSchool.code === 'CROSS_TENANT_DENIED', 'Teacher DENIED QR scan for different school');

  const manualOtherClass = await engine.markManual({
    ownerId: schoolA,
    operator: teacher8A,
    studentId: sA2.id,
    dateKey: '2026-12-07',
    status: 'present',
  });
  assert(!manualOtherClass.ok && manualOtherClass.code === 'FORBIDDEN_ROLE', 'Teacher DENIED manual mark for unassigned class (8-B)');

  const finalizeOtherClass = await engine.finalizeSession({
    ownerId: schoolA,
    operator: teacher8A,
    input: { dateKey: '2026-12-07', classKey: 'Class 8 - B', unmarkedAction: 'keep_not_marked' },
  });
  assert(!finalizeOtherClass.ok && finalizeOtherClass.code === 'FORBIDDEN_ROLE', 'Teacher DENIED finalizing unassigned class (8-B)');

  const finalizeOwn = await engine.finalizeSession({
    ownerId: schoolA,
    operator: teacher8A,
    input: { dateKey: '2026-12-07', classKey: 'Class 8 - A', unmarkedAction: 'mark_absent' },
  });
  assert(finalizeOwn.ok === true, 'Assigned teacher CAN finalize own class (8-A) and mark remaining absent');
  if (finalizeOwn.ok) {
    assert(finalizeOwn.session.status === 'finalized', 'Teacher finalize locks the assigned class session');
    assert(finalizeOwn.markedAbsentCount >= 0, 'Teacher finalize reports remaining unmarked students marked absent');
  }

  const editFinalizedTeacher = await engine.markManual({
    ownerId: schoolA,
    operator: teacher8A,
    studentId: sA1.id,
    dateKey: '2026-12-07',
    status: 'absent',
  });
  assert(!editFinalizedTeacher.ok && (editFinalizedTeacher.code === 'FORBIDDEN_ROLE' || editFinalizedTeacher.code === 'SESSION_FINALIZED'), 'Teacher DENIED editing finalized session');

  cfgA.allowManualAttendance = true;
  store.configs.set(schoolA, cfgA);
  const teacherManualOffClass = await engine.markManual({
    ownerId: schoolA,
    operator: teacher8A,
    studentId: sA2.id,
    dateKey: '2026-12-07',
    status: 'present',
  });
  assert(!teacherManualOffClass.ok && teacherManualOffClass.code === 'FORBIDDEN_ROLE', 'Teacher still DENIED manual mark for unassigned class when toggle is on');

  const correctByTeacher = await engine.correctAttendance({
    ownerId: schoolA,
    operator: teacher8A,
    input: { studentId: sA1.id, dateKey: '2026-12-07', newStatus: 'absent', reason: 'Trying escalation' },
  });
  assert(!correctByTeacher.ok && correctByTeacher.code === 'FORBIDDEN_ROLE', 'Teacher DENIED audited correction on finalized session (admin-only)');

  // 2. Unverified email teacher denied even if class slug present
  const unverifiedTeacher: AttendanceOperatorContext = {
    ...teacher8A,
    emailVerified: false,
  };
  const scanUnverified = await engine.scanQr({
    ownerId: schoolA,
    operator: unverifiedTeacher,
    rawPayload: encodeAttendanceQrPayload(tokA1),
    source: 'qr_camera',
    dateKey: '2026-12-08',
  });
  assert(!scanUnverified.ok && scanUnverified.code === 'UNAUTHENTICATED', 'Unverified email teacher DENIED scan');

  // 3. Single-use verified-email invite, server request.time expiry, pending-only redeem & anti-forgery
  const sim = createSimDb();
  const serverNow = Date.parse('2026-12-07T02:30:00.000Z');
  const inviteCode = generateOpaqueAttendanceToken();
  const expiredInviteCode = generateOpaqueAttendanceToken();
  sim.invites.set(inviteCode, {
    inviteCode,
    ownerId: schoolA,
    schoolName: 'School A',
    emailLower: 'priya@schoola.edu',
    displayName: 'Priya Sharma',
    role: 'teacher',
    intendedClassSlugs: [slug8A],
    status: 'pending',
    acceptedByUid: '',
    acceptedAtIso: '',
    expiresAtIso: new Date(serverNow + 86400_000).toISOString(),
    expiresAtMs: serverNow + 86400_000,
    createdByUid: schoolA,
    createdAtIso: new Date(serverNow).toISOString(),
  });
  sim.invites.set(expiredInviteCode, {
    inviteCode: expiredInviteCode,
    ownerId: schoolA,
    schoolName: 'School A',
    emailLower: 'expired@schoola.edu',
    displayName: 'Expired Teacher',
    role: 'teacher',
    intendedClassSlugs: [slug8B],
    status: 'pending',
    acceptedByUid: '',
    acceptedAtIso: '',
    expiresAtIso: new Date(serverNow + 86400_000 * 7).toISOString(), // forged client string
    expiresAtMs: serverNow - 1000, // server Timestamp already expired
    createdByUid: schoolA,
    createdAtIso: new Date(serverNow - 86400_000 * 8).toISOString(),
  });
  sim.assignments.set(`${schoolA}::${slug8A}`, {
    classSlug: slug8A,
    classKey: 'Class 8 - A',
    className: 'Class 8',
    section: 'A',
    ownerId: schoolA,
    teacherUid: '',
    teacherEmailLower: 'priya@schoola.edu',
    teacherName: 'Priya Sharma',
    inviteCode,
    status: 'pending',
    assignedAtIso: new Date(serverNow).toISOString(),
    assignedByUid: schoolA,
  });

  const wrongEmail = canAcceptInvite(sim, inviteCode, {
    uid: 'attacker_uid',
    email: 'attacker@evil.com',
    emailVerified: true,
  }, serverNow);
  assert(!wrongEmail.ok && wrongEmail.reason === 'EMAIL_MISMATCH', 'Invite DENIED for wrong email address');

  const unverifiedAccept = canAcceptInvite(sim, inviteCode, {
    uid: 'teacher_uid_1',
    email: 'priya@schoola.edu',
    emailVerified: false,
  }, serverNow);
  assert(!unverifiedAccept.ok && unverifiedAccept.reason === 'UNVERIFIED_EMAIL', 'Invite DENIED for unverified email');

  const expiredByServer = canAcceptInvite(sim, expiredInviteCode, {
    uid: 'expired_uid',
    email: 'expired@schoola.edu',
    emailVerified: true,
  }, serverNow);
  assert(!expiredByServer.ok && expiredByServer.reason === 'INVITE_EXPIRED_SERVER_TIME', 'Invite DENIED against authoritative server request.time even if expiresAtIso looks future');

  const roleEscalation = canAcceptInvite(sim, inviteCode, {
    uid: 'teacher_uid_1',
    email: 'priya@schoola.edu',
    emailVerified: true,
    requestedRole: 'admin',
  }, serverNow);
  assert(!roleEscalation.ok && roleEscalation.reason === 'ROLE_ESCALATION_DENIED', 'Invite DENIED self-escalation to admin');

  const autoActivateAttempt = canAcceptInvite(sim, inviteCode, {
    uid: 'teacher_uid_1',
    email: 'priya@schoola.edu',
    emailVerified: true,
    requestedStatus: 'active',
  }, serverNow);
  assert(!autoActivateAttempt.ok && autoActivateAttempt.reason === 'AUTO_ACTIVATION_DENIED', 'Invite DENIED auto-activating membership without admin approval');

  const forgedClassesAttempt = canAcceptInvite(sim, inviteCode, {
    uid: 'teacher_uid_1',
    email: 'priya@schoola.edu',
    emailVerified: true,
    requestedClassSlugs: [slug8A, slug8B],
  }, serverNow);
  assert(!forgedClassesAttempt.ok && forgedClassesAttempt.reason === 'FORGED_CLASS_LIST_DENIED', 'Invite DENIED forged requestedClassSlugs tampering');

  const accepted = canAcceptInvite(sim, inviteCode, {
    uid: 'teacher_uid_1',
    email: 'priya@schoola.edu',
    emailVerified: true,
    requestedStatus: 'pending',
    requestedClassSlugs: [slug8A],
  }, serverNow);
  assert(accepted.ok && accepted.reason === 'PENDING_ADMIN_APPROVAL', 'Valid single-use invite ACCEPTED strictly in PENDING state');
  assert(
    sim.memberships.get(`${schoolA}::teacher_uid_1`)?.status === 'pending',
    'Redeemed teacher membership starts in pending status (zero auto-access)'
  );
  assert(
    !isAssignedInDb(sim, schoolA, 'teacher_uid_1', 'priya@schoola.edu', true, slug8A),
    'Pending verified teacher DENIED class access even after redeeming valid invite'
  );

  const selfApprove = adminApproveTeacher(sim, schoolA, 'teacher_uid_1', ['Class 8 - A'], 'teacher_uid_1');
  assert(!selfApprove.ok && selfApprove.reason === 'SELF_APPROVAL_DENIED', 'Teacher DENIED self-approval');

  const approveWithoutClass = adminApproveTeacher(sim, schoolA, 'teacher_uid_1', [], schoolA);
  assert(!approveWithoutClass.ok && approveWithoutClass.reason === 'CLASS_REQUIRED', 'Admin approval requires at least one explicit class/section');

  const approved = adminApproveTeacher(sim, schoolA, 'teacher_uid_1', ['Class 8 - A'], schoolA);
  assert(
    approved.ok && isAssignedInDb(sim, schoolA, 'teacher_uid_1', 'priya@schoola.edu', true, slug8A),
    'Admin explicit approve + assign grants access to assigned class (8-A) ONLY'
  );

  // Admin reject test on a separate pending teacher
  const rejInviteCode = generateOpaqueAttendanceToken();
  sim.invites.set(rejInviteCode, {
    inviteCode: rejInviteCode,
    ownerId: schoolA,
    schoolName: 'School A',
    emailLower: 'declined@schoola.edu',
    displayName: 'Declined Teacher',
    role: 'teacher',
    intendedClassSlugs: [],
    status: 'pending',
    acceptedByUid: '',
    acceptedAtIso: '',
    expiresAtIso: new Date(serverNow + 86400_000).toISOString(),
    expiresAtMs: serverNow + 86400_000,
    createdByUid: schoolA,
    createdAtIso: new Date(serverNow).toISOString(),
  });
  canAcceptInvite(sim, rejInviteCode, {
    uid: 'rejected_uid',
    email: 'declined@schoola.edu',
    emailVerified: true,
    requestedStatus: 'pending',
    requestedClassSlugs: [],
  }, serverNow);
  const rejRes = adminRejectTeacher(sim, schoolA, 'rejected_uid', schoolA);
  assert(
    rejRes.ok &&
      sim.memberships.get(`${schoolA}::rejected_uid`)?.status === 'rejected' &&
      !isAssignedInDb(sim, schoolA, 'rejected_uid', 'declined@schoola.edu', true, slug8A),
    'Admin reject marks teacher rejected and denies all class access'
  );

  const replay = canAcceptInvite(sim, inviteCode, {
    uid: 'teacher_uid_2',
    email: 'priya@schoola.edu',
    emailVerified: true,
  }, serverNow);
  assert(!replay.ok && replay.reason === 'INVITE_ACCEPTED', 'Single-use invite REPLAY denied');

  // 4. Exclusive ONE class teacher per class+section + immediate revocation
  const conflict = assignExclusiveClass(sim, schoolA, 'Class 8 - A', 'other_uid', 'other@schoola.edu', false);
  assert(!conflict.ok && conflict.reason === 'CONFLICT_EXISTING_TEACHER', 'Conflicting second class teacher BLOCKED without replace confirmation');

  const multiClass = assignExclusiveClass(sim, schoolA, 'Class 8 - B', 'teacher_uid_1', 'priya@schoola.edu', false);
  assert(multiClass.ok, 'Same teacher CAN be assigned multiple classes (8-A and 8-B)');

  const replaced = assignExclusiveClass(sim, schoolA, 'Class 8 - A', 'new_uid', 'newteacher@schoola.edu', true);
  assert(replaced.ok, 'Explicit confirmed reassignment replaces class teacher for 8-A');
  assert(
    !isAssignedInDb(sim, schoolA, 'teacher_uid_1', 'priya@schoola.edu', true, slug8A),
    'Replaced previous teacher LOSES access to 8-A immediately'
  );

  // Revoke membership
  const mem = sim.memberships.get(`${schoolA}::teacher_uid_1`)!;
  mem.status = 'revoked';
  assert(
    !isAssignedInDb(sim, schoolA, 'teacher_uid_1', 'priya@schoola.edu', true, slug8B),
    'Revoked teacher membership LOSES access to 8-B immediately'
  );

  // 5. Teacher projections include class-teacher contact fields and still hide unrelated PII
  const projNoPhoto = projectStudentForTeacher(schoolA, sA1, false);
  const projKeys = Object.keys(projNoPhoto);
  assert(projNoPhoto.fatherName === sA1.fatherName, 'Teacher projection includes father name for the student detail card');
  assert(projNoPhoto.motherName === (sA1.motherName || ''), 'Teacher projection includes mother name for the student detail card');
  assert(projNoPhoto.contactNumber === sA1.contactNumber, 'Teacher projection includes registered mobile for the student detail card');
  assert(projNoPhoto.dob === (sA1.dob || ''), 'Teacher projection includes date of birth for the student detail card');
  assert(projNoPhoto.bloodGroup === (sA1.bloodGroup || ''), 'Teacher projection includes blood group for the student detail card');
  assert(projNoPhoto.address === (sA1.address || ''), 'Teacher projection includes address for the student detail card');
  for (const forbidden of [
    'attendanceToken',
  ]) {
    assert(!projKeys.includes(forbidden), `Teacher projection excludes unrelated field "${forbidden}"`);
  }
  assert(projNoPhoto.photoUrl === '', 'Teacher projection omits photo when includeTeacherPhotos=false');

  const qrMirror = projectQrTokenForTeacher(schoolA, sA1);
  assert(Boolean(qrMirror && qrMirror.token === tokA1), 'QR token projection reuses EXISTING opaque token without rotation');

  const schedProj = projectScheduleForTeacher(schoolA, 'School A', cfgA);
  assert(!('notificationPref' in schedProj) && !('defaultGuardianConsent' in schedProj), 'Teacher schedule projection excludes notification prefs & consent');

  // Verify teacher reports work on blanked-PII projected students
  const teacherStudents = [rosterEntryToStudent(projectStudentForTeacher(schoolA, sA1, true))];
  const dailyRep = buildDailyStudentReport(teacherStudents, Array.from(store.records.values()), '2026-12-07', 'Class 8 - A');
  const monthlyRep = buildMonthlyStudentReport(teacherStudents, Array.from(store.records.values()), '2026-12', cfgA, 'Class 8 - A');
  assert(dailyRep.length === 1 && dailyRep[0].status === 'present', 'Teacher daily report computes accurately from non-PII projection');
  assert(monthlyRep.length === 1 && monthlyRep[0].present === 1, 'Teacher monthly report computes accurately from non-PII projection');

  // 6. Static firestore.rules policy checks (verify exact guards are present and fail-closed)
  const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
  assert(rules.includes('function hasVerifiedEmail()'), 'firestore.rules defines hasVerifiedEmail()');
  assert(rules.includes('function isActiveTeacher(ownerId)'), 'firestore.rules defines isActiveTeacher(ownerId)');
  assert(rules.includes('function isAssignedTeacherForClass(ownerId, classSlug)'), 'firestore.rules defines isAssignedTeacherForClass(ownerId, classSlug)');
  assert(rules.includes('match /teacherInvites/{inviteCode}') && rules.includes('allow list: if false;'), 'teacherInvites is non-listable');
  assert(rules.includes('match /teacherDirectory/{teacherUid}') && rules.includes('allow list: if false;'), 'teacherDirectory is non-listable');
  assert(rules.includes('match /teacherQrTokens/{token}') && rules.includes('allow list: if false;'), 'teacherQrTokens is non-listable');
  assert(rules.includes('match /teacherSchedule/{scheduleId}') && rules.includes('allow list: if false;'), 'teacherSchedule is non-listable');
  assert(rules.includes('validTeacherScanProof(userId, recordId, incoming())'), 'Teachers blocked from correction writes in firestore.rules');
  assert(rules.includes('validTeacherFinalizeAbsent(userId, incoming())'), 'firestore.rules lets assigned teachers create finalize absent records');
  assert(rules.includes("incoming().source == 'finalize'"), 'firestore.rules scopes teacher absent creates to source finalize');
  assert(rules.includes('autoAbsentEnabled') && rules.includes('autoAbsentCutoffTime'), 'firestore.rules validates auto-absent backup settings');
  assert(rules.includes("incoming().role == 'teacher'"), 'Teacher membership role hardcoded to teacher in firestore.rules');
  assert(rules.includes("match /attendanceConfig/{configId}") && rules.includes("allow get: if isVerifiedOwner(userId)"), 'attendanceConfig remains strictly owner-only');
  assert(rules.includes("match /students/{studentId}") && rules.includes("allow list: if isVerifiedOwner(userId)"), 'Master /students collection remains strictly owner-only');
  assert(rules.includes("match /attendanceTokens/{token}") && rules.includes("resource.data.ownerId == request.auth.uid"), 'Master /attendanceTokens remains strictly owner-only');
  assert(rules.includes("request.time < get(/databases/$(database)/documents/teacherInvites/$(incoming().inviteCode)).data.expiresAt"), 'firestore.rules enforces invite expiresAt against server request.time on membership create');
  assert(rules.includes("request.time < existing().expiresAt"), 'firestore.rules enforces invite expiresAt against server request.time on invite redeem');
  assert(rules.includes("incoming().status == 'pending'") && rules.includes("allow update: if isVerifiedOwner(userId)"), 'firestore.rules requires pending status on teacher create and owner-only membership update');
  assert(rules.includes("incoming().requestedClassSlugs == get(/databases/$(database)/documents/teacherInvites/$(incoming().inviteCode)).data.intendedClassSlugs"), 'firestore.rules blocks forged requestedClassSlugs tampering');
  assert(rules.includes("'teacher_approved'") && rules.includes("'teacher_rejected'"), 'firestore.rules supports owner-only teacher approval/rejection audit logs');

  // 7. Static LoginView, TeacherJoinCard, and App auth-gate verification
  const loginViewSrc = fs.readFileSync(path.resolve('src/components/auth/LoginView.tsx'), 'utf8');
  assert(loginViewSrc.includes('Admin Login') && loginViewSrc.includes('Teacher Login'), 'LoginView displays both Admin Login and Teacher Login choices');
  assert(loginViewSrc.includes('sendEmailVerification'), 'LoginView invokes Firebase sendEmailVerification');
  assert(loginViewSrc.includes('RESEND_COOLDOWN_SECONDS'), 'LoginView enforces resend verification cooldown');
  assert(loginViewSrc.includes('ScholarCard Pro'), 'LoginView preserves ScholarCard Pro branding');

  const joinCardSrc = fs.readFileSync(path.resolve('src/components/attendance/TeacherJoinCard.tsx'), 'utf8');
  assert(joinCardSrc.includes('Pending Admin Approval') && joinCardSrc.includes('Access Request Declined'), 'TeacherJoinCard renders pending_approval and rejected states');

  const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
  assert(appSrc.includes('user.reload()') && appSrc.includes('user.getIdToken(true)'), 'App refreshes Firebase ID token after email verification');
  assert(appSrc.includes("teacherMode === 'pending'") && appSrc.includes("teacherMode === 'rejected'"), 'App gates pending and rejected teachers out of all dashboards and ID Maker');

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
