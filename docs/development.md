# Build and develop

[← Guides](README.md) · [App code](../source/)

## Build from source

Use **Node.js 22 or newer** and [Rust](https://www.rust-lang.org/tools/install). Build output is written to `source/dist/`.

| Platform | Build script | Output |
| --- | --- | --- |
| Windows | Double-click [source/build.bat](../source/build.bat) | Portable EXE |
| Linux | Run `sh source/build.sh` | AppImage, archive, DEB, and RPM |

On Ubuntu/Debian, install `libwebkit2gtk-4.1-dev librsvg2-dev libudev-dev libxdo-dev patchelf rpm build-essential` first. On Fedora: `webkit2gtk4.1-devel librsvg2-devel systemd-devel libxdo-devel patchelf rpm-build dpkg gcc`. On Windows, Rust's installer offers the needed Visual Studio Build Tools.

For manual builds, run `npm ci` inside `source/`, then `npm run dist:win` on Windows or `npm run dist:linux` on Linux.

Useful commands inside `source/`:

| Command | What it does |
| --- | --- |
| `npm start` | Opens the app from source |
| `npm test` and `cargo test` (in `src-tauri/`) | Automated tests |
| `npm run check:ui` | Uses every screen of the real app. Run `cargo build` in `src-tauri/` first; Linux needs a desktop or Xvfb |
| `npm run check:engine` | Uses the real Arduino tools, windows, uploads to a pretend board, and sharing |
| `node scripts/check-update.cjs rust` | Updates an older copy to the build in `dist/` |

## How it works

The interface is plain HTML, CSS and JavaScript in `source/`. The engine is written in Rust with [Tauri](https://tauri.app/) in `source/src-tauri/`. It shows the interface through the system's own web view: WebView2 on Windows, WebKitGTK on Linux.

| File in `src-tauri/src/` | Job |
| --- | --- |
| `main.rs` | Windows, and the list of commands the interface can use |
| `bridge.js` | Gives the interface `window.uno`, its only way to the engine |
| `arduino.rs`, `firmware.rs` | Builds, uploads, firmware backups, Boards and Library Managers |
| `serial.rs` | The serial connection |
| `project.rs` | Opening and saving projects and sketches |
| `web.rs` | Connecting to sharing servers |
| `update.rs` | App updates |
| `legacy.rs` | Brings over projects saved by Beta 20 and older |

**Interface updates:** **Help** can install a newer `index.html` without a new app. It needs a higher `ide-build` number at the top of the file, and an `ide-api` number the engine knows (`API_LEVEL` in `main.rs`). Raise both when the interface starts to need a new engine command.

The older Electron app (`main.js`, `preload.js`) is still here until the Rust version is released. `npm run electron:start` opens it. [Progress](rust-plan.md)

## Releases and checks

App and workflow changes start [**Build and publish Windows and Linux**](https://github.com/misterlikyy/Homebrew_IDE/actions/workflows/build-desktop.yml) on every branch. Only `main` publishes. It can also be started manually with **Run workflow**.

All six download formats are published together after these checks pass:

| Check | Environment |
| --- | --- |
| Engine, firmware and server tests, and project / Visualization / live-session UI checks | Windows and Linux |
| Real arduino-cli setup, build, boards and libraries; sharing with the Electron app | Windows and Linux |
| Server container build, storage and WebSocket login | Linux |
| Server dependency installation and Compose configuration | Ubuntu 24.04, Debian 13 and Fedora 45; Mint detection is tested separately |
| Packaged app startup | Windows, Linux AppImage, and Linux archive |
| Updating an older packaged app to the new build | Windows and Linux AppImage, from Electron and from Rust |
| DEB update from the published version, menu entry, launch, and removal | Ubuntu 24.04 and Debian 13 |
| RPM update from the published version, menu entry, launch, and removal | Fedora 45 |

Linux builds run on Ubuntu 22.04; distribution installation checks run in CI containers. Other distribution versions and physical Arduino USB operations are outside those checks.

The Linux server ZIP is published alongside the desktop downloads. Download links stay the same across releases. This workflow does not start a public server.

Installed Linux apps read `latest-linux.yml` from the release to find updates; the Windows app reads the version on the first line of the release notes and the file checksum from GitHub. Raise the version before every push that changes the app, or the workflow stops: run `npm version prerelease --no-git-tag-version` inside `source/`.

## Folder map

| Folder | Contents |
| --- | --- |
| [source/](../source/) | App code and build scripts |
| [server/](../server/) | Server download and hosting entry point |
| [docs/](README.md) | User and developer guides |
| [downloads/](../downloads/) | Current downloads and archived builds |
| [.github/workflows/](../.github/workflows/) | Build, test and release automation |

## License

[MIT](../LICENSE) © 2026 misterlikyy. Bundled fonts include their own licenses in [source/fonts/](../source/fonts/).
