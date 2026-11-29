#!/usr/bin/env bash
# Run locally in the existing server folder; retain its Compose project and data.
set -euo pipefail
if [ "${1:-}" = --help ]; then
  echo 'Usage: bash update-server.sh [--archive SERVER.zip] [EXISTING_SERVER_FOLDER]'
  echo 'Downloads the current server package, preserves .env and volumes, and rebuilds the server.'
  exit 0
fi
archive=''
if [ "${1:-}" = --archive ]; then archive=${2:?Provide a server ZIP}; shift 2; fi
target=${1:-$(dirname "$0")}
if [ ! -d "$target" ]; then echo 'Server folder not found. Pass the existing folder path in quotes.' >&2; exit 1; fi
target=$(cd -- "$target" && pwd -P)
if [ ! -f "$target/compose.yaml" ] || [ ! -f "$target/.env" ]; then
  echo 'Choose your existing server folder containing compose.yaml and .env. Its project data will be kept.' >&2; exit 1
fi
for command in unzip docker; do if ! command -v "$command" >/dev/null 2>&1; then echo "Install $command first, then run this updater again." >&2; exit 1; fi; done
if [ -n "$archive" ]; then
  archive=$(cd -- "$(dirname "$archive")" && printf '%s/%s' "$PWD" "$(basename "$archive")")
else
  if ! command -v curl >/dev/null 2>&1; then echo 'Install curl first, or use --archive with a downloaded server ZIP.' >&2; exit 1; fi
fi
temporary=$(mktemp -d "${TMPDIR:-/tmp}/ide-beta-update.XXXXXX")
cleanup() { if [ -d "$temporary" ] && [[ "$(basename "$temporary")" = ide-beta-update.* ]]; then rm -rf -- "$temporary"; fi; }
trap cleanup EXIT
if [ -z "$archive" ]; then
  archive="$temporary/server.zip"
  echo 'Downloading the current IDE-beta server package…'
  curl --fail --location --silent --show-error --connect-timeout 15 --max-time 120 \
    'https://github.com/misterlikyy/Homebrew_IDE/releases/download/latest/IDE-beta-collaboration-server-linux.zip' -o "$archive"
fi
unzip -Z -1 "$archive" > "$temporary/files"
if ! unzip -Z -l "$archive" | awk '$1 ~ /^l/ {bad=1} END {exit bad}'; then echo 'Refusing a server archive containing symbolic links.' >&2; exit 1; fi
while IFS= read -r entry; do
  case "$entry" in ''|/*|*\\*|*:*|*../*|../*|.env|*/.env) echo "Unsafe archive path: $entry" >&2; exit 1 ;; esac
  case "$entry" in
    collaboration/) ;;
    collaboration/*.cjs) if [[ "${entry#collaboration/}" = */* ]]; then echo 'Unexpected nested server path.' >&2; exit 1; fi ;;
    */*) echo "Unexpected archive folder: $entry" >&2; exit 1 ;;
    .dockerignore|package.json|package-lock.json|LICENSE|README.md|START-HERE.txt|Dockerfile|compose.yaml|Caddyfile|*.sh) ;;
    *) echo "Unexpected server archive file: $entry" >&2; exit 1 ;;
  esac
  if [ -L "$target/$entry" ] || [ -L "$target/collaboration" ]; then echo 'Refusing to replace a symbolic link in the server folder.' >&2; exit 1; fi
done < "$temporary/files"
for required in compose.yaml Dockerfile package.json collaboration/server.cjs status-server.sh; do
  if ! grep -Fxq "$required" "$temporary/files"; then echo "Incomplete server package: missing $required" >&2; exit 1; fi
done
cd -- "$target"
backup=".ide-beta-backups/$(date -u +%Y%m%dT%H%M%SZ)-$$"
mkdir -p -- "$backup"
while IFS= read -r entry; do
  if [ -f "$entry" ]; then mkdir -p -- "$backup/$(dirname "$entry")"; cp -p -- "$entry" "$backup/$entry"; fi
done < "$temporary/files"
unzip -oq "$archive" -d "$target"
. ./prerequisites.sh
echo "Updated server files. Previous packaged files are in $backup. Your .env and project volumes were kept."
as_root docker compose --profile internet config --quiet
bind=$(sed -n 's/^COLLAB_BIND=//p' .env | head -n 1)
bind=${bind#\"}; bind=${bind%\"}; bind=${bind#\'}; bind=${bind%\'}
if [ "$bind" = 127.0.0.1 ] && grep -Eq '^COLLAB_DOMAIN=.+\..+' .env; then
  as_root docker compose --profile internet up -d --build
else as_root docker compose up -d --build; fi
bash ./status-server.sh --wait
echo 'Server update finished. Open IDE-beta, wait for the session to reconnect, and enable Share my Arduino in the owner window.'
