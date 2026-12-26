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
mkdir -p "$TMP_DIR/stubs" "$TMP_DIR/test-deps" "$TMP_DIR/classes" "$TMP_DIR/test" "$TMP_DIR/native"

echo "[tests] Building host libciadpi.so..."
"$SCRIPT_DIR/native/build_ciadpi.sh" "$TMP_DIR/native" --host-only

echo "[tests] Compiling stubs, test-deps, src, and tests..."
find "$SCRIPT_DIR/stubs" -name '*.java' > "$TMP_DIR/stubs.list"
javac --release 17 -cp "$ANDROID_JAR" -d "$TMP_DIR/stubs" @"$TMP_DIR/stubs.list"

find "$SCRIPT_DIR/test-deps" -name '*.java' > "$TMP_DIR/test-deps.list"
javac --release 17 -d "$TMP_DIR/test-deps" @"$TMP_DIR/test-deps.list"

find "$SCRIPT_DIR/src" -name '*.java' > "$TMP_DIR/src.list"
javac --release 17 -cp "$ANDROID_JAR:$TMP_DIR/stubs" -d "$TMP_DIR/classes" @"$TMP_DIR/src.list"

find "$SCRIPT_DIR/test" -name '*.java' > "$TMP_DIR/test.list"
javac --release 17 -cp "$ANDROID_JAR:$TMP_DIR/classes:$TMP_DIR/stubs:$TMP_DIR/test-deps" -d "$TMP_DIR/test" @"$TMP_DIR/test.list"

echo "[tests] Running AntiBlockSelfTest..."
java -Djava.library.path="$TMP_DIR/native/host" \
  -cp "$TMP_DIR/test:$TMP_DIR/classes:$TMP_DIR/stubs:$TMP_DIR/test-deps" \
  com.liskovsoft.sharedutils.okhttp.AntiBlockSelfTest
