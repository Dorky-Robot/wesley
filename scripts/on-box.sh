#!/bin/bash
# The half of a ship that runs on the box that serves the game. ship.sh copies a release into
# ~/Projects/humOS/wesley/releases/<sha> and then runs this there:
#
#   bash on-box.sh <sha>
#
# It installs the program, backs up the data, points `current` at the release, restarts the one
# launchd job, and asks the new server who it is. If the answer is wrong it points `current` back
# and restarts again. Its last line is always `__ship=ok <sha>` or `__ship=rolled-back`/`__ship=failed`:
# over Tailscale SSH an exit status is not to be trusted, so the caller reads that line.
set -uo pipefail
SHA=${1:?usage: on-box.sh <sha>}
ROOT=$HOME/Projects/humOS/wesley
REL=$ROOT/releases/$SHA
LABEL=com.dorkyrobot.wesley
PLIST=$HOME/Library/LaunchAgents/$LABEL.plist
PORT=3440
BIN=$HOME/.local/bin/wesley
say() { echo "on-box: $*"; }
fail() { echo "on-box: $*" >&2; echo "__ship=failed"; exit 1; }

[ -f "$REL/server.mjs" ] && [ -f "$REL/web/index.html" ] && [ -d "$REL/content" ] || fail "release $SHA is not complete in $REL"
bash "$REL/program.sh" || fail "the program could not be installed"
mkdir -p "$ROOT/data" "$ROOT/backups" "$HOME/Library/Logs"

# who may play, from this box's command line
cat > "$HOME/.local/bin/wesley-admin.new" <<ADMIN
#!/bin/sh
# wesley-admin invite "<name>" | list | revoke "<name>" | progress "<name>"
WESLEY_DATA="$ROOT/data" WESLEY_URL=https://wesley.felixflor.es exec "$BIN" "$ROOT/current/admin.mjs" "\$@"
ADMIN
chmod 755 "$HOME/.local/bin/wesley-admin.new" && mv -f "$HOME/.local/bin/wesley-admin.new" "$HOME/.local/bin/wesley-admin"

# the data, before anything changes (players, invites, sessions: small files)
if [ -n "$(ls -A "$ROOT/data" 2>/dev/null)" ]; then
  tar -czf "$ROOT/backups/data-$(date +%Y%m%d-%H%M%S)-before-$SHA.tgz" -C "$ROOT" data || fail "the data could not be backed up"
  ls -t "$ROOT/backups"/data-*.tgz | tail -n +21 | while read -r old; do rm -f "$old"; done
fi

if [ ! -f "$PLIST" ] || ! grep -q "$BIN" "$PLIST"; then
  cat > "$PLIST" <<XML
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$BIN</string><string>$ROOT/current/server.mjs</string></array>
  <key>WorkingDirectory</key><string>$ROOT</string>
  <key>EnvironmentVariables</key><dict>
    <key>WESLEY_PORT</key><string>$PORT</string>
    <key>WESLEY_DATA</key><string>$ROOT/data</string>
    <key>WESLEY_WEB</key><string>$ROOT/current/web</string>
    <key>WESLEY_CONTENT</key><string>$ROOT/current/content</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/wesley.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/wesley.log</string>
</dict></plist>
XML
  say "wrote $PLIST"
fi

PREV=$(readlink "$ROOT/current" 2>/dev/null || true)
point() { ln -sfn "$1" "$ROOT/current.new" && mv -fh "$ROOT/current.new" "$ROOT/current"; }
restart() {
  if launchctl print "gui/$UID/$LABEL" >/dev/null 2>&1; then launchctl kickstart -k "gui/$UID/$LABEL" >/dev/null
  else launchctl bootstrap "gui/$UID" "$PLIST"; fi
}
answers() { # is the server up, and is it the release we mean?
  for _ in $(seq 1 30); do
    got=$(curl -s --max-time 2 "http://127.0.0.1:$PORT/healthz" || true)
    case "$got" in *"\"version\":\"$1\""*) return 0 ;; esac
    sleep 0.5
  done
  return 1
}
smoke() {
  [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://127.0.0.1:$PORT/")" = 200 ] || { say "the page does not load"; return 1; }
  [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://127.0.0.1:$PORT/api/me")" = 401 ] || { say "a stranger is not refused"; return 1; }
  [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://127.0.0.1:$PORT/sw.js")" = 200 ] || { say "no service worker"; return 1; }
  curl -s --max-time 5 "http://127.0.0.1:$PORT/manifest.webmanifest" | grep -q '"The Lost Atlas"' || { say "no manifest"; return 1; }
}

point "$REL"
restart
if answers "$SHA" && smoke; then
  ls -dt "$ROOT/releases"/*/ | tail -n +6 | while read -r old; do [ "${old%/}" = "$PREV" ] || rm -rf "$old"; done
  say "serving $SHA on 127.0.0.1:$PORT"
  echo "__ship=ok $SHA"
  exit 0
fi
say "the new release did not answer as $SHA; last log lines:"
tail -n 15 "$HOME/Library/Logs/wesley.log" 2>/dev/null
if [ -n "$PREV" ] && [ -f "$PREV/server.mjs" ]; then
  point "$PREV"
  restart
  answers "$(basename "$PREV")" && say "back on $(basename "$PREV")" || say "the previous release does not answer either"
  echo "__ship=rolled-back"
else
  echo "__ship=failed"
fi
exit 1
