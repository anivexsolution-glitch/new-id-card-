# ScholarCard Teacher Android

A separate native Android application for the existing ScholarCard Pro tenant
and approved teacher portal. Package: `com.anivex.scholarcard.teacher`.
Android 8.0 (API 26) minimum, target API 36, version 1.0.16.

## Authentication and data

- A teacher can sign in with email/password or the native Android Google
  Credential Manager flow. A teacher must be approved by a school
  administrator and assigned a class before their attendance portal opens.
- Google sign-in returns an ID token to Firebase Authentication through a
  WebView message channel restricted to the local app origin and main frame.
- Teachers scan student QR using the live device camera; roster and reports
  stay class scoped. Teachers can Submit / Finalize today's assigned class
  after reviewing unmarked students, and can mark an unmarked assigned-class
  student Present or Late with Forgot ID Card while today's session is open.
  Manual QR fallback and CSV export are not available in the Android
  teacher edition. Reports can print the official Landscape A4 Monthly
  Attendance Matrix through Android Print / Save as PDF.
- The app relies on the existing Firebase backend authorization rules.
  Camera-only UI is not hardware attestation; Firestore validates the
  scoped token/proof and prohibits teacher manual edits.

## Build on Windows

Prerequisites: Node/npm and project dependencies, JDK 25, Android SDK Platform
36.1 and Build Tools 36.0.0. Gradle 9.1.0 is supplied by the project wrapper.

From repository root:

```powershell
npm ci
./android-teacher/build-teacher-apk.ps1
```

The script compiles the teacher-only frontend with production Firebase
configuration, packages only its relevant code/styles in an HTTPS local
asset origin, builds the Activity with AndroidX Credential Manager and
WebKit, aligns the APK, and signs it using the dedicated local project
signing identity. Output:
`android-teacher/out/ScholarCard-Teacher-1.0.16.apk`.

For Google login to work on a device, register this package in the Firebase
Android app settings and add the APK signing certificate SHA-1 to that app.
Enable Google as a Firebase Authentication provider. The build uses the
existing Firebase web OAuth client ID for Credential Manager.

The private signing identity intentionally lives outside the repository
under the Windows user's local app-data directory; its password is encrypted
using Windows DPAPI for that same account. Do not copy either into source
archives, messages or public repos. Back up the signing identity securely
before moving to another computer; future app updates must use the same
certificate. Update Android version code when releasing a new APK.

## Local test (never uses production Firebase)

```powershell
$env:CHROME_BIN='C:\Program Files\Google\Chrome\Application\chrome.exe'
node scripts/verify-teacher-android-bundle.mjs android-teacher/out/ScholarCard-Teacher-1.0.0.apk
$env:QA_TEACHER_ANDROID='1'
npm run test:browser
```

The bundle check serves the exact signed APK assets over the secure local
HTTPS origin in Chromium with every external network request blocked.
The browser E2E test launches separate school and teacher Vite variants
against loopback Firebase Auth/Firestore emulators. Test data is synthetic.
No production write or deployment is involved.

Native permissions are limited to INTERNET and CAMERA. External webpages
are not loaded into the internal WebView; TLS failures are canceled; mixed
content, file/content access, microphone, downloads and backups are
disabled. Screenshots are allowed. Camera streams are released on
navigation/pause. The activity lays out below the system status bar on
every supported Android version, including Android 15/16 edge-to-edge.

Real Android hardware installation, permission prompts and camera sensor
handling need a device test. The development machine had no connected
Android target or configured AVD.
