# Install IDE-beta

[← Guides](README.md) · [Downloads](../downloads/README.md)

## Windows

Run `IDE-beta.exe`, or extract the ZIP and run the EXE inside. Windows 10 or 11 is required. If Microsoft Edge WebView2 is missing, the app says so and opens its download page; Windows 11 always includes it.

## Ubuntu / Debian

From the folder containing the downloaded DEB:

```sh
sudo apt install ./IDE-beta-linux-amd64.deb
```

## Fedora

From the folder containing the downloaded RPM:

```sh
sudo dnf install ./IDE-beta-linux-x86_64.rpm
```

After installing either package, open **IDE-beta** from your application menu or run `ide-beta`. Dependencies are installed through your package manager. To uninstall, use `sudo apt remove ide-beta` or `sudo dnf remove ide-beta`.

## Portable Linux

Make the AppImage executable, then launch it:

```sh
chmod +x IDE-beta-linux-x86_64.AppImage
./IDE-beta-linux-x86_64.AppImage
```

If FUSE 2 is unavailable, add `--appimage-extract-and-run` to the launch command. Alternatively, extract the `.tar.gz` archive and run `ide-beta` from the extracted folder; that one needs WebKitGTK 4.1 (`libwebkit2gtk-4.1-0` on Ubuntu/Debian, `webkit2gtk4.1` on Fedora). A graphical Linux desktop is required.

**Linux serial access:** if connection or upload reports permission denied, follow [Arduino's port-access instructions](https://support.arduino.cc/hc/en-us/articles/360016495679-Fix-port-access-on-Linux).

The Linux serial monitor opens the actual device path used for upload, such as `/dev/ttyUSB0`, and retries while the board restarts. Close other serial monitors that use the same board. The Dashboard updates when the sketch sends data; after a connection loss it labels retained readings as last received data.

## App updates

IDE-beta looks for updates shortly after it opens and every six hours. It downloads a new version in the background and asks before restarting. Save your project first. Choose **Help → Check for Updates** to check yourself.

| App | How it updates |
| --- | --- |
| Windows EXE | Replaces itself. Keep it in a folder you can write to, such as Documents or Downloads |
| AppImage | Replaces itself |
| DEB and RPM | Ask for your system password |
| tar.gz | Shows a link to the new download |

Linux versions before `1.0.0-beta.19` and Windows versions before `1.0.0-beta.20` have no updater, so install the new one by hand once.
