# Testing Beta 21 on the real computers

[← Checklist](rust-checklist.md)

The last check before the Rust app (Beta 21) can be released: a look through the app and a real Arduino Uno test on the owner's computers. Everything else already passes on GitHub.

The Arduino is connected to the Linux PC. The Windows PC has none.

## Rules

- Work on branch `claude/tender-bohr-6upqld`. Never push to `main`: that publishes a release.
- Never use the real app profile. Start the test app with its own empty profile folder, as shown below.
- Back up the Arduino's program before the test and put it back afterwards. Both copies must match byte for byte.
- Save any work and close Beta 20 first, so it does not hold the Arduino's port. Leave it installed. Its update to Beta 21 is tested after the release.
- A person may have to click through the app and unplug the cable. Ask them for one thing at a time, in plain words. Do not tick anything that nobody saw work.

## 1. Get the test build

In the shared folder, get the branch if it is not there yet:

```bash
git clone -b claude/tender-bohr-6upqld https://github.com/misterlikyy/Homebrew_IDE.git
```

Download the build from GitHub run 53198608629, which passed every check, into a folder outside the repository:

```bash
gh run download 53198608629 -R misterlikyy/Homebrew_IDE -n linux-x64 -D beta21
```

On Windows use `-n windows-x64` and take `IDE-beta.exe` out of `IDE-beta.zip`. Without `gh`, open the run page on GitHub while signed in and download `linux-x64` or `windows-x64` under **Artifacts**.

## 2. Back up the Arduino (Linux PC only)

Find the board with `ls /dev/ttyACM* /dev/ttyUSB*`, then read its program twice and compare. `avrdude` came with the Uno support; find it with `find ~/.arduino15 -name avrdude -type f`. Its `avrdude.conf` is in the `etc` folder beside `bin`. Replace `/dev/ttyACM0` if the board has another name.

```bash
avrdude -C <avrdude.conf> -p atmega328p -c arduino -P /dev/ttyACM0 -b 115200 -U flash:r:uno-before.hex:i
avrdude -C <avrdude.conf> -p atmega328p -c arduino -P /dev/ttyACM0 -b 115200 -U flash:r:uno-before-2.hex:i
cmp uno-before.hex uno-before-2.hex
```

Do not continue unless `cmp` prints nothing and the file is not empty. Keep the backup outside the repository, in a folder of its own. Never overwrite an older backup.

## 3. Start the test app with an empty profile

```bash
chmod +x beta21/IDE-beta-linux-x86_64.AppImage
mkdir -p beta21/profile
P="$PWD/beta21/profile"; XDG_CONFIG_HOME="$P" XDG_DATA_HOME="$P" XDG_CACHE_HOME="$P" beta21/IDE-beta-linux-x86_64.AppImage
```

Use the same command to open it again, so it finds the same test project.

On Windows, in a PowerShell window used only for this test:

```powershell
$test = (New-Item -ItemType Directory -Force "$env:TEMP\ide-beta21-test").FullName
$env:APPDATA = $test
$env:ARDUINO_DIRECTORIES_DATA = "$test\Arduino15"
$env:ARDUINO_DIRECTORIES_DOWNLOADS = "$test\Arduino15\staging"
$env:ARDUINO_DIRECTORIES_USER = "$test\Arduino"
.\IDE-beta.exe
```

The `ARDUINO_DIRECTORIES_` lines keep the upload tools out of the folder shared with the Arduino IDE. Without them, Uno support that is already installed there is found and its download is not tested.

The app must open with no projects. If the owner's own projects are there, it is using the real profile: close it and stop. **Help → About IDE-beta** must show interface build `2027010202`.

## 4. What to check

Both computers:

- [ ] Every menu, the Code, Dashboard, Board, Serial Monitor and Serial Log views, in dark and light theme, in a big and a small window. It should look like Beta 20.
- [ ] New project, edit, close the app, open it again: the change is still there.
- [ ] **Tools → Set Up Upload Tools** installs arduino-cli and Uno support.
- [ ] **File → Load Example Sketch**, then **Run → Build**: it builds and shows the sketch size.

Linux PC only, with the Arduino:

- [ ] **Connect Arduino**: the port picker shows the Uno and it connects.
- [ ] Upload the example sketch: it uploads, then live readings show in the Serial Monitor and the Dashboard.
- [ ] **Run → Download Firmware from Board** saves a `.hex` and opens it in the viewer.
- [ ] Unplug the Arduino, plug it back in: the app notices both and connects again.
- [ ] Minimise the window for 2 minutes with the board sending: on return, the readings kept coming in.

## 5. Put the Arduino back

Do this even if a check failed. Close the app, then write the backup back and check it:

```bash
avrdude -C <avrdude.conf> -p atmega328p -c arduino -P /dev/ttyACM0 -b 115200 -D -U flash:w:uno-before.hex:i
avrdude -C <avrdude.conf> -p atmega328p -c arduino -P /dev/ttyACM0 -b 115200 -U flash:r:uno-after.hex:i
cmp uno-before.hex uno-after.hex
```

If they differ, keep every file and tell the owner. Do not call it restored.

## 6. Report

Tick what passed in the [checklist](rust-checklist.md) under **Needs a person**, write down anything that failed with what happened, then commit and push to `claude/tender-bohr-6upqld`. The boxes there name both systems; tick one only when both are done, otherwise note which computer passed. Delete the test profile folder.
