#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ANDROID_SDK="${ANDROID_HOME:-/opt/android-sdk}"
ANDROID_JAR="${ANDROID_SDK}/platforms/android-36/android.jar"
if [ ! -f "$ANDROID_JAR" ]; then
  ANDROID_JAR="${ANDROID_SDK}/platforms/android-37.0/android.jar"
fi

TMP_DIR="$(mktemp -d -t antiblock-test-XXXXXX)"
trap 'rm -rf "$TMP_DIR"' EXIT
mkdir -p "$TMP_DIR/stubs" "$TMP_DIR/classes" "$TMP_DIR/test"

find "$SCRIPT_DIR/stubs" -name '*.java' > "$TMP_DIR/stubs.list"
javac --release 17 -cp "$ANDROID_JAR" -d "$TMP_DIR/stubs" @"$TMP_DIR/stubs.list"

find "$SCRIPT_DIR/src" -name '*.java' > "$TMP_DIR/src.list"
javac --release 17 -cp "$ANDROID_JAR:$TMP_DIR/stubs" -d "$TMP_DIR/classes" @"$TMP_DIR/src.list"

find "$SCRIPT_DIR/test" -name '*.java' > "$TMP_DIR/test.list"
javac --release 17 -cp "$TMP_DIR/classes:$TMP_DIR/stubs" -d "$TMP_DIR/test" @"$TMP_DIR/test.list"

java -cp "$TMP_DIR/test:$TMP_DIR/classes:$TMP_DIR/stubs" com.liskovsoft.sharedutils.okhttp.AntiBlockSelfTest
