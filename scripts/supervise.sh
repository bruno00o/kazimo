#!/bin/sh
set -u

if [ "$#" -lt 2 ]; then
  echo "usage: supervise.sh <restart-delay-seconds> <command> [args...]" >&2
  exit 2
fi

RESTART_DELAY="$1"
shift
child=""

trap 'if [ -n "$child" ]; then kill "$child" 2>/dev/null; fi; exit 0' TERM INT HUP

while :; do
  "$@" &
  child=$!
  wait "$child"
  status=$?
  echo "supervise: $1 exited with status $status, restarting in ${RESTART_DELAY}s" >&2
  sleep "$RESTART_DELAY" &
  child=$!
  wait "$child"
done
