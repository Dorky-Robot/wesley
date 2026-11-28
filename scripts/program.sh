#!/bin/bash
# Installs the game server's own program on the box that serves it: ~/.local/bin/wesley, a copy of
# Node's self-contained build from nodejs.org, signed with the box's certificate under its own
# identifier. Safe to run again; ship.sh runs it on the box before every switch.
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
NODE_SHA256=1901d539912c02afa10d1cc126943a8855a7eedebe830119463470db5e6c59e8
NAME=wesley
IDENT=com.dorkyrobot.wesley
DEST_DIR=${WESLEY_BIN:-$HOME/.local/bin}
DEST=$DEST_DIR/$NAME
KC=${WESLEY_KEYCHAIN:-$HOME/Library/Keychains/bahay-signing.keychain-db}
PW=${WESLEY_KEYCHAIN_PASSWORD_FILE:-$HOME/services/bahay/secrets/signing-keychain-password}
die() { echo "program.sh: $*" >&2; exit 1; }

[ "$(uname -m)" = arm64 ] || die "this installs the arm64 build; $(uname -m) needs its own pin"
[ -f "$KC" ] && [ -f "$PW" ] || die "no signing keychain at $KC: an ad hoc signature would be a new program to the firewall at every install"
SIGN_ID=${WESLEY_SIGN_ID:-$(security find-identity -p codesigning "$KC" | sed -n 's/.*"\(bahay desk ([^)]*)\)".*/\1/p' | head -1)}
[ -n "$SIGN_ID" ] || die "no 'bahay desk (…)' certificate in $KC"

if [ -x "$DEST" ] && [ "$("$DEST" --version 2>/dev/null)" = "$NODE_VERSION" ] \
   && codesign -d -r- "$DEST" 2>&1 | grep -q "identifier \"$IDENT\" and certificate"; then
  echo "$DEST is already $NODE_VERSION, signed as $IDENT"; exit 0
fi

work=$(mktemp -d "${TMPDIR:-/tmp}/wesley-node.XXXXXX")
trap 'rm -rf "$work"' EXIT INT TERM HUP
tarball=node-$NODE_VERSION-darwin-arm64.tar.gz
curl -sfL --max-time 300 -o "$work/$tarball" "https://nodejs.org/dist/$NODE_VERSION/$tarball" || die "download failed"
echo "$NODE_SHA256  $work/$tarball" | shasum -a 256 -c - >/dev/null || die "$tarball does not match the pinned checksum"
tar -xzf "$work/$tarball" -C "$work" "node-$NODE_VERSION-darwin-arm64/bin/node"
new=$work/node-$NODE_VERSION-darwin-arm64/bin/node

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
# the password goes to security on its stdin, never on a command line ps can read
printf 'unlock-keychain -p "%s" "%s"\n' "$(cat "$PW")" "$KC" | security -i >/dev/null
codesign -f --keychain "$KC" -s "$SIGN_ID" -i "$IDENT" -o runtime --entitlements "$work/ent.plist" "$new" 2>/dev/null
codesign -d -r- "$new" 2>&1 | grep -q "identifier \"$IDENT\" and certificate" || die "not signed by $SIGN_ID"
[ "$("$new" --version)" = "$NODE_VERSION" ] || die "the signed program does not start"
"$new" -e 'new WebAssembly.Module(new Uint8Array([0,97,115,109,1,0,0,0])); require("node:http")' || die "the signed program cannot JIT"

# A new file renamed into place, never a copy over the running program.
mkdir -p "$DEST_DIR"
[ -f "$DEST" ] && cp -p "$DEST" "$DEST.prev"
cp "$new" "$DEST.new"
xattr -c "$DEST.new"
mv -f "$DEST.new" "$DEST"
echo "installed $DEST: $NODE_VERSION from nodejs.org, signed by $SIGN_ID as $IDENT"
