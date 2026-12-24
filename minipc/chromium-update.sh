#!/usr/bin/env bash
# Keeps the mini PC's Chromium up to date by itself. Ubuntu will not update the Chromium snap while it is
# open, and the model's browser (qwen-browser.service) is always open, so without this it falls weeks behind
# on security fixes. Once an hour this looks for a waiting Chromium update; when there is one and no local
# task is using the browser, it closes the browser, updates it and opens it again (about a minute).
# It waits while a local task is running, and for up to two days while a tab is being kept open for you.
#   Install once:        sudo bash chromium-update.sh install
#   See what it'd do:    bash chromium-update.sh check
#   What it did:         journalctl -u chromium-update
set -u
U="${BROWSER_USER:-${SUDO_USER:-$(whoami)}}"      # the user whose browser it is
HOME_DIR="$(getent passwd "$U" | cut -d: -f6)"
LOG="$HOME_DIR/.config/Romulus/agent-runner.log"
PORT=9334                                          # the browser's control port (qwen-browser.service)
STAMP=/var/lib/chromium-update.waiting            # when a waiting update was first seen
WAIT_FOR_TABS=$((2 * 24 * 3600))                   # how long open tabs may put an update off
TASK_LIMIT=$((2 * 3600))                           # a task "running" longer than this died without saying so
say() { echo "chromium-update: $*"; }

if [ "${1:-}" = install ]; then
  [ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 1; }
  install -m 755 "$0" /usr/local/sbin/chromium-update
  cat > /etc/systemd/system/chromium-update.service <<EOF
[Unit]
Description=Update the model's Chromium when it is not in use
[Service]
Type=oneshot
Environment=BROWSER_USER=$U
ExecStart=/usr/local/sbin/chromium-update
EOF
  cat > /etc/systemd/system/chromium-update.timer <<'EOF'
[Unit]
Description=Hourly look for a waiting Chromium update
[Timer]
OnBootSec=10min
OnUnitActiveSec=1h
RandomizedDelaySec=5min
[Install]
WantedBy=timers.target
EOF
  systemctl daemon-reload
  systemctl enable --now chromium-update.timer
  say "installed for $U; it looks once an hour"
  exit 0
fi
DRY=""; [ "${1:-}" = check ] && DRY=1

# 1. is an update waiting?
if ! snap refresh --list 2>/dev/null | awk 'NR>1 {print $1}' | grep -qx chromium; then
  [ -n "$DRY" ] || rm -f "$STAMP"
  say "Chromium is current ($(snap list chromium 2>/dev/null | awk 'NR==2 {print $2}'))"; exit 0
fi
now=$(date +%s)
[ -n "$DRY" ] || [ -f "$STAMP" ] || echo "$now" > "$STAMP"
first=$(cat "$STAMP" 2>/dev/null || echo "$now")

# 2. is a local task using the browser? (the app logs when one starts and when it ends)
if [ -r "$LOG" ]; then
  started=$(grep -an 'local: working "' "$LOG" | tail -1)
  ended=$(grep -anE 'local: answered in|local task failed|local: couldn.t do it' "$LOG" | tail -1 | cut -d: -f1)
  if [ -n "$started" ] && [ "${started%%:*}" -gt "${ended:-0}" ]; then
    at=$(date -d "$(echo "$started" | cut -d: -f2- | cut -d' ' -f1)" +%s 2>/dev/null || echo 0)
    if [ $((now - at)) -lt "$TASK_LIMIT" ]; then say "a local task is running; trying again in an hour"; exit 0; fi
  fi
fi

# 3. is a tab being kept open for someone? (anything but a blank tab)
tabs=$(curl -s -m 5 "http://127.0.0.1:$PORT/json/list" 2>/dev/null | tr -d '\n' | grep -oE '\{[^{}]*"type": *"page"[^{}]*\}' \
  | grep -vcE '"url": *"(about:blank|chrome://[^"]*)"')
if [ "${tabs:-0}" -gt 0 ] && [ $((now - first)) -lt "$WAIT_FOR_TABS" ]; then
  say "$tabs tab(s) open in the browser; leaving them for now"; exit 0
fi

if [ -n "$DRY" ]; then say "would close the browser and update Chromium now"; exit 0; fi

# 4. close it, update, open it again (opened again whatever happens to the update)
as_user() { runuser -u "$U" -- env XDG_RUNTIME_DIR="/run/user/$(id -u "$U")" "$@"; }
reopen() { as_user systemctl --user start qwen-browser 2>/dev/null || true; }
trap reopen EXIT
say "updating Chromium from $(snap list chromium | awk 'NR==2 {print $2}')"
as_user systemctl --user stop qwen-browser 2>/dev/null || true
pkill -x chrome -u "$U" 2>/dev/null || true       # the snap runs Chromium outside the service, so stopping it is not enough
for i in 1 2 3 4 5 6 7 8 9 10; do pgrep -x chrome -u "$U" >/dev/null || break; sleep 1; done
pkill -9 -x chrome -u "$U" 2>/dev/null || true
if snap refresh chromium; then rm -f "$STAMP"; say "now $(snap list chromium | awk 'NR==2 {print $2}')"
else say "the update did not go through; trying again in an hour"; fi
