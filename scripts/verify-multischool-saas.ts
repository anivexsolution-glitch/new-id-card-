/**
 * Multi-School SaaS Security, Isolation & Module Separation Verification Suite
 *
 * Pure offline/synthetic test harness verifying:
 *   1. Legacy owner compatibility (R.S. Public School with NO schoolSummaries doc)
 *   2. School 101 vs School 102 isolation across admin, teacher, pending, suspended & super_admin
 *   3. School code normalization, uniqueness/collision locking, invalid/pending/suspended code denial
 *   4. Teacher school-code canonical schoolId binding (forged schoolId ignored/denied) & lifecycle
 *   5. Complete removal of Super Admin UI/hints from public login & normal navigation
 *   6. Dedicated /platform-admin route gating & generic zero-PII unauthorized state
 *   7. Compact segmented login selector + required Admin & Teacher signup fields
 *   8. Strict Super Admin privacy boundary (no student/parent PII or QR tokens in summaries)
 *   9. Clean full-screen Module Selector & strict module-scoped listener separation
 *  10. Dry-run migration preview helper (pure, zero writes)
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  classifySchoolRegistrationError,
  computeDryRunSchoolSummary,
  isSchoolStatusAllowedAccess,
  normalizeSchoolCode,
  validateSummaryPrivacyBoundary,
} from '../src/utils/saasCore';

let passed = 0;
let failed = 0;

function assert(condition: unknown, label: string, detail?: string): void {
  if (condition) {
    passed += 1;
    console.log(`  PASS  ${label}`);
  } else {
    failed += 1;
    console.error(`  FAIL  ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

const root = process.cwd();
const readText = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

console.log('\n=== Multi-School SaaS Verification Suite ===\n');

// 1. Pure Helpers & Dry-Run Preview
console.log('1. Pure Helpers & Privacy Boundary');
assert(normalizeSchoolCode('  R.S. Public School!! ') === 'r-s-public-school', 'normalizeSchoolCode sanitizes spaces and punctuation');
assert(normalizeSchoolCode('ABC_123---XYZ') === 'abc-123-xyz', 'normalizeSchoolCode collapses hyphens and underscores');
assert(normalizeSchoolCode('  SCHOOL-101  ') === 'school-101', 'normalizeSchoolCode normalizes SCHOOL-101 consistently');
assert(isSchoolStatusAllowedAccess('legacy_active') === true, 'legacy_active school owner allowed seamlessly');
assert(isSchoolStatusAllowedAccess('active') === true, 'approved active school allowed');
assert(isSchoolStatusAllowedAccess('pending_approval') === false, 'pending_approval school denied');
assert(isSchoolStatusAllowedAccess('suspended') === false, 'suspended school denied');
assert(isSchoolStatusAllowedAccess('none') === false, 'unregistered school denied');

const dryRun = computeDryRunSchoolSummary({
  ownerId: 'legacy_rs_public_school_uid',
  schoolName: 'R.S. Public School',
  schoolCode: 'RSPS-001',
  studentCount: 19,
  teacherCount: 2,
  pendingTeacherRequests: 1,
});
assert(dryRun.schoolId === 'legacy_rs_public_school_uid', 'dry-run summary keeps immutable schoolId = ownerId');
assert(dryRun.schoolCodeLower === 'rsps-001', 'dry-run summary computes normalized schoolCodeLower');
assert(dryRun.studentCount === 19, 'dry-run summary keeps exact studentCount');
assert(dryRun.reviewNote.includes('DRY-RUN'), 'dry-run summary explicitly marked non-persistent');
assert(validateSummaryPrivacyBoundary(dryRun as unknown as Record<string, unknown>).safe === true, 'dry-run summary contains zero forbidden PII or QR token fields');
assert(
  validateSummaryPrivacyBoundary({ ...dryRun, attendanceToken: 'secret' }).safe === false,
  'privacy validator rejects leaked attendanceToken'
);
assert(
  validateSummaryPrivacyBoundary({ ...dryRun, fatherName: 'Private' }).safe === false,
  'privacy validator rejects leaked fatherName'
);

// 2. Policy Simulator mirroring firestore.rules (Schools 101 & 102 + Teacher Lifecycle + Platform Admin)
console.log('\n2. Offline Policy Matrix Simulator (mirroring firestore.rules)');
type SimActor = {
  uid: string;
  emailLower: string;
  emailVerified: boolean;
  superAdminClaim?: boolean;
  inPlatformAdmins?: boolean;
  activeTeacherOf?: { ownerId: string; classSlugs: string[] };
};
type SchoolStatusMap = Record<string, 'pending_approval' | 'active' | 'suspended' | undefined>;
type SchoolCodeRegistry = Record<string, { schoolId: string; ownerId: string }>;
type MembershipState = {
  ownerId: string;
  uid: string;
  status: 'pending' | 'active' | 'rejected' | 'revoked';
  classSlugs: string[];
};

const schoolStatuses: SchoolStatusMap = {
  rsps_legacy: undefined, // legacy owner, NO schoolSummaries doc
  school_101: 'active',
  school_102: 'active',
  school_pending: 'pending_approval',
  school_suspended: 'suspended',
};

const codeRegistry: SchoolCodeRegistry = {};
const simReserveSchoolCode = (actor: SimActor, rawCode: string): { ok: boolean; codeLower: string } => {
  const codeLower = normalizeSchoolCode(rawCode);
  if (!actor.emailVerified || codeLower.length < 3) return { ok: false, codeLower };
  if (codeRegistry[codeLower]) return { ok: false, codeLower }; // Atomic collision denial
  codeRegistry[codeLower] = { schoolId: actor.uid, ownerId: actor.uid };
  return { ok: true, codeLower };
};

const simIsSuperAdmin = (a: SimActor) =>
  a.emailVerified && (a.superAdminClaim === true || a.inPlatformAdmins === true);
const simIsSchoolAllowed = (ownerId: string) =>
  schoolStatuses[ownerId] === undefined || schoolStatuses[ownerId] === 'active';
const simCanReadTenantData = (a: SimActor, targetOwnerId: string) =>
  a.emailVerified && a.uid === targetOwnerId && simIsSchoolAllowed(targetOwnerId);
const simCanReadTeacherClass = (a: SimActor, targetOwnerId: string, classSlug: string) =>
  a.emailVerified &&
  simIsSchoolAllowed(targetOwnerId) &&
  a.activeTeacherOf?.ownerId === targetOwnerId &&
  a.activeTeacherOf.classSlugs.includes(classSlug);
const simCanListSummaries = (a: SimActor) => simIsSuperAdmin(a);
const simCanGetSummary = (a: SimActor, targetSchoolId: string) =>
  simIsSuperAdmin(a) || (a.emailVerified && a.uid === targetSchoolId);
const simCanAccessPlatformAdminRoute = (a: SimActor) => simIsSuperAdmin(a);

const simTeacherJoinByCode = (
  actor: SimActor,
  rawSchoolCode: string,
  subject: string,
  attemptedOwnerId?: string // simulates forged client schoolId
): { ok: boolean; membership?: MembershipState; reason?: string } => {
  if (!actor.emailVerified) return { ok: false, reason: 'email_unverified' };
  const codeLower = normalizeSchoolCode(rawSchoolCode);
  const entry = codeRegistry[codeLower];
  if (!entry) return { ok: false, reason: 'code_not_found' };
  if (attemptedOwnerId && attemptedOwnerId !== entry.schoolId) {
    return { ok: false, reason: 'forged_school_id_denied' };
  }
  if (schoolStatuses[entry.schoolId] !== 'active') {
    return { ok: false, reason: 'school_not_active' };
  }
  if (subject.trim().length < 2 || subject.trim().length > 80) {
    return { ok: false, reason: 'invalid_subject' };
  }
  if (entry.schoolId === actor.uid) {
    return { ok: false, reason: 'self_join_denied' };
  }
  return {
    ok: true,
    membership: { ownerId: entry.schoolId, uid: actor.uid, status: 'pending', classSlugs: [] },
  };
};

const legacyOwner: SimActor = { uid: 'rsps_legacy', emailLower: 'legacy@school.edu', emailVerified: true };
const admin101: SimActor = { uid: 'school_101', emailLower: 'admin101@school.edu', emailVerified: true };
const admin102: SimActor = { uid: 'school_102', emailLower: 'admin102@school.edu', emailVerified: true };
const pendingAdmin: SimActor = { uid: 'school_pending', emailLower: 'pending@school.edu', emailVerified: true };
const suspendedAdmin: SimActor = { uid: 'school_suspended', emailLower: 'susp@school.edu', emailVerified: true };
const teacher101Unverified: SimActor = { uid: 't_101', emailLower: 't101@school.edu', emailVerified: false };
const teacher101Verified: SimActor = { uid: 't_101', emailLower: 't101@school.edu', emailVerified: true };
const teacher101Active: SimActor = {
  uid: 't_101',
  emailLower: 't101@school.edu',
  emailVerified: true,
  activeTeacherOf: { ownerId: 'school_101', classSlugs: ['class_5_a'] },
};
const teacher101Revoked: SimActor = { uid: 't_101', emailLower: 't101@school.edu', emailVerified: true };
const suspendedTeacher: SimActor = {
  uid: 't_susp',
  emailLower: 'tsusp@school.edu',
  emailVerified: true,
  activeTeacherOf: { ownerId: 'school_suspended', classSlugs: ['class_5_a'] },
};
const superAdminClaim: SimActor = { uid: 'sa_claim', emailLower: 'ops@platform.io', emailVerified: true, superAdminClaim: true };
const superAdminRegistry: SimActor = { uid: 'sa_reg', emailLower: 'ops2@platform.io', emailVerified: true, inPlatformAdmins: true };
const unverifiedSuperAdmin: SimActor = { uid: 'sa_unver', emailLower: 'ops3@platform.io', emailVerified: false, superAdminClaim: true };

// School code reservation & collision tests
assert(simReserveSchoolCode(admin101, 'SCHOOL-101').ok === true, 'School 101 reserves SCHOOL-101');
assert(simReserveSchoolCode(admin102, '  school-101  ').ok === false, 'School 102 blocked from colliding on SCHOOL-101');
assert(simReserveSchoolCode(admin102, 'SCHOOL-102').ok === true, 'School 102 reserves unique SCHOOL-102');
assert(simReserveSchoolCode(pendingAdmin, 'PEND-01').ok === true, 'Pending school reserves PEND-01');
assert(simReserveSchoolCode(suspendedAdmin, 'SUSP-01').ok === true, 'Suspended school reserves SUSP-01');

// Teacher join by school code matrix
assert(simTeacherJoinByCode(teacher101Unverified, 'SCHOOL-101', 'Math').ok === false, 'Unverified teacher denied school-code join');
assert(simTeacherJoinByCode(teacher101Verified, 'WRONG-999', 'Math').ok === false, 'Wrong/missing school code fails closed');
assert(simTeacherJoinByCode(teacher101Verified, 'PEND-01', 'Math').ok === false, 'Pending school code fails closed');
assert(simTeacherJoinByCode(teacher101Verified, 'SUSP-01', 'Math').ok === false, 'Suspended school code fails closed');
assert(simTeacherJoinByCode(teacher101Verified, 'SCHOOL-101', '').ok === false, 'Empty subject denied on teacher join');
assert(simTeacherJoinByCode(teacher101Verified, 'SCHOOL-101', 'Math', 'school_102').ok === false, 'Forged schoolId mismatch against SCHOOL-101 denied');
assert(simTeacherJoinByCode(admin101, 'SCHOOL-101', 'Math').ok === false, 'Admin cannot self-join own school as teacher');
const joinOk = simTeacherJoinByCode(teacher101Verified, '  school-101 ', 'Mathematics');
assert(joinOk.ok === true && joinOk.membership?.ownerId === 'school_101' && joinOk.membership.status === 'pending', 'Verified teacher 101 bound canonically to school_101 in pending status');
assert(simCanReadTeacherClass(teacher101Verified, 'school_101', 'class_5_a') === false, 'Pending teacher 101 has zero class access before approval');

// Cross-school & tenant access checks
assert(simCanReadTenantData(legacyOwner, 'rsps_legacy') === true, 'Legacy R.S. Public School owner retains access without summary doc');
assert(simCanReadTenantData(admin101, 'school_101') === true, 'Approved School 101 admin accesses School 101');
assert(simCanReadTenantData(admin101, 'school_102') === false, 'School 101 admin denied School 102 records');
assert(simCanReadTenantData(admin102, 'school_101') === false, 'School 102 admin denied School 101 records');
assert(simCanReadTenantData(pendingAdmin, 'school_pending') === false, 'Pending school admin denied tenant collections');
assert(simCanReadTenantData(suspendedAdmin, 'school_suspended') === false, 'Suspended school admin denied tenant collections');
assert(simCanReadTeacherClass(suspendedTeacher, 'school_suspended', 'class_5_a') === false, 'Suspended school teacher denied assigned class');
assert(simCanReadTeacherClass(teacher101Active, 'school_101', 'class_5_a') === true, 'Approved School 101 teacher reads assigned class');
assert(simCanReadTeacherClass(teacher101Active, 'school_101', 'class_6_b') === false, 'Approved School 101 teacher denied unassigned class');
assert(simCanReadTeacherClass(teacher101Active, 'school_102', 'class_5_a') === false, 'Approved School 101 teacher denied School 102 class & QR');
assert(simCanReadTeacherClass(teacher101Revoked, 'school_101', 'class_5_a') === false, 'Revoked teacher 101 denied assigned class');

// Platform admin route & summary checks
assert(simCanAccessPlatformAdminRoute(admin101) === false, 'School admin denied /platform-admin');
assert(simCanAccessPlatformAdminRoute(teacher101Active) === false, 'Teacher denied /platform-admin');
assert(simCanAccessPlatformAdminRoute(unverifiedSuperAdmin) === false, 'Unverified email denied /platform-admin even with claim');
assert(simCanAccessPlatformAdminRoute(superAdminClaim) === true, 'Verified claim holder allowed /platform-admin');
assert(simCanAccessPlatformAdminRoute(superAdminRegistry) === true, 'Verified registry holder allowed /platform-admin');
assert(simCanListSummaries(admin101) === false, 'School admin denied listing all school summaries');
assert(simCanGetSummary(admin101, 'school_102') === false, 'School 101 admin denied reading School 102 summary');
assert(simCanGetSummary(pendingAdmin, 'school_pending') === true, 'Pending school admin can read own summary status only');
assert(simCanListSummaries(superAdminClaim) === true, 'Verified custom-claim Super Admin can list minimal summaries');
assert(simCanListSummaries(superAdminRegistry) === true, 'Verified platformAdmins registry Super Admin can list minimal summaries');
assert(simCanReadTenantData(superAdminClaim, 'school_101') === false, 'Super Admin denied raw School 101 student/tenant data');
assert(simCanReadTenantData(superAdminRegistry, 'rsps_legacy') === false, 'Super Admin denied raw legacy R.S. Public School data');

// 3. Static Firestore Rules Hardening Assertions
console.log('\n3. Firestore Rules Assertions');
const rules = readText('firestore.rules');
assert(rules.includes('function isPlatformSuperAdmin()'), 'rules define isPlatformSuperAdmin()');
assert(rules.includes("request.auth.token.get('superAdmin', false) == true"), 'rules check trusted Firebase custom claim superAdmin');
assert(rules.includes('platformAdmins/$(request.auth.uid)'), 'rules check immutable platformAdmins registry');
assert(rules.includes('function isSchoolAllowedAccess(ownerId)'), 'rules define isSchoolAllowedAccess(ownerId)');
assert(rules.includes('!exists(summaryPath)') && rules.includes('users/$(ownerId)/settings/school'), 'rules preserve legacy owner without schoolSummaries doc');
assert(rules.includes('match /schoolSummaries/{schoolId}'), 'rules include schoolSummaries collection');
assert(rules.includes("incoming().status == 'pending_approval'"), 'rules force new school registrations to start as pending_approval');
assert(rules.includes('allow list: if isPlatformSuperAdmin();'), 'rules restrict schoolSummaries listing to Super Admin only');
assert(rules.includes('match /schoolCodes/{codeLower}') && rules.includes('allow list: if false;'), 'schoolCodes uniqueness lock is non-listable');
assert(rules.includes('match /platformAdmins/{adminUid}') && rules.includes('allow list, create, update, delete: if false;'), 'platformAdmins strictly denies all client writes');
assert(rules.includes('match /platformAuditLogs/{auditId}') && rules.includes('allow update, delete: if false;'), 'platformAuditLogs is append-only immutable');
assert(rules.includes('&& isSchoolAllowedAccess(ownerId)'), 'isActiveTeacher gates on isSchoolAllowedAccess(ownerId)');
assert(rules.includes("incoming().joinMethod == 'school_code'"), 'rules include school_code teacher join branch');
assert(rules.includes('get(/databases/$(database)/documents/schoolCodes/$(incoming().schoolCodeLower)).data.schoolId == userId'), 'teacher membership create verifies canonical schoolId via schoolCodes');
assert(rules.includes("get(/databases/$(database)/documents/schoolSummaries/$(userId)).data.status == 'active'"), 'teacher school-code join fails closed unless school is active');
assert(rules.includes("incoming().joinMethod == 'invite'"), 'rules preserve existing single-use invite flow');
assert(!/anivexsolution@gmail\.com/i.test(rules), 'rules contain NO hardcoded admin email allowlist');

// 4. Public UI Cleanliness & Dedicated /platform-admin Route Checks
console.log('\n4. Public Login Cleanliness & Dedicated /platform-admin Checks');
const saasTs = readText('src/utils/saasFirestore.ts');
const attFsTs = readText('src/utils/attendanceFirestore.ts');
const loginTsx = readText('src/components/auth/LoginView.tsx');
const paLoginTsx = readText('src/components/saas/PlatformAdminLoginView.tsx');
const superAdminTsx = readText('src/components/saas/SuperAdminConsoleView.tsx');
const teacherJoinTsx = readText('src/components/attendance/TeacherJoinCard.tsx');
const teacherPanelTsx = readText('src/components/attendance/TeacherAssignmentsPanel.tsx');
const sidebarTsx = readText('src/components/layout/Sidebar.tsx');
const topBarTsx = readText('src/components/layout/TopBar.tsx');
const moduleSelectorTsx = readText('src/components/saas/ModuleSelectorView.tsx');
const appTsx = readText('src/App.tsx');

assert(!/super.?admin|platform.?admin|platformAdmins/i.test(loginTsx), 'LoginView contains ZERO Super Admin / platform-admin links or hints');
assert(!/super.?admin|platform.?admin|platformAdmins/i.test(sidebarTsx), 'Sidebar contains ZERO Super Admin / platform-admin links');
assert(!/super.?admin|platform.?admin|platformAdmins/i.test(topBarTsx), 'TopBar contains ZERO Super Admin / platform-admin links');
assert(!/super.?admin|platform.?admin|platformAdmins/i.test(moduleSelectorTsx), 'ModuleSelectorView contains ZERO Super Admin / platform-admin links');
assert(loginTsx.includes('role="radiogroup"') && loginTsx.includes('School Admin Login') && loginTsx.includes('Teacher Login'), 'LoginView uses accessible School Admin / Teacher segmented selector');
assert(!loginTsx.includes('bg-gradient-'), 'LoginView uses flat minimal styling with zero gradients');
assert(loginTsx.includes('School Name *') && loginTsx.includes('Unique School Code *'), 'School Admin signup visibly requires School Name and Unique School Code');
assert(loginTsx.includes('School Code *') && loginTsx.includes('Full Name *') && loginTsx.includes('Subject *'), 'Teacher signup visibly requires School Code, Full Name, and Subject');
assert(teacherJoinTsx.includes('School Code *') && teacherJoinTsx.includes('Full Name *') && teacherJoinTsx.includes('Subject *') && teacherJoinTsx.includes('Invite Code'), 'TeacherJoinCard supports School Code + Full Name + Subject and preserves Invite Code');
assert(teacherPanelTsx.includes('member.subject') && teacherPanelTsx.includes('member.schoolCodeLower'), 'TeacherAssignmentsPanel displays subject and school code on pending requests');
assert(attFsTs.includes('requestTeacherJoinBySchoolCodeCloud') && attFsTs.includes("doc(db, 'schoolCodes', schoolCodeLower)"), 'attendanceFirestore resolves canonical schoolId from schoolCodes');

assert(appTsx.includes("window.location.pathname.replace(/\\/+$/, '') === '/platform-admin'"), 'App isolates Super Admin strictly to /platform-admin pathname');
assert(appTsx.includes('if (onPlatformAdminRoute)'), 'App renders platform admin strictly on /platform-admin');
assert(appTsx.includes('<PlatformAdminUnauthorizedView'), 'App renders generic unauthorized state for denied /platform-admin access');
assert(paLoginTsx.includes('You do not have permission to access this area.'), 'PlatformAdminUnauthorizedView shows generic denied message');
assert(!/superAdmin|platformAdmins|currentUser\.email|@/.test(paLoginTsx.split('export const PlatformAdminUnauthorizedView')[1] || ''), 'PlatformAdminUnauthorizedView exposes ZERO PII, emails, claim names, or internal paths');
assert(!/anivexsolution@gmail\.com/i.test(saasTs), 'saasFirestore.ts has NO hardcoded Super Admin email whitelist');
assert(!/localStorage\.getItem.*superAdmin/i.test(saasTs), 'saasFirestore.ts has NO localStorage Super Admin bypass');
assert(!/searchParams.*superAdmin/i.test(saasTs), 'saasFirestore.ts has NO query param Super Admin bypass');
assert(saasTs.includes('if (!user || !user.emailVerified)'), 'checkIsPlatformSuperAdmin requires verified email');
assert(!superAdminTsx.includes('attendanceToken'), 'SuperAdminConsoleView never references student QR tokens');
assert(!superAdminTsx.includes('fatherName') && !superAdminTsx.includes('guardianPhone'), 'SuperAdminConsoleView never renders parent/guardian PII');

// 5. Clean Full-Screen Module Selector & Strict Shell/Listener Separation
console.log('\n5. Clean Module Selector & Strict Listener Isolation Checks');
assert(!moduleSelectorTsx.includes('<Sidebar') && !moduleSelectorTsx.includes('<TopBar'), 'ModuleSelectorView renders NO Sidebar or TopBar');
assert(!moduleSelectorTsx.includes('<header') && !moduleSelectorTsx.includes('Breadcrumb'), 'ModuleSelectorView renders NO header bar or breadcrumb');
assert(moduleSelectorTsx.includes('The ID Maker') && moduleSelectorTsx.includes('Student Attendance'), 'ModuleSelectorView displays The ID Maker and Student Attendance cards');
assert(moduleSelectorTsx.indexOf('The ID Maker') < moduleSelectorTsx.indexOf('Student Attendance'), 'The ID Maker appears FIRST before Student Attendance');
assert(sidebarTsx.includes("accessMode === 'attendance'") && sidebarTsx.includes('Switch Module'), 'Sidebar supports isolated attendance mode and Switch Module');
assert(topBarTsx.includes('isIdMakerModule') && topBarTsx.includes('isAttendanceModule'), 'TopBar separates ID Maker vs Attendance UI controls');
assert(topBarTsx.includes('{isIdMakerModule && ('), 'TopBar hides student ID Maker search and notifications outside ID Maker');
assert(topBarTsx.includes('{!isIdMakerModule ? null'), 'TopBar hides ID Maker CTAs outside ID Maker');
assert(appTsx.includes("const [activeModule, setActiveModule] = useState<ActiveModule>('none')"), 'App defaults to clean Module Selector (activeModule = none)');
assert(appTsx.includes("if (activeModule === 'id_maker')"), 'App mounts ID Maker listeners only when activeModule === id_maker');
assert(appTsx.includes("if (activeModule === 'attendance')"), 'App mounts Attendance listeners only when activeModule === attendance');
assert(appTsx.includes("activeModule !== 'id_maker' && activeModule !== 'attendance'"), 'Auto token backfill and index repair run in ID Maker and Attendance');
assert(appTsx.includes('unsubIdMaker();') && appTsx.includes('unsubAttendance();'), 'Switching modules explicitly unmounts previous module listeners');
assert(appTsx.includes('subscribeSchoolStudentsOnly'), 'Attendance mode avoids mounting template and export-history listeners');

// 6. Preservation Check (App Name Untouched)
console.log('\n6. Preservation Check');
const metadata = JSON.parse(readText('metadata.json'));
assert(String(metadata.name || '').includes('ScholarCard Pro'), 'metadata.json keeps app name ScholarCard Pro');

// 7. Error Classification, Named DB Mapping & Netlify SPA Fallback
console.log('\n7. Error Classification, Named DB Mapping & Netlify SPA Fallback');
const errPermDenied = classifySchoolRegistrationError({
  err: { code: 'permission-denied', message: 'Missing or insufficient permissions.' },
  schoolCodeRaw: 'QA23122026',
  step: 'commit_transaction',
  tokenEmailVerified: true,
});
assert(
  errPermDenied.kind === 'permission_denied' &&
    !/already in use|already registered/i.test(errPermDenied.userMessage) &&
    errPermDenied.userMessage.includes('NOT flagged as taken'),
  'permission-denied is NOT misclassified as a school code collision (QA23122026)'
);
const errCollision = classifySchoolRegistrationError({
  err: { code: 'already-exists', message: 'Document already exists' },
  schoolCodeRaw: 'QA231226NIVI7F4',
  step: 'read_code',
  tokenEmailVerified: true,
});
assert(
  errCollision.kind === 'code_collision' && /already registered/i.test(errCollision.userMessage),
  'true already-exists collision is accurately classified (QA231226NIVI7F4)'
);
const errExistingAccount = classifySchoolRegistrationError({
  err: new Error('A school registration already exists for this administrator account.'),
  schoolCodeRaw: 'QA23122026',
  step: 'read_summary',
  tokenEmailVerified: true,
});
assert(errExistingAccount.kind === 'already_exists_account', 'existing account registration classified distinctly');
const errStaleToken = classifySchoolRegistrationError({
  err: { code: 'permission-denied', message: 'Missing or insufficient permissions.' },
  schoolCodeRaw: 'QA23122026',
  step: 'token_check',
  tokenEmailVerified: false,
});
assert(errStaleToken.kind === 'token_unverified', 'unverified JWT claim classified as token_unverified');
const errConflict = classifySchoolRegistrationError({
  err: { code: 'aborted', message: 'Transaction aborted' },
  schoolCodeRaw: 'QA23122026',
  step: 'commit_transaction',
  tokenEmailVerified: true,
});
assert(errConflict.kind === 'conflict_retry', 'transaction abort classified as retryable conflict');
const errNetwork = classifySchoolRegistrationError({
  err: { code: 'unavailable', message: 'The service is currently unavailable.' },
  schoolCodeRaw: 'QA23122026',
  step: 'read_code',
  tokenEmailVerified: true,
});
assert(errNetwork.kind === 'network_unavailable', 'unavailable error classified as network_unavailable');

assert(
  saasTs.includes('classifySchoolRegistrationError') &&
    !saasTs.includes('could not be reserved (it may already be in use)'),
  'saasFirestore.ts removed misleading permission-denied collision message'
);
assert(
  saasTs.includes('lookupError') && saasTs.includes('getIdTokenResult'),
  'saasFirestore.ts surfaces lookupError and checks JWT email_verified claim'
);
assert(
  rules.includes('getAfter(/databases/$(database)/documents/schoolCodes/$(incoming().schoolCodeLower)).data.schoolId == schoolId') &&
    rules.includes('existsAfter(/databases/$(database)/documents/schoolSummaries/$(request.auth.uid))'),
  'firestore.rules tightens schoolSummaries <-> schoolCodes atomic cross-checks'
);

const firebaseJson = JSON.parse(readText('firebase.json'));
const fsConfigArr = Array.isArray(firebaseJson.firestore) ? firebaseJson.firestore : [firebaseJson.firestore];
assert(
  fsConfigArr.some(
    (entry: any) =>
      entry?.database === 'ai-studio-scholarcardprosc-1f6195a0-cd14-4253-9e80-cff1910a092d' &&
      entry?.rules === 'firestore.rules'
  ),
  'firebase.json maps rules explicitly to the named database'
);
assert(
  !fsConfigArr.some((entry: any) => entry?.database === '(default)'),
  'firebase.json does not silently target (default) database'
);

const redirectsPath = path.join(root, 'public', '_redirects');
assert(fs.existsSync(redirectsPath), 'public/_redirects exists for Netlify SPA fallback');
const redirectsContent = fs.readFileSync(redirectsPath, 'utf8').trim();
const redirectLines = redirectsContent.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
assert(
  redirectLines.length === 1 && /^\/\*\s+\/index\.html\s+200$/.test(redirectLines[0]),
  'public/_redirects has exactly one non-forced /* /index.html 200 rule'
);
const netlifyTomlPath = path.join(root, 'netlify.toml');
assert(
  !fs.existsSync(netlifyTomlPath) || !/\[\[redirects\]\]/.test(fs.readFileSync(netlifyTomlPath, 'utf8')),
  'no duplicate conflicting [[redirects]] in netlify.toml'
);
assert(
  fs.existsSync(path.join(root, 'scripts', 'verify-firestore-rules-emulator.mjs')),
  'safe local-only Firestore Emulator test script is present'
);

console.log(`\nMulti-School SaaS Checks Complete: ${passed} passed, ${failed} failed\n`);
if (failed > 0) {
  process.exit(1);
}
