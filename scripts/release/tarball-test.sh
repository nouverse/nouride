#!/bin/sh
# tarball-test.sh <target> [alpine]: a release's public tarball for <target>, taken from the release's draft, held to
# its signed checksum file, then started and asked what it is (`smoke.sh`). What each `tarball` job of the public half
# runs (`.github/workflows/public-release.yml`), kept here so the Linux jobs a release waits on and the Mac job it does
# not wait on run the same thing.
#
# From the environment: TAG (the release), GITHUB_REPOSITORY, GH_TOKEN, and VERSION_IN where a rehearsal names another
# version than the tag's. `alpine`: `true` runs the smoke in Alpine, on the C library a musl build is for.
set -eu
target=${1:?usage: tarball-test.sh <target> [alpine]}
alpine=${2:-}

# macOS ships LibreSSL, which cannot check an Ed25519 signature over raw bytes; the runner has Homebrew's OpenSSL 3,
# under /opt/homebrew on Apple Silicon and /usr/local on Intel, so Homebrew is asked where: the Intel runner's job
# stopped on "OpenSSL 3 is needed" when only the first was looked in.
if command -v brew >/dev/null 2>&1 && ssl=$(brew --prefix openssl@3 2>/dev/null) && [ -d "$ssl/bin" ]; then
  PATH="$ssl/bin:$PATH"; export PATH
fi

file="nouride-${target}.tar.gz"
# `CHECKSUMS` from 0.8.0; a rehearsal of an older release carries its `SHA256SUMS`.
sums=CHECKSUMS
sh scripts/release/gh-retry.sh gh release view "$TAG" --repo "$GITHUB_REPOSITORY" --json assets --jq '.assets[].name' | grep -qx "$sums" || sums=SHA256SUMS
mkdir -p assets
sh scripts/release/gh-retry.sh gh release download "$TAG" --clobber --repo "$GITHUB_REPOSITORY" --pattern "$sums" --pattern "$sums.sig" --dir assets
# A target this release does not build is not in its checksum file: nothing to test, and said.
if ! grep -q " \*\{0,1\}\(\./\)\{0,1\}${file}\$" "assets/$sums"; then
  echo "::notice::$file is not in $sums — this release does not build $target"
  exit 0
fi
sh scripts/release/gh-retry.sh gh release download "$TAG" --clobber --repo "$GITHUB_REPOSITORY" --pattern "$file" --dir assets
sh scripts/release/verify-sums.sh assets

version="${VERSION_IN:-${TAG#v}}"
if [ "$alpine" = true ]; then
  # The musl build, on the C library it is for: Alpine, with the C++ runtime the install docs ask for.
  docker run --rm -v "$PWD:/w" -w /w alpine:3.20 sh -c "apk add -q libstdc++ curl >/dev/null && sh scripts/release/smoke.sh 'assets/$file' '$version' basic"
else
  sh scripts/release/smoke.sh "assets/$file" "$version" basic
fi
