# Rust app checklist

[← Plan](rust-plan.md)

Every function of Beta 20 and how the Rust app is checked for it. Unless noted, GitHub runs the check on Windows and Linux for every change.

| Area | Function | Checked by |
| --- | --- | --- |
| Appearance | Every screen, dark and light, normal and small window | `scripts/screenshots.cjs` photographs Beta 20 for comparison. Linux compared; Windows by eye |
| Projects | New, edit, autosave, reopen after a restart | `check:ui`, `check:engine` |
| Projects | Open and save `.ideproj`, sketches and single files; clashing names refused | `cargo test`, `check:ui` |
| Projects | Everything saved by Beta 20 is still there | `cargo test`, `check-update.cjs electron` |
| Editing | Copy, paste, undo | `check:engine` |
| Windows | New window, one Visualization per window, close saves the last change | `check:engine` |
| Windows | Live data between windows | `check:ui` |
| Tools | Install arduino-cli and Uno support, find them again | `check:engine` |
| Build | Build, mistakes shown with their line, sketch size | `check:engine` |
| Boards and libraries | Search, install, remove, extra addresses, list of boards | `check:engine` |
| Serial | List, connect, read, write, reconnect, disconnect | `cargo test` on Linux, `check:ui` |
| Upload | Port question, chosen and new port, one at a time, closing during a build | `check:engine` on Linux with a pretend board |
| Firmware | Backup reads only, checked before saving, old file kept on failure | `cargo test`, `check:engine` |
| Sharing | Host, join, edit together, shared board, Rust with Electron both ways | `check:ui`, `check:engine` |
| Updates | From Electron and from Rust, project kept, damaged files refused | `check-update.cjs`, `cargo test` |
| Updates | DEB and RPM over the published version, clean removal | `check-linux-package.sh` |
| Interface updates | Only newer, compatible files are used | `cargo test` |

## Needs a person

Follow [Testing Beta 21 on the real computers](pc-test.md).

- [ ] Real Arduino Uno: connect, build, upload, live readings, firmware backup, reconnect after unplugging (Windows and Linux).
- [ ] Minimised window keeps receiving data (Windows and Linux).
- [ ] A look through the app on both computers.

### Windows PC, 1 January 2027

Build from run 53198608629, interface build `2027010202`, empty profile, no Arduino.

- Passed: every menu opens; all five views in dark and light theme, in a big and a small window. Looked at on their own, not side by side with Beta 20.
- Passed: a new project and an edit are still there after closing and reopening the app.
- Passed: Set Up Upload Tools installed arduino-cli and Uno support 1.8.8 into an empty folder.
- Passed: the example sketch builds and shows its size (5654 bytes, 17%).
- **Failed:** open the Visualization window, then close the main window. The Visualization window stays open, empty and dark, instead of closing too (2 of 2 tries). Its own close button still works. The page calls `window.close()` (`source/index.html`, message `bye`), which ends the page in WebView2 but leaves the app window. **File → Close Window** makes the same call and was not tried. Both now close the whole window, and `check:engine` checks it; look at it again on the PC with the next build.
- Not tested: everything that needs the Arduino, and a minimised window receiving data.
