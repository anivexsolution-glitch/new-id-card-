import assert from 'node:assert/strict';
import {applyPayment,billStatus,isDate,isMonth,istDate,remainingPaise,toPaise,type MonthlyBill} from '../src/utils/platformBillingCore';
import {buildUpiPayUri,isValidUpiId} from '../src/utils/platformUpi';
import {isValidUtr,normalizeUtr,resolveBannerEnabled} from '../src/utils/platformPaymentCore';
let passed=0;function test(name:string,run:()=>void){run();console.log('PASS',name);passed++;}
const bill:MonthlyBill={schoolId:'school_1',month:'2026-12',amountPaise:25000,paidPaise:0,dueDate:'2026-12-31',note:'',lastPaymentId:'',createdBy:'ops'};
test('Money parses decimals exactly',()=>{assert.equal(toPaise('169.05'),16905);assert.equal(toPaise('0.01'),1);});
test('Reject negative, zero, scientific, too many decimals, extreme values',()=>{for(const val of ['-1','0','1e3','1.111','1000000.01','abc','Infinity']) assert.throws(()=>toPaise(val));});
test('Valid billing month and real calendar date',()=>{assert.equal(isMonth('2026-12'),true);assert.equal(isMonth('2026-13'),false);assert.equal(isDate('2027-02-29'),false);assert.equal(isDate('2028-02-29'),true);});
test('Paid, partial, unpaid and overdue states',()=>{assert.equal(billStatus(bill,'2026-12-31'),'Unpaid');assert.equal(billStatus(bill,'2027-01-01'),'Overdue');assert.equal(billStatus({...bill,paidPaise:10000},'2026-12-30'),'Partial');assert.equal(billStatus({...bill,paidPaise:25000},'2027-01-01'),'Paid');});
test('Partial payment and exact balance',()=>{assert.equal(applyPayment(bill,10000),10000);assert.equal(remainingPaise({...bill,paidPaise:10000}),15000);assert.equal(applyPayment({...bill,paidPaise:10000},15000),25000);});
test('Reject overpayments and invalid amounts',()=>{for(const val of [0,-1,25001,1.5,Infinity]) assert.throws(()=>applyPayment(bill,val));});
test('IST calendar rollover',()=>{assert.equal(istDate(new Date('2026-12-31T19:00:00Z')),'2027-01-01');});
test('UPI ID validation and pay URI',()=>{assert.equal(isValidUpiId('Anivex@oksbi'),true);assert.equal(isValidUpiId('bad'),false);assert.equal(buildUpiPayUri({upiId:'anivex@oksbi',amountPaise:25000}),'upi://pay?pa=anivex%40oksbi&pn=Anivex+Solution&am=250.00&cu=INR');});
test('UTR accepts 12-digit UPI refs and bank references',()=>{assert.equal(isValidUtr('123456789012'),true);assert.equal(isValidUtr('  hdfc-998877  '),true);assert.equal(normalizeUtr(' ab-12 '),'AB-12');assert.equal(isValidUtr('123'),false);assert.equal(isValidUtr('bad utr!'),false);});
test('Banner visibility prefers school override over global',()=>{assert.equal(resolveBannerEnabled(true,null),true);assert.equal(resolveBannerEnabled(false,null),false);assert.equal(resolveBannerEnabled(true,false),false);assert.equal(resolveBannerEnabled(false,true),true);});
console.log(`${passed} platform billing tests passed.`);
