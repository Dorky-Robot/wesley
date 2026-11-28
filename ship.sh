#!/bin/bash
# Ship what is on main to production: mac2019, behind wesley.felixflor.es (Felix, 2026-11-28, after
# the first release had gone to dorkyrobot1: "host this in mac2019"). Run it on mac2019.
#
#   sh ship.sh            # test, build, prove, release, check from outside
#   sh ship.sh --no-proof # skip the browser proof (only when it has just been run on this commit)
#
# The path is the go-ahead: it refuses a dirty or unpushed tree, runs the unit tests and the browser
# proof on the build it is about to release, backs up the data, switches, asks the new server who it
# is, and switches back by itself if the answer is wrong. WESLEY_BOX=<host> releases to another box
# over ssh instead.
set -euo pipefail
cd "$(dirname "$0")"
BOX=${WESLEY_BOX:-local}
HOST=wesley.felixflor.es
die() { echo "ship: $*" >&2; exit 1; }

[ -z "$(git status --porcelain)" ] || die "the tree has uncommitted changes"
[ "$(git rev-parse --abbrev-ref HEAD)" = main ] || die "ship from main (this is $(git rev-parse --abbrev-ref HEAD))"
git fetch -q origin main && [ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] || die "main is not what origin has: push or pull first"
SHA=$(git rev-parse --short=10 HEAD)

npm ci --silent
npx tsc --noEmit
npm test --silent
npm run build --silent
if [ "${1:-}" != "--no-proof" ]; then npm run proof --silent || die "the proof failed: nothing was shipped"; fi

stage=$(mktemp -d "${TMPDIR:-/tmp}/wesley-ship.XXXXXX")
trap 'rm -rf "$stage"' EXIT INT TERM HUP
cp dist/server.mjs dist/admin.mjs scripts/program.sh scripts/on-box.sh "$stage/"
cp -R dist/web "$stage/web"
cp -R content "$stage/content"
echo "$SHA" > "$stage/VERSION"

if [ "$BOX" = local ]; then
  [ "$(hostname -s)" = felixs-mac-2019 ] || die "production is mac2019; this is $(hostname -s). Run it there, or name a box with WESLEY_BOX"
  rel=$HOME/Projects/humOS/wesley/releases/$SHA
  mkdir -p "$rel" && rsync -a --delete "$stage/" "$rel/"
  out=$(bash "$rel/on-box.sh" "$SHA" 2>&1 || true)
else
  # Over Tailscale SSH a remote exit status always reads 0, so every answer is read from the output.
  ssh -o BatchMode=yes "$BOX" "mkdir -p Projects/humOS/wesley/releases && echo __ready" | grep -q __ready || die "cannot reach $BOX"
  rsync -a --delete --rsync-path=/opt/homebrew/bin/rsync "$stage/" "$BOX:Projects/humOS/wesley/releases/$SHA/"
  out=$(ssh -o BatchMode=yes "$BOX" "bash Projects/humOS/wesley/releases/$SHA/on-box.sh $SHA 2>&1" || true)
fi
echo "$out" | sed 's/^/  /'
last=$(echo "$out" | tail -n 1)
[ "$last" = "__ship=ok $SHA" ] || die "the release did not go live ($last)"

# and from outside, the way a player arrives
for _ in $(seq 1 20); do
  got=$(curl -s --max-time 5 "https://$HOST/healthz" || true)
  case "$got" in *"\"version\":\"$SHA\""*) echo "ship: $SHA is live at https://$HOST"; exit 0 ;; esac
  sleep 1
done
die "$SHA serves on ${BOX/local/this box} but https://$HOST does not answer with it (is the hostname routed? tunnels route list)"
