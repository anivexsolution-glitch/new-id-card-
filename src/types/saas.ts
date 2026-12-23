export type LoginIntent = 'admin' | 'teacher';

export interface PendingAdminSignupDraft {
  schoolName: string;
  schoolCode: string;
  fullName: string;
  email: string;
}

export interface PendingTeacherSignupDraft {
  schoolCode: string;
  fullName: string;
  subject: string;
  email: string;
}

export type ActiveModule = 'none' | 'id_maker' | 'attendance';

export type SchoolOnboardingStatus = 'pending_approval' | 'active' | 'suspended';

export type SchoolWorkspaceStatus =
  | 'none'
  | 'legacy_active'
  | 'pending_approval'
  | 'active'
  | 'suspended';

export interface SchoolEnabledModules {
  idMaker: boolean;
  attendance: boolean;
}

/**
 * Minimal non-PII platform summary document stored at `/schoolSummaries/{schoolId}`.
 * STRICT PRIVACY BOUNDARY: Never store student records, parent contacts, QR tokens,
 * student photos, or teacher private records in this document.
 */
export interface SchoolSummaryDoc {
  schoolId: string;
  ownerId: string;
  schoolName: string;
  schoolCode: string;
  schoolCodeLower: string;
  logoUrl: string;
  contactEmail: string;
  contactPhone: string;
  city: string;
  status: SchoolOnboardingStatus;
  enabledModules: SchoolEnabledModules;
  studentCount: number;
  teacherCount: number;
  pendingTeacherRequests: number;
  lastActivityIso: string;
  createdAtIso: string;
  reviewedAtIso: string;
  reviewedByUid: string;
  reviewNote: string;
}

export interface SchoolRegistrationInput {
  schoolName: string;
  schoolCode: string;
  logoUrl?: string;
  contactEmail: string;
  contactPhone: string;
  city: string;
}

export interface SchoolStatusLookupResult {
  status: SchoolWorkspaceStatus;
  summary: SchoolSummaryDoc | null;
  legacySchoolName: string;
  legacyLogoUrl: string;
  legacySchoolCode: string;
  lookupError?: {
    code: string;
    path: string;
    message: string;
  } | null;
}

/**
 * Server-managed immutable platform admin registry stored at `/platformAdmins/{uid}`.
 * Client writes are strictly denied (`allow create, update, delete: if false;`).
 */
export interface PlatformAdminDoc {
  uid: string;
  role: 'super_admin';
  active: boolean;
  grantedAtIso: string;
}

export type PlatformAuditAction =
  | 'school_approved'
  | 'school_suspended'
  | 'school_reactivated'
  | 'school_modules_updated';

export interface PlatformAuditLogDoc {
  id: string;
  schoolId: string;
  schoolName: string;
  action: PlatformAuditAction;
  previousStatus: string;
  newStatus: string;
  note: string;
  actorUid: string;
  occurredAtIso: string;
}
