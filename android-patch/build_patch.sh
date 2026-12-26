#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APKTOOL_JAR="${1:?Usage: build_patch.sh <apktool.jar> [out-dir]}"
OUT_DIR="${2:-$SCRIPT_DIR/build}"
ANDROID_SDK="${ANDROID_HOME:-/opt/android-sdk}"
ANDROID_JAR="${ANDROID_SDK}/platforms/android-36/android.jar"
if [ ! -f "$ANDROID_JAR" ]; then
  ANDROID_JAR="${ANDROID_SDK}/platforms/android-37.0/android.jar"
fi
D8_BIN="${ANDROID_SDK}/build-tools/37.0.0/d8"
if [ ! -x "$D8_BIN" ]; then
  D8_BIN="${ANDROID_SDK}/build-tools/36.0.0/d8"
fi

rm -rf "$OUT_DIR"
mkdir -p "$OUT_DIR/stubs" "$OUT_DIR/classes" "$OUT_DIR/dex"

echo "[1/4] Compiling compile-only v1.17.35 stubs..."
find "$SCRIPT_DIR/stubs" -name '*.java' > "$OUT_DIR/stubs.list"
javac --release 17 -cp "$ANDROID_JAR" -d "$OUT_DIR/stubs" @"$OUT_DIR/stubs.list"

echo "[2/4] Compiling Anti-block patch sources..."
find "$SCRIPT_DIR/src" -name '*.java' > "$OUT_DIR/src.list"
javac --release 17 -cp "$ANDROID_JAR:$OUT_DIR/stubs" -d "$OUT_DIR/classes" @"$OUT_DIR/src.list"

echo "[3/4] Converting classes to DEX with d8..."
find "$OUT_DIR/classes" -name '*.class' > "$OUT_DIR/classes.list"
"$D8_BIN" --min-api 24 --lib "$ANDROID_JAR" --classpath "$OUT_DIR/stubs" --output "$OUT_DIR/dex" @"$OUT_DIR/classes.list"

echo "[4/4] Disassembling DEX to smali via apktool..."
(cd "$OUT_DIR/dex" && zip -q "$OUT_DIR/patch.apk" classes.dex)
java -jar "$APKTOOL_JAR" d --no-res -f -o "$OUT_DIR/unpacked" "$OUT_DIR/patch.apk"
mv "$OUT_DIR/unpacked/smali" "$OUT_DIR/smali"

# Strip R8's synthetic LambdaMethod annotation class & refs so there are no duplicate or dangling classes.
rm -rf "$OUT_DIR/smali/com/android"
python3 - "$OUT_DIR/smali" <<'PY'
import os, re, sys
root = sys.argv[1]
pat = re.compile(r"\.annotation runtime Lcom/android/tools/r8/annotations/LambdaMethod;[\s\S]*?\.end annotation\s*\n?")
for dp, _, fns in os.walk(root):
    for fn in fns:
        if fn.endswith(".smali"):
            p = os.path.join(dp, fn)
            with open(p, "r", encoding="utf-8") as f:
                s = f.read()
            s2 = pat.sub("", s)
            if s2 != s:
                with open(p, "w", encoding="utf-8") as f:
                    f.write(s2)
PY

echo "Built clean smali patch at $OUT_DIR/smali:"
find "$OUT_DIR/smali" -name '*.smali' | sort
