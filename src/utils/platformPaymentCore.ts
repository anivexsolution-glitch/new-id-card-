/** School bill payment submissions. Super Admin verification marks the bill paid. */

export type PaymentSubmissionStatus = 'pending' | 'verified' | 'rejected';

export interface BannerVisibilitySettings {
  announcementEnabled: boolean;
  billingEnabled: boolean;
  updatedAtIso: string;
  updatedBy: string;
}

export interface SchoolBannerOverride {
  schoolId: string;
  announcementEnabled: boolean | null;
  billingEnabled: boolean | null;
  updatedAtIso: string;
  updatedBy: string;
}

export interface PaymentSubmission {
  id: string;
  schoolId: string;
  month: string;
  amountPaise: number;
  dueDate: string;
  utr: string;
  utrKey: string;
  submittedBy: string;
  submittedByEmail: string;
  status: PaymentSubmissionStatus;
  rejectReason: string;
  createdAt?: { toDate(): Date };
  reviewedAt?: { toDate(): Date } | null;
  reviewedBy: string;
}

export const DEFAULT_BANNER_VISIBILITY: BannerVisibilitySettings = {
  announcementEnabled: true,
  billingEnabled: true,
  updatedAtIso: '',
  updatedBy: '',
};

export function normalizeUtr(value: string): string {
  return String(value || '').trim().replace(/\s+/g, '').toUpperCase();
}

/** 12-digit UPI UTR, or a 6–32 character alphanumeric bank reference. */
export function isValidUtr(value: string): boolean {
  const utr = normalizeUtr(value);
  if (/^\d{12}$/.test(utr)) return true;
  return /^[A-Z0-9][A-Z0-9\-\/]{5,31}$/.test(utr);
}

export function paymentLockId(schoolId: string, month: string): string {
  return `${schoolId}_${month}`;
}

export function resolveBannerEnabled(
  globalEnabled: boolean | undefined,
  schoolOverride: boolean | null | undefined
): boolean {
  if (schoolOverride === true || schoolOverride === false) return schoolOverride;
  return globalEnabled !== false;
}

export function latestSubmissionForMonth(
  rows: PaymentSubmission[],
  month: string
): PaymentSubmission | undefined {
  return rows
    .filter((row) => row.month === month)
    .sort((a, b) => (b.createdAt?.toDate().getTime() || 0) - (a.createdAt?.toDate().getTime() || 0))[0];
}
