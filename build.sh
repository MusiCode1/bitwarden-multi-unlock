#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

mkdir -p build

echo "==> Compiling native C/C++ FFI archive (libbw_native.a)..."
QT_CFLAGS="$(pkg-config --cflags Qt6Widgets)"
clang -std=c11 -O2 -Wall -Wextra -fPIC -c native/bw_sys.c -o build/bw_sys.o
# shellcheck disable=SC2086
clang++ -std=c++17 -O2 -Wall -Wextra -fPIC $QT_CFLAGS -c native/bw_qt.cpp -o build/bw_qt.o
ar rcs build/libbw_native.a build/bw_sys.o build/bw_qt.o

SCRIPTC="${SCRIPTC:-./node_modules/.bin/scriptc}"
if [ ! -x "$SCRIPTC" ]; then
  echo "scriptc not found at $SCRIPTC; run npm install first" >&2
  exit 1
fi

echo "==> Running scriptc coverage check..."
"$SCRIPTC" coverage src/main.ts --ffi ffi.json --fail-on=blockers

echo "==> Building native binary with scriptc..."
"$SCRIPTC" build src/main.ts --ffi ffi.json -o build/bitwarden-unlock-both
chmod 755 build/bitwarden-unlock-both
ls -lh build/bitwarden-unlock-both
