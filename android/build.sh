#!/bin/bash
# Builds the Android app without Gradle: bash android/build.sh [debug]
# Needs aapt2, zipalign, apksigner and d8 (or dalvik-exchange) in the PATH, and ANDROID_JAR.
# The release is signed with android-key.p12 (never in this repository; on GitHub it is the secret ANDROID_KEY).
set -e
cd "$(dirname "$0")/.."
V=${VERSION:-$(node -p "require('./package.json').version")}; C=$(node -p "'$V'.split('.').reduce((a,v)=>a*100+ +v,0)")
O=dist-android; rm -rf $O; mkdir -p $O/classes $O/assets/app $O/res
cp -r app/. $O/assets/app
DBG=; NAME="Rusty-Striker-$V.apk"; [ "$1" = debug ] && DBG=--debug-mode && NAME=debug.apk
M=android/AndroidManifest.xml; [ -n "$DBG" ] && M=$O/debug.xml && sed 's/<application /<application android:usesCleartextTraffic="true" /' android/AndroidManifest.xml > $M # the test talks to a server on the same machine
aapt2 compile --dir android/res -o $O/res.zip
aapt2 link -o $O/raw.apk -I "$ANDROID_JAR" --manifest $M -A $O/assets -0 woff2 --min-sdk-version 24 --target-sdk-version 34 --version-code $C --version-name $V $DBG $O/res.zip
javac -nowarn -Xlint:-options -source 8 -target 8 -bootclasspath "$ANDROID_JAR" -d $O/classes $(find android/src -name '*.java')
(cd $O/classes; if command -v d8 >/dev/null; then d8 --release --min-api 24 --lib "$ANDROID_JAR" --output .. $(find . -name '*.class'); else dalvik-exchange --dex --min-sdk-version=24 --output=../classes.dex .; fi)
(cd $O; zip -q raw.apk classes.dex)
zipalign -f 4 $O/raw.apk $O/aligned.apk
if [ "$1" = debug ]; then
  if [ -n "$KEEP" ]; then cp "$KEEP" $O/debug.p12; else keytool -genkeypair -keystore $O/debug.p12 -storetype PKCS12 -storepass android -alias k -keyalg RSA -keysize 2048 -validity 9999 -dname CN=debug 2>/dev/null; fi
  K=$O/debug.p12; P=android
else K=${KEYFILE:?needs KEYFILE}; P=${KEYPASS:?needs KEYPASS}; fi
KP=$P apksigner sign --ks "$K" --ks-pass env:KP --out "$O/$NAME" $O/aligned.apk
apksigner verify --min-sdk-version 24 "$O/$NAME"; rm -f $O/raw.apk $O/aligned.apk "$O/$NAME.idsig"
echo "$O/$NAME $(du -h "$O/$NAME" | cut -f1)"
