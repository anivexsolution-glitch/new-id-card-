# Anivex ID Maker / ScholarCard Pro — platform operations review release

Base commit: `bf0522b7e35ddbdfd0c1dd60d0554b420fe0f9e4` (`anivexsolution-glitch/new-id-card-`, 23 Dec 2026).

## Included
- Existing school admin and teacher email/password and Google sign-in screens, email verification, unique school-code registration, approval gate, assigned-class-only teacher portal and separate `/platform-admin` route are retained. New verified users without a registered school cannot bootstrap arbitrary school settings or student workspaces. Existing school owners with legitimate legacy settings remain compatible.
- Approved new schools initialize their own branding, contact details and an empty student roster. No legacy school, student, photo, template, card, or QR token is overwritten. Previously seeded records are not removed.
- A legacy school owner can explicitly enroll their existing school into the platform directory with a unique code, preserving their current workspace. Existing legacy accounts are not automatically migrated or locked. Unenrolled legacy schools can read general notices; individually billable schools appear in the platform directory once enrolled. No bulk scan of student data is required.
- Super Admin: school directory, approval/suspension/reactivation, module toggles, aggregate counts, audit history, monthly school billing, manual collection records, and broadcast announcements. School status and module switches refresh existing school-owner sessions. Data operations are gated by Firestore rules, not merely UI visibility.
- Each monthly bill is issued once per school/month with an admin-entered INR amount and due date; outstanding amount and status are calculated. Partial and full offline receipts are recorded transactionally, payment reference is de-duplicated within the bill, and receipt records are immutable. No payment gateway, automatic debit, or automatic billing suspension is enabled.
- In-app broadcasts support all schools or a selected school; preview and confirm before publishing. The school account panel shows its own ledger, receipts and announcements. SMS, email, WhatsApp and FCM broadcast delivery are not configured by this release. A targeted notice cannot be read by another school.
- No hardcoded platform password/email or client-side privilege escalation. Security rules permit platform billing and broadcast writes only with a verified email plus trusted platform admin grant. Existing platform role registry is append-only from clients (client writes denied). Super Admin sees school-level billing and operational aggregates rather than private student or parent records.
- Restores the missing Netlify SPA fallback `/* /index.html 200` for direct `/platform-admin` navigation.

## Local verification
`npm ci` then `npm run lint`, `npm run build`, `npm run test:offline`, `npm run test:rules`. Java 21+ and the CLI pinned to v15 are required for the local emulator. The browser E2E suite uses `npm run test:browser`, with Chromium installed via Playwright or `CHROME_BIN` set to an existing Chromium executable. Test scripts use the demo project ID and loopback emulators only. They never send production broadcasts, emails, or payments. Vite emulator integration is strictly DEV-only and requires `VITE_LOCAL_EMULATOR=1`.

## Before production deployment
1. Review the Git diff and approve the separate review branch. Do not overwrite live main or deploy before credits are available.
2. Confirm Firebase project's exact named Firestore database mapping in `firebase.json`, back up existing data, and deploy the reviewed security rules to that database; do not target the default database. Recheck real-world login, verified Google sign-in, teacher/class isolation and existing card/QR data with approved test accounts.
3. In Firebase Authentication, locate the owner's verified UID. If no authorized platform admin grant currently exists, use the trusted Firebase Console or Admin SDK to add `platformAdmins/{verified-owner-uid}` with `uid` equal to that UID, `role: "super_admin"`, `active: true`, and `grantedAtIso` as an ISO string. Never grant this using client code, localStorage, an email whitelist, or a public sign-up form. This is intentionally not automatically performed by this release. Log out/in and confirm `/platform-admin` access; ordinary accounts must be denied.
4. Set the school's billing amount on the Super Admin panel when issuing its monthly invoice. A pricing catalog, automatic recurring invoices or trial/automatic expiry enforcement would require an explicit business decision; this release does not assume the separate teacher-attendance app's rates.
5. Review existing public card-verification data exposure separately: this release intentionally preserves existing card verification links and their output, not an expansion of their data.
6. Production deployment is held. No real data or production authorization has been modified by the local work.

## Verification results (26 Dec 2026)
- TypeScript check and Vite production build passed.
- Offline: 121 multi-school checks, 65 teacher RBAC checks, 10 attendance scenarios (including 500-student load), 67 QR decoding checks (all 30 front templates QR-free), and 7 platform billing calculation tests passed.
- Local Firestore emulator: existing onboarding rules suite passed, plus 15 new grouped tests for school access, payment transactions and immutability, billing/notice isolation, and module denial.
- Chromium + local Auth/Firestore emulator: 11 end-to-end scenario groups passed, including unverified-account gate, two distinct school approvals, partial payment, targeted and all-school announcement, 390px mobile overflow, correct initial branding and empty roster, normal-user platform-route denial, teacher pending/approval/class assignment, and suspension while logged in.
- Emulator processes stopped after tests. No production deployment, real broadcast, charge, or production data write performed. Actual live Google sign-in and physical printed-card scans remain outside local verification.
