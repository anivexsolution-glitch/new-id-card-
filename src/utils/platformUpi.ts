export const PLATFORM_PAYEE_NAME = 'Anivex Solution';

export interface PlatformBillingSettings {
  upiId: string;
  payeeName: string;
  updatedAtIso: string;
  updatedBy: string;
}

export function normalizeUpiId(value: string): string {
  return String(value || '').trim().toLowerCase();
}

export function isValidUpiId(value: string): boolean {
  return /^[a-z0-9._-]{2,64}@[a-z]{2,32}$/.test(normalizeUpiId(value));
}

export function rupeesFromPaise(paise: number): string {
  const safe = Math.max(0, Math.floor(paise));
  return (safe / 100).toFixed(2);
}

export function buildUpiPayUri(params: {
  upiId: string;
  amountPaise: number;
  payeeName?: string;
  note?: string;
}): string {
  const pa = normalizeUpiId(params.upiId);
  if (!isValidUpiId(pa)) throw new Error('Enter a valid UPI ID such as name@bank.');
  const search = new URLSearchParams({
    pa,
    pn: (params.payeeName || PLATFORM_PAYEE_NAME).trim() || PLATFORM_PAYEE_NAME,
    am: rupeesFromPaise(params.amountPaise),
    cu: 'INR',
  });
  if (params.note) search.set('tn', params.note.slice(0, 80));
  return `upi://pay?${search.toString()}`;
}
