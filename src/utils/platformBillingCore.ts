/** Money is represented in integer paise; no online payment integration. */
export const MAX_BILL_PAISE = 100_000_000;
export type BillStatus = 'Paid' | 'Partial' | 'Unpaid' | 'Overdue';
export interface MonthlyBill {
  schoolId: string; month: string; amountPaise: number; paidPaise: number;
  dueDate: string; note: string; lastPaymentId: string; createdBy: string;
}
export interface BillPayment { id: string; amountPaise: number; reference: string; note: string; actorUid: string; createdAt?: { toDate(): Date } }
export interface PlatformNotice { id: string; title: string; body: string; target: string; actorUid: string; createdAt?: { toDate(): Date } }
export function isMonth(value: string): boolean { return /^20\d{2}-(0[1-9]|1[0-2])$/.test(value); }
export function isDate(value: string): boolean {
  if (!/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`); return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
}
export function toPaise(input: string): number {
  if (!/^\d+(?:\.\d{1,2})?$/.test(input.trim())) throw new Error('Enter a valid rupee amount with up to two decimals.');
  const [whole, fraction=''] = input.trim().split('.');
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2,'0'));
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > MAX_BILL_PAISE) throw new Error('Amount must be from ₹0.01 to ₹10,00,000.');
  return amount;
}
export function istDate(date = new Date()): string { return new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Kolkata', year:'numeric', month:'2-digit', day:'2-digit' }).format(date); }
export function billStatus(bill: MonthlyBill, today = istDate()): BillStatus {
  if (bill.paidPaise >= bill.amountPaise) return 'Paid';
  if (today > bill.dueDate) return 'Overdue';
  return bill.paidPaise > 0 ? 'Partial' : 'Unpaid';
}
export function remainingPaise(bill: MonthlyBill): number { return Math.max(0, bill.amountPaise - bill.paidPaise); }
export function applyPayment(bill: MonthlyBill, amount: number): number {
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > remainingPaise(bill)) throw new Error('Payment must be positive and cannot exceed the outstanding bill.');
  return bill.paidPaise + amount;
}
export function money(paise: number): string { return new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(paise/100); }
