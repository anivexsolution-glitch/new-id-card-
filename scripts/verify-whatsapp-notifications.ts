/**
 * Offline Parent WhatsApp notification checks.
 * ZERO real Meta API calls and ZERO production phone numbers.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildWhatsAppMessagePreview,
  makeWhatsAppLogId,
  normalizeIndianWhatsAppPhone,
  shouldSendWhatsAppForMode,
  whatsappChatHref,
} from '../src/utils/whatsappCore';
import { createDefaultAttendanceConfig } from '../src/utils/attendanceCore';

let passed = 0;
function check(cond: unknown, label: string) {
  assert.ok(cond, label);
  passed += 1;
  console.log('PASS', label);
}

const cfg = createDefaultAttendanceConfig('school_a');
check(cfg.whatsappEnabled === false, 'WhatsApp master switch defaults to OFF');
check(cfg.autoAbsentEnabled === false, 'Auto-absent backup defaults to OFF');
check(cfg.autoAbsentCutoffTime === '11:00', 'Auto-absent cutoff defaults to 11:00');
check(cfg.whatsappMode === 'both', 'WhatsApp mode defaults to both');

check(shouldSendWhatsAppForMode(false, 'both', 'present') === false, 'OFF switch blocks present alerts');
check(shouldSendWhatsAppForMode(true, 'present_only', 'present') === true, 'present_only sends Present');
check(shouldSendWhatsAppForMode(true, 'present_only', 'late') === true, 'present_only sends Late');
check(shouldSendWhatsAppForMode(true, 'present_only', 'absent') === false, 'present_only skips Absent');
check(shouldSendWhatsAppForMode(true, 'absent_only', 'absent') === true, 'absent_only sends Absent');
check(shouldSendWhatsAppForMode(true, 'absent_only', 'present') === false, 'absent_only skips Present');
check(shouldSendWhatsAppForMode(true, 'both', 'late') === true, 'both sends Late');
check(shouldSendWhatsAppForMode(true, 'both', 'absent') === true, 'both sends Absent');

check(normalizeIndianWhatsAppPhone('98765 43210') === '919876543210', '10-digit Indian numbers gain 91 prefix');
check(normalizeIndianWhatsAppPhone('09876543210') === '919876543210', 'leading-zero Indian numbers normalize');
check(normalizeIndianWhatsAppPhone('+91-98765-43210') === '919876543210', 'E.164 Indian numbers stay 91XXXXXXXXXX');
check(normalizeIndianWhatsAppPhone('12345') === null, 'short invalid numbers are rejected');
check(normalizeIndianWhatsAppPhone('') === null, 'empty numbers are rejected');
check(whatsappChatHref('98765 43210') === 'https://wa.me/919876543210', 'WhatsApp chat links prefix 10-digit Indian numbers with 91');
check(whatsappChatHref('+91-98765-43210') === 'https://wa.me/919876543210', 'WhatsApp chat links strip plus, spaces, and dashes');
check(whatsappChatHref('123') === null, 'WhatsApp chat links hide invalid short numbers');

const logId = makeWhatsAppLogId('school_a', '2026-12-29', 'std_001', 'present');
check(logId === makeWhatsAppLogId('school_a', '2026-12-29', 'std_001', 'present'), 'dedup log id is deterministic');
check(logId !== makeWhatsAppLogId('school_a', '2026-12-29', 'std_001', 'absent'), 'present and absent logs use distinct ids');
check(/^[a-zA-Z0-9_-]+$/.test(logId) && logId.length <= 128, 'dedup log id is a valid Firestore document id');

const preview = buildWhatsAppMessagePreview({
  studentName: 'Asha Verma',
  className: 'Class 8 - A',
  attendanceStatus: 'late',
  attendanceDate: '2026-12-29',
  markedTimeLocal: '08:40:00',
  schoolName: 'Alpha Public School',
});
check(preview.includes('Asha Verma') && preview.includes('Late') && preview.includes('Alpha Public School'), 'message preview includes student, status, and school');

const root = process.cwd();
check(fs.existsSync(path.join(root, 'netlify.toml')), 'netlify.toml exists');
const toml = fs.readFileSync(path.join(root, 'netlify.toml'), 'utf8');
check(/\[functions\]/.test(toml) && /directory\s*=\s*"netlify\/functions"/.test(toml), 'netlify.toml points functions at netlify/functions');
check(!/\[\[redirects\]\]/.test(toml), 'netlify.toml does not duplicate SPA redirects');
check(fs.existsSync(path.join(root, 'netlify/functions/send-attendance-whatsapp.mjs')), 'WhatsApp Netlify function is present');
const fn = fs.readFileSync(path.join(root, 'netlify/functions/send-attendance-whatsapp.mjs'), 'utf8');
check(fn.includes('WHATSAPP_TOKEN') && fn.includes('WHATSAPP_PHONE_NUMBER_ID'), 'function reads Meta credentials from environment variables');
check(!/WHATSAPP_TOKEN\s*=\s*['"][^'"]+['"]/.test(fn), 'function does not hardcode a WhatsApp token');
check(fn.includes('accounts:lookup'), 'function verifies Firebase ID tokens');
check(fn.includes('not_configured'), 'function returns not_configured instead of failing attendance');
check(fn.includes('graph.facebook.com'), 'function calls Meta WhatsApp Cloud API');
const waClient = fs.readFileSync(path.join(root, 'src/utils/whatsappNotifications.ts'), 'utf8');
check(waClient.includes("getLocalDateKey(new Date(), 'Asia/Kolkata')"), 'WhatsApp test messages use the Asia/Kolkata attendance date');
check(!waClient.includes('new Date().toISOString().slice(0, 10)'), 'WhatsApp test messages do not use the UTC calendar date');

const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
check(rules.includes('match /whatsappNotificationLogs/{logId}'), 'firestore.rules declares whatsappNotificationLogs');
check(rules.includes('match /whatsappSchoolSettings/{schoolId}'), 'firestore.rules declares whatsappSchoolSettings');
check(rules.includes('isPlatformSuperAdmin()'), 'Super Admin read path remains fail-closed');

console.log(`\nWhatsApp notification checks complete: ${passed} passed\n`);
