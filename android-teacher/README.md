# ScholarCard Teacher Android

A separate native Android application for the existing ScholarCard Pro tenant
and approved teacher portal. Package: `com.anivex.scholarcard.teacher`.
Android 8.0 (API 26) minimum, target API 36, version 1.0.0.

## Authentication and data

- Verified teacher email/password only. A teacher must be approved by a school
  administrator and assigned a class before their attendance portal opens.
- Existing accounts that used Google can use the existing password-reset
  flow for password login when this is supported by their Firebase account.
  Google OAuth popups are not supported in the embedded browser.
- Teachers scan student QR using the live device camera; roster and reports
  are read-only and class scoped. Manual QR fallback, CSV and print export
  are not available in the Android teacher edition.
- The app relies on the existing Firebase backend authorization rules.
  Camera-only UI is not hardware attestation; Firestore validates the
  scoped token/proof and prohibits teacher manual edits.

## Build on Windows

Prerequisites: Node/npm and project dependencies, JDK (javac, jar, keytool),
Android SDK Platform 36.1 and Build Tools 36.0.0.

From repository root:

```powershell
npm ci
./android-teacher/build-teacher-apk.ps1
```

The script compiles the teacher-only frontend with production Firebase
configuration, packages only its relevant code/styles in an HTTPS local
asset origin, compiles the Activity and resources, aligns the APK, and signs
it using a dedicated local project signing identity. Output:
`android-teacher/out/ScholarCard-Teacher-1.0.0.apk`.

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
content, file/content access, microphone, downloads, screenshots and
backups are disabled. Camera streams are released on navigation/pause.

Real Android hardware installation, permission prompts and camera sensor
handling need a device test. The development machine had no connected
Android target or configured AVD.
