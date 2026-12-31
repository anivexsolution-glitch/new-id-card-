import React, { useEffect, useMemo, useState } from 'react';
import {
  billStatus,
  money,
  remainingPaise,
  type MonthlyBill,
  type PlatformNotice,
} from '../../utils/platformBillingCore';
import {
  subscribeBannerVisibility,
  subscribeBills,
  subscribeNotices,
  subscribeSchoolPaymentSubmissions,
} from '../../utils/platformOperationsFirestore';
import {
  DEFAULT_BANNER_VISIBILITY,
  latestSubmissionForMonth,
  resolveBannerEnabled,
  type BannerVisibilitySettings,
  type PaymentSubmission,
  type SchoolBannerOverride,
} from '../../utils/platformPaymentCore';

const DISMISS_NOTICE = 'scp_banner_dismiss_announcement';
const DISMISS_BILLING = 'scp_banner_dismiss_billing';

function readDismissed(key: string): boolean {
  try {
    return window.sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeDismissed(key: string) {
  try {
    window.sessionStorage.setItem(key, '1');
  } catch {
    // ignore storage errors
  }
}

export function openPayBillPage() {
  window.location.assign('/pay-bill');
}

export function SchoolBillingBanners({ schoolId }: { schoolId: string }) {
  const [bills, setBills] = useState<MonthlyBill[]>([]);
  const [allNotices, setAllNotices] = useState<PlatformNotice[]>([]);
  const [ownNotices, setOwnNotices] = useState<PlatformNotice[]>([]);
  const [submissions, setSubmissions] = useState<PaymentSubmission[]>([]);
  const [globalBanners, setGlobalBanners] = useState<BannerVisibilitySettings>(DEFAULT_BANNER_VISIBILITY);
  const [schoolBanners, setSchoolBanners] = useState<SchoolBannerOverride | null>(null);
  const [noticeDismissed, setNoticeDismissed] = useState(() => readDismissed(DISMISS_NOTICE));
  const [billingDismissed, setBillingDismissed] = useState(() => readDismissed(DISMISS_BILLING));

  useEffect(() => {
    if (!schoolId) return;
    const unsubBills = subscribeBills(schoolId, setBills, () => setBills([]));
    const unsubAll = subscribeNotices('all', setAllNotices, () => setAllNotices([]));
    const unsubOwn = subscribeNotices(schoolId, setOwnNotices, () => setOwnNotices([]));
    const unsubSubs = subscribeSchoolPaymentSubmissions(schoolId, setSubmissions, () => setSubmissions([]));
    const unsubBanners = subscribeBannerVisibility(
      schoolId,
      ({ global, school }) => {
        setGlobalBanners(global);
        setSchoolBanners(school);
      },
      () => {
        setGlobalBanners(DEFAULT_BANNER_VISIBILITY);
        setSchoolBanners(null);
      }
    );
    return () => {
      unsubBills();
      unsubAll();
      unsubOwn();
      unsubSubs();
      unsubBanners();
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

  const showAnnouncement =
    Boolean(latestNotice) &&
    !noticeDismissed &&
    resolveBannerEnabled(globalBanners.announcementEnabled, schoolBanners?.announcementEnabled);
  const showBilling =
    Boolean(dueBill) &&
    !billingDismissed &&
    resolveBannerEnabled(globalBanners.billingEnabled, schoolBanners?.billingEnabled);

  const outstanding = dueBill ? remainingPaise(dueBill) : 0;
  const latestSubmission = dueBill ? latestSubmissionForMonth(submissions, dueBill.month) : undefined;

  if (!showAnnouncement && !showBilling) return null;

  return (
    <div className="no-print space-y-1 px-2.5 sm:px-6 pt-1.5">
      {showAnnouncement && latestNotice && (
        <section
          className="flex items-center gap-2 rounded-md border border-[#B9D4F5] bg-[#EAF3FF] px-2.5 py-1 text-[12px] leading-tight text-[#1E3A5F]"
          aria-label="Platform announcement"
        >
          <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-[#2B5F9E]">Announcement</span>
          <p className="min-w-0 flex-1 truncate">
            <span className="font-semibold">{latestNotice.title}</span>
            {latestNotice.body ? <span className="text-[#2B5F9E]"> · {latestNotice.body}</span> : null}
          </p>
          <button
            type="button"
            className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold text-[#2B5F9E] hover:bg-white/70"
            aria-label="Dismiss announcement"
            onClick={() => {
              writeDismissed(DISMISS_NOTICE);
              setNoticeDismissed(true);
            }}
          >
            Dismiss
          </button>
        </section>
      )}
      {showBilling && dueBill && (
        <section
          className="flex flex-wrap items-center gap-2 rounded-md border border-[#F0B4B4] bg-[#FDECEC] px-2.5 py-1 text-[12px] leading-tight text-[#8A1F1F]"
          aria-label="Billing status"
        >
          <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide">Billing</span>
          <p className="min-w-0 flex-1 truncate font-semibold">
            {latestSubmission?.status === 'pending'
              ? `Submitted – awaiting verification · ${dueBill.month} · ${money(outstanding)}`
              : latestSubmission?.status === 'rejected'
                ? `Rejected · ${latestSubmission.rejectReason || 'Payment not verified'} · ${dueBill.month} · ${money(outstanding)}`
                : `${billStatus(dueBill)} · ${dueBill.month} · Due ${dueBill.dueDate} · Outstanding ${money(outstanding)}`}
          </p>
          {latestSubmission?.status !== 'pending' && (
            <button
              type="button"
              className="shrink-0 rounded bg-[#C44949] px-2 py-0.5 text-[11px] font-semibold text-white"
              onClick={openPayBillPage}
            >
              Pay this bill
            </button>
          )}
          {latestSubmission?.status === 'pending' && (
            <button
              type="button"
              className="shrink-0 rounded border border-[#C44949] px-2 py-0.5 text-[11px] font-semibold text-[#8A1F1F]"
              onClick={openPayBillPage}
            >
              View status
            </button>
          )}
          <button
            type="button"
            className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold text-[#8A1F1F] hover:bg-white/70"
            aria-label="Dismiss billing banner"
            onClick={() => {
              writeDismissed(DISMISS_BILLING);
              setBillingDismissed(true);
            }}
          >
            Dismiss
          </button>
        </section>
      )}
    </div>
  );
}
