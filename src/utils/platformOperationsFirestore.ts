import { collection, doc, limit, onSnapshot, orderBy, query, runTransaction, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { applyPayment, isDate, isMonth, MAX_BILL_PAISE, type MonthlyBill, type BillPayment, type PlatformNotice } from './platformBillingCore';
import { isValidUpiId, normalizeUpiId, PLATFORM_PAYEE_NAME, type PlatformBillingSettings } from './platformUpi';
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
