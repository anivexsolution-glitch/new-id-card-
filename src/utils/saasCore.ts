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
