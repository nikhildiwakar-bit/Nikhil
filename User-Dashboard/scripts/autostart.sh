#!/usr/bin/env bash
# Run once: the app then starts by itself at every sign-in and needs no terminal. Remove: bash scripts/autostart.sh off
set -e
cd "$(dirname "$0")/.."; dir=$(pwd); unit="$HOME/.config/systemd/user/coach-attendance.service"
if [ "$1" = off ]; then systemctl --user disable --now coach-attendance; echo "Autostart is off."; exit 0; fi
db="${DB_FILE:-data/demo.db}"; case "$db" in /*) ;; *) db="$dir/$db";; esac
[ -f "$db" ] || { echo "No data file at $db. Nothing was changed."; exit 1; }
if ! systemctl --user is-active -q coach-attendance && curl -s -o /dev/null http://localhost:3000/; then echo "The app is still running in another terminal. Press Ctrl + C there, then run this again."; exit 1; fi
mkdir -p "$(dirname "$unit")"
cat > "$unit" <<UNIT
[Unit]
Description=Coach attendance app
StartLimitIntervalSec=0

[Service]
Environment="PATH=$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin"
Environment="DB_FILE=$db"
ExecStart=/usr/bin/env bash "$dir/scripts/run.sh"
Restart=always
RestartSec=5
TimeoutStartSec=infinity

[Install]
WantedBy=default.target
UNIT
systemctl --user daemon-reload; systemctl --user enable coach-attendance; systemctl --user restart coach-attendance
for _ in $(seq 60); do curl -s -o /dev/null http://localhost:3000/ && { echo "READY: http://localhost:3000 (data: $db)"; exit 0; }; sleep 1; done
echo "The app did not start. Details:"; journalctl --user -u coach-attendance -n 20 --no-pager; exit 1
