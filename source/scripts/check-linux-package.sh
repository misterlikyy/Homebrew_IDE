#!/usr/bin/env bash
# Runs only in disposable CI containers, as root, with /packages mounted read-only.
set -euo pipefail
kind=${1:?Pass deb or rpm}
case "$kind" in
  deb)
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -qq
    apt-get install -y /packages/published/IDE-beta-linux-amd64.deb xvfb desktop-file-utils
    # The app updates itself with this command.
    dpkg -i /packages/IDE-beta-linux-amd64.deb || apt-get install -f -y
    dpkg -s ide-beta | grep '^Status: install ok installed'
    test "$(dpkg-query -W -f='${Architecture}' ide-beta)" = amd64
    ;;
  rpm)
    dnf install -y /packages/published/IDE-beta-linux-x86_64.rpm xorg-x11-server-Xvfb desktop-file-utils shadow-utils util-linux
    dnf install -y /packages/IDE-beta-linux-x86_64.rpm
    test "$(rpm -q ide-beta | wc -l)" = 1
    test "$(rpm -q --queryformat '%{ARCH}' ide-beta)" = x86_64
    ;;
  *) echo "Unsupported package type: $kind" >&2; exit 1 ;;
esac

test -x /usr/bin/ide-beta
test -f /usr/share/applications/ide-beta.desktop
desktop-file-validate /usr/share/applications/ide-beta.desktop
useradd --create-home ide-check
Xvfb :99 -screen 0 1280x800x24 -ac &
xvfb_pid=$!
trap 'kill "$xvfb_pid" 2>/dev/null || true' EXIT
sleep 1
runuser -u ide-check -- env DISPLAY=:99 /usr/bin/ide-beta --smoke-test | tee /tmp/startup.txt
grep -q '"startup":true' /tmp/startup.txt
grep -q "\"version\":\"$(cat /packages/version.txt)\"" /tmp/startup.txt
test ! -e /opt/IDE-beta/chrome-sandbox

case "$kind" in
  deb) apt-get remove -y ide-beta ;;
  rpm) dnf remove -y ide-beta ;;
esac
test ! -e /usr/bin/ide-beta
test ! -e /usr/share/applications/ide-beta.desktop
echo "Package install, desktop entry, startup and removal passed."
