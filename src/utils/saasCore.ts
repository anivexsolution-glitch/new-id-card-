import type {
  SchoolOnboardingStatus,
  SchoolSummaryDoc,
  SchoolWorkspaceStatus,
} from '../types/saas';

/**
 * Normalizes a school code to a lowercase alphanumeric/hyphen slug suitable for
 * uniqueness locking at `/schoolCodes/{codeLower}`.
 */
export function normalizeSchoolCode(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
}

/**
 * Authoritative client-side policy helper mirroring Firestore rules:
 *   - Legacy verified owner (no `schoolSummaries` doc, has `users/{uid}/settings/school`): ALLOWED
 *   - Explicitly approved `active` school: ALLOWED
 *   - New / `pending_approval` / `suspended` / unregistered: DENIED
 */
export function isSchoolStatusAllowedAccess(status: SchoolWorkspaceStatus): boolean {
  return status === 'legacy_active' || status === 'active';
}

/**
 * Checks whether a summary object respects the strict Super Admin privacy boundary
 * (no raw student/parent PII, photos, or QR tokens).
 */
export function validateSummaryPrivacyBoundary(summary: Record<string, unknown>): {
  safe: boolean;
  forbiddenKeys: string[];
} {
  const forbidden = new Set([
    'students',
    'studentName',
    'fatherName',
    'motherName',
    'guardianPhone',
    'attendanceToken',
    'attendanceTokens',
    'qrPayload',
    'dob',
    'address',
    'photoCrop',
    'records',
    'teacherEmail',
    'teachers',
  ]);
  const found = Object.keys(summary).filter((k) => forbidden.has(k));
  return { safe: found.length === 0, forbiddenKeys: found };
}

/**
 * Pure read-only dry-run migration helper.
 * Computes the minimal non-PII `schoolSummaries/{ownerId}` shape for an existing
 * tenant WITHOUT writing anything to Firestore.
 */
export function computeDryRunSchoolSummary(params: {
  ownerId: string;
  schoolName: string;
  schoolCode: string;
  logoUrl?: string;
  contactEmail?: string;
  contactPhone?: string;
  city?: string;
  studentCount: number;
  teacherCount: number;
  pendingTeacherRequests: number;
  lastActivityIso?: string;
  status?: SchoolOnboardingStatus;
}): SchoolSummaryDoc {
  const cleanCode = (params.schoolCode || params.ownerId.slice(0, 8)).trim().toUpperCase();
  return {
    schoolId: params.ownerId,
    ownerId: params.ownerId,
    schoolName: (params.schoolName || 'School Workspace').trim().slice(0, 180),
    schoolCode: cleanCode,
    schoolCodeLower: normalizeSchoolCode(cleanCode),
    logoUrl: (params.logoUrl || '').slice(0, 260000),
    contactEmail: (params.contactEmail || '').slice(0, 254),
    contactPhone: (params.contactPhone || '').slice(0, 80),
    city: (params.city || '').slice(0, 80),
    status: params.status || 'active',
    enabledModules: { idMaker: true, attendance: true },
    studentCount: Math.max(0, Math.floor(params.studentCount)),
    teacherCount: Math.max(0, Math.floor(params.teacherCount)),
    pendingTeacherRequests: Math.max(0, Math.floor(params.pendingTeacherRequests)),
    lastActivityIso: params.lastActivityIso || '',
    createdAtIso: '',
    reviewedAtIso: '',
    reviewedByUid: '',
    reviewNote: 'DRY-RUN PREVIEW ONLY — NOT WRITTEN TO FIRESTORE',
  };
}

export type SchoolRegistrationErrorKind =
  | 'already_exists_account'
  | 'code_collision'
  | 'token_unverified'
  | 'permission_denied'
  | 'conflict_retry'
  | 'network_unavailable'
  | 'unknown';

export interface ClassifiedSchoolRegistrationError {
  kind: SchoolRegistrationErrorKind;
  userMessage: string;
  code: string;
}

/**
 * Classifies errors from `registerNewSchoolCloud` truthfully.
 * NEVER blames a school code collision for a Firestore `permission-denied` error.
 */
export function classifySchoolRegistrationError(params: {
  err: unknown;
  schoolCodeRaw: string;
  step?: 'token_check' | 'read_summary' | 'read_code' | 'commit_transaction';
  tokenEmailVerified?: boolean;
}): ClassifiedSchoolRegistrationError {
  const errObj = (params.err || {}) as { code?: unknown; message?: unknown };
  const code = typeof errObj.code === 'string' ? errObj.code : '';
  const msg = typeof errObj.message === 'string' ? errObj.message : '';
  const step = params.step || 'commit_transaction';

  if (
    /already exists for this administrator/i.test(msg) ||
    (code === 'already-exists' && step === 'read_summary')
  ) {
    return {
      kind: 'already_exists_account',
      code: code || 'already-exists',
      userMessage: 'A school registration already exists for this administrator account.',
    };
  }

  if (code === 'already-exists' || /already registered/i.test(msg)) {
    return {
      kind: 'code_collision',
      code: code || 'already-exists',
      userMessage: `School code "${params.schoolCodeRaw}" is already registered. Please choose a unique school code.`,
    };
  }

  if (params.tokenEmailVerified === false || step === 'token_check') {
    return {
      kind: 'token_unverified',
      code: code || 'auth/email-not-verified',
      userMessage:
        'Your verified email claim is not active in your current session token yet. Please sign out, sign in again, and retry.',
    };
  }

  if (code === 'permission-denied' || /missing or insufficient permissions/i.test(msg)) {
    const stepLabel =
      step === 'read_summary'
        ? 'school summary lookup'
        : step === 'read_code'
          ? 'school code availability check'
          : 'school registration write';
    return {
      kind: 'permission_denied',
      code: 'permission-denied',
      userMessage: `Database permission denied during ${stepLabel} (code: permission-denied). Your school code "${params.schoolCodeRaw}" was NOT flagged as taken — the live Firestore security rules on this database may be outdated or missing. Please ask the platform administrator to verify deployed rules and retry.`,
    };
  }

  if (code === 'aborted' || code === 'failed-precondition') {
    return {
      kind: 'conflict_retry',
      code,
      userMessage:
        'A temporary database conflict occurred while submitting your registration. Please try again in a moment.',
    };
  }

  if (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    /offline|network|failed to fetch/i.test(msg)
  ) {
    return {
      kind: 'network_unavailable',
      code: code || 'unavailable',
      userMessage:
        'Unable to reach the database right now. Please check your internet connection and try again.',
    };
  }

  return {
    kind: 'unknown',
    code: code || 'unknown',
    userMessage: msg || 'Could not submit school registration. Please try again.',
  };
}

