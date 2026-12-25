#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

mkdir -p build

OS="$(uname -s)"
case "$OS" in
  Linux)
    FFI_MANIFEST="ffi.linux.json"
    echo "==> Compiling Linux native C/C++ FFI archive (libbw_native.a, Qt6)..."
    QT_CFLAGS="$(pkg-config --cflags Qt6Widgets)"
    clang -std=c11 -O2 -Wall -Wextra -Werror -fPIC -c native/bw_sys.c -o build/bw_sys.o
    # shellcheck disable=SC2086
    clang++ -std=c++17 -O2 -Wall -Wextra -Werror -fPIC $QT_CFLAGS -c native/bw_qt.cpp -o build/bw_qt.o
    ar rcs build/libbw_native.a build/bw_sys.o build/bw_qt.o
    ;;
  Darwin)
    FFI_MANIFEST="ffi.darwin.json"
    echo "==> Compiling macOS native C/ObjC++ FFI archive (libbw_native.a, AppKit)..."
    clang -std=c11 -O2 -Wall -Wextra -Werror -fPIC -c native/bw_sys.c -o build/bw_sys.o
    clang++ -ObjC++ -std=c++17 -fobjc-arc -O2 -Wall -Wextra -Werror -fPIC -c native/bw_macos.mm -o build/bw_macos.o
    ar rcs build/libbw_native.a build/bw_sys.o build/bw_macos.o
    ;;
  *)
    echo "Unsupported OS: $OS (supported: Linux, Darwin)" >&2
    exit 1
    ;;
esac

SCRIPTC="${SCRIPTC:-./node_modules/.bin/scriptc}"
if [ ! -x "$SCRIPTC" ]; then
  echo "scriptc not found at $SCRIPTC; run npm install first" >&2
  exit 1
fi

echo "==> Running scriptc coverage check ($FFI_MANIFEST)..."
"$SCRIPTC" coverage src/main.ts --ffi "$FFI_MANIFEST" --fail-on=blockers

echo "==> Building native binary with scriptc ($FFI_MANIFEST)..."
"$SCRIPTC" build src/main.ts --ffi "$FFI_MANIFEST" -o build/bitwarden-unlock-both
chmod 755 build/bitwarden-unlock-both
ls -lh build/bitwarden-unlock-both
