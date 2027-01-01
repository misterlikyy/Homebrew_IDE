//! Building, uploading, and the Boards and Library Managers, all through arduino-cli.
use crate::{firmware, process::{self, Output}, project, serial, web, App};
use regex::Regex;
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{atomic::{AtomicBool, AtomicUsize, Ordering}, Mutex},
    time::Duration,
};

const UNO: &str = "arduino:avr:uno";
const BUSY: &str = "Another board operation is running. Wait for it to finish.";
const NO_PORT: &str = "Could not find the serial port of your Arduino. Plug it in and press Connect Arduino first, so the app can see which port it is on.";
/// USB makers of Arduino boards and of the serial chips on compatible boards.
const ARDUINO_LIKE: [u64; 6] = [0x2341, 0x2a03, 0x1a86, 0x0403, 0x10c4, 0x067b];
const ADDRESSES: &str = "board_manager.additional_urls";

#[derive(Default)]
pub struct Arduino {
    /// An update must not interrupt a build, upload or tool install.
    runs: AtomicUsize,
    board: AtomicBool,
    last_port: Mutex<String>,
    boards_indexed: AtomicBool,
    libraries_indexed: AtomicBool,
}
struct Busy<'a>(&'a AtomicBool);
impl Drop for Busy<'_> { fn drop(&mut self) { self.0.store(false, Ordering::SeqCst) } }

fn fail(message: impl Into<String>) -> Value { json!({ "ok": false, "error": message.into() }) }
fn managers_missing() -> Value { json!({ "ok": false, "needInstall": true, "error": "The Boards Manager and Library Manager need the free Arduino tool arduino-cli, which is not installed on this computer." }) }

/// arduino-cli can print notices around its JSON.
fn parse_json(text: &str) -> Value {
    serde_json::from_str(text).ok().or_else(|| {
        let (start, end) = (text.find(['[', '{'])?, text.rfind([']', '}'])?);
        serde_json::from_str(text.get(start..=end)?).ok()
    }).unwrap_or(Value::Null)
}
/// Older and newer versions of arduino-cli wrap their lists differently.
fn list<'a>(value: &'a Value, name: &str) -> &'a [Value] { value.as_array().or_else(|| value[name].as_array()).map_or(&[], Vec::as_slice) }
fn first<'a>(values: &[&'a Value]) -> &'a str { values.iter().filter_map(|value| value.as_str()).find(|text| !text.is_empty()).unwrap_or("") }
fn last_key(value: &Value) -> &str { value.as_object().and_then(|map| map.keys().next_back()).map_or("", String::as_str) }

fn cores(value: &Value) -> Vec<Value> {
    list(value, "platforms").iter().map(|core| {
        let releases = &core["releases"];
        let latest = match first(&[&core["latest_version"], &core["latest"]]) { "" => last_key(releases), version => version };
        let installed = first(&[&core["installed_version"], &core["installed"]]);
        let release = [latest, installed].into_iter().map(|version| &releases[version]).find(|release| release.is_object()).unwrap_or(&Value::Null);
        let boards = release["boards"].as_array().or_else(|| core["boards"].as_array());
        json!({ "id": core["id"], "name": first(&[&core["name"], &release["name"], &core["id"]]), "maintainer": first(&[&core["maintainer"]]), "latest": latest, "installed": installed,
            "boards": boards.into_iter().flatten().take(12).map(|board| board["name"].clone()).collect::<Vec<_>>() })
    }).collect()
}
fn libraries(value: &Value) -> Vec<Value> {
    value["libraries"].as_array().into_iter().flatten().map(|library| {
        let (latest, releases) = (&library["latest"], &library["releases"]);
        let version = match first(&[&latest["version"]]) { "" => last_key(releases), version => version };
        let release = if releases[version].is_object() { &releases[version] } else { latest };
        let text = |name: &str| first(&[&release[name], &latest[name]]).to_string();
        json!({ "name": library["name"], "latest": version, "author": text("author"), "sentence": text("sentence"), "paragraph": text("paragraph") })
    }).collect()
}
fn installed_libraries(value: &Value) -> Vec<Value> {
    list(value, "installed_libraries").iter().map(|entry| {
        let library = if entry["library"].is_object() { &entry["library"] } else { entry };
        json!({ "name": library["name"], "version": first(&[&library["version"]]), "includes": if library["provides_includes"].is_array() { library["provides_includes"].clone() } else { json!([]) },
            "author": first(&[&library["author"]]), "sentence": first(&[&library["sentence"]]) })
    }).collect()
}
fn detected_ports(value: &Value) -> Vec<Value> {
    let id = |text: &Value| text.as_str().and_then(|text| u32::from_str_radix(text.trim_start_matches("0x").trim_start_matches("0X"), 16).ok());
    list(value, "detected_ports").iter().filter_map(|entry| {
        let port = if entry["port"].is_object() { &entry["port"] } else { entry };
        let address = port["address"].as_str().filter(|address| !address.is_empty() && port["protocol"] == "serial")?;
        let boards = entry["matching_boards"].as_array().or_else(|| entry["boards"].as_array());
        let board = boards.and_then(|boards| boards.first()).map_or("", |board| first(&[&board["name"]]));
        Some(json!({ "address": address, "board": board, "vid": id(&port["properties"]["vid"]), "pid": id(&port["properties"]["pid"]) }))
    }).collect()
}
fn found(pattern: &str, text: &str) -> bool { Regex::new(pattern).unwrap().is_match(text) }
fn upload_hint(out: &str) -> &'static str {
    if cfg!(target_os = "linux") && found("(?i)permission denied|access is denied", out) { return "Linux denied access to the Arduino port. Check your account\u{2019}s serial-port group permissions using the Linux setup instructions in the README." }
    if found("(?i)can't open device|access is denied|permission denied|busy", out) { return "The port is busy. Close the Arduino IDE, any other serial monitor and other windows of this app that use the board, then try again." }
    if found("(?i)not in sync|stk500|programmer is not responding", out) { return "The board did not answer. Check that it is an Arduino Uno, and try pressing the reset button on the board just before uploading." }
    "Upload failed. Read the messages above for the reason."
}

impl App {
    fn cli_folder(&self) -> PathBuf { self.profile.join("arduino-cli") }
    /// The copy this app installed, or the one on the PATH.
    fn cli(&self) -> PathBuf {
        let local = self.cli_folder().join(if cfg!(windows) { "arduino-cli.exe" } else { "arduino-cli" });
        if local.exists() { local } else { "arduino-cli".into() }
    }
    fn run(&self, args: &[&str], line: &mut dyn FnMut(&str)) -> Output { self.run_tool(&self.cli(), args, None, None, line) }
    fn run_tool(&self, program: &Path, args: &[&str], folder: Option<&Path>, timeout: Option<Duration>, line: &mut dyn FnMut(&str)) -> Output {
        self.arduino.runs.fetch_add(1, Ordering::SeqCst);
        let output = process::run(program, args, folder, timeout, line);
        self.arduino.runs.fetch_sub(1, Ordering::SeqCst);
        output
    }
    fn quiet(&self, args: &[&str]) -> Output { self.run(args, &mut |_| {}) }
    fn json(&self, args: &[&str]) -> Value { let output = self.quiet(args); parse_json(if output.so.is_empty() { &output.out } else { &output.so }) }
    pub fn is_busy(&self) -> bool { self.arduino.board.load(Ordering::SeqCst) || self.arduino.runs.load(Ordering::SeqCst) > 0 }
    pub fn board_is_busy(&self) -> bool { self.arduino.board.load(Ordering::SeqCst) }
    fn start_board(&self) -> Option<Busy<'_>> { (!self.arduino.board.swap(true, Ordering::SeqCst)).then_some(Busy(&self.arduino.board)) }
    pub fn prefer_port(&self, name: &str) { *self.arduino.last_port.lock().unwrap() = name.into() }

    /// The version of arduino-cli when it is installed.
    fn cli_version(&self) -> Option<String> { let output = self.quiet(&["version"]); (output.code == 0).then(|| output.out.lines().next().unwrap_or("").to_string()) }
    fn has_core(&self, core: &str) -> bool { self.quiet(&["core", "list"]).out.contains(core) }

    pub fn check_tools(&self) -> Value {
        match self.cli_version() { None => json!({ "found": false }), Some(version) => json!({ "found": true, "version": version, "hasAvr": self.has_core("arduino:avr") }) }
    }
    fn missing_tools(&self, board: &str) -> Option<Value> {
        let missing = |error: &str| Some(json!({ "ok": false, "needInstall": true, "error": error }));
        if self.cli_version().is_none() { return missing("Building and uploading need the free Arduino tool arduino-cli, which is not installed on this computer.") }
        let core = board.split(':').take(2).collect::<Vec<_>>().join(":");
        if self.has_core(&core) { return None }
        if core == "arduino:avr" { return missing("Building and uploading need the Arduino Uno support package, which is not installed yet.") }
        Some(fail(format!("The board package {core} is not installed. Open Tools, Boards Manager and install it first.")))
    }

    /// Downloads arduino-cli from arduino.cc when it is missing, then installs the Uno support.
    pub fn install_tools(&self, window: &str) -> Value {
        self.arduino.runs.fetch_add(1, Ordering::SeqCst);
        let result = self.try_install(window);
        self.arduino.runs.fetch_sub(1, Ordering::SeqCst);
        result.unwrap_or_else(|error| fail(format!("Install failed: {error}")))
    }
    fn try_install(&self, window: &str) -> Result<Value, String> {
        let mut send = |line: &str| self.output(window, line);
        if self.cli_version().is_none() {
            send("Downloading arduino-cli from arduino.cc (about 30 MB)\u{2026}");
            let file = if cfg!(windows) { "Windows_64bit.zip" } else { "Linux_64bit.tar.gz" };
            let response = web::client(Some(Duration::from_secs(900)), true).get(format!("https://downloads.arduino.cc/arduino-cli/arduino-cli_latest_{file}")).send().map_err(|_| "the download could not start. Check your internet connection")?;
            if !response.status().is_success() { return Err(format!("the download failed (HTTP {})", response.status().as_u16())) }
            let data = response.bytes().map_err(|_| "the download was interrupted")?;
            send("Unpacking\u{2026}");
            fs::create_dir_all(self.cli_folder()).map_err(|error| error.to_string())?;
            unpack(&data, &self.cli_folder())?;
            send("arduino-cli is installed.");
        }
        // Keep an already-installed Uno core. Reinstalling it on every setup click wastes time
        // and can look like the app forgot the previous download.
        if found(r"(?m)arduino:avr\s+\S+", &self.quiet(&["core", "list"]).out) {
            send("Arduino Uno support is already installed.");
            return Ok(json!({ "ok": true, "alreadyInstalled": true }));
        }
        send("Downloading Arduino Uno support. This can take a few minutes\u{2026}");
        if self.run(&["core", "update-index"], &mut send).missing { return Ok(fail("arduino-cli could not be started after installing it.")) }
        let installed = self.run(&["core", "install", "arduino:avr"], &mut send).code == 0;
        Ok(if installed { json!({ "ok": true }) } else { fail("The Uno support package did not install. Check your internet connection and try again.") })
    }

    pub fn compile(&self, window: &str, files: &Value, board: &Value) -> Result<Value, String> {
        let board = board.as_str().unwrap_or(UNO);
        if let Some(missing) = self.missing_tools(board) { return Ok(missing) }
        let (_keep, folder) = project::write_sketch(files)?;
        self.build(window, board, &folder)?;
        Ok(json!({ "ok": true }))
    }
    fn build(&self, window: &str, board: &str, folder: &Path) -> Result<(), String> {
        self.output(window, "Compiling\u{2026}");
        let result = self.run(&["compile", "--warnings", "more", "--fqbn", board, &folder.to_string_lossy()], &mut |line| self.output(window, line));
        if result.code == 0 { Ok(()) } else { Err("Build failed. See Problems for the details.".into()) }
    }
    pub fn upload(&self, window: &str, files: &Value, board: &Value) -> Result<Value, String> {
        let _busy = self.start_board().ok_or(BUSY)?;
        let board = board.as_str().unwrap_or(UNO);
        if let Some(missing) = self.missing_tools(board) { return Ok(missing) }
        let (_keep, folder) = project::write_sketch(files)?;
        self.output(window, "Looking for the Arduino\u{2026}");
        let port = self.pick_port(window).ok_or(NO_PORT)?;
        self.serial.close(window, None);
        if self.serial.in_use(&port) { return Err("Disconnect this board in the other app window before uploading.".into()) }
        self.output(window, &format!("Using port {port}"));
        self.build(window, board, &folder)?;
        self.output(window, &format!("Uploading to {port}\u{2026}"));
        let result = self.run(&["upload", "-p", &port, "--fqbn", board, &folder.to_string_lossy()], &mut |line| self.output(window, line));
        if result.code != 0 { return Err(upload_hint(&result.out).into()) }
        let next = Regex::new(r"(?i)New upload port:\s*([^\s(]+)").unwrap().captures(&result.out).map_or(port, |found| found[1].to_string());
        self.prefer_port(&next);
        Ok(json!({ "ok": true, "port": next }))
    }

    pub fn read_firmware(&self, window: &str, board: &Value) -> Result<Value, String> {
        if board.as_str().unwrap_or(UNO) != UNO { return Err("Select Arduino Uno first. Firmware download currently supports the classic Uno (ATmega328P).".into()) }
        let _busy = self.start_board().ok_or(BUSY)?;
        if let Some(missing) = self.missing_tools(UNO) { return Ok(missing) }
        let Some(file) = self.save_dialog(window, "Save compiled firmware backup", Path::new("Uno-firmware.hex"), "Intel HEX firmware (not Arduino source)", &["hex"]) else { return Ok(json!({ "ok": false, "cancelled": true })) };
        let Some(port) = self.pick_port(window) else { return Ok(json!({ "ok": false, "cancelled": true, "error": NO_PORT })) };
        self.firmware_to(window, &file, &port).map_err(|error| if error.starts_with("The ") || error.starts_with("Could") || error.starts_with("Firmware") { error } else { format!("Could not download firmware: {error}") })
    }
    fn firmware_to(&self, window: &str, file: &Path, port: &str) -> Result<Value, String> {
        self.output(window, "Finding the installed Uno firmware reader\u{2026}");
        let properties = self.quiet(&["board", "details", "--fqbn", UNO, "--show-properties=expanded"]);
        if properties.code != 0 { return Err("Could not read the Uno tool settings. Check your installed Uno board package.".into()) }
        let reader = firmware::read_command(&properties.so, port)?;
        if !reader.command.exists() || !reader.config.exists() { return Err("The Uno firmware reader is missing. Reinstall Arduino AVR Boards from Tools \u{2192} Boards Manager.".into()) }
        let folder = tempfile::Builder::new().prefix("ide-firmware-").tempdir().map_err(|error| error.to_string())?;
        self.output(window, &format!("Reading compiled firmware from {port}. The board will reset; its flash will not be changed."));
        let args: Vec<&str> = reader.args.iter().map(String::as_str).collect();
        let result = self.run_tool(&reader.command, &args, Some(folder.path()), Some(Duration::from_secs(60)), &mut |line| self.output(window, line));
        if result.code != 0 {
            return Err(if found("(?i)timed out", &result.out) { "The board read timed out. Check the port and Uno bootloader, then try again.".into() }
                else { format!("Firmware download failed. {}", upload_hint(&result.out).replace("Upload failed.", "Read the messages above.").replace("before uploading", "before downloading firmware")) });
        }
        let text = project::read(&folder.path().join("firmware.hex"))?;
        let bytes = firmware::validate_hex(&text)?;
        fs::write(file, &text).map_err(|error| error.to_string())?;
        self.output(window, &format!("Saved {bytes} bytes to {}. This contains compiled flash, not the original .ino source. EEPROM is not included.", file.display()));
        Ok(json!({ "ok": true, "path": file, "text": text, "bytes": bytes, "port": port }))
    }

    /// Port and board names: arduino-cli knows the boards, the system knows the ports without it.
    pub fn all_ports(&self) -> Vec<Value> {
        let output = self.run_tool(&self.cli(), &["board", "list", "--format", "json"], None, Some(Duration::from_secs(5)), &mut |_| {});
        let found = detected_ports(&parse_json(&output.so));
        if found.is_empty() { serial::ports().into_iter().filter(|port| !port["vid"].is_null()).collect() } else { found }
    }
    fn pick_port(&self, window: &str) -> Option<String> {
        let ports = self.all_ports();
        let last = self.arduino.last_port.lock().unwrap().clone();
        if !last.is_empty() && (ports.is_empty() || ports.iter().any(|port| port["address"] == last.as_str())) { return Some(last) }
        let text = |port: &Value, name: &str| port[name].as_str().unwrap_or("").to_string();
        let likely: Vec<_> = ports.iter().filter(|port| !text(port, "board").is_empty() || port["vid"].as_u64().is_some_and(|id| ARDUINO_LIKE.contains(&id))).collect();
        let pool = if likely.is_empty() { ports.iter().collect() } else { likely };
        if pool.len() < 2 { return pool.first().map(|port| text(port, "address")) }
        let mut buttons: Vec<_> = pool.iter().map(|port| match text(port, "board") { board if board.is_empty() => text(port, "address"), board => format!("{} ({board})", text(port, "address")) }).collect();
        buttons.push("Cancel".into());
        let choice = self.ask(window, "Which port is your Arduino?", "", &buttons, 0);
        pool.get(choice).map(|port| text(port, "address"))
    }

    pub fn search(&self, kind: &Value, query: &Value) -> Value {
        if self.cli_version().is_none() { return managers_missing() }
        let query = query.as_str().unwrap_or("").trim();
        if kind == "core" {
            if !self.arduino.boards_indexed.swap(true, Ordering::SeqCst) { self.quiet(&["core", "update-index"]); }
            let mut args = vec!["core", "search"];
            if !query.is_empty() { args.push(query) }
            args.extend(["--format", "json"]);
            return json!({ "ok": true, "items": cores(&self.json(&args)).into_iter().take(120).collect::<Vec<_>>() });
        }
        if query.chars().count() < 2 { return json!({ "ok": true, "items": [] }) }
        if !self.arduino.libraries_indexed.swap(true, Ordering::SeqCst) { self.quiet(&["lib", "update-index"]); }
        json!({ "ok": true, "items": libraries(&self.json(&["lib", "search", query, "--format", "json"])).into_iter().take(80).collect::<Vec<_>>() })
    }
    pub fn installed(&self) -> Value {
        if self.cli_version().is_none() { return managers_missing() }
        json!({ "ok": true, "cores": cores(&self.json(&["core", "list", "--format", "json"])), "libs": installed_libraries(&self.json(&["lib", "list", "--format", "json"])) })
    }
    pub fn package(&self, window: &str, verb: &str, kind: &Value, key: &Value) -> Value {
        if self.cli_version().is_none() { return managers_missing() }
        let result = self.run(&[if kind == "core" { "core" } else { "lib" }, verb, key.as_str().unwrap_or("")], &mut |line| self.output(window, line));
        if result.code == 0 { json!({ "ok": true }) } else { fail("That did not work. Read the messages above for the reason.") }
    }
    pub fn boards(&self) -> Value {
        if self.cli_version().is_none() { return managers_missing() }
        let found = self.json(&["board", "listall", "--format", "json"]);
        json!({ "ok": true, "boards": list(&found, "boards").iter().filter(|board| !first(&[&board["fqbn"]]).is_empty()).map(|board| json!({ "name": board["name"], "fqbn": board["fqbn"] })).collect::<Vec<_>>() })
    }
    pub fn addresses(&self, window: &str, action: &Value, url: &Value) -> Value {
        if self.cli_version().is_none() { return managers_missing() }
        let url = url.as_str().unwrap_or("").trim();
        if action == "add" && (url.starts_with("http://") || url.starts_with("https://")) {
            self.quiet(&["config", "add", ADDRESSES, url]);
            self.output(window, "Updating the list of boards\u{2026}");
            self.run(&["core", "update-index"], &mut |line| self.output(window, line));
            self.arduino.boards_indexed.store(true, Ordering::SeqCst);
        }
        if action == "remove" && !url.is_empty() { self.quiet(&["config", "remove", ADDRESSES, url]); }
        let output = self.quiet(&["config", "get", ADDRESSES]);
        let mut urls: Vec<String> = Vec::new();
        for found in Regex::new(r#"https?://[^\s\]\[,'"]+"#).unwrap().find_iter(if output.so.is_empty() { &output.out } else { &output.so }) {
            if !urls.iter().any(|known| known == found.as_str()) { urls.push(found.as_str().into()) }
        }
        json!({ "ok": true, "urls": urls })
    }
}

#[cfg(windows)]
fn unpack(data: &[u8], folder: &Path) -> Result<(), String> {
    zip::ZipArchive::new(std::io::Cursor::new(data)).and_then(|mut archive| archive.extract(folder)).map_err(|error| error.to_string())
}
#[cfg(unix)]
fn unpack(data: &[u8], folder: &Path) -> Result<(), String> {
    tar::Archive::new(flate2::read::GzDecoder::new(data)).unpack(folder).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn answers_of_old_and_new_arduino_cli() {
        let new = parse_json("notice\n{\"platforms\":[{\"id\":\"arduino:avr\",\"maintainer\":\"Arduino\",\"installed_version\":\"1.8.6\",\"latest_version\":\"1.8.7\",\"releases\":{\"1.8.6\":{\"name\":\"old\"},\"1.8.7\":{\"name\":\"Arduino AVR Boards\",\"boards\":[{\"name\":\"Arduino Uno\"}]}}}]}\n");
        assert_eq!(cores(&new)[0], json!({ "id": "arduino:avr", "name": "Arduino AVR Boards", "maintainer": "Arduino", "latest": "1.8.7", "installed": "1.8.6", "boards": ["Arduino Uno"] }));
        assert_eq!(cores(&json!([{ "id": "a:b", "name": "B", "latest": "2", "installed": "1", "boards": [{ "name": "X" }] }]))[0]["boards"], json!(["X"]));
        assert_eq!(libraries(&json!({ "libraries": [{ "name": "Servo", "releases": { "1.0": {}, "1.2": { "author": "A", "sentence": "S" } } }] }))[0], json!({ "name": "Servo", "latest": "1.2", "author": "A", "sentence": "S", "paragraph": "" }));
        assert_eq!(installed_libraries(&json!({ "installed_libraries": [{ "library": { "name": "Servo", "version": "1.2" } }] }))[0]["version"], "1.2");
        let ports = detected_ports(&json!({ "detected_ports": [{ "matching_boards": [{ "name": "Arduino Uno" }], "port": { "address": "COM5", "protocol": "serial", "properties": { "vid": "0x1A86", "pid": "0x7523" } } }, { "port": { "address": "10.0.0.2", "protocol": "network" } }] }));
        assert_eq!(ports, [json!({ "address": "COM5", "board": "Arduino Uno", "vid": 0x1a86, "pid": 0x7523 })]);
        assert!(cores(&Value::Null).is_empty() && parse_json("nothing").is_null());
    }
    #[test]
    fn upload_problems_are_explained() {
        assert!(upload_hint("avrdude: stk500_getsync(): not in sync").contains("did not answer"));
        assert!(upload_hint("can't open device \"COM5\"").contains("busy"));
        assert!(upload_hint("something else").contains("Upload failed"));
    }
}
