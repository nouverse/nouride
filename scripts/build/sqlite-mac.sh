#!/bin/sh
# The SQLite a Mac tarball carries: `sh scripts/build/sqlite-mac.sh <darwin-arm64|darwin-x64> <out>`. Built from
# SQLite's own source for macOS 11 and on, with Zig, which cross-compiles for a Mac from Linux as well as on one: the
# release compiles every target on a Linux runner and waits on no Mac.
#
# Why: on a Mac `bun:sqlite` opens the system's SQLite, and macOS 13's is 3.39.5, below the 3.43 the schema needs; a
# Mac on it installed Nouride and it never started. The daemon opens this one where it sits beside the binary
# (`packages/runtime/src/sqlite-library.ts`), and the build stages it as `lib/libsqlite3.dylib` (`sqlite-mac.ts`).
#
# The version is the one Bun carries on Linux (`.bun-version`'s), so a Mac and a server rank memory the same: under
# 3.54.1 one answer of the memory exam came third where Linux has it second. When Bun moves, this moves with it. The
# source is checked against the SHA3-256 sqlite.org published for it (its download page's `PRODUCT,` line for the
# amalgamation; an older release's is on that page's copies in the Wayback Machine), and Zig against ziglang.org's.
set -eu

TARGET=${1:?usage: sqlite-mac.sh <darwin-arm64|darwin-x64> <out>}
OUT=${2:?usage: sqlite-mac.sh <darwin-arm64|darwin-x64> <out>}
case "$TARGET" in
  darwin-arm64) ZTARGET=aarch64-macos.11.0 ;;
  darwin-x64) ZTARGET=x86_64-macos.11.0 ;;
  *) echo "sqlite-mac.sh is for the Mac targets, not $TARGET" >&2; exit 2 ;;
esac

SQLITE_VERSION=3.53.4
SQLITE_NUMBER=3530400
SQLITE_YEAR=2026
SQLITE_SHA3=628a44cfe82c66aed1ccbbe85a562d2e33ebe64b3288981ed76285612227934e
ZIG_VERSION=0.17.1

# Kept between builds, by version: the second target and the next build reuse what was checked.
CACHE="${XDG_CACHE_HOME:-$HOME/.cache}/nouride-build"
mkdir -p "$CACHE"

zig_for_this_machine() {
  case "$(uname -s)-$(uname -m)" in
    Linux-x86_64) host=x86_64-linux; sum=3581863e3cbcfd0fce0efc682ce7e9e93da96668a977791d356a26d2a7e9b17a ;;
    Linux-aarch64) host=aarch64-linux; sum=a1546d5646eb184437918d6635ca6b762a0e889eac09cef720ee7a1ed3fe7795 ;;
    Darwin-arm64) host=aarch64-macos; sum=75f1bc7a1e9852f17ec9a0c1895f767c4ec56d46bc8a834920eece1d0359dd8d ;;
    Darwin-x86_64) host=x86_64-macos; sum=9af07b20319fbd0c92ee46ad23e81d6a782b1aaea2cfb8dcbff35f1d2c7ddbb7 ;;
    *) echo "no Zig $ZIG_VERSION is pinned for $(uname -s) $(uname -m): set ZIG to one" >&2; exit 1 ;;
  esac
  dir="$CACHE/zig-$host-$ZIG_VERSION"
  if [ ! -x "$dir/zig" ]; then
    tarball="$CACHE/zig-$host-$ZIG_VERSION.tar.xz"
    curl -fsSL --max-time 300 -o "$tarball" "https://ziglang.org/download/$ZIG_VERSION/zig-$host-$ZIG_VERSION.tar.xz"
    got=$(python3 -c "import hashlib,sys; print(hashlib.sha256(open(sys.argv[1],'rb').read()).hexdigest())" "$tarball")
    [ "$got" = "$sum" ] || { rm -f "$tarball"; echo "Zig $ZIG_VERSION for $host does not match ziglang.org's checksum: $got" >&2; exit 1; }
    tar -xJf "$tarball" -C "$CACHE"
    rm -f "$tarball"
  fi
  echo "$dir/zig"
}
ZIG=${ZIG:-$(zig_for_this_machine)}

SOURCE="$CACHE/sqlite-amalgamation-$SQLITE_NUMBER/sqlite3.c"
if [ ! -f "$SOURCE" ]; then
  zip="$CACHE/sqlite-$SQLITE_NUMBER.zip"
  curl -fsSL --max-time 120 -o "$zip" "https://www.sqlite.org/$SQLITE_YEAR/sqlite-amalgamation-$SQLITE_NUMBER.zip"
  got=$(python3 -c "import hashlib,sys; print(hashlib.sha3_256(open(sys.argv[1],'rb').read()).hexdigest())" "$zip")
  [ "$got" = "$SQLITE_SHA3" ] || { rm -f "$zip"; echo "the SQLite $SQLITE_VERSION source does not match the hash sqlite.org published: $got" >&2; exit 1; }
  python3 -c "import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])" "$zip" "$CACHE"
  rm -f "$zip"
fi

# What Nouride's schema and stores use (FTS5 with contentless_delete, JSON, math, window functions), FTS3/4, R*Tree and
# dbstat as the SQLite Bun carries on Linux has them, and no loading of extensions: Nouride loads none (TECH_DECISION).
# Zig signs an arm64 library ad hoc as it links it, which is all a Mac asks of one loaded by an unsigned binary.
mkdir -p "$(dirname "$OUT")"
"$ZIG" cc -target "$ZTARGET" -shared -O2 -fPIC -Wl,-install_name,@rpath/libsqlite3.dylib \
  -DSQLITE_THREADSAFE=1 \
  -DSQLITE_ENABLE_FTS5 -DSQLITE_ENABLE_FTS4 -DSQLITE_ENABLE_FTS3 -DSQLITE_ENABLE_FTS3_PARENTHESIS \
  -DSQLITE_ENABLE_RTREE -DSQLITE_ENABLE_MATH_FUNCTIONS -DSQLITE_ENABLE_DBSTAT_VTAB -DSQLITE_ENABLE_COLUMN_METADATA \
  -DSQLITE_OMIT_LOAD_EXTENSION \
  -o "$OUT" "$SOURCE"
echo "built $OUT: SQLite $SQLITE_VERSION for $TARGET"
