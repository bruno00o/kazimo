#!/usr/bin/env bash
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
MODE="${1:-variants}"
SHOTS="$REPO/spikes/ux-2026-11/dial/shots"
if [ "$MODE" = "marinha" ] || [ "$MODE" = "robustesse" ]; then
  SHOTS="$SHOTS/$MODE"
fi
PY="$(command -v python3)"
"$PY" "$HERE/tools/fonts.py" "$REPO" "$HERE/build/assets" > /dev/null
(cd "$REPO" && bun "$HERE/tools/scenes.ts" "$HERE/build/gen")
source "$HERE/env.sh"
export PATH="$PATH:$REPO/node_modules/.bin"
export SHOTS_DIR="$HERE/build/raw"
rm -rf "$SHOTS_DIR"
mkdir -p "$SHOTS_DIR"
cd "$HERE"
mcconfig -m -p sim/pico_ws_round -t build
pkill -f "mcsim.app/Contents/MacOS/main" || true
open -a "$MODDABLE/build/bin/mac/release/mcsim.app" "$MODDABLE/build/simulators" "$MODDABLE/build/bin/mac/pico_ws_round/release/dial-moddable/mc.so"
for _ in $(seq 1 600); do
  [ -f "$SHOTS_DIR/done" ] && break
  sleep 0.2
done
test -f "$SHOTS_DIR/done"
"$PY" "$HERE/tools/shots.py" "$SHOTS_DIR" "$HERE/build/meta" "$SHOTS" "$REPO" "$MODE"
