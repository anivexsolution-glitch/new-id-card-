import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db } from '../firebase';
import type {
  PlatformAuditAction,
  PlatformAuditLogDoc,
  SchoolEnabledModules,
  SchoolOnboardingStatus,
  SchoolRegistrationInput,
  SchoolStatusLookupResult,
  SchoolSummaryDoc,
} from '../types/saas';

import {
  classifySchoolRegistrationError,
  computeDryRunSchoolSummary,
  normalizeSchoolCode,
} from './saasCore';

export { classifySchoolRegistrationError, computeDryRunSchoolSummary, normalizeSchoolCode };

function hydrateSchoolSummary(raw: Record<string, any>): SchoolSummaryDoc {
  const modulesRaw = raw.enabledModules || {};
  return {
    schoolId: String(raw.schoolId || raw.ownerId || ''),
    ownerId: String(raw.ownerId || ''),
    schoolName: String(raw.schoolName || 'School'),
    schoolCode: String(raw.schoolCode || ''),
    schoolCodeLower: String(raw.schoolCodeLower || normalizeSchoolCode(String(raw.schoolCode || ''))),
    logoUrl: typeof raw.logoUrl === 'string' ? raw.logoUrl : '',
    contactEmail: typeof raw.contactEmail === 'string' ? raw.contactEmail : '',
    contactPhone: typeof raw.contactPhone === 'string' ? raw.contactPhone : '',
    city: typeof raw.city === 'string' ? raw.city : '',
    status:
      raw.status === 'active' || raw.status === 'suspended' || raw.status === 'pending_approval'
        ? raw.status
        : 'pending_approval',
    enabledModules: {
      idMaker: modulesRaw.idMaker !== false,
      attendance: modulesRaw.attendance !== false,
    },
    studentCount: Number.isFinite(Number(raw.studentCount)) ? Math.max(0, Math.floor(Number(raw.studentCount))) : 0,
    teacherCount: Number.isFinite(Number(raw.teacherCount)) ? Math.max(0, Math.floor(Number(raw.teacherCount))) : 0,
    pendingTeacherRequests: Number.isFinite(Number(raw.pendingTeacherRequests))
      ? Math.max(0, Math.floor(Number(raw.pendingTeacherRequests)))
      : 0,
    lastActivityIso: typeof raw.lastActivityIso === 'string' ? raw.lastActivityIso : '',
    createdAtIso: typeof raw.createdAtIso === 'string' ? raw.createdAtIso : '',
    reviewedAtIso: typeof raw.reviewedAtIso === 'string' ? raw.reviewedAtIso : '',
    reviewedByUid: typeof raw.reviewedByUid === 'string' ? raw.reviewedByUid : '',
    reviewNote: typeof raw.reviewNote === 'string' ? raw.reviewNote : '',
  };
}

function hydrateAuditLog(raw: Record<string, any>): PlatformAuditLogDoc {
  return {
    id: String(raw.id || ''),
    schoolId: String(raw.schoolId || ''),
    schoolName: String(raw.schoolName || ''),
    action: (raw.action || 'school_approved') as PlatformAuditAction,
    previousStatus: String(raw.previousStatus || ''),
    newStatus: String(raw.newStatus || ''),
    note: String(raw.note || ''),
    actorUid: String(raw.actorUid || ''),
    occurredAtIso: String(raw.occurredAtIso || ''),
  };
}

/**
 * Verifies whether the signed-in Firebase user holds an authoritative platform Super Admin
 * grant via either:
 *   1. Verified Firebase Custom Claim `superAdmin === true`, OR
 *   2. Immutable server-managed `/platformAdmins/{uid}` document (`active: true`, `role: 'super_admin'`).
 *
 * FAIL-CLOSED: Never uses emails, query params, localStorage flags, or hardcoded credentials.
 */
export async function checkIsPlatformSuperAdmin(user: User | null): Promise<boolean> {
  if (!user || !user.emailVerified) {
    return false;
  }
  try {
    const tokenResult = await user.getIdTokenResult(false);
    if (tokenResult.claims?.superAdmin === true) {
      return true;
    }
  } catch {
    // Continue to fail-closed registry check
  }

  try {
    const snap = await getDoc(doc(db, 'platformAdmins', user.uid));
    if (!snap.exists()) return false;
    const data = snap.data();
    return data?.active === true && data?.role === 'super_admin';
  } catch {
    // Permission denied or missing record -> locked/default-deny
    return false;
  }
}

/**
 * Looks up a school owner's onboarding/activation status without performing ANY writes.
 *
 * Legacy compatibility:
 *   If `/schoolSummaries/{ownerId}` does NOT exist yet, checks existing
 *   `/users/{ownerId}/settings/school`. If found, returns `'legacy_active'`
 *   so existing owners (e.g. R.S. Public School) stay intact and accessible without
 *   re-registration or auto-migration writes.
 */
export async function lookupSchoolSummaryForOwner(
  ownerId: string
): Promise<SchoolStatusLookupResult> {
  let summaryLookupError: SchoolStatusLookupResult['lookupError'] = null;

  try {
    const summarySnap = await getDoc(doc(db, 'schoolSummaries', ownerId));
    if (summarySnap.exists()) {
      const summary = hydrateSchoolSummary(summarySnap.data());
      return {
        status: summary.status,
        summary,
        legacySchoolName: summary.schoolName,
        legacyLogoUrl: summary.logoUrl,
        legacySchoolCode: summary.schoolCode,
        lookupError: null,
      };
    }
  } catch (err: any) {
    const code = typeof err?.code === 'string' ? err.code : 'unknown';
    const message =
      code === 'permission-denied'
        ? 'Could not verify school status due to a database permission error (schoolSummaries). The live Firestore security rules may not yet include the latest multi-school rules.'
        : 'Could not reach school registration status right now. Please refresh and try again.';
    summaryLookupError = {
      code,
      path: `schoolSummaries/${ownerId}`,
      message,
    };
    console.warn('School summary lookup error:', JSON.stringify({ code, path: `schoolSummaries/${ownerId}` }));
    // Fall through to legacy check so already-active legacy owners remain accessible
  }

  try {
    const legacySettingsSnap = await getDoc(doc(db, 'users', ownerId, 'settings', 'school'));
    if (legacySettingsSnap.exists()) {
      const data = legacySettingsSnap.data();
      return {
        status: 'legacy_active',
        summary: null,
        legacySchoolName: typeof data?.schoolName === 'string' ? data.schoolName : 'School Workspace',
        legacyLogoUrl: typeof data?.logoUrl === 'string' ? data.logoUrl : '',
        legacySchoolCode: typeof data?.schoolCode === 'string' ? data.schoolCode : '',
        lookupError: null,
      };
    }
  } catch (legacyErr: any) {
    const legacyCode = typeof legacyErr?.code === 'string' ? legacyErr.code : 'unknown';
    if (legacyCode !== 'permission-denied' && !summaryLookupError) {
      summaryLookupError = {
        code: legacyCode,
        path: `users/${ownerId}/settings/school`,
        message: 'Could not read workspace status right now. Please refresh and try again.',
      };
    }
  }

  return {
    status: 'none',
    summary: null,
    legacySchoolName: '',
    legacyLogoUrl: '',
    legacySchoolCode: '',
    lookupError: summaryLookupError,
  };
}

/**
 * Registers a brand-new school tenant atomically:
 *   - Locks unique school code at `/schoolCodes/{schoolCodeLower}`
 *   - Creates `/schoolSummaries/{ownerId}` strictly in `'pending_approval'` status
 *
 * Never grants active access directly from client code; platform Super Admin must approve.
 * Never misclassifies Firestore `permission-denied` errors as school code collisions.
 */
export async function registerNewSchoolCloud(
  user: User,
  input: SchoolRegistrationInput,
  enrollExisting = false
): Promise<SchoolSummaryDoc> {
  if (!user.emailVerified) {
    throw new Error('Please verify your email address before registering a school.');
  }
  const schoolName = input.schoolName.trim();
  const schoolCodeRaw = input.schoolCode.trim().toUpperCase();
  const schoolCodeLower = normalizeSchoolCode(input.schoolCode);
  const contactEmail = input.contactEmail.trim() || user.email || '';
  const contactPhone = input.contactPhone.trim();
  const city = input.city.trim();
  const logoUrl = (input.logoUrl || '').trim();

  if (schoolName.length < 2 || schoolName.length > 180) {
    throw new Error('School name must be between 2 and 180 characters.');
  }
  if (schoolCodeRaw.length > 40 || schoolCodeLower.length < 3 || schoolCodeLower.length > 40) {
    throw new Error('School code must contain 3 to 40 letters, numbers, or hyphens.');
  }
  if (logoUrl.length > 260000) {
    throw new Error('School logo is too large. Please upload a smaller image (under 180 KB).');
  }
  if (!contactEmail || contactEmail.length > 254) {
    throw new Error('Please provide a valid school contact email.');
  }

  // Ensure the JWT ID token itself reflects email_verified == true (avoids stale-token denials)
  let tokenEmailVerified = false;
  try {
    let tokenResult = await user.getIdTokenResult(false);
    tokenEmailVerified = tokenResult.claims?.email_verified === true;
    if (!tokenEmailVerified) {
      await user.reload();
      tokenResult = await user.getIdTokenResult(true);
      tokenEmailVerified = tokenResult.claims?.email_verified === true;
    }
  } catch (tokenErr) {
    const classified = classifySchoolRegistrationError({
      err: tokenErr,
      schoolCodeRaw,
      step: 'token_check',
      tokenEmailVerified: false,
    });
    throw new Error(classified.userMessage);
  }

  if (!tokenEmailVerified) {
    const classified = classifySchoolRegistrationError({
      err: { code: 'auth/email-not-verified' },
      schoolCodeRaw,
      step: 'token_check',
      tokenEmailVerified: false,
    });
    throw new Error(classified.userMessage);
  }

  const nowIso = new Date().toISOString();
  const initialStatus: SchoolOnboardingStatus = enrollExisting ? 'active' : 'pending_approval';
  const summaryRef = doc(db, 'schoolSummaries', user.uid);
  const codeRef = doc(db, 'schoolCodes', schoolCodeLower);
  let currentStep: 'read_summary' | 'read_code' | 'commit_transaction' = 'read_summary';

  try {
    await runTransaction(db, async (tx) => {
      currentStep = 'read_summary';
      const existingSummary = await tx.get(summaryRef);
      if (existingSummary.exists()) {
        throw new Error('A school registration already exists for this administrator account.');
      }

      if (enrollExisting) {
        const legacy = await tx.get(doc(db,'users',user.uid,'settings','school'));
        if (!legacy.exists() || legacy.data().ownerId !== user.uid) throw new Error('Existing verified workspace required.');
      }
      currentStep = 'read_code';
      const existingCode = await tx.get(codeRef);
      if (existingCode.exists()) {
        throw new Error(
          `School code "${schoolCodeRaw}" is already registered. Please choose a unique school code.`
        );
      }

      currentStep = 'commit_transaction';
      tx.set(codeRef, {
        schoolCodeLower,
        schoolId: user.uid,
        ownerId: user.uid,
        createdAt: serverTimestamp(),
      });

      tx.set(summaryRef, {
        schoolId: user.uid,
        ownerId: user.uid,
        schoolName,
        schoolCode: schoolCodeRaw,
        schoolCodeLower,
        logoUrl,
        contactEmail,
        contactPhone,
        city,
        status: initialStatus,
        enabledModules: {
          idMaker: true,
          attendance: true,
        },
        studentCount: 0,
        teacherCount: 0,
        pendingTeacherRequests: 0,
        lastActivityIso: nowIso,
        createdAtIso: nowIso,
        reviewedAtIso: '',
        reviewedByUid: '',
        reviewNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err: any) {
    const classified = classifySchoolRegistrationError({
      err,
      schoolCodeRaw,
      step: currentStep,
      tokenEmailVerified,
    });
    if (classified.kind === 'permission_denied' || classified.kind === 'unknown') {
      console.error(
        'School registration Firestore error:',
        JSON.stringify({
          step: currentStep,
          code: classified.code,
          kind: classified.kind,
          paths: [`schoolSummaries/${user.uid}`, `schoolCodes/${schoolCodeLower}`],
          emailVerified: tokenEmailVerified,
        })
      );
    }
    throw new Error(classified.userMessage);
  }

  return {
    schoolId: user.uid,
    ownerId: user.uid,
    schoolName,
    schoolCode: schoolCodeRaw,
    schoolCodeLower,
    logoUrl,
    contactEmail,
    contactPhone,
    city,
    status: initialStatus,
    enabledModules: { idMaker: true, attendance: true },
    studentCount: 0,
    teacherCount: 0,
    pendingTeacherRequests: 0,
    lastActivityIso: nowIso,
    createdAtIso: nowIso,
    reviewedAtIso: '',
    reviewedByUid: '',
    reviewNote: '',
  };
}

/**
 * Best-effort update of aggregate counts on an EXISTING `schoolSummaries/{ownerId}` doc only.
 * Never creates a summary doc for legacy owners (preserves zero auto-migration writes).
 */
export async function syncExistingSchoolSummaryCounts(
  ownerId: string,
  counts: {
    schoolName?: string;
    studentCount?: number;
    teacherCount?: number;
    pendingTeacherRequests?: number;
    lastActivityIso?: string;
  }
): Promise<void> {
  try {
    const ref = doc(db, 'schoolSummaries', ownerId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const patch: Record<string, any> = { updatedAt: serverTimestamp() };
    if (typeof counts.schoolName === 'string' && counts.schoolName.trim()) {
      patch.schoolName = counts.schoolName.trim().slice(0, 180);
    }
    if (typeof counts.studentCount === 'number' && Number.isFinite(counts.studentCount)) {
      patch.studentCount = Math.max(0, Math.floor(counts.studentCount));
    }
    if (typeof counts.teacherCount === 'number' && Number.isFinite(counts.teacherCount)) {
      patch.teacherCount = Math.max(0, Math.floor(counts.teacherCount));
    }
    if (
      typeof counts.pendingTeacherRequests === 'number' &&
      Number.isFinite(counts.pendingTeacherRequests)
    ) {
      patch.pendingTeacherRequests = Math.max(0, Math.floor(counts.pendingTeacherRequests));
    }
    if (typeof counts.lastActivityIso === 'string') {
      patch.lastActivityIso = counts.lastActivityIso.slice(0, 64);
    }
    await updateDoc(ref, patch);
  } catch {
    // Non-fatal best-effort aggregate update
  }
}

/** Direct owner-only listener. Reflect platform approval/suspension without another login. */
export function subscribeSchoolSummary(ownerId:string,onData:(summary:SchoolSummaryDoc|null)=>void,onError:(err:unknown)=>void):()=>void {
  return onSnapshot(doc(db,'schoolSummaries',ownerId), snap=>onData(snap.exists()?hydrateSchoolSummary(snap.data()):null),onError);
}

/**
 * Super Admin ONLY: Real-time listener over minimal non-PII `/schoolSummaries` records.
 */
export function subscribeAllSchoolSummaries(callbacks: {
  onData: (summaries: SchoolSummaryDoc[]) => void;
  onError: (err: unknown) => void;
}): () => void {
  const q = collection(db, 'schoolSummaries');
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => hydrateSchoolSummary(d.data()))
        .sort((a, b) => (b.createdAtIso || '').localeCompare(a.createdAtIso || ''));
      callbacks.onData(list);
    },
    (err) => callbacks.onError(err)
  );
}

/**
 * Super Admin ONLY: Real-time listener over immutable `/platformAuditLogs` records.
 */
export function subscribePlatformAuditLogs(callbacks: {
  onData: (logs: PlatformAuditLogDoc[]) => void;
  onError: (err: unknown) => void;
}): () => void {
  const q = query(
    collection(db, 'platformAuditLogs'),
    orderBy('occurredAtIso', 'desc'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      callbacks.onData(snap.docs.map((d) => hydrateAuditLog(d.data())));
    },
    (err) => callbacks.onError(err)
  );
}

/**
 * Super Admin ONLY: Atomically updates a school's status/modules and records an
 * immutable append-only audit entry in `/platformAuditLogs/{auditId}`.
 */
export async function updateSchoolStatusBySuperAdminCloud(params: {
  actorUid: string;
  schoolId: string;
  nextStatus: SchoolOnboardingStatus;
  enabledModules: SchoolEnabledModules;
  note: string;
}): Promise<void> {
  const { actorUid, schoolId, nextStatus, enabledModules } = params;
  const note = params.note.trim().slice(0, 240);
  const nowIso = new Date().toISOString();
  const auditId = `plog_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const summaryRef = doc(db, 'schoolSummaries', schoolId);
  const auditRef = doc(db, 'platformAuditLogs', auditId);

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(summaryRef);
    if (!snap.exists()) {
      throw new Error('School summary record not found.');
    }
    const existingData = snap.data();
    const previousStatus = String(existingData.status || 'pending_approval');
    const schoolName = String(existingData.schoolName || 'School');

    let action: PlatformAuditAction = 'school_modules_updated';
    if (previousStatus !== nextStatus) {
      if (nextStatus === 'suspended') action = 'school_suspended';
      else if (previousStatus === 'suspended' && nextStatus === 'active') action = 'school_reactivated';
      else action = 'school_approved';
    }

    tx.update(summaryRef, {
      status: nextStatus,
      enabledModules: {
        idMaker: Boolean(enabledModules.idMaker),
        attendance: Boolean(enabledModules.attendance),
      },
      reviewedAtIso: nowIso,
      reviewedByUid: actorUid,
      reviewNote: note,
      updatedAt: serverTimestamp(),
    });

    tx.set(auditRef, {
      id: auditId,
      schoolId,
      schoolName,
      action,
      previousStatus,
      newStatus: nextStatus,
      note,
      actorUid,
      occurredAtIso: nowIso,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });
}
