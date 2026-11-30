# Collaborate on code

[← Guides](README.md) · [Server setup](../server/README.md)

> No public online server is provided. Use your own server; option 1 is for your local network.

## Host: share your project

1. [Set up the server](../server/README.md) on a Linux PC. Keep it on and connect both PCs to the same local network.
2. Open **Share project → Host a project** in IDE-beta and enter your display name.
3. Enter the **Address for all PCs** from setup or `CONNECT.txt`, for example `http://192.168.1.50:1234`. Use this address on the host PC too.
4. Choose **Continue — check connection**. The app checks your server and opens step 2. Enter the private creation key, then choose **Share this project**. Use **Back** to change the address.
5. Choose **Editor** or **Viewer**, then **Copy invitation**. Send everything copied to your collaborator.

Your name and last working server address are remembered. Private keys and invitations are not saved as settings. **Connection options** contains same-PC testing and HTTPS internet mode. The normal choice is PCs on the same network.

Updated servers issue **27-character guest codes** (`IDE2.…`). **Copy invitation** includes the server address on the line above the code, so the guest can paste both at once. If sending just the code, also send the server address. Owner recovery codes stay full length. **Full invitations for older apps** remains available.

If you still see long codes, update the server ZIP in its existing folder while keeping `.env`, then rerun setup. For an existing session, its owner can use **Replace guest invitations** to issue short codes; this disconnects guests and invalidates their old codes. New sessions on an updated server use short codes automatically. Older servers and `IDE1` invitations still work with the updated app.

The creation key is checked when creating the session. Guests do not need it. To find it again on the server, run `bash server.sh key` in its folder.

## Guest: join the project

1. Open **Share project → Join a project**, enter your name and paste the whole invitation.
2. Choose **Join project**. The app checks the server and invitation automatically, then asks before switching workspaces. Your current workspace is backed up.

That is all guests need: no server installation and no creation key. If you have only a short code, open **Server address and connection options** and enter the address from your host. A remembered address is shown explicitly so you can check it. Failed checks keep your invitation and workspace intact.

**Have an older localhost invitation?** Connection options opens automatically. Replace **Connect to this server** with the host’s LAN address, then join. The room and access code stay unchanged; this works if the session still exists on that server. Confirm **I am joining on the PC that runs the server** only when that is true. Hosts should reopen the session through its LAN address before copying invitations for another PC.

## While you work together

The session shows its connection state, participants and Arduino status. **Dashboard**, **Board**, **Monitor** and **Visualization** open the shared views. The owner chooses whether to enable **Share my Arduino with editors**. An editor’s uploads and serial commands then run on the owner’s PC; viewers can only watch.

**Connection details and Arduino help** contains diagnostics and server update instructions. **Invitation details and owner recovery** contains full invitations and the private recovery code. **Manage this session** contains invitation replacement and ending the session. Leaving keeps a local copy; save the owner recovery code before leaving if you want to reopen the same session.

## If it does not connect

On the **guest PC**, open the server address followed by `/health`, such as `http://192.168.1.50:1234/health`.

| What you see | What to do |
| --- | --- |
| `"ok":true` | The server is reachable from this PC. Check the invitation address. If the app says the invitation expired or is invalid, ask the owner for a current code. |
| Page will not load | Keep the server PC on; check its LAN IP, the shared network and the host firewall. Run the server status check in the [hosting guide](../source/hosting/linux/README.md#check-or-manage-the-server). |
| Server page opens but `/health` works only on the host | Check network/firewall access from the guest PC. A healthy Docker container alone does not prove other PCs can reach it. |
| `404` at the address without `/health` | Older server packages have no homepage. Use `/health`; updating the server adds a friendly homepage. |
| `No such file or directory` for a server script | Open a terminal in the extracted server folder. Older Mint packages may lack newer scripts; use the fallback commands in the hosting guide. |
| Health works, but the app keeps reconnecting | Check the exact app error. The invitation must be valid, and the network/proxy must allow the WebSocket connection. Update both apps if needed. |

**Why localhost caused trouble:** `localhost`, `127.0.0.1` and the `127.0.0.0` alias refer to the PC using them. They do not point guests to the host. Choose **Only on this PC** only when the app and server really run on one computer. For internet sharing, configure your own HTTPS server and choose **Over the internet with HTTPS**.

If your host’s LAN IP changes, check `CONNECT.txt` against `hostname -I` or run the server status command again. Enter the current address when joining. A DHCP reservation in your router can keep the host’s address stable.

## Share the host Arduino and live views

**Share my Arduino is greyed out or will not enable?** Read the message beside it. A disconnected session must reconnect first. A server that has not reported hardware-sharing support needs its own update; updating the app alone does not update the server. Use **Check Arduino sharing support** in the app. On a supported server, the checkbox briefly waits for server confirmation before showing sharing as active.

On the Linux server, run `bash server.sh update` in its existing folder. If that command is missing in an older package, use the [older-server update command](../source/hosting/linux/README.md#upgrade-an-existing-mint-server), or replace the ZIP files in the same folder while keeping `.env`, then rerun setup. The server rebuild briefly interrupts collaboration; the app reconnects afterward.

Update both apps and the server package first. The **Arduino host is the session owner’s IDE PC**, which can be Windows or Linux. It is separate from the Linux collaboration server; they can run on the same PC or on different PCs.

1. Plug the Arduino into the owner’s PC. Select its board and port there, install its upload tools/libraries if needed, and connect it.
2. In the owner’s **Share project** session, enable **Share my Arduino with editors**. This grants editors permission to build/upload on this PC and send Arduino serial commands. Only one owner window can host hardware at a time.
3. On a guest PC, use **Build** or **Upload** normally. The host compiles and uploads the shared code snapshot from when you requested it. Progress, errors and the result appear in the shared output. The guest does not need a local Arduino or upload tools.
4. Use **Dashboard**, **Board**, **Monitor** or **Visualization** in Share project to open the views you need. They show the host’s real serial readings, pin reports and last uploaded program. Visualization components, positions and pin assignments are shared with the project; each person keeps their own window layout and zoom.
5. Editors can send commands in Monitor and connect/disconnect the host’s serial monitor. **Viewers can watch, but cannot upload, send commands or edit the visualization.** Board/port selection, library installation, firmware backup and the hardware self-test stay on the host PC.

The host app must stay open and connected to the session. If sharing stops or a connection is lost, the Dashboard labels retained readings as last received data. Upload requests are not replayed automatically after reconnection. A host upload already in progress may finish, so check the output before requesting another. Simultaneous hardware jobs are refused rather than queued.

The host reconnects its serial monitor after upload. Live data needs a sketch that sends serial output or the app’s automatic Uno readings. Recent serial history and output are relayed for people joining later; live readings and jobs are temporary server memory. The shared code and visualization remain saved with the session. Keep a local project backup as usual.

<details>
<summary>Permissions, recovery and limits</summary>

Use **Share project** in the top bar to create a private session or join with an invitation code. Editors can work on code and files together, with coloured cursors and participant names. Viewers can read the project. Concurrent edits merge, and an open app reconnects after a temporary connection loss.

The owner gets separate editor, viewer, and private owner-recovery codes, and can replace guest invitations or end the session. Code and visualization are saved on the collaboration server. Each person keeps their own open tabs, layout and zoom. Host Arduino access is off until the owner enables it and is limited to the connected session’s editors; viewers remain read-only.

**Public server status: there is currently no public online collaboration server operated by this project.** Collaboration uses your own server. The default setup, option **1**, is for PCs on the same local network; it does not configure internet access.

Download the [Linux server setup ZIP](https://github.com/misterlikyy/Homebrew_IDE/releases/download/latest/IDE-beta-collaboration-server-linux.zip), extract it on **Ubuntu, Debian, Fedora or Linux Mint**, and run `bash setup-server.sh`. See the [Linux hosting guide](../source/hosting/linux/README.md) for setup, status checks, firewall instructions and optional internet hosting. The old Mint ZIP link and `setup-mint.sh` remain compatibility shortcuts.

Invitations grant access to anyone who has them. Credentials stay in app memory and are not included in `.ideproj` files; keep your owner recovery code if you want to reopen the same session later. Local drafts are backed up before joining, and **Open recovered local draft** can restore a draft after leaving. Project limits are 100 files, 256 KB per file, 1 MB of current text, and 12 connected participants. Server storage is readable by its administrator; transport uses HTTPS for public servers.


</details>
