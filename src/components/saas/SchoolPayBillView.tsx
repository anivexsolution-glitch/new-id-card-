import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { ArrowLeft, LogOut } from 'lucide-react';
import { billStatus, money, remainingPaise, type MonthlyBill } from '../../utils/platformBillingCore';
import {
  subscribeBills,
  subscribePlatformBillingSettings,
  subscribeSchoolPaymentSubmissions,
  submitBillPaymentUtr,
} from '../../utils/platformOperationsFirestore';
import { isValidUtr, latestSubmissionForMonth, normalizeUtr, type PaymentSubmission } from '../../utils/platformPaymentCore';
import { buildUpiPayUri, type PlatformBillingSettings } from '../../utils/platformUpi';

export function SchoolPayBillView({
  schoolId,
  schoolName,
  userEmail,
  onBack,
  onLogout,
}: {
  schoolId: string;
  schoolName: string;
  userEmail?: string | null;
  onBack: () => void;
  onLogout: () => void;
}) {
  const [bills, setBills] = useState<MonthlyBill[]>([]);
  const [settings, setSettings] = useState<PlatformBillingSettings | null>(null);
  const [submissions, setSubmissions] = useState<PaymentSubmission[]>([]);
  const [qrUrl, setQrUrl] = useState('');
  const [utr, setUtr] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    if (!schoolId) return;
    const unsubBills = subscribeBills(schoolId, setBills, () => setBills([]));
    const unsubSettings = subscribePlatformBillingSettings(setSettings, () => setSettings(null));
    const unsubSubs = subscribeSchoolPaymentSubmissions(schoolId, setSubmissions, () => setSubmissions([]));
    return () => {
      unsubBills();
      unsubSettings();
      unsubSubs();
    };
  }, [schoolId]);

  const dueBill = useMemo(() => {
    return bills
      .filter((bill) => remainingPaise(bill) > 0)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.month.localeCompare(b.month))[0];
  }, [bills]);

  const outstanding = dueBill ? remainingPaise(dueBill) : 0;
  const latestSubmission = dueBill ? latestSubmissionForMonth(submissions, dueBill.month) : undefined;
  const pending = latestSubmission?.status === 'pending';
  const rejected = latestSubmission?.status === 'rejected';

  const upiUri =
    dueBill && settings?.upiId
      ? buildUpiPayUri({
          upiId: settings.upiId,
          amountPaise: outstanding,
          payeeName: settings.payeeName,
          note: `ScholarCard ${dueBill.month}`,
        })
      : '';

  useEffect(() => {
    let cancelled = false;
    if (!upiUri) {
      setQrUrl('');
      return;
    }
    void QRCode.toDataURL(upiUri, { margin: 1, width: 240 }).then((url) => {
      if (!cancelled) setQrUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [upiUri]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dueBill) return;
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const clean = normalizeUtr(utr);
      if (!isValidUtr(clean)) throw new Error('Enter a 12-digit UPI UTR or a 6–32 character bank reference.');
      await submitBillPaymentUtr({
        schoolId,
        month: dueBill.month,
        utr: clean,
        submittedByEmail: userEmail || '',
      });
      setUtr('');
      setSuccess('Submitted – awaiting verification. Super Admin will confirm the payment.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit this payment.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F6F7] px-3.5 sm:px-6 py-5 text-[#202B38]">
      <main className="mx-auto w-full max-w-[720px] space-y-4">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#24364B]">
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              Back
            </button>
            <h1 className="mt-2 text-xl sm:text-2xl font-semibold">Pay school bill</h1>
            <p className="text-sm text-[#536477] break-words">{schoolName || 'Your school'}</p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="shrink-0 min-h-[44px] inline-flex items-center gap-1.5 text-sm font-medium text-[#536477] px-3 rounded-lg border border-[#E3E7EB] bg-white"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            Sign out
          </button>
        </header>

        {!dueBill ? (
          <section className="bg-white border border-[#E3E7EB] rounded-xl p-5">
            <p className="text-sm">No outstanding bill is due for this school.</p>
          </section>
        ) : (
          <>
            <section className="bg-white border border-[#E3E7EB] rounded-xl p-4 sm:p-5 space-y-3" aria-label="Bill details">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold">Bill {dueBill.month}</h2>
                <span className="rounded px-2 py-1 text-xs font-semibold bg-red-100 text-red-800">{billStatus(dueBill)}</span>
              </div>
              <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
                <div>
                  <dt className="text-[#75808C]">Period</dt>
                  <dd className="font-semibold">{dueBill.month}</dd>
                </div>
                <div>
                  <dt className="text-[#75808C]">Due date</dt>
                  <dd className="font-semibold">{dueBill.dueDate}</dd>
                </div>
                <div>
                  <dt className="text-[#75808C]">Outstanding</dt>
                  <dd className="font-semibold">{money(outstanding)}</dd>
                </div>
              </dl>
            </section>

            <section className="bg-white border border-[#E3E7EB] rounded-xl p-4 sm:p-5 space-y-3" aria-label="UPI payment">
              <h2 className="font-semibold">Pay with UPI</h2>
              {settings?.upiId ? (
                <div className="flex flex-col sm:flex-row gap-4 items-start">
                  {qrUrl && (
                    <img
                      src={qrUrl}
                      alt="Super Admin UPI QR code"
                      className="w-[200px] h-[200px] rounded-lg border border-[#E3E7EB]"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm text-[#536477]">
                      Pay {money(outstanding)} to {settings.payeeName || 'Anivex Solution'}
                    </p>
                    <p className="mt-1 font-semibold break-all">UPI ID: {settings.upiId}</p>
                    <a className="inline-flex mt-2 text-sm font-semibold text-[#C44949] underline" href={upiUri}>
                      Open UPI app
                    </a>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-[#8A1F1F]">Super Admin has not saved a UPI ID yet. Contact Anivex Solution to complete payment.</p>
              )}
            </section>

            <section className="bg-white border border-[#E3E7EB] rounded-xl p-4 sm:p-5 space-y-3" aria-label="UTR submission">
              {pending && (
                <p role="status" className="rounded-lg bg-amber-50 text-amber-900 text-sm p-3">
                  Submitted – awaiting verification. UTR {latestSubmission?.utr}. You cannot mark this bill paid yourself.
                </p>
              )}
              {rejected && (
                <p role="alert" className="rounded-lg bg-red-50 text-red-800 text-sm p-3">
                  Payment rejected: {latestSubmission?.rejectReason || 'Please resubmit with a valid UTR.'}
                </p>
              )}
              {success && (
                <p role="status" className="rounded-lg bg-green-50 text-green-800 text-sm p-3">
                  {success}
                </p>
              )}
              {error && (
                <p role="alert" className="rounded-lg bg-red-50 text-red-800 text-sm p-3">
                  {error}
                </p>
              )}
              {!pending && (
                <form className="space-y-3" onSubmit={(e) => void submit(e)}>
                  <label htmlFor="bill-utr" className="block text-sm font-medium">
                    UTR / transaction reference
                  </label>
                  <input
                    id="bill-utr"
                    required
                    maxLength={32}
                    value={utr}
                    onChange={(e) => setUtr(e.target.value)}
                    placeholder="12-digit UPI UTR or bank reference"
                    className="w-full min-h-[44px] border border-[#E3E7EB] rounded-lg px-3 py-2 text-base"
                  />
                  <p className="text-xs text-[#536477]">
                    After paying, enter the UTR from your UPI or bank app. Super Admin must verify it before the bill is marked paid.
                  </p>
                  <button
                    disabled={busy}
                    className="min-h-[44px] rounded-lg bg-[#C44949] text-white text-sm font-semibold px-4 py-2 disabled:opacity-50"
                  >
                    {busy ? 'Submitting…' : rejected ? 'Resubmit UTR' : 'Submit UTR'}
                  </button>
                </form>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
