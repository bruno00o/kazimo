#!/bin/sh
set -eu
cd "$(dirname "$0")/.."

PORT="${KAZIMO_PORT:-8080}"
URL="http://localhost:$PORT"
PROFILE="${KAZIMO_BROWSER_PROFILE:-$HOME/.kazimo/browser-profile}"
DAEMON_RESTART_DELAY=2

if [ -z "${KAZIMO_BROWSER:-}" ]; then
  echo "KAZIMO_BROWSER must point to a chromium-based browser binary" >&2
  exit 1
fi

NODE_ENV=production sh scripts/supervise.sh "$DAEMON_RESTART_DELAY" bun packages/kazimod/src/index.ts &
SUPERVISOR_PID=$!
BROWSER_PID=""

stop() {
  kill "$SUPERVISOR_PID" 2>/dev/null || true
  if [ -n "$BROWSER_PID" ]; then kill "$BROWSER_PID" 2>/dev/null || true; fi
}
trap stop EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

until curl -sf "$URL/api/config" >/dev/null 2>&1; do sleep 0.5; done

mkdir -p "$PROFILE"

"$KAZIMO_BROWSER" \
  --kiosk \
  --noerrdialogs \
  --no-first-run \
  --disable-session-crashed-bubble \
  --enable-logging=stderr \
  --autoplay-policy=no-user-gesture-required \
  --use-fake-ui-for-media-stream \
  --disable-accelerated-video-decode \
  --disable-accelerated-video-encode \
  --disable-accelerated-mjpeg-decode \
  --user-data-dir="$PROFILE" \
  "$URL" &
BROWSER_PID=$!
wait "$BROWSER_PID"
