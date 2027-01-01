IDE-beta — Windows and Linux

Extract the ZIP and run IDE-beta.exe.

Beta 20 adds automatic updates to the Windows EXE. Like the Linux app since Beta 19, it downloads a new version in the background and asks before restarting. Keep the EXE in a folder you can write to. Help > Check for Updates looks straight away. Windows versions before Beta 20 need this download once.

It also fixes live views, compiler errors and generated code, and tidies the interface. Dashboard steps open on the first click while data is arriving. Serial Monitor opens at the newest line and no longer grows without limit. Compiler messages are kept whole, upload errors point at the right line, and errors inside libraries no longer move your cursor. Insert pin code always writes valid names. Commented-out Serial.begin() and loop() lines are ignored when automatic pin readings are added. Linked windows recover their board connection after the PC sleeps. Failed connections and file saves now show a message. Monitor and Log fill the window, the whole board fits on screen, and empty views explain what they show.

Beta 18 fixes file and build bugs: creating or renaming files now rejects capitalization-only duplicates while still allowing you to change a file's capitalization. Older projects with duplicate names are rejected before build staging can overwrite a file. Temporary build names cannot overwrite real project sketches, and compiler problems point to the correct original file when an internal build name changes. Your editor sketch is left unchanged during build and upload.

Beta 17 makes sharing easier: Host a project guides you through the server check and creation key; guests paste an invitation and choose Join project. Checks run automatically. Choose Editor or Viewer and use one Copy invitation action. Connection details, owner recovery and session management stay available below the main workflow. Slow requests lock navigation and duplicate actions; failed joins keep your workspace unchanged.

Server setup: extract the Linux server ZIP and run bash server.sh. First launch starts setup; later launches open the menu. Update in the existing server folder with bash server.sh update. Missing helpers show a bootstrap recovery command. Updates preserve .env and Docker project volumes. Updating the app alone does not update the server. Existing working servers remain compatible; update the server for the new menu and instructions.

With host Arduino sharing enabled, guest Build/Upload runs on the owner's IDE PC using a shared-code snapshot. Progress, results, serial readings, pin reports and uploaded-program context are relayed to guests. Viewers can watch but cannot control hardware or edit diagrams. Each PC keeps its own layout and zoom. Both apps and the server need the sharing update.

Guest invitations use 27-character IDE2 codes. Copy invitation includes the server address and short code together. Full IDE1 invitations and private owner recovery codes remain available. Update server files in the same folder, keep .env, and rerun setup. On an updated server, an existing session's owner can replace guest invitations to issue short codes; this revokes the previous codes and disconnects guests.

Sharing includes same-network, same-PC and HTTPS internet choices, in-app server checks, and editable addresses for old invitations. The server package includes a friendly homepage, server.sh menu, readiness check and CONNECT.txt with public connection details. Keep the existing server folder, .env and Docker volumes when updating.

The Linux app uses native serial monitoring and retries the uploaded board's connection while it restarts. The Dashboard marks retained readings when disconnected.

Public server status: there is no public online collaboration server operated by this project. Collaboration uses your own local or self-hosted server.

Live collaboration: use Share project to create a private code session or join with a short IDE2 code or full IDE1 invitation. The IDE-beta-collaboration-server-linux.zip setup supports Ubuntu, Debian, Fedora and Linux Mint. Extract it and run bash setup-server.sh. Option 1 (the default) is for PCs on the same local network and does not configure internet access. Optional internet mode needs your own domain, DNS and router setup. The original Mint ZIP and setup-mint.sh remain compatibility shortcuts.

To manage your server, open a terminal in its extracted folder and run bash server.sh for a menu, or bash server.sh status for connection addresses. Setup saves an absolute status command in CONNECT.txt. Older Mint packages without the helper can use sudo docker compose ps from their compose.yaml folder. Keep using the same folder and .env when updating so Docker retains your existing shared projects. Guest PCs can test access by opening the host's LAN address followed by /health in a browser.

The owner can issue editor/viewer invitations, replace guest invitations, and end a session. Keep the owner recovery code private. Codes are not saved in .ideproj files. Code and visualization edits merge, participants and cursors are shown, and an open app reconnects after temporary disconnection. Local drafts can be recovered from Share project. Hardware sharing is off until the owner enables it. Upload requests are not automatically replayed after disconnection; a host upload already in progress may finish. Check its output before requesting another. Live data is temporary, and disconnected views label retained readings.

Run > Download Firmware from Board saves the connected classic Uno's compiled flash as a .hex backup and opens a read-only viewer. This cannot recover the original .ino source, comments, or variable names. EEPROM is not included. Reading resets the board briefly but does not erase or write flash. The open editor files stay unchanged.

Ubuntu/Debian x86-64: sudo apt install ./IDE-beta-linux-amd64.deb
Fedora x86-64: sudo dnf install ./IDE-beta-linux-x86_64.rpm
After installation, open IDE-beta from the application menu or run ide-beta. Remove with sudo apt remove ide-beta or sudo dnf remove ide-beta.

Portable Linux x86-64: make IDE-beta-linux-x86_64.AppImage executable and run it. If FUSE 2 is unavailable, use --appimage-extract-and-run or the portable tar.gz archive. After extracting the archive, run ide-beta from the extracted folder.

Linux serial-port permission setup: https://support.arduino.cc/hc/en-us/articles/360016495679-Fix-port-access-on-Linux

Both versions are rebuilt and published automatically after app changes are pushed to main. Current downloads: https://github.com/misterlikyy/Homebrew_IDE/releases/tag/latest

At startup, choose your workspace tabs, then continue the last workspace, open a project/sketch, or create a new project. Choose the sketch file count when creating a project. Multiple .ino files share one Arduino program; setup() and loop() belong in main.ino.

File > Save Project saves an .ideproj file containing all sketch files, open file tabs, selected workspace tabs, and the visualization. File > New / Open Project opens it later. Ctrl+S saves the whole project when it contains multiple files.

Visualization opens in a separate window from the top bar or Window menu. Build from code creates a diagram from all project files; parts and wiring can also be edited there. Save project in the Visualization window saves through its editor window.

Boards Manager and Library Manager are in Tools. View > Choose Workspace Tabs changes the chosen tabs later.

The interface has a simpler Explorer, neutral dark colors, consistent spacing, and a quieter status bar. Explorer snippets have been removed.

The top bar combines the app icon, IDE-beta title, and File/Edit menus. Russo One is bundled for offline use, with its license in source/fonts/OFL-RussoOne.txt.
The unused gap below the top bar has been removed.

Fixed build and upload buttons staying disabled after errors, isolated temporary sketch folders for builds in multiple windows, and validation of incoming pin reports.

Existing projects, settings, and downloaded Arduino tools are reused from the previous app data folder.

Connect your Arduino and upload with Auto pin readings enabled for live pin readings and supported LCD print reporting.
