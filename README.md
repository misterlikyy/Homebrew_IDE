# IDE-beta

A desktop IDE for the **Arduino Uno** on Windows and Linux. Write and upload sketches, see your circuit, watch the board live, and work on a project together.

![The Visualization window with an Arduino Uno and a part wired to it](docs/visualization.png)

## Download

| System (64-bit) | Download |
| --- | --- |
| Windows | **[ZIP](https://github.com/misterlikyy/Homebrew_IDE/releases/download/latest/IDE-beta.zip)** or [EXE](https://github.com/misterlikyy/Homebrew_IDE/releases/download/latest/IDE-beta.exe) |
| Ubuntu, Debian, Linux Mint | **[DEB](https://github.com/misterlikyy/Homebrew_IDE/releases/download/latest/IDE-beta-linux-amd64.deb)** |
| Fedora | **[RPM](https://github.com/misterlikyy/Homebrew_IDE/releases/download/latest/IDE-beta-linux-x86_64.rpm)** |
| Other Linux | **[AppImage](https://github.com/misterlikyy/Homebrew_IDE/releases/download/latest/IDE-beta-linux-x86_64.AppImage)** or [tar.gz](https://github.com/misterlikyy/Homebrew_IDE/releases/download/latest/IDE-beta-linux-x64.tar.gz) |

The app tells you when an update is ready. [Installation help](docs/installation.md) · [Older versions](downloads/archive/)

## Start

1. Open the app and create a project, or open a sketch.
2. Plug in your Uno and choose **Connect Arduino**.
3. The first time, choose **Tools → Set Up Upload Tools**.
4. Press `Ctrl+Shift+U` to upload.

## What it does

- **Code:** several files in one project, with mistakes shown at their line.
- **Visualization:** build a circuit from your code, or place and wire parts yourself.
- **Live views:** Dashboard, Board, Serial Monitor and Serial Log show what the board sends.
- **Boards and libraries:** install them inside the app.
- **Firmware backup:** save the compiled program that is on an Uno.
- **Sharing:** edit together and let others upload to your Arduino. You run the server yourself on a Linux PC; there is no public one.

## Guides

[Use the app](docs/using-the-ide.md) · [Share a project](docs/collaboration.md) · [Set up a server](server/README.md) · [Fix a connection](docs/collaboration.md#if-it-does-not-connect) · [Build from source](docs/development.md)

**In progress:** the app's engine is moving from Electron to Rust, with the same look and functions. [Follow the plan](docs/rust-plan.md)

[MIT license](LICENSE). Fonts have [their own licenses](source/fonts/).
