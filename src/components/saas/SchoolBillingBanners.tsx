import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  billStatus,
  money,
  remainingPaise,
  type MonthlyBill,
  type PlatformNotice,
} from '../../utils/platformBillingCore';
import {
  subscribeBills,
  subscribeNotices,
  subscribePlatformBillingSettings,
} from '../../utils/platformOperationsFirestore';
import { buildUpiPayUri, type PlatformBillingSettings } from '../../utils/platformUpi';

export function SchoolBillingBanners({ schoolId }: { schoolId: string }) {
  const [bills, setBills] = useState<MonthlyBill[]>([]);
  const [allNotices, setAllNotices] = useState<PlatformNotice[]>([]);
  const [ownNotices, setOwnNotices] = useState<PlatformNotice[]>([]);
  const [settings, setSettings] = useState<PlatformBillingSettings | null>(null);
  const [qrUrl, setQrUrl] = useState('');
  const [payOpen, setPayOpen] = useState(false);

  useEffect(() => {
    if (!schoolId) return;
    const unsubBills = subscribeBills(schoolId, setBills, () => setBills([]));
    const unsubAll = subscribeNotices('all', setAllNotices, () => setAllNotices([]));
    const unsubOwn = subscribeNotices(schoolId, setOwnNotices, () => setOwnNotices([]));
    const unsubSettings = subscribePlatformBillingSettings(setSettings, () => setSettings(null));
    return () => {
      unsubBills();
      unsubAll();
      unsubOwn();
      unsubSettings();
    };
  }, [schoolId]);

  const latestNotice = useMemo(() => {
    return [...allNotices, ...ownNotices].sort(
      (a, b) => (b.createdAt?.toDate().getTime() || 0) - (a.createdAt?.toDate().getTime() || 0)
    )[0];
  }, [allNotices, ownNotices]);

  const dueBill = useMemo(() => {
    return bills
      .filter((bill) => remainingPaise(bill) > 0)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.month.localeCompare(b.month))[0];
  }, [bills]);

  const outstanding = dueBill ? remainingPaise(dueBill) : 0;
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
    void QRCode.toDataURL(upiUri, { margin: 1, width: 220 }).then((url) => {
      if (!cancelled) setQrUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [upiUri]);

  if (!latestNotice && !dueBill) return null;

  return (
    <div className="no-print space-y-2 px-2.5 sm:px-6 pt-2">
      {latestNotice && (
        <section
          className="rounded-lg border border-[#B9D4F5] bg-[#EAF3FF] px-3 py-2.5 text-sm text-[#1E3A5F]"
          aria-label="Platform announcement"
        >
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#2B5F9E]">Announcement</p>
          <p className="font-semibold mt-0.5">{latestNotice.title}</p>
          <p className="text-xs mt-1 whitespace-pre-wrap">{latestNotice.body}</p>
        </section>
      )}
      {dueBill && (
        <section
          className="rounded-lg border border-[#F0B4B4] bg-[#FDECEC] px-3 py-2.5 text-sm text-[#8A1F1F]"
          aria-label="Billing status"
        >
          <p className="text-[11px] font-semibold uppercase tracking-wide">Billing status</p>
          <p className="font-semibold mt-0.5">
            {billStatus(dueBill)} · {dueBill.month} · Due {dueBill.dueDate} · Outstanding {money(outstanding)}
          </p>
          <button
            type="button"
            className="mt-2 min-h-[40px] rounded-lg bg-[#C44949] px-3 py-1.5 text-xs font-semibold text-white"
            onClick={() => setPayOpen((open) => !open)}
          >
            {payOpen ? 'Hide UPI payment' : 'Pay this bill'}
          </button>
          {payOpen && (
            <div className="mt-3 rounded-lg border border-[#F0B4B4] bg-white p-3 text-[#202B38]">
              {settings?.upiId ? (
                <div className="flex flex-col sm:flex-row gap-3 items-start">
                  {qrUrl && <img src={qrUrl} alt="Super Admin UPI QR code" className="w-[180px] h-[180px] rounded-lg border border-[#E3E7EB]" />}
                  <div className="min-w-0">
                    <p className="text-xs text-[#536477]">Pay {money(outstanding)} to {settings.payeeName || 'Anivex Solution'}</p>
                    <p className="mt-1 font-semibold break-all">UPI ID: {settings.upiId}</p>
                    <p className="mt-2 text-xs text-[#536477]">
                      Scan the QR in any UPI app, or pay the UPI ID directly. After payment, share the UTR with Anivex Solution so Super Admin can record the receipt.
                    </p>
                    <a className="inline-flex mt-2 text-sm font-semibold text-[#C44949] underline" href={upiUri}>
                      Open UPI app
                    </a>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-[#8A1F1F]">Super Admin has not saved a UPI ID yet. Contact Anivex Solution to complete payment.</p>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
