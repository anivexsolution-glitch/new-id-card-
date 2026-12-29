#!/usr/bin/env bash
# Linux equivalent of build-teacher-apk.ps1 for CI / cloud agents.
set -euo pipefail

ANDROID_SDK="${ANDROID_SDK:-${ANDROID_HOME:-/tmp/android-sdk}}"
BUILD_TOOLS_VERSION="${BUILD_TOOLS_VERSION:-36.0.0}"
COMPILE_PLATFORM="${COMPILE_PLATFORM:-android-36.1}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PROJECT="$(cd "$(dirname "$0")" && pwd)"
OUTPUT_DIRECTORY="${OUTPUT_DIRECTORY:-$PROJECT/out}"
TOOLS="$ANDROID_SDK/build-tools/$BUILD_TOOLS_VERSION"

if [[ ! -f "$ANDROID_SDK/platforms/$COMPILE_PLATFORM/android.jar" || ! -x "$TOOLS/apksigner" ]]; then
  echo "Install Android SDK platform $COMPILE_PLATFORM and Build Tools $BUILD_TOOLS_VERSION before building." >&2
  exit 1
fi

WORK="$(mktemp -d)"
ASSETS="$PROJECT/app/build/generated/teacher-assets/www"
FRONTEND="$WORK/frontend"
rm -rf "$PROJECT/app/build/generated/teacher-assets"
mkdir -p "$ASSETS" "$FRONTEND" "$OUTPUT_DIRECTORY"

cleanup() { rm -rf "$WORK"; }
trap cleanup EXIT

cd "$ROOT"
npm run lint
VITE_TEACHER_ANDROID=1 VITE_LOCAL_EMULATOR=0 npm run build -- --outDir "$FRONTEND"

cp "$FRONTEND/index.html" "$ASSETS/index.html"
mkdir -p "$ASSETS/assets"
find "$FRONTEND/assets" -maxdepth 1 -type f \( -name '*.js' -o -name '*.css' -o -name '*.woff' -o -name '*.woff2' -o -name '*.wasm' \) -exec cp {} "$ASSETS/assets/" \;

node --input-type=module -e '
import fs from "node:fs";
const htmlPath = process.argv[1];
let text = fs.readFileSync(htmlPath, "utf8");
text = text.replace(/<title>.*?<\/title>/, "<title>ScholarCard Teacher</title>");
text = text.replace(/<meta name="viewport" content="[^"]*" \/>/, "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover\" />");
text = text.replace(/^\s*<link[^>]*https:\/\/fonts\.g(?:oogleapis|static)\.com[^>]*>\s*$/gm, "");
fs.writeFileSync(htmlPath, text);
' "$ASSETS/index.html"

if [[ -n "${SCHOLARCARD_ANDROID_KEYSTORE:-}" && -n "${SCHOLARCARD_ANDROID_SIGN_PASS:-}" ]]; then
  KEYSTORE="$SCHOLARCARD_ANDROID_KEYSTORE"
  PASS="$SCHOLARCARD_ANDROID_SIGN_PASS"
else
  SIGNING_DIR="${SCHOLARCARD_ANDROID_SIGNING_DIR:-$HOME/.local/share/Anivex/ScholarCardTeacherSigning}"
  mkdir -p "$SIGNING_DIR"
  KEYSTORE="$SIGNING_DIR/scholarcard-teacher.p12"
  PASS_FILE="$SIGNING_DIR/password.txt"
  if [[ ! -f "$KEYSTORE" ]]; then
    PASS="$(openssl rand -base64 32)"
    printf '%s' "$PASS" > "$PASS_FILE"
    chmod 600 "$PASS_FILE"
    keytool -genkeypair -alias scholarcardteacher -keyalg RSA -keysize 3072 -validity 36500 \
      -storetype PKCS12 -keystore "$KEYSTORE" -storepass "$PASS" -keypass "$PASS" \
      -dname "CN=ScholarCard Teacher,O=Anivex Solution,C=IN" -noprompt
  fi
  PASS="$(cat "$PASS_FILE")"
fi

export ANDROID_HOME="$ANDROID_SDK"
export ANDROID_SDK_ROOT="$ANDROID_SDK"
export SCHOLARCARD_ANDROID_KEYSTORE="$KEYSTORE"
export SCHOLARCARD_ANDROID_SIGN_PASS="$PASS"

cd "$PROJECT"
chmod +x ./gradlew
./gradlew --no-daemon :app:assembleRelease

BUILT="$PROJECT/app/build/outputs/apk/release/app-release.apk"
APK="$OUTPUT_DIRECTORY/ScholarCard-Teacher-1.0.14.apk"
if [[ ! -f "$BUILT" ]]; then
  echo "Gradle completed without producing the teacher APK." >&2
  exit 1
fi
cp "$BUILT" "$APK"
"$TOOLS/zipalign" -c 4 "$APK"
"$TOOLS/apksigner" verify --verbose --print-certs "$APK"
sha256sum "$APK"
echo "APK ready: $APK"
