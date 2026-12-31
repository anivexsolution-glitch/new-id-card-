/**
 * Safe LOCAL Firebase Firestore Emulator Rules Test Suite
 *
 * Strictly connects ONLY to a local Firestore Emulator (demo-* project ID, 127.0.0.1).
 * NEVER reads, writes, or deploys to production `id-card-fdcb3`.
 *
 * How to run on a machine with Java 11+ installed:
 *   1. npm install --no-save @firebase/rules-unit-testing
 *   2. firebase emulators:exec --project demo-scholarcardpro --only firestore \
 *        "node scripts/verify-firestore-rules-emulator.mjs"
 */

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const PROJECT_ID = 'demo-scholarcardpro';
const NAMED_DB_ID = 'ai-studio-scholarcardprosc-1f6195a0-cd14-4253-9e80-cff1910a092d';

async function main() {
  let testing;
  try {
    testing = await import('@firebase/rules-unit-testing');
  } catch {
    console.error(
      'SKIPPED: @firebase/rules-unit-testing is not installed. Run:\n' +
        '  npm install --no-save @firebase/rules-unit-testing\n' +
        '  firebase emulators:exec --project demo-scholarcardpro --only firestore "node scripts/verify-firestore-rules-emulator.mjs"'
    );
    process.exit(2);
  }

  const { initializeTestEnvironment, assertSucceeds, assertFails } = testing;
  const rules = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');

  const testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: '127.0.0.1',
      port: 8080,
    },
  });

  const { doc, getDoc, runTransaction, serverTimestamp, setDoc, collection, getDocs } =
    await import('firebase/firestore');

  const makeSummary = (uid, schoolName, schoolCode, status = 'pending_approval') => ({
    schoolId: uid,
    ownerId: uid,
    schoolName,
    schoolCode,
    schoolCodeLower: schoolCode.toLowerCase(),
    logoUrl: '',
    contactEmail: `${uid}@qa.example`,
    contactPhone: '',
    city: 'Lucknow',
    status,
    enabledModules: { idMaker: true, attendance: true },
    studentCount: 0,
    teacherCount: 0,
    pendingTeacherRequests: 0,
    lastActivityIso: new Date().toISOString(),
    createdAtIso: new Date().toISOString(),
    reviewedAtIso: '',
    reviewedByUid: '',
    reviewNote: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    const qaAdminCtx = testEnv.authenticatedContext('qa_admin_1', {
      email: 'qaadmin1@qa.example',
      email_verified: true,
    });
    const qaAdmin2Ctx = testEnv.authenticatedContext('qa_admin_2', {
      email: 'qaadmin2@qa.example',
      email_verified: true,
    });
    const unverifiedCtx = testEnv.authenticatedContext('qa_unverified', {
      email: 'unverified@qa.example',
      email_verified: false,
    });
    const superAdminCtx = testEnv.authenticatedContext('platform_ops', {
      email: 'ops@qa.example',
      email_verified: true,
      superAdmin: true,
    });

    const qaDb = qaAdminCtx.firestore();
    const qa2Db = qaAdmin2Ctx.firestore();
    const unvDb = unverifiedCtx.firestore();
    const saDb = superAdminCtx.firestore();

    // 1. Fresh verified user can get non-existent teacherDirectory/{uid} and schoolSummaries/{uid}
    await assertSucceeds(getDoc(doc(qaDb, 'teacherDirectory', 'qa_admin_1')));
    await assertSucceeds(getDoc(doc(qaDb, 'schoolSummaries', 'qa_admin_1')));

    // 2. Unverified user is denied teacherDirectory, schoolSummaries, and schoolCodes
    await assertFails(getDoc(doc(unvDb, 'teacherDirectory', 'qa_unverified')));
    await assertFails(getDoc(doc(unvDb, 'schoolSummaries', 'qa_unverified')));
    await assertFails(getDoc(doc(unvDb, 'schoolCodes', 'qa23122026')));

    // 3. Atomic school onboarding transaction succeeds for unique code QA23122026
    await assertSucceeds(
      runTransaction(qaDb, async (tx) => {
        const sRef = doc(qaDb, 'schoolSummaries', 'qa_admin_1');
        const cRef = doc(qaDb, 'schoolCodes', 'qa23122026');
        const sSnap = await tx.get(sRef);
        const cSnap = await tx.get(cRef);
        assert.equal(sSnap.exists(), false);
        assert.equal(cSnap.exists(), false);
        tx.set(cRef, {
          schoolCodeLower: 'qa23122026',
          schoolId: 'qa_admin_1',
          ownerId: 'qa_admin_1',
          createdAt: serverTimestamp(),
        });
        tx.set(sRef, makeSummary('qa_admin_1', 'QA School One', 'QA23122026'));
      })
    );

    // 4. Second admin CANNOT collide on qa23122026
    await assertFails(
      runTransaction(qa2Db, async (tx) => {
        tx.set(doc(qa2Db, 'schoolCodes', 'qa23122026'), {
          schoolCodeLower: 'qa23122026',
          schoolId: 'qa_admin_2',
          ownerId: 'qa_admin_2',
          createdAt: serverTimestamp(),
        });
        tx.set(doc(qa2Db, 'schoolSummaries', 'qa_admin_2'), makeSummary('qa_admin_2', 'QA Two', 'QA23122026'));
      })
    );

    // 5. Second admin CAN register distinct unique code QA231226NIVI7F4
    await assertSucceeds(
      runTransaction(qa2Db, async (tx) => {
        const sRef = doc(qa2Db, 'schoolSummaries', 'qa_admin_2');
        const cRef = doc(qa2Db, 'schoolCodes', 'qa231226nivi7f4');
        await tx.get(sRef);
        await tx.get(cRef);
        tx.set(cRef, {
          schoolCodeLower: 'qa231226nivi7f4',
          schoolId: 'qa_admin_2',
          ownerId: 'qa_admin_2',
          createdAt: serverTimestamp(),
        });
        tx.set(sRef, makeSummary('qa_admin_2', 'QA School Two', 'QA231226NIVI7F4'));
      })
    );

    // 6. Pending school admin CANNOT access tenant student records or list all summaries
    await assertFails(getDocs(collection(qaDb, 'schoolSummaries')));
    await assertFails(getDoc(doc(qaDb, 'schoolSummaries', 'qa_admin_2')));
    await assertFails(getDoc(doc(qaDb, 'users', 'qa_admin_1', 'settings', 'school')));

    // 7. Super admin CAN list schoolSummaries, CANNOT write platformAdmins
    await assertSucceeds(getDocs(collection(saDb, 'schoolSummaries')));
    await assertFails(
      setDoc(doc(qaDb, 'platformAdmins', 'qa_admin_1'), {
        uid: 'qa_admin_1',
        role: 'super_admin',
        active: true,
        grantedAtIso: new Date().toISOString(),
      })
    );

    // 8. Token backfill succeeds for a legacy student missing newer required profile fields
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'users', 'legacy_owner'), {
        uid: 'legacy_owner',
        email: 'legacy@qa.example',
        displayName: 'Legacy Admin',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await setDoc(doc(db, 'users', 'legacy_owner', 'settings', 'school'), {
        ownerId: 'legacy_owner',
        schoolName: 'R.S. Public School',
      });
      await setDoc(doc(db, 'users', 'legacy_owner', 'students', 'legacy_incomplete'), {
        id: 'legacy_incomplete',
        ownerId: 'legacy_owner',
        name: 'Legacy Incomplete',
        classGrade: '8-A',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    });
    const legacyDbForTokens = testEnv
      .authenticatedContext('legacy_owner', { email: 'legacy@qa.example', email_verified: true })
      .firestore();
    const { updateDoc } = await import('firebase/firestore');
    const legacyToken = 'L'.repeat(43);
    await assertSucceeds(
      updateDoc(doc(legacyDbForTokens, 'users', 'legacy_owner', 'students', 'legacy_incomplete'), {
        attendanceToken: legacyToken,
        attendanceTokenVersion: 1,
        attendanceTokenAssignedAt: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(qa2Db, 'users', 'legacy_owner', 'students', 'legacy_incomplete'), {
        attendanceToken: 'M'.repeat(43),
        attendanceTokenVersion: 1,
        attendanceTokenAssignedAt: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      })
    );

    // 9. Legacy owner without schoolSummaries doc retains settings access
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'users', 'legacy_owner'), {
        uid: 'legacy_owner',
        email: 'legacy@qa.example',
        displayName: 'Legacy Admin',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await setDoc(doc(db, 'users', 'legacy_owner', 'settings', 'school'), {
        ownerId: 'legacy_owner',
        schoolName: 'R.S. Public School',
      });
    });
    const legacyDb = testEnv
      .authenticatedContext('legacy_owner', { email: 'legacy@qa.example', email_verified: true })
      .firestore();
    await assertSucceeds(getDoc(doc(legacyDb, 'users', 'legacy_owner', 'settings', 'school')));

    console.log(`PASS: All Firestore Emulator tests passed against local rules (target DB ref: ${NAMED_DB_ID}).`);
  } finally {
    await testEnv.cleanup();
  }
}

main().catch((err) => {
  console.error('FAIL: Firestore Emulator test failed:', err);
  process.exit(1);
});
