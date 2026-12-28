#!/usr/bin/env bash
# Started by the computer at sign-in (see autostart.sh). Gets the newest version if it can, then runs the app.
cd "$(dirname "$0")/.." || exit 1
old=$(git rev-parse HEAD:./package-lock.json 2>/dev/null)
git checkout -- package-lock.json 2>/dev/null
timeout 25 git pull --ff-only || echo "No update now. Running the version on this computer."
new=$(git rev-parse HEAD:./package-lock.json 2>/dev/null)
if [ ! -d node_modules ] || [ "$old" != "$new" ]; then npm ci || echo "Packages could not be updated."; fi
exec node server/index.js
