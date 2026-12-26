#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="${1:?Usage: build_ciadpi.sh <out-dir> [--host-only]}"
MODE="${2:-android}"

BYEDPI_VER="0.17.3"
TARBALL_URL="https://github.com/hufrea/byedpi/archive/refs/tags/v${BYEDPI_VER}.tar.gz"
SRC_CACHE="$OUT_DIR/src"
TARBALL="$SRC_CACHE/byedpi-${BYEDPI_VER}.tar.gz"
SRC_DIR="$SRC_CACHE/byedpi-${BYEDPI_VER}"

mkdir -p "$SRC_CACHE"
if [ ! -f "$TARBALL" ]; then
  echo "[ciadpi] Downloading hufrea/byedpi v${BYEDPI_VER}..."
  curl -fsSL -o "$TARBALL" "$TARBALL_URL"
fi

rm -rf "$SRC_DIR"
tar -xzf "$TARBALL" -C "$SRC_CACHE"

echo "[ciadpi] Patching main.c and proxy.c for JNI embedding..."
python3 - "$SRC_DIR" <<'PY'
import os, re, sys

src_dir = sys.argv[1]

# 1. Patch main.c: expose ciadpi_parse_args(argc, argv) and return 0 right before run().
main_path = os.path.join(src_dir, "main.c")
with open(main_path, "r", encoding="utf-8") as f:
    main_src = f.read()

main_src, n1 = re.subn(r"\bint\s+main\s*\(\s*int\s+argc\s*,\s*char\s*\*\*argv\s*\)", "int ciadpi_parse_args(int argc, char **argv)", main_src, count=1)
assert n1 == 1, f"Failed to rename main() in main.c (n1={n1})"

run_marker = "    int status = run(&params.laddr);"
assert main_src.count(run_marker) == 1, "Could not find unique run(&params.laddr) in main.c"
main_src = main_src.replace(
    run_marker,
    "#ifdef ANDROID_JNI\n    return 0;\n#endif\n" + run_marker,
    1,
)
with open(main_path, "w", encoding="utf-8") as f:
    f.write(main_src)

# 2. Patch proxy.c: guard SIGINT/SIGTERM handlers under #ifndef ANDROID_JNI.
proxy_path = os.path.join(src_dir, "proxy.c")
with open(proxy_path, "r", encoding="utf-8") as f:
    proxy_src = f.read()

sig_block = "    signal(SIGINT, on_cancel);\n    signal(SIGTERM, on_cancel);"
assert proxy_src.count(sig_block) == 1, "Could not find unique SIGINT/SIGTERM block in proxy.c"
proxy_src = proxy_src.replace(
    sig_block,
    "#ifndef ANDROID_JNI\n" + sig_block + "\n#endif",
    1,
)
with open(proxy_path, "w", encoding="utf-8") as f:
    f.write(proxy_src)
PY

SRCS=(
  "$SRC_DIR/main.c"
  "$SRC_DIR/proxy.c"
  "$SRC_DIR/conev.c"
  "$SRC_DIR/desync.c"
  "$SRC_DIR/packets.c"
  "$SRC_DIR/extend.c"
  "$SRC_DIR/mpool.c"
  "$SCRIPT_DIR/ciadpi_jni.c"
)

if [ "$MODE" = "--host-only" ]; then
  if [ -z "${JAVA_HOME:-}" ]; then
    JAVA_HOME="$(dirname "$(dirname "$(readlink -f "$(command -v javac)")")")"
  fi
  HOST_OUT="$OUT_DIR/host"
  mkdir -p "$HOST_OUT"
  CC_BIN="${CC:-gcc}"
  echo "[ciadpi] Compiling host libciadpi.so using $CC_BIN (JAVA_HOME=$JAVA_HOME)..."
  "$CC_BIN" -std=gnu99 -O2 -fPIC -shared -D_DEFAULT_SOURCE -DANDROID_JNI \
    -I"$SRC_DIR" -I"$JAVA_HOME/include" -I"$JAVA_HOME/include/linux" \
    "${SRCS[@]}" -lpthread -o "$HOST_OUT/libciadpi.so"
  ls -lh "$HOST_OUT/libciadpi.so"
  exit 0
fi

# Android NDK build for arm64-v8a, armeabi-v7a, and x86.
NDK_DIR="${ANDROID_NDK_LATEST_HOME:-${ANDROID_NDK_HOME:-}}"
if [ -z "$NDK_DIR" ] || [ ! -d "$NDK_DIR" ]; then
  ANDROID_SDK="${ANDROID_HOME:-/opt/android-sdk}"
  NDK_DIR="$(ls -d "$ANDROID_SDK"/ndk/* 2>/dev/null | sort -V | tail -n 1 || true)"
fi
if [ -z "$NDK_DIR" ] || [ ! -d "$NDK_DIR" ]; then
  echo "ERROR: Android NDK not found. Set ANDROID_NDK_HOME or install NDK under ANDROID_HOME/ndk/." >&2
  exit 1
fi

TOOLCHAIN="$NDK_DIR/toolchains/llvm/prebuilt/linux-x86_64/bin"
if [ ! -d "$TOOLCHAIN" ]; then
  echo "ERROR: NDK toolchain dir not found: $TOOLCHAIN" >&2
  exit 1
fi

echo "[ciadpi] Using NDK: $NDK_DIR"
mkdir -p "$OUT_DIR/jniLibs/arm64-v8a" "$OUT_DIR/jniLibs/armeabi-v7a" "$OUT_DIR/jniLibs/x86"

build_abi() {
  local ABI="$1"
  local CC_PATH="$2"
  local OUT_SO="$OUT_DIR/jniLibs/$ABI/libciadpi.so"
  echo "[ciadpi] Building $ABI..."
  "$CC_PATH" -std=gnu99 -O2 -s -fPIC -shared -D_DEFAULT_SOURCE -DANDROID_JNI \
    -I"$SRC_DIR" -Wl,-z,max-page-size=16384 \
    "${SRCS[@]}" -llog -o "$OUT_SO"
  local SZ
  SZ=$(stat -c%s "$OUT_SO")
  if [ "$SZ" -le 1024 ] || [ "$SZ" -ge 524288 ]; then
    echo "ERROR: Unexpected size for $OUT_SO: $SZ bytes" >&2
    exit 1
  fi
  echo "  -> $OUT_SO ($SZ bytes)"
}

build_abi "arm64-v8a"   "$TOOLCHAIN/aarch64-linux-android24-clang"
build_abi "armeabi-v7a" "$TOOLCHAIN/armv7a-linux-androideabi24-clang"
build_abi "x86"         "$TOOLCHAIN/i686-linux-android24-clang"

ls -lh "$OUT_DIR/jniLibs/"*/libciadpi.so
