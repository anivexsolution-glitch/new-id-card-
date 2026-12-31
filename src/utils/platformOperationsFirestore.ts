import { collection, deleteDoc, doc, getDoc, limit, onSnapshot, orderBy, query, runTransaction, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { applyPayment, isDate, isMonth, MAX_BILL_PAISE, remainingPaise, type MonthlyBill, type BillPayment, type PlatformNotice } from './platformBillingCore';
import { isValidUpiId, normalizeUpiId, PLATFORM_PAYEE_NAME, type PlatformBillingSettings } from './platformUpi';
import {
  DEFAULT_BANNER_VISIBILITY,
  isValidUtr,
  normalizeUtr,
  paymentLockId,
  type BannerVisibilitySettings,
  type PaymentSubmission,
  type SchoolBannerOverride,
} from './platformPaymentCore';
const actor = () => { const u = auth.currentUser; if (!u?.emailVerified) throw new Error('Verified platform login required.'); return u.uid; };
const billCollection = (schoolId: string) => collection(db,'platformBilling',schoolId,'months');
const billRef = (schoolId:string, month:string) => doc(billCollection(schoolId), month);
const paymentCollection = (schoolId:string, month:string) => collection(billRef(schoolId,month), 'payments');
const noticeCollection = (target:string) => collection(db,'platformNotices',target,'messages');
export function subscribeBills(schoolId:string,onData:(rows:MonthlyBill[])=>void,onError:(e:unknown)=>void) {return onSnapshot(query(billCollection(schoolId),orderBy('month','desc')), snap=>onData(snap.docs.map(d=>d.data() as MonthlyBill)),onError);}
export function subscribePayments(schoolId:string,month:string,onData:(rows:BillPayment[])=>void,onError:(e:unknown)=>void) {return onSnapshot(query(paymentCollection(schoolId,month),orderBy('createdAt','desc')), snap=>onData(snap.docs.map(d=>({ ...d.data(), id:d.id }) as BillPayment)),onError);}
export function subscribeNotices(target:string,onData:(rows:PlatformNotice[])=>void,onError:(e:unknown)=>void) {return onSnapshot(query(noticeCollection(target),orderBy('createdAt','desc'),limit(50)),snap=>onData(snap.docs.map(d=>({...d.data(),id:d.id}) as PlatformNotice)),onError);}
const billingSettingsRef = () => doc(db,'platformSettings','billing');
export function subscribePlatformBillingSettings(onData:(settings:PlatformBillingSettings|null)=>void,onError:(e:unknown)=>void) {
  return onSnapshot(billingSettingsRef(), snap => {
    if (!snap.exists()) { onData(null); return; }
    const data = snap.data() as PlatformBillingSettings;
    onData({ upiId: String(data.upiId || ''), payeeName: String(data.payeeName || PLATFORM_PAYEE_NAME), updatedAtIso: String(data.updatedAtIso || ''), updatedBy: String(data.updatedBy || '') });
  }, onError);
}
export async function savePlatformBillingSettings(upiId:string) {
  const uid = actor();
  const clean = normalizeUpiId(upiId);
  if (!isValidUpiId(clean)) throw new Error('Enter a valid UPI ID such as school@upi.');
  await setDoc(billingSettingsRef(), { upiId: clean, payeeName: PLATFORM_PAYEE_NAME, updatedAtIso: new Date().toISOString(), updatedBy: uid, updatedAt: serverTimestamp() });
}
export async function issueBill(input:{schoolId:string;month:string;amountPaise:number;dueDate:string;note:string}) {
  const uid=actor(); if (!isMonth(input.month)||!isDate(input.dueDate)||!Number.isSafeInteger(input.amountPaise)||input.amountPaise<=0||input.amountPaise>MAX_BILL_PAISE) throw new Error('Invalid month, due date or amount.');
  const ref=billRef(input.schoolId,input.month);
  await runTransaction(db,async tx=>{const existing=await tx.get(ref);if(existing.exists())throw new Error('A bill already exists for this school and month.');tx.set(ref,{schoolId:input.schoolId,month:input.month,amountPaise:input.amountPaise,paidPaise:0,dueDate:input.dueDate,note:input.note.trim().slice(0,300),lastPaymentId:'',createdBy:uid,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});});
}
export async function recordBillPayment(input:{schoolId:string;month:string;amountPaise:number;reference:string;note:string}) {
  const uid=actor();const reference=input.reference.trim();if(!reference||reference.length>100)throw new Error('Enter an offline payment or receipt reference (max 100 characters).');
  const ref=billRef(input.schoolId,input.month);const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(reference.toLowerCase()));const key=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');const payRef=doc(paymentCollection(input.schoolId,input.month),`payment_${key}`);
  await runTransaction(db,async tx=>{const snap=await tx.get(ref);const previous=await tx.get(payRef);if(previous.exists())throw new Error('This payment reference has already been recorded for this bill.');if(!snap.exists())throw new Error('Bill not found.'); const bill=snap.data() as MonthlyBill; const paidPaise=applyPayment(bill,input.amountPaise);
    tx.set(payRef,{id:payRef.id,amountPaise:input.amountPaise,reference,note:input.note.trim().slice(0,300),actorUid:uid,createdAt:serverTimestamp()});
    tx.update(ref,{paidPaise,lastPaymentId:payRef.id,updatedAt:serverTimestamp()});
  });
}
export async function sendPlatformNotice(input:{target:string;title:string;body:string}) {
  const uid=actor();const title=input.title.trim();const body=input.body.trim();if(title.length<3||title.length>100||body.length<5||body.length>2000)throw new Error('Enter a 3–100 character title and a 5–2000 character message.');
  const ref=doc(noticeCollection(input.target));await setDoc(ref,{id:ref.id,target:input.target,title,body,actorUid:uid,createdAt:serverTimestamp()});
}

const bannerGlobalRef = () => doc(db, 'platformBannerSettings', 'global');
const bannerSchoolRef = (schoolId: string) => doc(db, 'platformBannerSchools', schoolId);
const submissionCollection = () => collection(db, 'platformPaymentSubmissions');
const submissionRef = (id: string) => doc(submissionCollection(), id);
const utrClaimRef = (utrKey: string) => doc(db, 'platformUtrClaims', utrKey);
const paymentLockRef = (schoolId: string, month: string) => doc(db, 'platformPaymentLocks', paymentLockId(schoolId, month));

async function hashUtrKey(utr: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalizeUtr(utr).toLowerCase()));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function readBannerGlobal(data: Record<string, unknown> | undefined): BannerVisibilitySettings {
  if (!data) return { ...DEFAULT_BANNER_VISIBILITY };
  return {
    announcementEnabled: data.announcementEnabled !== false,
    billingEnabled: data.billingEnabled !== false,
    updatedAtIso: String(data.updatedAtIso || ''),
    updatedBy: String(data.updatedBy || ''),
  };
}

function readSchoolBannerOverride(schoolId: string, data: Record<string, unknown> | undefined): SchoolBannerOverride | null {
  if (!data) return null;
  return {
    schoolId,
    announcementEnabled: typeof data.announcementEnabled === 'boolean' ? data.announcementEnabled : null,
    billingEnabled: typeof data.billingEnabled === 'boolean' ? data.billingEnabled : null,
    updatedAtIso: String(data.updatedAtIso || ''),
    updatedBy: String(data.updatedBy || ''),
  };
}

export function subscribeBannerVisibility(
  schoolId: string,
  onData: (value: { global: BannerVisibilitySettings; school: SchoolBannerOverride | null }) => void,
  onError: (e: unknown) => void
) {
  let globalSettings = { ...DEFAULT_BANNER_VISIBILITY };
  let schoolOverride: SchoolBannerOverride | null = null;
  const emit = () => onData({ global: globalSettings, school: schoolOverride });
  const unsubGlobal = onSnapshot(bannerGlobalRef(), (snap) => {
    globalSettings = readBannerGlobal(snap.exists() ? (snap.data() as Record<string, unknown>) : undefined);
    emit();
  }, onError);
  const unsubSchool = schoolId
    ? onSnapshot(bannerSchoolRef(schoolId), (snap) => {
        schoolOverride = readSchoolBannerOverride(schoolId, snap.exists() ? (snap.data() as Record<string, unknown>) : undefined);
        emit();
      }, onError)
    : () => undefined;
  return () => {
    unsubGlobal();
    unsubSchool();
  };
}

export async function saveGlobalBannerVisibility(input: { announcementEnabled: boolean; billingEnabled: boolean }) {
  const uid = actor();
  await setDoc(bannerGlobalRef(), {
    announcementEnabled: input.announcementEnabled === true,
    billingEnabled: input.billingEnabled === true,
    updatedAtIso: new Date().toISOString(),
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  });
}

export async function saveSchoolBannerOverride(input: {
  schoolId: string;
  announcementEnabled: boolean;
  billingEnabled: boolean;
}) {
  const uid = actor();
  if (!input.schoolId) throw new Error('Choose a school first.');
  await setDoc(bannerSchoolRef(input.schoolId), {
    schoolId: input.schoolId,
    announcementEnabled: input.announcementEnabled === true,
    billingEnabled: input.billingEnabled === true,
    updatedAtIso: new Date().toISOString(),
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  });
}

export async function clearSchoolBannerOverride(schoolId: string) {
  actor();
  if (!schoolId) throw new Error('Choose a school first.');
  await deleteDoc(bannerSchoolRef(schoolId));
}

export function subscribeSchoolPaymentSubmissions(
  schoolId: string,
  onData: (rows: PaymentSubmission[]) => void,
  onError: (e: unknown) => void
) {
  return onSnapshot(
    query(submissionCollection(), where('schoolId', '==', schoolId)),
    (snap) => onData(snap.docs.map((d) => ({ ...d.data(), id: d.id }) as PaymentSubmission)),
    onError
  );
}

export function subscribeAllPaymentSubmissions(
  onData: (rows: PaymentSubmission[]) => void,
  onError: (e: unknown) => void
) {
  return onSnapshot(
    query(submissionCollection(), orderBy('createdAt', 'desc'), limit(100)),
    (snap) => onData(snap.docs.map((d) => ({ ...d.data(), id: d.id }) as PaymentSubmission)),
    onError
  );
}

export async function submitBillPaymentUtr(input: {
  schoolId: string;
  month: string;
  utr: string;
  submittedByEmail: string;
}) {
  const user = auth.currentUser;
  if (!user?.emailVerified) throw new Error('Verified school login required.');
  if (user.uid !== input.schoolId) throw new Error('You can submit payment only for your own school.');
  const utr = normalizeUtr(input.utr);
  if (!isValidUtr(utr)) throw new Error('Enter a 12-digit UPI UTR or a 6–32 character bank reference.');
  if (!isMonth(input.month)) throw new Error('Invalid billing month.');
  const utrKey = await hashUtrKey(utr);
  const billDoc = billRef(input.schoolId, input.month);
  const claimDoc = utrClaimRef(utrKey);
  const lockDoc = paymentLockRef(input.schoolId, input.month);
  const newSubmission = doc(submissionCollection());
  await runTransaction(db, async (tx) => {
    const billSnap = await tx.get(billDoc);
    const claimSnap = await tx.get(claimDoc);
    const lockSnap = await tx.get(lockDoc);
    if (!billSnap.exists()) throw new Error('Bill not found.');
    const bill = billSnap.data() as MonthlyBill;
    const outstanding = remainingPaise(bill);
    if (outstanding <= 0) throw new Error('This bill is already paid.');
    if (claimSnap.exists()) {
      const claim = claimSnap.data() as { status?: string };
      if (claim.status === 'pending' || claim.status === 'verified') {
        throw new Error('This UTR has already been submitted.');
      }
    }
    if (lockSnap.exists()) {
      const lock = lockSnap.data() as { status?: string };
      if (lock.status === 'pending') throw new Error('A payment for this bill is already awaiting verification.');
      if (lock.status === 'verified') throw new Error('This bill payment is already verified.');
    }
    tx.set(newSubmission, {
      id: newSubmission.id,
      schoolId: input.schoolId,
      month: input.month,
      amountPaise: outstanding,
      dueDate: bill.dueDate,
      utr,
      utrKey,
      submittedBy: user.uid,
      submittedByEmail: String(input.submittedByEmail || user.email || '').slice(0, 254),
      status: 'pending',
      rejectReason: '',
      reviewedBy: '',
      createdAt: serverTimestamp(),
    });
    tx.set(claimDoc, {
      utr,
      utrKey,
      schoolId: input.schoolId,
      submissionId: newSubmission.id,
      status: 'pending',
      updatedAt: serverTimestamp(),
    });
    tx.set(lockDoc, {
      schoolId: input.schoolId,
      month: input.month,
      submissionId: newSubmission.id,
      status: 'pending',
      updatedAt: serverTimestamp(),
    });
  });
}

export async function rejectPaymentSubmission(input: { submissionId: string; reason: string }) {
  const uid = actor();
  const reason = input.reason.trim();
  if (reason.length < 3 || reason.length > 300) throw new Error('Enter a rejection reason (3–300 characters).');
  const subDoc = submissionRef(input.submissionId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(subDoc);
    if (!snap.exists()) throw new Error('Payment submission not found.');
    const submission = snap.data() as PaymentSubmission;
    if (submission.status !== 'pending') throw new Error('Only pending submissions can be rejected.');
    tx.update(subDoc, {
      status: 'rejected',
      rejectReason: reason,
      reviewedBy: uid,
      reviewedAt: serverTimestamp(),
    });
    tx.update(utrClaimRef(submission.utrKey), { status: 'rejected', updatedAt: serverTimestamp() });
    tx.update(paymentLockRef(submission.schoolId, submission.month), { status: 'rejected', updatedAt: serverTimestamp() });
  });
}

export async function verifyPaymentSubmission(submissionId: string) {
  const uid = actor();
  const subDoc = submissionRef(submissionId);
  const preview = await getDoc(subDoc);
  if (!preview.exists()) throw new Error('Payment submission not found.');
  const previewSubmission = preview.data() as PaymentSubmission;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(previewSubmission.utr.toLowerCase()));
  const key = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(subDoc);
    if (!snap.exists()) throw new Error('Payment submission not found.');
    const submission = snap.data() as PaymentSubmission;
    if (submission.status !== 'pending') throw new Error('Only pending submissions can be verified.');
    const billDoc = billRef(submission.schoolId, submission.month);
    const billSnap = await tx.get(billDoc);
    if (!billSnap.exists()) throw new Error('Bill not found.');
    const bill = billSnap.data() as MonthlyBill;
    const outstanding = remainingPaise(bill);
    if (outstanding <= 0) throw new Error('This bill is already paid.');
    const payRef = doc(paymentCollection(submission.schoolId, submission.month), `payment_${key}`);
    const previous = await tx.get(payRef);
    if (previous.exists()) throw new Error('This payment reference has already been recorded for this bill.');
    const paidPaise = applyPayment(bill, outstanding);
    tx.set(payRef, {
      id: payRef.id,
      amountPaise: outstanding,
      reference: submission.utr,
      note: 'Verified school UTR submission',
      actorUid: uid,
      createdAt: serverTimestamp(),
    });
    tx.update(billDoc, { paidPaise, lastPaymentId: payRef.id, updatedAt: serverTimestamp() });
    tx.update(subDoc, {
      status: 'verified',
      rejectReason: '',
      reviewedBy: uid,
      reviewedAt: serverTimestamp(),
    });
    tx.update(utrClaimRef(submission.utrKey), { status: 'verified', updatedAt: serverTimestamp() });
    tx.update(paymentLockRef(submission.schoolId, submission.month), { status: 'verified', updatedAt: serverTimestamp() });
  });
}
