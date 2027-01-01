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
