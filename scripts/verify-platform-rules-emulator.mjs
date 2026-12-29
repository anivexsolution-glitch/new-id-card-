import fs from 'node:fs';
import assert from 'node:assert/strict';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {collection,doc,getDoc,getDocs,setDoc,updateDoc,deleteDoc,writeBatch,serverTimestamp} from 'firebase/firestore';
const env=await initializeTestEnvironment({projectId:'demo-scholarcardpro',firestore:{host:'127.0.0.1',port:8080,rules:fs.readFileSync('firestore.rules','utf8')}});
const ctx=(uid,verified=true,extra={})=>env.authenticatedContext(uid,{email:`${uid}@qa.example`,email_verified:verified,...extra}).firestore();
const sa=ctx('platform_ops',true,{superAdmin:true}), a=ctx('school_a'), b=ctx('school_b'), unf=ctx('unverified',false,{superAdmin:true}), newcomer=ctx('new_user'), teacher=ctx('teacher_a');
const bill=(db,school='school_a',month='2026-12')=>doc(db,'platformBilling',school,'months',month);
const pay=(db,id,school='school_a')=>doc(bill(db,school),'payments',id);
const notice=(db,target,id)=>doc(db,'platformNotices',target,'messages',id);
const invoice=(school='school_a',month='2026-12')=>({schoolId:school,month,amountPaise:25000,paidPaise:0,dueDate:'2026-12-31',note:'',lastPaymentId:'',createdBy:'platform_ops',createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
const message=(target,id)=>({id,target,title:'Test notice',body:'Isolated emulator only.',actorUid:'platform_ops',createdAt:serverTimestamp()});
let count=0;async function test(label,fn){await fn();count++;console.log('PASS',label)}
try {
 await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();for(const uid of ['school_a','school_b']) {await setDoc(doc(db,'schoolSummaries',uid),{schoolId:uid,ownerId:uid,status:'active',enabledModules:{idMaker:true,attendance:true}})} await setDoc(doc(db,'users','legacy','settings','school'),{ownerId:'legacy'});await setDoc(doc(db,'users','legacy'),{uid:'legacy'});await setDoc(doc(db,'teacherDirectory','teacher_a'),{uid:'teacher_a',ownerId:'school_a',status:'active'});});
 await test('Unregistered verified user denied raw workspace and admin access',async()=>{await assertFails(getDocs(collection(newcomer,'users','new_user','students')));await assertFails(getDocs(collection(newcomer,'schoolSummaries')));await assertFails(getDoc(bill(newcomer,'school_a')));});
 await test('Legacy school access preserved',()=>assertSucceeds(getDoc(doc(ctx('legacy'),'users','legacy','settings','school'))));
 await test('Super admin may issue one monthly invoice',()=>assertSucceeds(setDoc(bill(sa),invoice())));
 await test('School admin cannot create own or another invoice',async()=>{await assertFails(setDoc(bill(a,'school_a','2027-01'),invoice('school_a','2027-01')));await assertFails(setDoc(bill(b,'school_a','2027-01'),invoice('school_a','2027-01')));});
 await test('School reads own billing and cannot access other ledger',async()=>{await assertSucceeds(getDoc(bill(a)));await assertSucceeds(getDocs(collection(a,'platformBilling','school_a','months')));await assertFails(getDoc(bill(b)));await assertFails(getDocs(collection(b,'platformBilling','school_a','months')));});
 await test('No unverified custom-claim or ordinary user platform access',async()=>{await assertFails(getDoc(bill(unf)));await assertFails(getDoc(bill(teacher)));await assertFails(setDoc(bill(unf,'school_b'),invoice('school_b')));});
 await test('Tampered paid amount, invalid month, non-school invoice rejected',async()=>{await assertFails(setDoc(bill(sa,'school_b'),{...invoice('school_b'),paidPaise:1}));await assertFails(setDoc(bill(sa,'school_b','2026-99'),invoice('school_b','2026-99')));await assertFails(setDoc(bill(sa,'new_user'),invoice('new_user')));});
 await test('Payment requires atomic matching immutable receipt',async()=>{await assertFails(updateDoc(bill(sa),{paidPaise:10000,lastPaymentId:'payment_x',updatedAt:serverTimestamp()}));await assertFails(setDoc(pay(sa,'payment_x'),{id:'payment_x',amountPaise:10000,reference:'QA',note:'',actorUid:'platform_ops',createdAt:serverTimestamp()}));const batch=writeBatch(sa);batch.set(pay(sa,'payment_x'),{id:'payment_x',amountPaise:10000,reference:'QA',note:'',actorUid:'platform_ops',createdAt:serverTimestamp()});batch.update(bill(sa),{paidPaise:10000,lastPaymentId:'payment_x',updatedAt:serverTimestamp()});await assertSucceeds(batch.commit());assert.equal((await getDoc(bill(a))).data().paidPaise,10000);});
 await test('Overpay, amount edits, receipt changes and deletions rejected',async()=>{const batch=writeBatch(sa);batch.set(pay(sa,'payment_y'),{id:'payment_y',amountPaise:20000,reference:'QA2',note:'',actorUid:'platform_ops',createdAt:serverTimestamp()});batch.update(bill(sa),{paidPaise:30000,lastPaymentId:'payment_y',updatedAt:serverTimestamp()});await assertFails(batch.commit());await assertFails(updateDoc(bill(sa),{amountPaise:9999,updatedAt:serverTimestamp()}));await assertFails(updateDoc(pay(sa,'payment_x'),{reference:'altered'}));await assertFails(deleteDoc(bill(sa)));await assertFails(deleteDoc(pay(sa,'payment_x')));});
 await test('Own payment ledger visible; cross-school and teacher denied',async()=>{await assertSucceeds(getDoc(pay(a,'payment_x')));await assertFails(getDoc(pay(b,'payment_x')));await assertFails(getDoc(pay(teacher,'payment_x')));});
 await test('Platform publishes all-schools and targeted notices; school cannot publish',async()=>{await assertSucceeds(setDoc(notice(sa,'all','broadcast1'),message('all','broadcast1')));await assertSucceeds(setDoc(notice(sa,'school_a','notice1'),message('school_a','notice1')));await assertFails(setDoc(notice(a,'all','bad'),message('all','bad')));});
 await test('All-school notices visible only to school account; targeted isolated',async()=>{await assertSucceeds(getDoc(notice(a,'all','broadcast1')));await assertSucceeds(getDoc(notice(b,'all','broadcast1')));await assertSucceeds(getDocs(collection(a,'platformNotices','all','messages')));await assertSucceeds(getDoc(notice(a,'school_a','notice1')));await assertFails(getDoc(notice(b,'school_a','notice1')));await assertFails(getDocs(collection(b,'platformNotices','school_a','messages')));await assertFails(getDoc(notice(teacher,'all','broadcast1')));await assertFails(getDoc(notice(newcomer,'all','broadcast1')));});
 await test('Notices remain immutable & cannot spoof actor or target',async()=>{await assertFails(updateDoc(notice(sa,'all','broadcast1'),{body:'Different'}));await assertFails(deleteDoc(notice(sa,'all','broadcast1')));await assertFails(setDoc(notice(sa,'school_b','bad_actor'),{...message('school_b','bad_actor'),actorUid:'another'}));await assertFails(setDoc(notice(sa,'school_b','bad_target'),message('school_a','bad_target')));});
 await test('Teacher can read missing daily docs only for assigned class and roster student',async()=>{
  await env.withSecurityRulesDisabled(async c=>{const d=c.firestore();await setDoc(doc(d,'users','school_a','teacherMemberships','teacher_a'),{ownerId:'school_a',role:'teacher',status:'active',emailLower:'teacher_a@qa.example'});await setDoc(doc(d,'users','school_a','classAssignments','8_a'),{ownerId:'school_a',teacherUid:'teacher_a',teacherEmailLower:'teacher_a@qa.example',status:'active'});await setDoc(doc(d,'users','school_a','teacherRoster','qa_student'),{ownerId:'school_a',studentId:'qa_student',classSlug:'8_a'});await setDoc(doc(d,'users','school_a','teacherRoster','other_student'),{ownerId:'school_a',studentId:'other_student',classSlug:'8_b'});await setDoc(doc(d,'users','school_a','attendanceRecords','att_20261223_other_student'),{ownerId:'school_a',classSlug:'8_b'});});
  for(const [coll,id] of [['attendanceSessions','ses_20261223_8_a'],['attendanceRecords','att_20261223_qa_student']]){assert.equal((await assertSucceeds(getDoc(doc(teacher,'users','school_a',coll,id)))).exists(),false);await assertFails(getDoc(doc(teacher,'users','school_b',coll,id)));await assertFails(getDoc(doc(newcomer,'users','school_a',coll,id)));}
  for(const [coll,id] of [['attendanceSessions','ses_20261223_8_b'],['attendanceRecords','att_20261223_other_student'],['attendanceRecords','att_20261224_other_student'],['attendanceRecords','att_20261223_unknown']])await assertFails(getDoc(doc(teacher,'users','school_a',coll,id)));
 });
 await test('Teacher QR-only rules: valid atomic secret proof, direct manual/forged/duplicate/foreign writes denied',async()=>{
  const dateKey=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const compact=dateKey.replaceAll('-',''), token='A'.repeat(43), foreign='B'.repeat(43);
  const ref=(db,coll,id)=>doc(db,'users','school_a',coll,id);
  const student='qr_student', sid='ses_'+compact+'_8_a', rid='att_'+compact+'_'+student;
  await env.withSecurityRulesDisabled(async c=>{const d=c.firestore();await setDoc(doc(d,'users','school_a'),{uid:'school_a'});await setDoc(ref(d,'teacherRoster',student),{ownerId:'school_a',studentId:student,classSlug:'8_a',cardStatus:'active',tokenStatus:'active'});await setDoc(doc(d,'teacherQrTokens',token),{ownerId:'school_a',studentId:student,classSlug:'8_a',status:'active'});await setDoc(doc(d,'teacherQrTokens',foreign),{ownerId:'school_b',studentId:student,classSlug:'8_a',status:'active'});await setDoc(ref(d,'students',student),{ownerId:'school_a',id:student,attendanceToken:token,cardStatus:'active'});});
  const record={id:rid,ownerId:'school_a',studentId:student,sessionId:sid,dateKey,classSlug:'8_a',classKey:'8 - A',className:'8',section:'A',status:'present',source:'qr_camera',markedAtIso:new Date().toISOString(),markedTimeLocal:'08:00:00',markedByUid:'teacher_a',markedByEmail:'teacher_a@qa.example',note:'',isCorrected:false,correctionCount:0,createdAt:serverTimestamp(),updatedAt:serverTimestamp()};
  const attempt=(qr,changes={})=>{const batch=writeBatch(teacher);batch.set(ref(teacher,'attendanceRecords',rid),{...record,...changes});batch.set(ref(teacher,'teacherScanProofs',rid),{token:qr,createdAt:serverTimestamp()});batch.set(ref(teacher,'attendanceAuditLogs','aud_qr_'+compact+'_'+student),{id:'aud_qr_'+compact+'_'+student,ownerId:'school_a',dateKey,studentId:student,recordId:rid,sessionId:sid,action:'mark_qr',previousStatus:'not_marked',newStatus:'present',reason:'QR scan (qr_camera)',actorUid:'teacher_a',actorEmail:'teacher_a@qa.example',actorRole:'teacher',source:'qr_camera',occurredAtIso:new Date().toISOString(),createdAt:serverTimestamp(),updatedAt:serverTimestamp()});return batch.commit()};
  await assertFails(setDoc(ref(teacher,'attendanceRecords',rid),record));
  await assertFails(attempt(token,{source:'manual'}));
  await assertFails(attempt(token,{status:'absent'}));
  await assertFails(attempt(token,{dateKey:'2020-01-01'}));
  await assertFails(attempt(foreign));
  await assertFails(attempt('C'.repeat(43)));
  await assertFails(attempt(token,{studentId:'other_student'}));
  await assertSucceeds(attempt(token));
  await assertFails(attempt(token));
  await assertFails(getDoc(ref(teacher,'teacherScanProofs',rid)));
  await assertFails(updateDoc(ref(teacher,'attendanceRecords',rid),{status:'absent',source:'manual',updatedAt:serverTimestamp()}));
  await assertFails(setDoc(ref(teacher,'attendanceSessions',sid),{id:sid,status:'finalized'}));
  await assertSucceeds(updateDoc(ref(a,'attendanceRecords',rid),{status:'absent',source:'manual',markedByUid:'school_a',markedByEmail:'school_a@qa.example',updatedAt:serverTimestamp()}));
  assert.equal((await getDoc(ref(teacher,'attendanceRecords',rid))).data().status,'absent');
 });
 await test('Teacher Class I-A scan write succeeds, including legacy roster rows missing tokenStatus',async()=>{
  const dateKey=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const compact=dateKey.replaceAll('-',''), token='I'.repeat(43);
  const student='std_ia_8', classSlug='class_i_a', sid='ses_'+compact+'_'+classSlug, rid='att_'+compact+'_'+student;
  const teacherIa=ctx('teacher_ia');
  await env.withSecurityRulesDisabled(async c=>{
    const d=c.firestore();
    await setDoc(doc(d,'users','school_a'),{uid:'school_a'});
    await setDoc(doc(d,'users','school_a','teacherMemberships','teacher_ia'),{ownerId:'school_a',role:'teacher',status:'active',emailLower:'teacher_ia@qa.example'});
    await setDoc(doc(d,'users','school_a','classAssignments',classSlug),{ownerId:'school_a',classSlug,classKey:'Class I - A',teacherUid:'teacher_ia',teacherEmailLower:'teacher_ia@qa.example',status:'active'});
    await setDoc(doc(d,'users','school_a','teacherRoster',student),{ownerId:'school_a',studentId:student,classSlug,classKey:'Class I - A',className:'Class I',section:'A',name:'AYAJ NAWAZ',rollNo:'8',idCardNumber:'SCH-8',photoUrl:'',fatherName:'F',motherName:'M',contactNumber:'999'});
    await setDoc(doc(d,'teacherQrTokens',token),{ownerId:'school_a',studentId:student,classSlug,status:'active'});
    await setDoc(doc(d,'users','school_a','students',student),{ownerId:'school_a',id:student,attendanceToken:token,cardStatus:'active',classGrade:'Class I-A'});
  });
  const record={id:rid,ownerId:'school_a',studentId:student,sessionId:sid,dateKey,classSlug,classKey:'Class I - A',className:'Class I',section:'A',status:'late',source:'qr_camera',markedAtIso:new Date().toISOString(),markedTimeLocal:'11:39:00',markedByUid:'teacher_ia',markedByEmail:'Teacher_IA@qa.example',note:'',isCorrected:false,correctionCount:0,createdAt:serverTimestamp(),updatedAt:serverTimestamp()};
  const batch=writeBatch(teacherIa);
  batch.set(doc(teacherIa,'users','school_a','attendanceRecords',rid),record);
  batch.set(doc(teacherIa,'users','school_a','teacherScanProofs',rid),{token,createdAt:serverTimestamp()});
  batch.set(doc(teacherIa,'users','school_a','attendanceAuditLogs','aud_qr_'+compact+'_ia'),{id:'aud_qr_'+compact+'_ia',ownerId:'school_a',dateKey,studentId:student,recordId:rid,sessionId:sid,action:'mark_qr',previousStatus:'not_marked',newStatus:'late',reason:'QR scan (qr_camera)',actorUid:'teacher_ia',actorEmail:'teacher_ia@qa.example',actorRole:'teacher',source:'qr_camera',occurredAtIso:new Date().toISOString(),createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
  await assertSucceeds(batch.commit());
  assert.equal((await getDoc(doc(teacherIa,'users','school_a','attendanceRecords',rid))).data().markedTimeLocal,'11:39:00');
 });
 await test('Disabled module blocks direct Firestore reads',async()=>{await env.withSecurityRulesDisabled(async c=>{const d=c.firestore();await setDoc(doc(d,'users','school_a'),{uid:'school_a'});await setDoc(doc(d,'users','school_a','customTemplates','qa'),{ownerId:'school_a'});await setDoc(doc(d,'users','school_a','attendanceConfig','default'),{ownerId:'school_a'});await updateDoc(doc(d,'schoolSummaries','school_a'),{enabledModules:{idMaker:false,attendance:false}})});await assertFails(getDoc(doc(a,'users','school_a','customTemplates','qa')));await assertFails(getDoc(doc(a,'users','school_a','attendanceConfig','default')));});
 await test('Suspended school keeps own billing and notices, not workspace',async()=>{await env.withSecurityRulesDisabled(c=>updateDoc(doc(c.firestore(),'schoolSummaries','school_a'),{status:'suspended'}));await assertSucceeds(getDoc(bill(a)));await assertSucceeds(getDoc(notice(a,'school_a','notice1')));await assertFails(getDocs(collection(a,'users','school_a','students')));});
 console.log(`PASS ${count} platform Firestore emulator test groups.`);
}finally{await env.cleanup()}
