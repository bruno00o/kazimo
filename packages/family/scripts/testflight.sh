#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

usage="usage: scripts/testflight.sh [--archive-only] [--upload]"
upload=no
archive_only=no
for arg in "$@"; do
  case "$arg" in
    --upload) upload=yes ;;
    --archive-only) archive_only=yes ;;
    *)
      echo "$usage" >&2
      exit 2
      ;;
  esac
done
if [ "$upload" = yes ] && [ "$archive_only" = yes ]; then
  echo "--upload and --archive-only exclude each other" >&2
  exit 2
fi

fail() {
  echo "testflight: $*" >&2
  exit 1
}

output=build/testflight
archive="$output/Kazimo.xcarchive"
workspace=ios/Kazimo.xcworkspace
project=ios/Kazimo.xcodeproj
scheme=Kazimo
xcode_lock=/Users/runner/runners/xcode.lock
asc_dir="${KAZIMO_ASC_DIR:-$HOME/.config/appstoreconnect}"
bun_run=(bun --no-env-file)

if [ -z "${APPLE_TEAM_ID:-}" ] && [ -f .env.local ]; then
  APPLE_TEAM_ID="$(sed -nE "s/^[[:space:]]*(export[[:space:]]+)?APPLE_TEAM_ID=[\"']?([A-Z0-9]{10})[\"']?[[:space:]]*$/\2/p" .env.local | tail -n 1)"
fi
printf '%s' "${APPLE_TEAM_ID:-}" | grep -Eq '^[A-Z0-9]{10}$' \
  || fail "APPLE_TEAM_ID is missing or malformed (environment, or packages/family/.env.local)"
export APPLE_TEAM_ID

key_path="${KAZIMO_ASC_KEY_PATH:-}"
key_id="${KAZIMO_ASC_KEY_ID:-}"
issuer_id="${KAZIMO_ASC_ISSUER_ID:-}"
if [ -z "$key_path" ] && [ -d "$asc_dir" ]; then
  keys=("$asc_dir"/AuthKey_*.p8)
  if [ "${#keys[@]}" -eq 1 ] && [ -f "${keys[0]}" ]; then
    key_path="${keys[0]}"
  fi
fi
if [ -z "$key_id" ] && [ -n "$key_path" ]; then
  key_id="$(basename "$key_path" | sed -nE 's/^AuthKey_([A-Z0-9]+)\.p8$/\1/p')"
fi
if [ -z "$issuer_id" ] && [ -f "$asc_dir/issuer" ]; then
  issuer_id="$(tr -d '[:space:]' < "$asc_dir/issuer")"
fi
asc_ready=no
if [ -n "$key_path" ] && [ -f "$key_path" ] && [ -n "$key_id" ] && [ -n "$issuer_id" ]; then
  asc_ready=yes
fi
if [ "$asc_ready" = no ] && [ "$archive_only" = no ]; then
  fail "App Store Connect API key incomplete: set KAZIMO_ASC_KEY_PATH, KAZIMO_ASC_KEY_ID and KAZIMO_ASC_ISSUER_ID, or run with --archive-only"
fi

redactions=(-e "s/${APPLE_TEAM_ID}/<team>/g")
[ -n "$key_id" ] && redactions+=(-e "s/${key_id}/<key>/g")
[ -n "$issuer_id" ] && redactions+=(-e "s/${issuer_id}/<issuer>/g")
redact() {
  sed "${redactions[@]}"
}

xcode() {
  if [ -r "$xcode_lock" ]; then
    lockf -k -t 3600 "$xcode_lock" xcodebuild "$@"
  else
    xcodebuild "$@"
  fi
}

logged() {
  local name=$1
  shift
  local log="$output/logs/$name.log"
  echo "$name: running, log in packages/family/$log"
  if ! "$@" 2>&1 | redact > "$log"; then
    grep -E "error:|errSec|FAILED|failed" "$log" | tail -n 40 >&2 || true
    if grep -q "errSecInternalComponent" "$log"; then
      fail "$name: the login keychain is locked (errSecInternalComponent), unlock it and run again"
    fi
    fail "$name failed, see packages/family/$log"
  fi
  echo "$name: done"
}

export EXPO_NO_DOTENV=1
export EXPO_NO_GIT_STATUS=1
export CI=1
export KAZIMO_IOS_BUILD_NUMBER="${KAZIMO_IOS_BUILD_NUMBER:-$(date -u +%Y%m%d%H%M)}"
echo "testflight: build $KAZIMO_IOS_BUILD_NUMBER, upload $upload"

"${bun_run[@]}" scripts/testflight/check.ts preflight

work="$(mktemp -d "${TMPDIR:-/tmp}/kazimo-testflight.XXXXXX")"
trap 'rm -rf "$work"' EXIT

rm -rf "$output"
mkdir -p "$output/logs"
printf '%s\n' "$KAZIMO_IOS_BUILD_NUMBER" > "$output/build-number"

logged prebuild ./node_modules/.bin/expo prebuild --platform ios --clean

logged archive xcode archive -workspace "$workspace" -scheme "$scheme" -configuration Release \
  -destination generic/platform=iOS -archivePath "$archive" \
  CURRENT_PROJECT_VERSION="$KAZIMO_IOS_BUILD_NUMBER" DEVELOPMENT_TEAM="$APPLE_TEAM_ID" CODE_SIGNING_ALLOWED=NO

xcode -project "$project" -alltargets -configuration Release -sdk iphoneos -showBuildSettings -json \
  DEVELOPMENT_TEAM="$APPLE_TEAM_ID" > "$work/settings.json" 2> "$work/settings.log" \
  || { redact < "$work/settings.log" | tail -n 20 >&2; fail "reading the build settings failed"; }
"${bun_run[@]}" scripts/testflight/entitle.ts "$archive" "$work/settings.json"
"${bun_run[@]}" scripts/testflight/check.ts archive "$archive"

if [ "$archive_only" = yes ]; then
  echo "testflight: archive checked in packages/family/$archive, stopping before the export"
  exit 0
fi

asc_auth=(-authenticationKeyPath "$key_path" -authenticationKeyID "$key_id" -authenticationKeyIssuerID "$issuer_id")
options="$work/ExportOptions.plist"

export_archive() {
  local destination=$1
  local path=$2
  cp scripts/testflight/ExportOptions.plist "$options"
  plutil -insert teamID -string "$APPLE_TEAM_ID" "$options"
  plutil -replace destination -string "$destination" "$options"
  logged "export-$destination" xcode -exportArchive -archivePath "$archive" -exportOptionsPlist "$options" \
    -exportPath "$path" -allowProvisioningUpdates "${asc_auth[@]}"
}

export_archive export "$output/export"
"${bun_run[@]}" scripts/testflight/check.ts ipa "$output/export"

if [ "$upload" = no ]; then
  echo "testflight: signed and checked in packages/family/$output/export, not uploaded (pass --upload to send it)"
  exit 0
fi

export_archive upload "$output/upload"
echo "testflight: build $KAZIMO_IOS_BUILD_NUMBER uploaded to App Store Connect"
