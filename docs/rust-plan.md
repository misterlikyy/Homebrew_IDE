# Plan: Rust engine for IDE-beta

[← Guides](README.md)

**Status:** steps 1-6 done and every GitHub check passes on Windows and Linux. Step 7 waits for the test on the owner's two computers and the Arduino Uno. Beta 20 (Electron) stays the released app until then.

## Goal

Replace Electron and the Node.js engine with Rust and [Tauri](https://tauri.app/). Functions and appearance stay the same. Use the newest stable Tauri release, not an alpha.

| Part | What happens |
| --- | --- |
| `main.js`, `preload.js`, `native-serial.cjs`, `firmware.cjs`, `cli-output.cjs`, `updater.cjs`, `portable-updater.cjs`, `collaboration/connection.cjs`, `collaboration/url.cjs` | Rewritten in Rust |
| `index.html`, `workspace.js`, `serial-runtime.js`, `collaboration-ui.js`, `collaboration-hardware.js`, the Yjs bundle | Kept. Only the connection to the engine changes |
| `collaboration/server.cjs` and the server package | Kept as they are |

## Rules

- Work on a branch. Nothing goes to `main` without the owner's approval: a push there publishes a release.
- Keep the Electron app in `source/` working until step 7. The Rust app grows in `source/src-tauri/`.
- After every step: run the tests, tick the box here, commit, push, and show old and new screenshots side by side.
- Never test with the owner's real profile folder. Back up an Arduino's flash before uploading to it.

## Steps

- [x] **1. [Checklist](rust-checklist.md).** List every function with how it is checked, and save reference screenshots of every Beta 20 screen in both themes and at a small window size.
- [x] **2. Early risk checks.** Small experiments for the four risks below, before building on them.
- [x] **3. Base app.** Tauri opens the existing interface on Windows and Linux. A small script provides the same `window.uno` functions as `preload.js`, so the interface does not notice the change.
- [x] **4. Engine.** Port in this order, each with tests: files and projects; windows; arduino-cli setup, build and boards/libraries; serial; upload; firmware backup; sharing connection checks; interface updates.
- [x] **5. Sharing.** Check against the current server, with a Beta 20 guest and a Rust host, and the other way round.
- [x] **6. Updates and saved projects.** Beta 20 updates into the Rust app and every saved project is still there.
- [ ] **7. Packages and full test.** All current download names and formats, the CI install checks, and a real upload with live readings on an Arduino Uno.
- [ ] **8. Release.** Only after the owner approves. Then remove the Electron code.

## Risks to check first

1. **Saved projects.** They are in the page's `localStorage`, inside the `ide-alpha` profile folder. Tauri uses a different store and address, so it will not see them. Try reading a *copy* of the old LevelDB files from Rust. If that is not reliable, first publish a normal release that exports them to a file.
2. **Updating from Beta 20.** The published apps cannot be changed, so the Rust app must fit how they update:
   - Windows downloads `IDE-beta.exe` and checks the SHA-256 that GitHub lists for it. The version comes from the first line of the release notes. It starts the new file with `IDE_UPDATE_TARGET`, `IDE_UPDATE_PID` and `IDE_UPDATE_ARGS` set. The new file must wait for that process to end, replace the target and start it. It must stay a single portable EXE.
   - Linux reads `latest-linux.yml` (SHA-512) for the AppImage, DEB and RPM. File names and the `ide-beta` package name must stay the same.
3. **Serial.** Windows uses the browser's Web Serial today, which Tauri does not offer on every system. Use one Rust serial connection on both systems, through the path Linux already uses (`nativeSerialOpen`, `nativeSerialWrite`, `nativeSerialClose`, `onNativeSerial`). The port must be released for uploads and reopened afterwards.
4. **Appearance and windows.** Tauri uses WebView2 on Windows and WebKitGTK on Linux. Check the font, dialogs, scrollbars, `color-mix()`, `:has()`, the canvas, `BroadcastChannel` between windows, and that minimised windows keep receiving data.

## Engine functions to match

Names are the message channels in `source/main.js`.

| Area | Channels |
| --- | --- |
| Files and projects | `file:open`, `file:save`, `file:write`, `project:open`, `project:save` |
| Windows and editing | `window:new`, `window:focus`, `window:close`, `edit:cmd`, `clipboard:write` |
| Build and upload | `cli:check`, `cli:installCore`, `cli:compile`, `cli:upload`, `cli:readFirmware`, output on `cli:output` |
| Boards and libraries | `pkg:search`, `pkg:installed`, `pkg:install`, `pkg:upgrade`, `pkg:remove`, `pkg:boards`, `pkg:urls` |
| Serial | `serial:native:ports`, `serial:native:open`, `serial:native:write`, `serial:native:close`, `serial:describe`, `serial:prefer`, data on `serial:native:data` |
| Sharing | `collab:check`, `collab:create`, `collab:resolve` |
| Updates | `app:checkUpdates`, `ui:info`, `ui:install`, `ui:reset` |

Behaviour that is easy to lose:

- Output lines are delivered whole, even when they arrive in pieces.
- Only one board operation runs at a time, and updates wait for it.
- Closing a window during a build causes no error, and releases its serial port.
- A failed firmware backup never replaces an existing file.
- Project files with names that differ only in capital letters are refused.
- Damaged downloads are never installed.

The existing tests in `source/scripts/` describe this behaviour. Port the engine tests to Rust, and run the interface checks from `smoke.cjs` against the new app.
