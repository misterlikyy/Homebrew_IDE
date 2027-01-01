# IDE-beta

An Arduino Uno IDE for **Windows and Linux**. Write sketches, build circuit visualizations, watch live board data, and work on projects together.

[Download](#download) · [Get started](#get-started) · [Projects and live views](#projects-and-live-views) · [Share a project](#share-a-project) · [Server setup](#run-a-collaboration-server) · [Common fixes](#common-fixes) · [Development](#build-and-contribute)

## Download

Desktop downloads are for **64-bit x86 PCs**. Choose your system:

| System | Recommended download |
| --- | --- |
| Windows | **[ZIP with the app inside](https://github.com/misterlikyy/Homebrew_IDE/releases/download/latest/IDE-beta.zip)** |
| Ubuntu / Debian / Linux Mint | **[DEB installer](https://github.com/misterlikyy/Homebrew_IDE/releases/download/latest/IDE-beta-linux-amd64.deb)** |
| Fedora | **[RPM installer](https://github.com/misterlikyy/Homebrew_IDE/releases/download/latest/IDE-beta-linux-x86_64.rpm)** |
| Portable Linux | **[AppImage](https://github.com/misterlikyy/Homebrew_IDE/releases/download/latest/IDE-beta-linux-x86_64.AppImage)** |

Other formats: [Windows EXE](https://github.com/misterlikyy/Homebrew_IDE/releases/download/latest/IDE-beta.exe) · [Linux tar.gz](https://github.com/misterlikyy/Homebrew_IDE/releases/download/latest/IDE-beta-linux-x64.tar.gz) · [Release notes](https://github.com/misterlikyy/Homebrew_IDE/releases/tag/latest) · [Older versions](downloads/archive/)

## Get started

1. **Install or open the app.** On Windows, extract the ZIP and run `IDE-beta.exe`.
2. **Choose your workspace.** Select the tabs you want, then open a sketch, open an `.ideproj` project, or create a new project.
3. **Connect your Arduino Uno.** Plug it into USB, select the board and choose its serial port.
4. **Set up upload tools if needed.** Open **Tools → Set Up Upload Tools**. Use **Tools → Boards Manager / Library Manager** for board packages and libraries.
5. **Build or upload your sketch.** Choose **Run → Build** or **Run → Upload**.

| Shortcut | Action |
| --- | --- |
| `Ctrl+Shift+B` | Build |
| `Ctrl+Shift+U` | Upload |
| `Ctrl+S` | Save; saves the whole project when it contains multiple files |

<details>
<summary><strong>Linux installation commands</strong></summary>

Run the matching command from the folder containing your download.

**Ubuntu / Debian / Linux Mint**

```sh
sudo apt install ./IDE-beta-linux-amd64.deb
```

**Fedora**

```sh
sudo dnf install ./IDE-beta-linux-x86_64.rpm
```

After installation, open **IDE-beta** from the application menu or run `ide-beta`.

**Portable AppImage**

```sh
chmod +x IDE-beta-linux-x86_64.AppImage
./IDE-beta-linux-x86_64.AppImage
```

If FUSE 2 is unavailable, launch with `./IDE-beta-linux-x86_64.AppImage --appimage-extract-and-run`. You can also extract the tar.gz download and run `ide-beta` inside it. A graphical Linux desktop is required.

To remove an installed package, use `sudo apt remove ide-beta` or `sudo dnf remove ide-beta`.

[More installation help](docs/installation.md)

</details>

## Projects and live views

| Feature | What it does |
| --- | --- |
| Code editor | Edit sketches and work with multiple files in one project. |
| Visualization | Open a separate circuit window, add and wire components, or use **Build from code**. |
| Dashboard | Follow received serial output and supported sketch/display messages. |
| Board | View received pin readings and uploaded-program context. |
| Monitor and Log | Send serial commands and inspect serial activity. |
| Workspace controls | Resize panels and choose visible views through **View → Choose Workspace Tabs**. |

**Save your whole project:** **File → Save Project** stores code, open file tabs, workspace choices and visualization in an `.ideproj` file. Reopen it with **File → New / Open Project**.

**Use multiple sketch files:** keep `setup()` and `loop()` in `main.ino`, with supporting code in the other files. The `.ino` files form one Arduino program.

**Live views need sketch data.** Connect the board and use serial output or the app's automatic Uno readings for supported reports. After a connection loss, the Dashboard labels retained readings as last received data.

<details>
<summary><strong>Back up firmware already on a board</strong></summary>

Select **Arduino Uno**, then choose **Run → Download Firmware from Board**. This saves a `.hex` flash backup and opens a read-only viewer without changing your editor files.

The backup contains compiled firmware. It cannot recover the original `.ino` source, comments or variable names. EEPROM is not included; bootloader bytes may be included. Readback supports the classic ATmega328P Uno over USB on Windows and Linux. It briefly resets the board, and read protection or an incompatible bootloader can prevent it.

</details>

[Detailed app guide](docs/using-the-ide.md)

## Share a project

> **No public online server is provided.** Run your own collaboration server on Linux Mint, Ubuntu, Debian or Fedora. The default setup connects PCs on the same local network. Windows and Linux apps can work together.

### Host

1. [Set up the server](#run-a-collaboration-server) and keep the server PC on.
2. Open **Share project → Host a project** and enter your name.
3. Paste the server's **Address for all PCs**, including on the host PC, then choose **Continue**. The app checks the connection.
4. Enter the private creation key from setup and choose **Share this project**.
5. Choose **Editor** or **Viewer**, then **Copy invitation**. Send everything copied to your collaborator.

### Join

1. Open **Share project → Join a project**, enter your name and paste the whole invitation.
2. Choose **Join project**. The app checks the connection and asks before switching workspaces. Your current workspace is backed up.

Guests do not need server setup or the creation key. Short invitations include a 27-character `IDE2` code; the copy button includes the server address too. Older full invitations still work. If you receive only a code, enter the host's address under **Server address and connection options**.

| Access | Allowed actions |
| --- | --- |
| Owner | Manage the session and invitations, edit the project, and choose whether to share an Arduino. |
| Editor | Edit code and visualization; use the owner's Arduino when sharing is enabled. |
| Viewer | Watch the project and shared live views without editing or controlling hardware. |

### Share an Arduino

1. Plug the Arduino into the **session owner's PC**, choose its board and port, and connect it there.
2. In the owner's sharing window, enable **Share my Arduino with editors**.
3. Guests use **Build** and **Upload** normally. Compilation, uploads and serial commands run on the owner's PC.
4. Open **Dashboard**, **Board**, **Monitor** or **Visualization** from the sharing window to use the shared views.

Keep the owner's app open and connected. The Arduino owner and the Linux server can be on different PCs. Each participant keeps their own layout and zoom.

<details>
<summary><strong>Session recovery and permissions</strong></summary>

- **Invitation details and owner recovery** contains full invitations and the private owner recovery code. Keep that owner code to reopen your session later.
- **Manage this session** contains invitation replacement and ending the session. Replacing guest invitations disconnects guests and invalidates their previous codes.
- Leaving keeps a local copy. **File → Restore Previous Workspace** returns to the project you had before joining. **Open recovered local draft** is inside the sharing screen's setup help.
- The app remembers your display name and last working server address. Private keys and invitations are not saved as settings or included in `.ideproj` files.
- Upload requests are not replayed automatically after disconnection. An upload already running on the host may finish; check its output before requesting another.
- Sessions expire after 7 days without changes. Limits are 12 connected participants, 100 files, 256 KB per file and 1 MB of current text.
- Anyone with an invitation can use its access level. The server administrator can read stored projects; public internet connections require HTTPS.

</details>

[Detailed collaboration guide](docs/collaboration.md)

## Run a collaboration server

**Supported hosts:** Linux Mint, Ubuntu, Debian and Fedora. Only the server PC needs this setup.

1. Download the **[Linux server ZIP](https://github.com/misterlikyy/Homebrew_IDE/releases/download/latest/IDE-beta-collaboration-server-linux.zip)** and extract the whole package.
2. Open a terminal in the extracted folder containing `server.sh` and `compose.yaml`.
3. Run:

   ```sh
   bash server.sh
   ```

4. First launch starts setup. Choose **1** for your local network and wait for **Server is running and responding**.
5. Keep the **Address for all PCs** and the private creation key from setup. Addresses and an absolute menu command are saved in `CONNECT.txt`; that file does not contain your key.

Setup installs missing dependencies and asks for sudo when needed. Use the same LAN address on every PC, including the host, such as `http://192.168.1.50:1234`. `localhost` and `127.0.0.1` point to each person's own PC.

For PCs on different networks, configure the optional HTTPS internet setup with your own domain. [Internet hosting, dependencies and firewall instructions](source/hosting/linux/README.md)

### Manage and update

Open the **existing server folder** in a terminal and run `bash server.sh` for the menu, or use a direct command:

| Task | Command |
| --- | --- |
| Check status and show addresses | `bash server.sh status` |
| Start the server | `bash server.sh start` |
| Find your private creation key | `bash server.sh key` |
| Download and install a server update | `bash server.sh update` |
| Stop while keeping projects | `bash server.sh stop` |

Save your project locally before updating. The updater backs up packaged files, preserves `.env` and project volumes, and rebuilds in the same folder. The app reconnects after the brief interruption. Updating the desktop app and updating the server are separate steps.

<details>
<summary><strong>Older server: server.sh or update-server.sh is missing</strong></summary>

On the Linux server, open a terminal in your **existing server folder containing `compose.yaml` and `.env`**, then run:

```sh
curl -fL https://raw.githubusercontent.com/misterlikyy/Homebrew_IDE/main/source/hosting/linux/update-server.sh -o /tmp/ide-beta-update.sh
bash /tmp/ide-beta-update.sh "$PWD"
```

`"$PWD"` uses the current folder and handles spaces in its name. Keep the same server folder, `.env` and Docker volumes so your settings and shared projects remain available.

If a configured installation is missing `compose.yaml`, restore the whole server ZIP into that original folder while keeping `.env`, then run `bash server.sh start`. For an incomplete first installation, extract the whole package before running setup.

The older Mint-named ZIP and `setup-mint.sh` remain compatibility shortcuts for the Linux setup.

</details>

## Common fixes

| Problem | What to check |
| --- | --- |
| Guest cannot reach the server | Use its LAN address, keep the server PC on, and check that both PCs share a network. Open the address followed by `/health` in the guest's browser. |
| `/health` returns `"ok":true`, but joining fails | Check the invitation and its server address. Ask the owner for a current code if it expired or was replaced. |
| Invitation uses localhost | Expand connection options and replace the address with the server's LAN address. Use **Only on this PC** only for same-PC testing. |
| `No such file or directory` / `no configuration file provided` | Open the actual server folder in a terminal. For missing helpers, expand the older-server update instructions above. |
| **Share my Arduino** is unavailable | Read its status message. Reconnect the session or update the server, then use **Connection details and Arduino help → Check Arduino sharing support**. |
| Dashboard is waiting for data | Connect the board, check that the sketch sends serial data or supported automatic readings, and close other serial monitors using the same port. |
| Linux reports serial permission denied | Follow [Arduino's Linux port-access instructions](https://support.arduino.cc/hc/en-us/articles/360016495679-Fix-port-access-on-Linux). |

For more help: [App and serial setup](docs/installation.md) · [Sharing troubleshooting](docs/collaboration.md#if-it-does-not-connect) · [Server troubleshooting](source/hosting/linux/README.md#missing-scripts-or-wrong-folder)

## Build and contribute

<details>
<summary><strong>Build the app from source</strong></summary>

Use **Node.js 22 or newer** and [Rust](https://www.rust-lang.org/tools/install). Build output goes into `source/dist/`.

| Platform | Build command |
| --- | --- |
| Windows | Double-click [source/build.bat](source/build.bat) |
| Linux | Run `sh source/build.sh` from the repository root |

For manual builds, run `npm ci` inside `source/`, then `npm run dist:win` or `npm run dist:linux`. Linux needs a few [system libraries](docs/development.md#build-from-source) first.

Run `npm test` for automated tests. [All checks](docs/development.md#build-from-source)

App and workflow changes on `main` start the [Windows and Linux release workflow](https://github.com/misterlikyy/Homebrew_IDE/actions/workflows/build-desktop.yml). It builds all desktop formats and the server ZIP, checks packaged startup, and checks DEB/RPM installation, launch and removal on Ubuntu 24.04, Debian 13 and Fedora 45 before publishing.

These checks do not replace testing with a physical Arduino. [Full development guide](docs/development.md)

</details>

### Repository layout

| Folder | Contents |
| --- | --- |
| [source/](source/) | App code, build scripts, fonts and server implementation |
| [downloads/](downloads/) | Download links and older versions |
| [server/](server/) | Server quick-start page |
| [docs/](docs/) | Detailed installation, usage, collaboration and development guides |
| [.github/workflows/](.github/workflows/) | Automatic builds, checks and publishing |

**License:** [MIT](LICENSE). Bundled font licenses are included in [source/fonts/](source/fonts/).
