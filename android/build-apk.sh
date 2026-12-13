#!/usr/bin/env bash
#
# Builds a signed, installable DEFLECT APK without Gradle.
# Needs: JDK 17+ (javac, keytool) and an Android SDK with build-tools + a platform.
#
#   ANDROID_HOME=/path/to/sdk ./android/build-apk.sh
#
# GitHub's ubuntu runners already ship both, so CI needs no setup.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="$ROOT/android"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/opt/android-sdk}}"

BT="$(ls -d "$SDK"/build-tools/* 2>/dev/null | sort -V | tail -1 || true)"
PLATFORM="$(ls -d "$SDK"/platforms/android-* 2>/dev/null | sort -V | tail -1 || true)"

if [ -z "$BT" ] || [ -z "$PLATFORM" ]; then
  echo "✗ Android SDK not found under: $SDK"
  echo "  set ANDROID_HOME, or install: sdkmanager 'build-tools;34.0.0' 'platforms;android-34'"
  exit 1
fi

AAPT2="$BT/aapt2"
D8="$BT/d8"
ZIPALIGN="$BT/zipalign"
APKSIGNER="$BT/apksigner"
ANDROID_JAR="$PLATFORM/android.jar"

TARGET="$(basename "$PLATFORM" | sed 's/android-//')"
MIN=24

# Single source of truth for the version: package.json. versionCode is derived
# (major*10000 + minor*100 + patch) so it always increases on every upload —
# Play rejects a re-used versionCode, and a silent mismatch here is invisible
# until upload. aapt2's --version-code flag is NOT enough on its own (it was
# being ignored: the built APK reported the manifest's stale 1.2/3), so the
# value is written into the manifest copy below and verified from the APK.
VERSION_NAME="$(sed -n 's/^ *"version": *"\([0-9.]*\)".*/\1/p' "$ROOT/package.json" | head -1)"
[ -n "$VERSION_NAME" ] || { echo "✗ no version in package.json"; exit 1; }
VERSION_CODE="$(echo "$VERSION_NAME" | awk -F. '{printf "%d", $1*10000 + $2*100 + $3}')"

OUT="$ROOT/dist-android"
WORK="$ROOT/.apkwork"
rm -rf "$WORK"
mkdir -p "$OUT" "$WORK/gen" "$WORK/classes" "$WORK/dex" "$WORK/assets"

echo "› 1/5  launcher icon"
if [ ! -f "$SRC/res/mipmap-xxxhdpi/ic_launcher.png" ]; then
  bash "$ROOT/scripts/make-icon.sh" > /dev/null
fi

echo "› 2/5  portable web build"
cd "$ROOT"
# The preview runtime builds with base=/p/<projectId>/, which 404s inside a
# WebView. This produces a self-contained relative-path bundle instead.
bun scripts/build-portable.mjs
test -f "$ROOT/dist-portable/index.html" || { echo "✗ dist-portable/index.html missing"; exit 1; }
cp -R "$ROOT/dist-portable/." "$WORK/assets/"
rm -f "$WORK/assets"/*.apk

echo "› 3/5  resources + manifest"
"$AAPT2" compile --dir "$SRC/res" -o "$WORK/res.zip"
# version goes INTO the manifest, not just into the aapt2 flags
sed -e "s/android:versionCode=\"[0-9]*\"/android:versionCode=\"$VERSION_CODE\"/" \
    -e "s/android:versionName=\"[^\"]*\"/android:versionName=\"$VERSION_NAME\"/" \
    "$SRC/AndroidManifest.xml" > "$WORK/AndroidManifest.xml"
"$AAPT2" link \
  -o "$WORK/base.apk" \
  -I "$ANDROID_JAR" \
  --manifest "$WORK/AndroidManifest.xml" \
  -R "$WORK/res.zip" \
  --java "$WORK/gen" \
  --auto-add-overlay \
  --min-sdk-version "$MIN" \
  --target-sdk-version "$TARGET" \
  --version-code "$VERSION_CODE" \
  --version-name "$VERSION_NAME"

echo "› 4/5  java + dex + assets"
find "$SRC/java" "$WORK/gen" -name '*.java' -print > "$WORK/sources.txt"
javac -nowarn -source 11 -target 11 -classpath "$ANDROID_JAR" \
  -d "$WORK/classes" @"$WORK/sources.txt" 2>&1 | grep -v 'bootstrap class path' || true
test -f "$WORK/classes/ai/shogo/deflect/MainActivity.class" || { echo "✗ javac produced no MainActivity"; exit 1; }

find "$WORK/classes" -name '*.class' -print > "$WORK/classes.txt"
"$D8" --lib "$ANDROID_JAR" --min-api "$MIN" --output "$WORK/dex" $(cat "$WORK/classes.txt")
(cd "$WORK/dex" && zip -q "$WORK/base.apk" classes.dex)
(cd "$WORK" && zip -q -r base.apk assets)

echo "› 5/5  align + sign"
"$ZIPALIGN" -f 4 "$WORK/base.apk" "$WORK/aligned.apk"

KEYSTORE="$SRC/release.keystore"
if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -noprompt \
    -keystore "$KEYSTORE" -alias deflect \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass deflect -keypass deflect \
    -dname "CN=Deflect, OU=Games, O=Deflect, L=Internet, C=US" > /dev/null 2>&1
  echo "   (generated a signing key at android/release.keystore)"
fi

APK="$OUT/Deflect-$VERSION_NAME.apk"
"$APKSIGNER" sign \
  --ks "$KEYSTORE" --ks-pass pass:deflect --key-pass pass:deflect \
  --out "$APK" "$WORK/aligned.apk"
"$APKSIGNER" verify "$APK"

# the metadata the store actually reads, checked against intent
BUILT_CODE=$("$AAPT2" dump badging "$APK" | sed -n "s/.*versionCode='\([0-9]*\)'.*/\1/p" | head -1)
BUILT_TARGET=$("$AAPT2" dump badging "$APK" | sed -n "s/.*targetSdkVersion:'\([0-9]*\)'.*/\1/p" | head -1)
if [ "$BUILT_CODE" != "$VERSION_CODE" ]; then
  echo "✗ APK versionCode $BUILT_CODE != package.json $VERSION_CODE"
  exit 1
fi

echo
echo "✓ signed APK → ${APK#"$ROOT"/}"
echo "  version $VERSION_NAME ($BUILT_CODE) · minSdk $MIN · targetSdk $BUILT_TARGET"
if [ "$BUILT_TARGET" -lt 36 ]; then
  echo "  ⚠ Google Play requires targetSdk 36 for new apps since 2026-08-31"
fi
echo "  size: $(wc -c < "$APK") bytes"
