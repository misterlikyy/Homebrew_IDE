#!/usr/bin/env bash
# Makes the Linux downloads from the Rust app: AppImage, DEB, RPM, tar.gz and the update file for Beta 20 and older.
# The package name, file names and /opt/IDE-beta must stay: installed versions update themselves through them.
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(node -p "require('./package.json').version")
out=$PWD/dist work=$PWD/dist/rust
rm -rf "$work"; mkdir -p "$work"
npx --no-install tauri build --bundles appimage
program=src-tauri/target/release/ide-beta

# One folder with the installed files, used by all three packages.
files=$work/files
install -Dm755 "$program" "$files/opt/IDE-beta/ide-beta"
install -Dm644 icon.png "$files/usr/share/icons/hicolor/512x512/apps/ide-beta.png"
mkdir -p "$files/opt/IDE-beta/resources" "$files/usr/share/applications"
cat > "$files/usr/share/applications/ide-beta.desktop" <<'DESKTOP'
[Desktop Entry]
Name=IDE-beta
Comment=Desktop code editor and dashboard for the Arduino Uno
Exec=/opt/IDE-beta/ide-beta %U
Terminal=false
Type=Application
Icon=ide-beta
StartupWMClass=ide-beta
Categories=Development;
DESKTOP
register="if command -v update-alternatives >/dev/null 2>&1; then
  if [ -L /usr/bin/ide-beta ] && [ \"\$(readlink /usr/bin/ide-beta)\" != /etc/alternatives/ide-beta ]; then rm -f /usr/bin/ide-beta; fi
  update-alternatives --install /usr/bin/ide-beta ide-beta /opt/IDE-beta/ide-beta 100 || ln -sf /opt/IDE-beta/ide-beta /usr/bin/ide-beta
else ln -sf /opt/IDE-beta/ide-beta /usr/bin/ide-beta; fi
if command -v update-desktop-database >/dev/null 2>&1; then update-desktop-database /usr/share/applications || true; fi"
forget="if command -v update-alternatives >/dev/null 2>&1; then update-alternatives --remove ide-beta /opt/IDE-beta/ide-beta || true
else rm -f /usr/bin/ide-beta; fi"
maker='misterlikyy <misterlikyy@users.noreply.github.com>' page=https://github.com/misterlikyy/Homebrew_IDE

deb=$work/deb; cp -r "$files" "$deb"; mkdir "$deb/DEBIAN"; printf deb > "$deb/opt/IDE-beta/resources/package-type"
cat > "$deb/DEBIAN/control" <<CONTROL
Package: ide-beta
Version: ${version/-/\~}
Architecture: amd64
Maintainer: $maker
Homepage: $page
Section: devel
Priority: optional
Installed-Size: $(du -sk "$files" | cut -f1)
Depends: libwebkit2gtk-4.1-0, libgtk-3-0t64 | libgtk-3-0, libudev1, xdg-utils, ca-certificates
Recommends: policykit-1 | pkexec
Description: Desktop code editor and dashboard for the Arduino Uno
CONTROL
printf '#!/bin/sh\nset -e\n%s\n' "$register" > "$deb/DEBIAN/postinst"
printf '#!/bin/sh\nset -e\nif [ "$1" = remove ]; then\n%s\nfi\n' "$forget" > "$deb/DEBIAN/prerm"
chmod 755 "$deb/DEBIAN/postinst" "$deb/DEBIAN/prerm"
dpkg-deb --root-owner-group -Zxz -b "$deb" "$out/IDE-beta-linux-amd64.deb"

cat > "$work/ide-beta.spec" <<SPEC
Name: ide-beta
Version: ${version%%-*}
Release: $([[ $version == *-* ]] && echo "0.${version#*-}" || echo 1)
Summary: Desktop code editor and dashboard for the Arduino Uno
License: MIT
URL: $page
Packager: $maker
AutoReqProv: no
Requires: webkit2gtk4.1, gtk3, systemd-libs, xdg-utils, ca-certificates
%define _build_id_links none
%description
Desktop code editor and dashboard for the Arduino Uno.
%install
cp -a $files/. %{buildroot}/
printf rpm > %{buildroot}/opt/IDE-beta/resources/package-type
%files
/opt/IDE-beta
/usr/share/applications/ide-beta.desktop
/usr/share/icons/hicolor/512x512/apps/ide-beta.png
%post
$register
# Beta 20 and older kept their files here until their own removal step has run.
%postun
# A positive number means another version stays installed.
if [ "\$1" = 0 ]; then
$forget
fi
SPEC
rpmbuild --quiet -bb --target x86_64 --define "_topdir $work/rpm" "$work/ide-beta.spec"
cp "$work"/rpm/RPMS/x86_64/*.rpm "$out/IDE-beta-linux-x86_64.rpm"

folder=$work/IDE-beta-linux-x64; mkdir "$folder"; cp "$program" icon.png "$folder/"
tar -C "$work" -czf "$out/IDE-beta-linux-x64.tar.gz" IDE-beta-linux-x64
cp src-tauri/target/release/bundle/appimage/*.AppImage "$out/IDE-beta-linux-x86_64.AppImage"
node scripts/update-file.cjs "$out" "$version"
rm -rf "$work"
ls -l "$out"
