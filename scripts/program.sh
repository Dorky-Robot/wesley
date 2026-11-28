#!/bin/bash
# Installs the game server's own program on the box that serves it: ~/.local/bin/wesley, a copy of
# Node's self-contained build from nodejs.org, signed under its own identifier (with the box's
# certificate where it has one). Safe to run again; ship.sh runs it on the box before every switch.
#
#   bash program.sh
#
# WHY (Felix, 11-10, "A service has its own name" in the log's claude/global.md): a service never runs
# as Homebrew's `node`, which a `brew upgrade` can leave unable to start, and which the firewall and
# the process list cannot tell from any other script. The server listens on loopback only, so the
# firewall never sees it; the name is for the process list, the signature for the day it must listen
# further. The pattern, and its checks, are alex's program-dr1.sh.
#
# Pinned: change NODE_VERSION and NODE_SHA256 together, from https://nodejs.org/dist/<v>/SHASUMS256.txt.
set -euo pipefail
NODE_VERSION=v26.12.1
case "$(uname -m)" in
  arm64)  ARCH=arm64; NODE_SHA256=1901d539912c02afa10d1cc126943a8855a7eedebe830119463470db5e6c59e8 ;;
  x86_64) ARCH=x64;   NODE_SHA256=b85c2ea4420ad0bc4abf2dc6cf1f55130ed681f1cabf60cf3f526e4c9e2712ff ;;
  *) echo "program.sh: no pinned build for $(uname -m)" >&2; exit 1 ;;
esac
NAME=wesley
IDENT=com.dorkyrobot.wesley
DEST_DIR=${WESLEY_BIN:-$HOME/.local/bin}
DEST=$DEST_DIR/$NAME
KC=${WESLEY_KEYCHAIN:-$HOME/Library/Keychains/bahay-signing.keychain-db}
PW=${WESLEY_KEYCHAIN_PASSWORD_FILE:-$HOME/services/bahay/secrets/signing-keychain-password}
die() { echo "program.sh: $*" >&2; exit 1; }

# A box with the signing keychain signs with its certificate. A box without one (mac2019) signs ad hoc:
# that is enough for a server that listens on loopback only, and it must never be given a wider
# address there, because an ad hoc signature is a new program to the firewall at every install.
SIGN_ID=-
if [ -f "$KC" ] && [ -f "$PW" ]; then
  SIGN_ID=${WESLEY_SIGN_ID:-$(security find-identity -p codesigning "$KC" | sed -n 's/.*"\(bahay desk ([^)]*)\)".*/\1/p' | head -1)}
  [ -n "$SIGN_ID" ] || die "no 'bahay desk (…)' certificate in $KC"
fi
# read the whole answer first: under pipefail, grep -q closing the pipe early would read as a failure
signed() { local got; got=$(codesign -d -v "$1" 2>&1 || true); case "$got" in *"Identifier=$IDENT"*) return 0 ;; esac; return 1; }

if [ -x "$DEST" ] && [ "$("$DEST" --version 2>/dev/null)" = "$NODE_VERSION" ] && signed "$DEST"; then
  echo "$DEST is already $NODE_VERSION, signed as $IDENT"; exit 0
fi

work=$(mktemp -d "${TMPDIR:-/tmp}/wesley-node.XXXXXX")
trap 'rm -rf "$work"' EXIT INT TERM HUP
tarball=node-$NODE_VERSION-darwin-$ARCH.tar.gz
curl -sfL --max-time 300 -o "$work/$tarball" "https://nodejs.org/dist/$NODE_VERSION/$tarball" || die "download failed"
echo "$NODE_SHA256  $work/$tarball" | shasum -a 256 -c - >/dev/null || die "$tarball does not match the pinned checksum"
tar -xzf "$work/$tarball" -C "$work" "node-$NODE_VERSION-darwin-$ARCH/bin/node"
new=$work/node-$NODE_VERSION-darwin-$ARCH/bin/node

# Nothing under /opt/homebrew (or any other package manager) may be linked.
if otool -L "$new" | tail -n +2 | awk '{print $1}' | grep -v -E '^(/System/Library/|/usr/lib/)'; then
  die "the build links something outside the system (above)"
fi

cat > "$work/ent.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>com.apple.security.cs.allow-jit</key><true/>
  <key>com.apple.security.cs.allow-unsigned-executable-memory</key><true/>
</dict></plist>
PLIST
if [ "$SIGN_ID" = - ]; then
  codesign -f -s - -i "$IDENT" -o runtime --entitlements "$work/ent.plist" "$new" 2>/dev/null
else
  # the password goes to security on its stdin, never on a command line ps can read
  printf 'unlock-keychain -p "%s" "%s"\n' "$(cat "$PW")" "$KC" | security -i >/dev/null
  codesign -f --keychain "$KC" -s "$SIGN_ID" -i "$IDENT" -o runtime --entitlements "$work/ent.plist" "$new" 2>/dev/null
fi
signed "$new" || die "the program is not signed as $IDENT"
[ "$("$new" --version)" = "$NODE_VERSION" ] || die "the signed program does not start"
"$new" -e 'new WebAssembly.Module(new Uint8Array([0,97,115,109,1,0,0,0])); require("node:http")' || die "the signed program cannot JIT"

# A new file renamed into place, never a copy over the running program.
mkdir -p "$DEST_DIR"
[ -f "$DEST" ] && cp -p "$DEST" "$DEST.prev"
cp "$new" "$DEST.new"
xattr -c "$DEST.new"
mv -f "$DEST.new" "$DEST"
echo "installed $DEST: $NODE_VERSION ($ARCH) from nodejs.org, signed $([ "$SIGN_ID" = - ] && echo "ad hoc" || echo "by $SIGN_ID") as $IDENT"
