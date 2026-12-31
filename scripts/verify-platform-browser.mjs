/** Synthetic Chromium E2E. Refuse any non-loopback Firebase or application endpoint. */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import QRCode from 'qrcode';
import { join } from 'node:path';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
if(process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099'||process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080')throw Error('Local demo emulators required; refusing to run.');
const app=initializeApp({projectId:'demo-scholarcardpro'});const auth=getAuth(app);const db=getFirestore(app);
const base='http://127.0.0.1:4173';const androidMode=process.env.QA_TEACHER_ANDROID==='1';const teacherBase=androidMode?'http://127.0.0.1:4174':base;const reportNavLabel=androidMode?'Reports':'Reports & CSV';const password='Test-Only-Password-2026';
const vite=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4173','--strictPort'],{env:{...process.env,VITE_LOCAL_EMULATOR:'1',VITE_TEACHER_ANDROID:'0'},stdio:'inherit'});
const teacherVite=androidMode?spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4174','--strictPort','--force'],{env:{...process.env,VITE_LOCAL_EMULATOR:'1',VITE_TEACHER_ANDROID:'1'},stdio:'inherit'}):null;
let browser;let checks=0;
// Virtual camera fixture: a QR pattern rendered into a single looping YUV frame.
// No webcam, production student data, or external network is involved.
const fakeCamDir=mkdtempSync(join(tmpdir(),'scholarcard-qr-'));
const fakeCamFile=join(fakeCamDir,'valid-demo.y4m');
const testToken='Q'.repeat(43);const forgotToken='R'.repeat(43);const qr=QRCode.create('ANIVEX:ATTENDANCE:1:'+testToken);const width=640,height=480;
const luminance=Buffer.alloc(width*height,235);const chroma=Buffer.alloc(width*height/2,128);
const size=qr.modules.size, scale=10, left=Math.floor((width-size*scale)/2), top=Math.floor((height-size*scale)/2);
for(let row=0;row<size;row++)for(let col=0;col<size;col++)if(qr.modules.get(row,col))for(let y=0;y<scale;y++)luminance.fill(16,(top+row*scale+y)*width+left+col*scale,(top+row*scale+y)*width+left+(col+1)*scale);
writeFileSync(fakeCamFile,Buffer.concat([Buffer.from('YUV4MPEG2 W640 H480 F30:1 Ip A1:1 C420jpeg\nFRAME\n'),luminance,chroma]));

const check=(label)=>{checks++;console.log('E2E PASS',label)};
const seed=async(uid,verified=true,claim=false)=>{const email=`${uid}@qa.example`;await auth.createUser({uid,email,password,emailVerified:verified,displayName:uid});if(claim)await auth.setCustomUserClaims(uid,{superAdmin:true});return email;};
const wait=async(locator)=>locator.waitFor({state:'visible',timeout:20000});
const newPage=async(viewport={width:390,height:844})=>{const context=await browser.newContext({viewport});await context.route('**/*',route=>{const url=new URL(route.request().url());if(['127.0.0.1','localhost'].includes(url.hostname)||['data:','blob:'].includes(url.protocol))return route.continue();return route.abort()});const page=await context.newPage();page.setDefaultTimeout(12000);return page};
// Screen checks include hidden-overflow risk inside the scrollable workspace, not just the page.
const screenshotDir=process.env.QA_SCREENSHOT_DIR;
if(screenshotDir)mkdirSync(screenshotDir,{recursive:true});
const assertMobileWidth=async(page,label)=>{
  const sizes=await page.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth,main:[...document.querySelectorAll('.print-main')].map(n=>({scroll:n.scrollWidth,client:n.clientWidth}))}));
  assert.ok(sizes.document<=sizes.viewport+2, label+' document overflow '+JSON.stringify(sizes));
  for(const m of sizes.main)assert.ok(m.scroll<=m.client+2,label+' workspace overflow '+JSON.stringify(sizes));
};
const assertReportsStickyTable=async(page,label)=>{
  const info=await page.evaluate(()=>{
    const reports=document.querySelector('.teacher-reports');
    const scroller=document.querySelector('.teacher-report-scroll');
    const sticky=[...document.querySelectorAll('.teacher-sticky-col')];
    const headers=[...document.querySelectorAll('.teacher-sticky-table th')];
    const hint=[...document.querySelectorAll('.attendance-scroll-hint')].some(n=>getComputedStyle(n).display!=='none' && n.textContent.includes('Swipe horizontally'));
    const wrapped=headers.filter(h=>{
      const style=getComputedStyle(h);
      return style.whiteSpace!=='nowrap' || h.scrollHeight>h.clientHeight+2;
    }).map(h=>h.textContent);
    return {
      viewport:innerWidth,
      document:document.documentElement.scrollWidth,
      reports:reports?{scroll:reports.scrollWidth,client:reports.clientWidth}:null,
      scroller:scroller?{overflowX:getComputedStyle(scroller).overflowX,scroll:scroller.scrollWidth,client:scroller.clientWidth}:null,
      sticky:sticky.map(n=>({position:getComputedStyle(n).position,left:getComputedStyle(n).left,bg:getComputedStyle(n).backgroundColor,text:n.textContent})),
      headers:headers.map(h=>h.textContent),
      wrapped,
      hint,
      tableVisible:!!document.querySelector('.teacher-sticky-table, .teacher-report-empty')
    };
  });
  assert.equal(info.hint,false,label+' still shows horizontal swipe hint');
  assert.equal(info.tableVisible,true,label+' missing sticky reports table');
  assert.ok(info.document<=info.viewport+2,label+' document overflow '+JSON.stringify(info));
  if(info.reports)assert.ok(info.reports.scroll<=info.reports.client+2,label+' reports page overflow '+JSON.stringify(info));
  assert.ok(info.scroller,label+' missing horizontal scroll container');
  assert.equal(info.scroller.overflowX,'auto',label+' reports table is not horizontally scrollable');
  assert.ok(info.sticky.length>0,label+' missing sticky identifier columns');
  for(const col of info.sticky){
    assert.equal(col.position,'sticky',label+' frozen column is not sticky '+JSON.stringify(col));
    assert.ok(col.bg && col.bg!=='rgba(0, 0, 0, 0)' && col.bg!=='transparent',label+' sticky column background is not opaque '+JSON.stringify(col));
  }
  assert.equal(info.wrapped.length,0,label+' wrapped report headers '+JSON.stringify(info.wrapped));
};
const assertFixedTeacherNav=async(page,label)=>{
  const nav=page.getByRole('navigation',{name:'Attendance Module Tabs'});
  assert.equal(await nav.getByRole('button',{name:'Overview',exact:true}).count(),1);
  assert.equal(await nav.getByRole('button',{name:'Class Register',exact:true}).count(),1);
  assert.equal(await nav.getByRole('button',{name:reportNavLabel,exact:true}).count(),1);
  assert.equal(await nav.getByRole('button',{name:'Account',exact:true}).count(),1);
  assert.equal(await page.getByRole('button',{name:'User Profile Menu',exact:true}).count(),0);
  const before=await page.evaluate(()=>{
    const bar=document.querySelector('.teacher-flat-nav');
    const style=bar?getComputedStyle(bar):null;
    const rect=bar?bar.getBoundingClientRect():null;
    return {position:style?.position,bottom:rect?Math.round(rect.bottom):null,viewport:innerHeight};
  });
  assert.equal(before.position,'fixed',label+' bottom nav is not position fixed '+JSON.stringify(before));
  const main=page.locator('.print-main');
  await main.evaluate(el=>{el.scrollTop=el.scrollHeight;});
  const after=await page.evaluate(()=>{
    const bar=document.querySelector('.teacher-flat-nav');
    const rect=bar?bar.getBoundingClientRect():null;
    return {bottom:rect?Math.round(rect.bottom):null,top:rect?Math.round(rect.top):null,viewport:innerHeight,scroll:document.querySelector('.print-main')?.scrollTop||0};
  });
  assert.ok(after.bottom!=null && after.bottom<=after.viewport+2 && after.bottom>=after.viewport-28,label+' bottom nav left the viewport '+JSON.stringify(after));
};
const capture=async(page,name)=>{if(screenshotDir)await page.screenshot({path:join(screenshotDir,name+'.png'),fullPage:false});};
const signIn=async(p,email,teacher=false)=>{await p.goto(teacher?teacherBase:base);if(teacher&&androidMode){await wait(p.getByRole('heading',{name:'Teacher Sign In',exact:true}));assert.equal(await p.getByRole('radio',{name:'School Admin Login'}).count(),0);assert.equal(await p.getByRole('button',{name:'Google',exact:true}).count(),1);}else if(teacher)await p.getByRole('radio',{name:'Teacher Login',exact:true}).click();await p.locator('#auth-email').fill(email);await p.locator('#auth-password').fill(password);await p.getByRole('button',{name:teacher?'Sign In as Teacher':'Sign In as School Admin',exact:true}).click();};
const register=async(p,name,code)=>{await wait(p.getByRole('heading',{name:'Register Your School Workspace'}));await p.locator('#reg-school-name').fill(name);await p.locator('#reg-school-code').fill(code);await p.getByRole('button',{name:'Submit for Approval'}).click();await wait(p.getByRole('button',{name:'Refresh Approval Status'}));};
try {
 for(let i=0;i<60;i++){try{if((await fetch(base)).ok)break}catch{}if(i===59)throw Error('Local Vite did not start');await new Promise(r=>setTimeout(r,500));}
 if(androidMode){for(let i=0;i<40;i++){try{if((await fetch(teacherBase)).ok)break}catch{}if(i===39)throw Error('Android-mode Vite did not start');await new Promise(r=>setTimeout(r,500));}}
 browser=await chromium.launch({headless:true,...(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : {}),args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-video-capture='+fakeCamFile]});
 const schoolA=await seed('qa_school_a',false),schoolB=await seed('qa_school_b'),ops=await seed('qa_platform',true,true),teacher=await seed('qa_teacher');
 const a=await newPage(),b=await newPage(),p=await newPage({width:1280,height:850});
 await a.goto(base);await wait(a.getByRole('radio',{name:'School Admin Login',exact:true}));
 for(const width of [320,360,390,430,768]){await a.setViewportSize({width,height:844});await assertMobileWidth(a,'login '+width);await wait(a.getByRole('radio',{name:'Teacher Login',exact:true}));}
 await a.setViewportSize({width:390,height:844});await capture(a,'01-login-mobile');check('Login responsive at 320, 360, 390, 430 and 768px');
 await signIn(a,schoolA);await wait(a.getByRole('heading',{name:'Verify Your Email Address'}));assert.equal(await a.getByText('Register Your School Workspace').count(),0);check('Unverified school cannot enter or register');
 await auth.updateUser('qa_school_a',{emailVerified:true});await a.getByRole('button',{name:/I've Verified My Email/}).click();await register(a,'QA School Alpha','QA-101');await signIn(b,schoolB);await register(b,'QA School Beta','QA-102');check('Verified independent school registrations enter approval gate');
 await p.goto(`${base}/platform-admin`);await p.locator('#pa-email').fill(ops);await p.locator('#pa-password').fill(password);await p.getByRole('button',{name:'Sign In',exact:true}).click();await wait(p.getByText('School Directory & Status',{exact:true}));
 for(const name of ['QA School Alpha','QA School Beta']){const row=p.getByRole('row').filter({hasText:name});await row.getByRole('button',{name:'Approve',exact:true}).click();await p.getByRole('button',{name:'Confirm Update'}).click();await wait(row.getByRole('button',{name:'Suspend',exact:true}));}
 await wait(a.getByRole('heading',{name:'The ID Maker'}));await wait(b.getByRole('heading',{name:'The ID Maker'}));await a.setViewportSize({width:1280,height:900});await capture(a,'module-mockup-desktop-footer');await a.setViewportSize({width:390,height:844});await capture(a,'module-mockup-mobile');await assertMobileWidth(a,'module mockup 390');check('Platform admin approves and both school module choosers unlock');
 await p.locator('#billing-school').selectOption('qa_school_a');await p.locator('#bill-month').fill('2026-12');await p.locator('#bill-amount').fill('250');await p.locator('#bill-due').fill('2026-12-31');await p.getByRole('button',{name:'Issue monthly bill'}).click();await wait(p.getByText('Monthly bill issued.',{exact:true}));
 await p.getByRole('button',{name:'Record payment'}).click();await p.locator('#receipt-amount').fill('100');await p.locator('#receipt-ref').fill('QA-RECEIPT-1');await p.getByRole('button',{name:'Save receipt record'}).click();await wait(p.getByText('Offline payment recorded. No charge was made.',{exact:true}));
 let invoice=(await db.doc('platformBilling/qa_school_a/months/2026-12').get()).data();assert.equal(invoice.paidPaise,10000);assert.equal(invoice.amountPaise,25000);check('Monthly bill and offline partial receipt persist in emulator');
 await p.locator('#notice-target').selectOption('qa_school_a');await p.locator('#notice-title').fill('QA Alpha only');await p.locator('#notice-body').fill('Synthetic targeted notice');await p.getByRole('button',{name:'Preview announcement'}).click();await p.getByRole('button',{name:'Publish announcement'}).click();await wait(p.getByText('Announcement published in-app.',{exact:true}));
 await p.locator('#notice-target').selectOption('all');await p.locator('#notice-title').fill('QA All schools');await p.locator('#notice-body').fill('Synthetic platform notice');await p.getByRole('button',{name:'Preview announcement'}).click();await p.getByRole('button',{name:'Publish announcement'}).click();await wait(p.getByText('Announcement published in-app.',{exact:true}));
 for(const x of [a,b])await x.getByRole('button',{name:/Billing & platform announcements/}).click();await wait(a.getByRole('heading',{name:'QA Alpha only',exact:true}));await wait(a.getByRole('heading',{name:'QA All schools',exact:true}));await wait(b.getByRole('heading',{name:'QA All schools',exact:true}));assert.equal(await b.getByRole('heading',{name:'QA Alpha only',exact:true}).count(),0);await wait(a.getByRole('region',{name:'Billing status'}));assert.equal(await b.getByRole('region',{name:'Billing status'}).count(),0);check('Targeted notice and invoices isolated; broadcast visible to both');
 await wait(a.getByRole('region',{name:'Platform announcement'}));
 await a.setViewportSize({width:1280,height:850});await capture(a,'02-module-compact-banners');
 await p.locator('#platform-upi').fill('anivex@oksbi');await p.getByRole('button',{name:'Save UPI ID'}).click();await wait(p.getByText('UPI ID saved. School admins can now pay due bills from the top bar.',{exact:true}));
 await a.getByRole('button',{name:'Pay this bill'}).click();await wait(a.getByRole('heading',{name:'Pay school bill'}));await wait(a.getByText('UPI ID: anivex@oksbi',{exact:true}));await capture(a,'03-pay-bill-page');await a.locator('#bill-utr').fill('123456789012');await a.getByRole('button',{name:'Submit UTR'}).click();await wait(a.getByText('Submitted – awaiting verification. Super Admin will confirm the payment.',{exact:true}));
 invoice=(await db.doc('platformBilling/qa_school_a/months/2026-12').get()).data();assert.equal(invoice.paidPaise,10000);check('School admin sees announcement and due-bill banners with Super Admin UPI payment details');
 await wait(p.getByText('Pending verification',{exact:true}));await p.getByRole('heading',{name:'Pending payment verification'}).scrollIntoViewIfNeeded();await capture(p,'04-superadmin-verification');await p.getByRole('button',{name:'Verify payment'}).click();await wait(p.getByText('Payment verified. Bill marked paid.',{exact:true}));
 invoice=(await db.doc('platformBilling/qa_school_a/months/2026-12').get()).data();assert.equal(invoice.paidPaise,25000);check('Super Admin verifies school UTR and the bill is marked paid');
 await a.getByRole('button',{name:'Back'}).click();await wait(a.getByRole('heading',{name:'The ID Maker'}));assert.equal(await a.getByRole('region',{name:'Billing status'}).count(),0);
 for(const width of [320,360,390,430,768]){for(const x of [a,b]){await x.setViewportSize({width,height:844});await assertMobileWidth(x,'module chooser and billing '+width);}}
 await a.setViewportSize({width:390,height:844});await a.getByRole('button',{name:/Billing & platform announcements/}).click();await capture(a,'02-school-module-mobile');
 check('Module chooser and billing responsive at five screen widths');
 await a.setViewportSize({width:1280,height:850});await a.getByRole('button',{name:/The ID Maker/}).click();await wait(a.getByText('Dashboard',{exact:true}).first());
 for(let n=0;n<30;n++){if((await db.doc('users/qa_school_a/settings/school').get()).exists)break;await new Promise(r=>setTimeout(r,300));}const settings=(await db.doc('users/qa_school_a/settings/school').get()).data();assert.equal(settings.schoolName,'QA School Alpha');assert.equal((await db.collection('users/qa_school_a/students').get()).size,0);check('New school initializes its own branding and empty student roster');
 await b.goto(`${base}/platform-admin`);await wait(b.getByRole('heading',{name:'Access Denied'}));check('Ordinary school admin denied direct platform route');
 if(androidMode){
   const unverified=await seed('qa_android_unverified',false);const u=await newPage();
   await signIn(u,unverified,true);await wait(u.getByRole('heading',{name:'Verify Your Email Address'}));assert.equal(await u.getByRole('navigation',{name:'Attendance Module Tabs'}).count(),0);
   check('Android teacher login blocks unverified account');
   const adminOnTeacher=await newPage();await signIn(adminOnTeacher,schoolA,true);
   await wait(adminOnTeacher.getByText('Request Teacher Access',{exact:true}));assert.equal(await adminOnTeacher.getByRole('heading',{name:'The ID Maker'}).count(),0);
   await adminOnTeacher.goto(teacherBase+'/platform-admin');await wait(adminOnTeacher.getByText('Request Teacher Access',{exact:true}));assert.equal(await adminOnTeacher.locator('#pa-email').count(),0);
   check('Android teacher app blocks school-admin workspace and platform-admin deep link');
 }
 const t=await newPage({width:1280,height:850});await signIn(t,teacher,true);await t.locator('#teacher-join-school-code').fill('QA-101');await t.locator('#teacher-join-fullname').fill('Synthetic Teacher');await t.locator('#teacher-join-subject').fill('Math');await t.getByRole('button',{name:'Request to Join School'}).click();await wait(t.getByRole('button',{name:'Refresh Status'}));let member=(await db.doc('users/qa_school_a/teacherMemberships/qa_teacher').get()).data();assert.equal(member.status,'pending');assert.equal((await db.doc('users/qa_school_b/teacherMemberships/qa_teacher').get()).exists,false);check('Teacher joins correct school and remains pending');
 // Synthetic class fixture, not sourced from any actual student record.
 const now=new Date();await db.doc('users/qa_school_a/students/qa_student').set({id:'qa_student',ownerId:'qa_school_a',name:'Synthetic Student',classGrade:'8-A',rollNo:'01',cardStatus:'active',contactNumber:'9876543210',attendanceToken:testToken,attendanceTokenVersion:1,attendanceTokenAssignedAt:now.toISOString(),createdAt:now,updatedAt:now});
 await db.doc('users/qa_school_a/students/qa_student_2').set({id:'qa_student_2',ownerId:'qa_school_a',name:'Forgot Card Student',classGrade:'8-A',rollNo:'02',cardStatus:'active',contactNumber:'9123456780',attendanceToken:forgotToken,attendanceTokenVersion:1,attendanceTokenAssignedAt:now.toISOString(),createdAt:now,updatedAt:now});
 await db.doc('users/qa_school_a/students/qa_legacy_incomplete').set({id:'qa_legacy_incomplete',ownerId:'qa_school_a',name:'Legacy Incomplete',classGrade:'8-A',rollNo:'03',createdAt:now,updatedAt:now});
 await a.reload();await a.getByRole('button',{name:/The ID Maker/}).click();await wait(a.getByText('Dashboard',{exact:true}).first());
 let legacyToken='';
 for(let n=0;n<40;n++){legacyToken=String((await db.doc('users/qa_school_a/students/qa_legacy_incomplete').get()).data()?.attendanceToken||'');if(legacyToken.length>=32)break;await new Promise(r=>setTimeout(r,300));}
 assert.ok(legacyToken.length>=32,'legacy student without a token was not backfilled');
 assert.equal((await db.doc('attendanceTokens/'+legacyToken).get()).exists,true);
 check('School admin backfills a QR token for a legacy student missing newer profile fields');
 await a.getByRole('button',{name:/Switch Module/i}).first().click();await a.getByRole('button',{name:/Student Attendance/}).click();await a.getByText('Teachers & Classes',{exact:true}).first().click();await wait(a.getByText('Synthetic Teacher',{exact:true}).first());await a.getByRole('button',{name:'8 - A',exact:true}).first().click();await a.getByRole('button',{name:'Approve & Assign',exact:true}).click();for(let n=0;n<30;n++){member=(await db.doc('users/qa_school_a/teacherMemberships/qa_teacher').get()).data();if(member.status==='active')break;await new Promise(r=>setTimeout(r,300));}assert.equal(member.status,'active');await t.getByRole('button',{name:'Refresh Status'}).click();await wait(t.getByRole('heading',{name:'Attendance Overview',exact:true}));assert.equal(await t.getByRole('button',{name:/The ID Maker/}).count(),0);check('School admin approves teacher and assigns class; teacher portal unlocks only attendance');
 // Roster must already exist without requiring the administrator to click Sync Teacher Roster.
 const projection=(await db.doc('users/qa_school_a/teacherRoster/qa_student').get()).data();
 assert.equal(projection.name,'Synthetic Student');assert.equal(projection.ownerId,'qa_school_a');assert.equal(projection.guardianPhone,undefined);
 for(let n=0;n<30;n++){if((await db.doc('users/qa_school_a/teacherRoster/qa_student_2').get()).exists)break;await new Promise(r=>setTimeout(r,300));}
 assert.equal((await db.doc('users/qa_school_a/teacherRoster/qa_student_2').get()).data().name,'Forgot Card Student');
 check('Teacher assignment automatically projects the minimal student roster without a manual sync click');
 await a.setViewportSize({width:390,height:844});await assertMobileWidth(a,'school teacher assignment 390');await capture(a,'06-school-teacher-admin-mobile');
 // Check all teacher screens on a narrow portrait viewport as well as tablet.
 const teacherNav=t.getByRole('navigation',{name:'Attendance Module Tabs'});
 const teacherSections=[['Overview','Attendance Overview'],['QR Scanner','QR Gate Scanner'],['Class Register','Class / Section Register'],[reportNavLabel,'Attendance Reports']];
 for(const width of [320,360,390,430,768]){
  await t.setViewportSize({width,height:844});
  for(const [label,heading] of teacherSections){
   if(label==='QR Scanner'){await teacherNav.getByRole('button',{name:'Overview',exact:true}).click();await t.getByRole('button',{name:'QR Scanner',exact:true}).first().click();}
   else await teacherNav.getByRole('button',{name:label,exact:true}).click();
   await wait(t.getByRole('heading',{name:heading,exact:true}));
   await assertMobileWidth(t,'teacher '+label+' '+width);
  }
  assert.equal(await teacherNav.getByRole('button',{name:'Teachers & Classes'}).count(),0);
  assert.equal(await teacherNav.getByRole('button',{name:'Settings',exact:true}).count(),0);
  assert.equal(await teacherNav.getByRole('button',{name:'Account',exact:true}).count(),1);
  assert.equal(await t.getByRole('button',{name:'User Profile Menu',exact:true}).count(),0);
 }
 check('Teacher overview, scanner, register and reports responsive at five widths; admin tools remain hidden');
 await t.setViewportSize({width:390,height:844});
 await teacherNav.getByRole('button',{name:'Overview',exact:true}).click();await capture(t,'03-teacher-overview-flat');await t.getByRole('button',{name:'QR Scanner',exact:true}).first().click();
 assert.equal(await t.getByRole('textbox',{name:'Manual QR payload'}).count(),0);
 assert.equal(await t.getByRole('textbox',{name:'USB keyboard-wedge QR input'}).count(),0);
 assert.equal(await t.locator('input[type=file]').count(),0);
 assert.equal(await t.getByText(/Allow scan on holiday/).count(),0);
 assert.equal(await t.locator('input[type=date]').first().getAttribute('readonly'),'');
 await capture(t,'03-teacher-scanner-mobile');
 {const stopCam=t.getByRole('button',{name:'Stop Camera',exact:true}); try{await stopCam.waitFor({timeout:4000});}catch{await t.getByRole('button',{name:'Start Camera',exact:true}).click(); await stopCam.waitFor();}}
 let cameraRecord;
 for(let n=0;n<60;n++){const records=await db.collection('users/qa_school_a/attendanceRecords').get();cameraRecord=records.docs.find(x=>x.data().studentId==='qa_student'&&x.data().source==='qr_camera');if(cameraRecord)break;await new Promise(r=>setTimeout(r,300));}
 assert.ok(cameraRecord,'valid virtual-camera QR did not persist in Firestore');
 assert.ok(['present','late'].includes(cameraRecord.data().status));
 assert.equal((await db.doc('users/qa_school_a/teacherScanProofs/'+cameraRecord.id).get()).data().token,testToken);
 await t.getByRole('button',{name:'Stop Camera',exact:true}).click();
 check('Teacher camera-only virtual QR persists one verified attendance record and secret proof');
 await teacherNav.getByRole('button',{name:'Overview',exact:true}).click();
 await wait(t.getByRole('button',{name:'Submit / Finalize',exact:true}));
 await t.getByRole('button',{name:'Submit / Finalize',exact:true}).click();
 await wait(t.getByRole('heading',{name:'Review attendance',exact:true}));
 await wait(t.getByRole('button',{name:'Finalize & Mark Remaining Absent',exact:true}));
 await t.getByRole('button',{name:'Close',exact:true}).click();
 check('Teacher overview offers Submit / Finalize review for the assigned class');
 await wait(t.getByRole('button',{name:'Forgot ID Card',exact:true}));
 await t.getByRole('button',{name:'Forgot ID Card',exact:true}).click();
 await wait(t.getByRole('heading',{name:'Forgot ID Card',exact:true}));
 await t.getByLabel('Search unmarked students').fill('Forgot');
 await t.locator('.teacher-flat-forgot-pick').filter({hasText:'Forgot Card Student'}).click();
 await t.getByRole('button',{name:'Mark Present (Forgot ID Card)',exact:true}).click();
 let forgotRecord;
 for(let n=0;n<40;n++){const records=await db.collection('users/qa_school_a/attendanceRecords').get();forgotRecord=records.docs.find(x=>x.data().studentId==='qa_student_2'&&x.data().source==='forgot_id');if(forgotRecord)break;await new Promise(r=>setTimeout(r,300));}
 assert.ok(forgotRecord,'Forgot ID Card mark did not persist');
 assert.equal(forgotRecord.data().note,'Forgot ID Card');
 assert.ok(['present','late'].includes(forgotRecord.data().status));
 check('Teacher Forgot ID Card marks an unmarked assigned student without overwriting QR attendance');
 await teacherNav.getByRole('button',{name:'Overview',exact:true}).click();
 await t.getByRole('button',{name:'Submit / Finalize',exact:true}).click();
 await wait(t.getByRole('button',{name:'Finalize & Mark Remaining Absent',exact:true}));
 await t.getByRole('button',{name:'Finalize & Mark Remaining Absent',exact:true}).click();
 let finalized=false;
 for(let n=0;n<40;n++){const sessions=await db.collection('users/qa_school_a/attendanceSessions').get();finalized=sessions.docs.some(x=>x.data().status==='finalized');if(finalized)break;await new Promise(r=>setTimeout(r,300));}
 assert.ok(finalized,'Teacher finalize did not persist a finalized session');
 const todayRecords=await db.collection('users/qa_school_a/attendanceRecords').get();
 assert.ok(todayRecords.docs.some(x=>x.data().source==='qr_camera'||x.data().source==='forgot_id'),'QR or Forgot ID marks should remain after finalize');
 await wait(t.getByText('Finalized',{exact:true}));
 check('Teacher Finalize persists after QR scan even when no open session existed');
 await teacherNav.getByRole('button',{name:'Class Register',exact:true}).click();
 await wait(t.getByText('Synthetic Student',{exact:true}).first());
 await t.getByText('Synthetic Student',{exact:true}).first().click();
 await wait(t.getByRole('heading',{name:'Synthetic Student',exact:true}));
 const wa=t.getByRole('link',{name:'WhatsApp Chat Mobile number'});
 await wait(wa);
 assert.equal(await wa.getAttribute('href'),'https://wa.me/919876543210');
 await t.getByRole('button',{name:'Close',exact:true}).click();
 check('Teacher student detail shows a WhatsApp Chat link for a valid parent mobile number');
 await teacherNav.getByRole('button',{name:'Class Register',exact:true}).click();
 await wait(t.getByText('Synthetic Student',{exact:true}).first());
 // A record in another same-school class must remain invisible to this teacher.
 await db.doc('users/qa_school_a/teacherRoster/qa_other_class').set({...projection,id:'qa_other_class',studentId:'qa_other_class',name:'Other Class Student',classKey:'9 - B',classSlug:'9_b',className:'9',section:'B'});
 await t.getByRole('button',{name:'Attendance filters',exact:true}).click();await t.getByLabel('Attendance date').fill('2026-12-23');await t.getByRole('button',{name:'Attendance filters',exact:true}).click();
 for(const status of ['Present','Late','Absent','Leave'])assert.equal(await t.getByRole('button',{name:'Mark '+status,exact:true}).count(),0);
 assert.equal(await t.getByRole('button',{name:'Finalize Class',exact:true}).count(),0);
 assert.equal(await t.getByRole('button',{name:'Audited Edit',exact:true}).count(),0);
 assert.equal(await t.getByText('Other Class Student',{exact:true}).count(),0);
 assert.equal(await t.getByRole('option',{name:'9 - B',exact:true}).count(),0);
 await t.getByRole('button',{name:'Attendance filters',exact:true}).click();
 const todayKey=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 await t.getByLabel('Attendance date').fill(todayKey);await t.getByRole('button',{name:'Attendance filters',exact:true}).click();
 await wait(t.getByText(cameraRecord.data().status==='late'?'Late':'Present',{exact:true}).last());
 await capture(t,'04-teacher-roster-mobile');check('Teacher roster shows only assigned students and has no manual, finalization or edit controls');
 // School admin retains manual attendance and finalization controls.
 await a.setViewportSize({width:390,height:844});
 await a.getByRole('button',{name:'Open navigation menu'}).click();
 await a.getByRole('navigation',{name:'Primary Sidebar Navigation'}).getByRole('button',{name:'Class Register',exact:true}).click();
 await wait(a.getByText('Synthetic Student',{exact:true}).first());
 await a.getByLabel('Attendance date').fill('2026-12-23');
 await wait(a.getByRole('button',{name:'Mark Present',exact:true}).first());
 await a.getByRole('button',{name:'Mark Present',exact:true}).first().click();
 let marked=false;
 for(let n=0;n<40;n++){const records=await db.collection('users/qa_school_a/attendanceRecords').get();marked=records.docs.some(x=>x.data().studentId==='qa_student'&&x.data().status==='present'&&x.data().dateKey==='2026-12-23');if(marked)break;await new Promise(r=>setTimeout(r,300));}
 assert.ok(marked,'admin manual attendance did not persist in emulator');
 check('School admin still has manual attendance controls');
 await a.getByRole('button',{name:'Open navigation menu'}).click();
 await a.getByRole('navigation',{name:'Primary Sidebar Navigation'}).getByRole('button',{name:'Settings',exact:true}).click();
 await wait(a.getByRole('heading',{name:'Parent WhatsApp Notifications'}));
 await wait(a.getByText('Auto-Absent Backup',{exact:true}));
 await wait(a.getByText('Holiday & Exam Calendar',{exact:false}));
 assert.equal(await a.getByLabel('Auto-absent backup master switch').isChecked(),false);
 assert.equal(await a.locator('#auto-absent-cutoff').inputValue(),'11:00');
 assert.equal(await a.getByLabel('Parent WhatsApp notifications master switch').isChecked(),false);
 await a.getByLabel('Parent WhatsApp notifications master switch').check();
 await a.locator('#whatsapp-mode').selectOption('present_only');
 await a.getByRole('button',{name:'Save Settings',exact:true}).click();
 await wait(a.getByText('Attendance settings saved to cloud.'));
 const waSettings=await db.doc('whatsappSchoolSettings/qa_school_a').get();
 assert.equal(waSettings.exists,true);
 assert.equal(waSettings.data().enabled,true);
 assert.equal(waSettings.data().mode,'present_only');
 check('School admin can save Parent WhatsApp ON/OFF and present-only mode');
 await p.getByRole('heading',{name:'WhatsApp Notifications',exact:true}).waitFor({state:'visible',timeout:20000});
 check('Super Admin dashboard shows WhatsApp Notifications overview');
 await a.setViewportSize({width:1280,height:850});
 await a.getByRole('navigation',{name:'Primary Sidebar Navigation'}).getByRole('button',{name:'Reports & CSV',exact:true}).click();
 await wait(a.getByRole('heading',{name:'Attendance Reports',exact:true}));
 await a.getByRole('button',{name:'Monthly Student',exact:true}).click();
 await a.getByLabel('Report month').fill(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()).slice(0,7));
 await a.evaluate(()=>{window.print=()=>{};});
 await a.getByRole('button',{name:'Download Attendance Matrix',exact:true}).click();
 await wait(a.getByRole('dialog',{name:'Attendance Matrix preview'}));
 const adminMatrixHtml=await a.locator('iframe[title="Attendance Matrix preview"]').getAttribute('srcdoc');
 assert.match(adminMatrixHtml||'',/@page \{ size: A4 landscape; margin: 8mm; \}/);
 assert.match(adminMatrixHtml||'',/MONTHLY ATTENDANCE MATRIX/);
 assert.match(adminMatrixHtml||'',/Daily Present Count/);
 assert.match(adminMatrixHtml||'',/P = Present · L = Late · A = Absent · Lv = Leave · S = Sunday\/Off · H = Holiday/);
 assert.match(adminMatrixHtml||'',/Principal Signature/);
 if(screenshotDir){
   const preview=await a.context().newPage();
   await preview.setViewportSize({width:1123,height:794});
   await preview.setContent(adminMatrixHtml||'',{waitUntil:'load'});
   await preview.screenshot({path:join(screenshotDir,'attendance_matrix_preview.png'),fullPage:true});
   await preview.close();
 }
 await a.getByRole('button',{name:'Close',exact:true}).click();
 check('School admin Attendance Matrix button generates a Landscape A4 monthly register');
 await teacherNav.getByRole('button',{name:reportNavLabel,exact:true}).click();
 await t.getByRole('button',{name:'Daily Student',exact:true}).click();
 if(androidMode){
   assert.equal(await t.getByRole('button',{name:'Export CSV',exact:true}).count(),0);
   assert.equal(await t.getByRole('button',{name:'Print Report',exact:true}).count(),0);
   check('Android teacher reports are visible but CSV and print PII exports are absent');
 }else{
   const [csv]=await Promise.all([t.waitForEvent('download'),t.getByRole('button',{name:'Export CSV',exact:true}).click()]);
   assert.match(csv.suggestedFilename(),/attendance_daily_students/);
 }
 await t.evaluate(()=>{window.print=()=>{};});
 await t.getByRole('button',{name:'Download Attendance Matrix',exact:true}).click();
 const teacherMatrix=t.frameLocator('iframe[title="Attendance Matrix preview"]');
 await wait(t.getByRole('dialog',{name:'Attendance Matrix preview'}));
 await wait(teacherMatrix.getByText('MONTHLY ATTENDANCE MATRIX',{exact:false}));
 const teacherMatrixHtml=await t.locator('iframe[title="Attendance Matrix preview"]').getAttribute('srcdoc');
 assert.match(teacherMatrixHtml||'',/@page \{ size: A4 landscape; margin: 8mm; \}/);
 assert.match(teacherMatrixHtml||'',/Daily Present Count/);
 assert.match(teacherMatrixHtml||'',/Class Teacher Signature/);
 assert.match(teacherMatrixHtml||'',/ScholarCard Pro · Official Attendance Register/);
 await t.getByRole('button',{name:'Close',exact:true}).click();
 check(androidMode?'Android teacher Attendance Matrix print sheet is generated':'Teacher Attendance Matrix print sheet is generated');
 for(const width of [360,390,430]){
   await t.setViewportSize({width,height:844});
   await t.getByRole('button',{name:'Daily',exact:true}).click();
   await t.getByRole('group',{name:'Report grouping'}).getByRole('button',{name:'By Class',exact:true}).click();
   await wait(t.getByRole('heading',{name:'Attendance Reports',exact:true}));
   await assertReportsStickyTable(t,'daily class '+width);
   await t.getByRole('button',{name:'Daily Student',exact:true}).click();
   await assertReportsStickyTable(t,'daily student '+width);
   await t.getByRole('button',{name:'Monthly',exact:true}).click();
   await t.getByRole('button',{name:'Daily Student',exact:true}).click();
   await assertReportsStickyTable(t,'monthly student '+width);
   await t.getByRole('group',{name:'Report grouping'}).getByRole('button',{name:'By Class',exact:true}).click();
   await assertReportsStickyTable(t,'monthly class '+width);
 }
 await t.setViewportSize({width:390,height:844});
 await t.getByRole('button',{name:'Daily Student',exact:true}).click();
 await wait(t.getByText('Synthetic Student',{exact:true}).first());
 await t.getByText('Synthetic Student',{exact:true}).first().click();
 await wait(t.getByRole('heading',{name:'Synthetic Student',exact:true}));
 await t.getByRole('button',{name:'Close',exact:true}).click();
 check('Teacher sticky reports tables keep frozen identifiers, nowrap headers, and open student detail');
 await teacherNav.getByRole('button',{name:'Class Register',exact:true}).click();
 await wait(t.getByRole('heading',{name:'Class / Section Register',exact:true}));
 await assertFixedTeacherNav(t,'students list');
 await teacherNav.getByRole('button',{name:'Account',exact:true}).click();
 await wait(t.getByRole('heading',{name:'Teacher Account',exact:true}));
 await wait(t.getByRole('button',{name:'Sign Out',exact:true}));
 check('Teacher bottom nav has four fixed tabs and Account replaces the header avatar');
 await teacherNav.getByRole('button',{name:reportNavLabel,exact:true}).click();
 await t.getByRole('button',{name:'Daily Student',exact:true}).click();
 await capture(t,'05-teacher-reports-mobile');
 await t.getByRole('button',{name:'Switch to dark mode',exact:true}).click();
 assert.equal(await t.evaluate(()=>document.documentElement.classList.contains('teacher-theme-dark')),true);
 assert.equal(await t.evaluate(()=>localStorage.getItem('scholarcard-teacher-theme')),'dark');
 await capture(t,'05-teacher-reports-dark');
 await t.reload();
 await wait(t.getByRole('heading',{name:'Attendance Overview',exact:true}));
 assert.equal(await t.evaluate(()=>document.documentElement.classList.contains('teacher-theme-dark')),true);
 assert.equal(await t.evaluate(()=>localStorage.getItem('scholarcard-teacher-theme')),'dark');
 await t.getByRole('button',{name:'Switch to light mode',exact:true}).click();
 assert.equal(await t.evaluate(()=>localStorage.getItem('scholarcard-teacher-theme')),'light');
 check('Teacher dark mode toggle persists across reload and can return to light');
 await teacherNav.getByRole('button',{name:reportNavLabel,exact:true}).click();
 await t.getByRole('button',{name:'Daily Student',exact:true}).click();
 await capture(t,'05-teacher-reports-mobile');check(androidMode?'Teacher report read-only Android view rendered':'Teacher report exports downloadable CSV');

 const row=p.getByRole('row').filter({hasText:'QA School Alpha'});await row.getByRole('button',{name:'Suspend',exact:true}).click();await p.getByRole('button',{name:'Confirm Update'}).click();await wait(a.getByRole('heading',{name:'QA School Alpha Access Disabled'}));check('School suspension updates active session without another login');
 console.log(`${checks} Chromium end-to-end scenario groups passed.`);
}finally{if(browser)await browser.close();vite.kill();if(teacherVite)teacherVite.kill();await deleteApp(app);unlinkSync(fakeCamFile);rmdirSync(fakeCamDir)}
