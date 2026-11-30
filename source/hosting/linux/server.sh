#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
missing_helper() {
  if [ ! -f .env ]; then
    printf 'Server package is missing %s. This first installation is incomplete.\n' "$1" >&2
    echo 'Download and extract the whole Linux server ZIP, then run bash server.sh in its extracted folder.' >&2
    echo 'Download: https://github.com/misterlikyy/Homebrew_IDE/releases/download/latest/IDE-beta-collaboration-server-linux.zip' >&2
    exit 1
  fi
  if [ ! -f compose.yaml ]; then
    printf 'Server package is missing %s and compose.yaml. Your existing settings were found.\n' "$1" >&2
    echo 'Restore the whole server ZIP into this original server folder; keep .env and the same folder name to preserve project volumes.' >&2
    echo 'Then run bash server.sh start here. Do not start setup in a second folder.' >&2
    exit 1
  fi
  printf 'Server package is missing %s. Update this existing folder; keep .env and project volumes.\n' "$1" >&2
  echo 'Run these two commands on this Linux PC:' >&2
  echo 'curl -fL https://raw.githubusercontent.com/misterlikyy/Homebrew_IDE/main/source/hosting/linux/update-server.sh -o /tmp/ide-beta-update.sh' >&2
  printf 'bash /tmp/ide-beta-update.sh %q\n' "$PWD" >&2
  exit 1
}
run_helper() {
  local helper=$1; shift
  if [ ! -f "$helper" ]; then missing_helper "$helper"; fi
  exec bash "./$helper" "$@"
}
if [ -f .env ] && [ ! -f compose.yaml ]; then missing_helper compose.yaml; fi
if [ ! -f prerequisites.sh ]; then missing_helper prerequisites.sh; fi
. ./prerequisites.sh
compose_start() {
  if grep -q '^COLLAB_BIND=127.0.0.1$' .env 2>/dev/null && grep -Eq '^COLLAB_DOMAIN=.+\..+' .env; then
    as_root docker compose --profile internet up -d
  else as_root docker compose up -d; fi
}
action=${1:-}
if [ -z "$action" ]; then
  if [ ! -f .env ]; then
    echo 'First-time setup — this folder has no server settings yet.'
    echo 'We will set up your server here. The default shares with PCs on your network.'
    run_helper setup-server.sh
  fi
  printf 'IDE-beta server\n1) Check server and show connection addresses\n2) Start\n3) Restart\n4) Stop (keep projects)\n5) Show private creation key\n6) Set up / change configuration\n7) Download and install the current server update\n'
  read -r -p 'Choose 1–7 [1]: ' action
  action=${action:-1}
fi
case "$action" in
  1|status) run_helper status-server.sh ;;
  2|start) if [ ! -f .env ]; then echo 'No settings found. Run bash server.sh setup first.' >&2; exit 1; fi; compose_start; run_helper status-server.sh --wait ;;
  3|restart) as_root docker compose --profile internet restart; run_helper status-server.sh --wait ;;
  4|stop) run_helper stop-server.sh ;;
  5|key)
    if [ ! -f .env ]; then echo 'No settings found. Run bash setup-server.sh first.' >&2; exit 1; fi
    echo 'Private creation key — enter it only in the host app. Guests use invitations:'
    sed -n 's/^COLLAB_CREATE_KEY=//p' .env ;;
  6|setup) run_helper setup-server.sh ;;
  7|update) run_helper update-server.sh "$PWD" ;;
  --help|help) echo 'Run bash server.sh for a menu, or use: status | start | restart | stop | key | setup | update.' ;;
  *) echo 'Unknown command. Run bash server.sh --help.' >&2; exit 1 ;;
esac
