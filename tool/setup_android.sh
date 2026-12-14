#!/usr/bin/env bash
# Creates the Android project files and applies Time Line's name and icon.
# Run once after cloning (CI runs it on every build).
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -d android ]; then
  flutter create --platforms=android --org com.muba14 --project-name time_line .
fi

manifest=android/app/src/main/AndroidManifest.xml
sed -i.bak 's/android:label="[^"]*"/android:label="Time Line"/' "$manifest" && rm -f "$manifest.bak"

# webview_flutter needs a recent Android System WebView; Android 7.0+
for f in android/app/build.gradle.kts android/app/build.gradle; do
  if [ -f "$f" ]; then
    sed -i.bak 's/flutter\.minSdkVersion/24/' "$f" && rm -f "$f.bak"
  fi
done

for d in mdpi hdpi xhdpi xxhdpi xxxhdpi; do
  cp "branding/android/mipmap-$d/ic_launcher.png" "android/app/src/main/res/mipmap-$d/ic_launcher.png"
done

echo "Android project ready: Time Line (com.muba14.time_line)"
