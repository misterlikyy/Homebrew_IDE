//! Finds a newer release, downloads it, checks it and puts it in place.
//!
//! A running Windows app cannot be replaced. The downloaded copy is therefore started with
//! IDE_UPDATE_TARGET set: it takes the place of the old file once that is closed and opens it.
//! Beta 20 starts this version the same way, so these names must not change.
use crate::{process, web, App};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    env, fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{atomic::{AtomicBool, Ordering}, Arc, Mutex},
    time::{Duration, Instant},
};

pub const TARGET: &str = "IDE_UPDATE_TARGET";
const ARGUMENTS: &str = "IDE_UPDATE_ARGS";
const LEFT_OVER: [&str; 8] = [TARGET, ARGUMENTS, "IDE_UPDATE_PID", "PORTABLE_EXECUTABLE_FILE", "PORTABLE_EXECUTABLE_DIR", "PORTABLE_EXECUTABLE_APP_FILENAME", "ELECTRON_RUN_AS_NODE", "CHROME_DESKTOP"];
const PAGE: &str = "https://github.com/misterlikyy/Homebrew_IDE/releases/tag/latest";
const RELEASE: &str = "https://api.github.com/repos/misterlikyy/Homebrew_IDE/releases/tags/latest";
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

fn feed() -> &'static str { option_env!("IDE_UPDATE_FEED").unwrap_or(RELEASE) } // set only by the update check
fn version() -> &'static str { option_env!("IDE_UPDATE_VERSION").unwrap_or(VERSION) }

#[derive(Clone, Copy, PartialEq, Debug)]
enum Kind { Portable, AppImage, Deb, Rpm, Manual }
impl Kind {
    fn file(self) -> &'static str {
        match self { Kind::Portable | Kind::Manual => "IDE-beta.exe", Kind::AppImage => "IDE-beta-linux-x86_64.AppImage", Kind::Deb => "IDE-beta-linux-amd64.deb", Kind::Rpm => "IDE-beta-linux-x86_64.rpm" }
    }
}
fn can_write_beside(file: &Path) -> bool {
    let probe = PathBuf::from(format!("{}.update-check", file.display()));
    fs::write(&probe, "").and_then(|_| fs::remove_file(&probe)).is_ok()
}
fn install_kind() -> (Kind, PathBuf) {
    let program = env::current_exe().unwrap_or_default();
    if cfg!(windows) { return (if can_write_beside(&program) { Kind::Portable } else { Kind::Manual }, program) }
    if let Some(image) = env::var_os("APPIMAGE").map(PathBuf::from) { return (if can_write_beside(&image) { Kind::AppImage } else { Kind::Manual }, image) }
    let kind = program.parent().filter(|folder| folder.starts_with("/opt")).and_then(|folder| fs::read_to_string(folder.join("resources/package-type")).ok());
    (match kind.as_deref().map(str::trim) { Some("deb") => Kind::Deb, Some("rpm") => Kind::Rpm, _ => Kind::Manual }, program)
}

/// 1.0.0-beta.9 < 1.0.0-beta.10 < 1.0.0
fn parse_version(text: &str) -> Option<[u64; 4]> {
    let (numbers, beta) = match text.split_once("-beta.") { Some((numbers, beta)) => (numbers, beta.parse().ok()?), None => (text, u64::MAX) };
    let parts = numbers.split('.').map(str::parse).collect::<Result<Vec<u64>, _>>().ok()?;
    (parts.len() == 3).then(|| [parts[0], parts[1], parts[2], beta])
}
fn is_newer(candidate: &str, current: &str) -> bool { matches!((parse_version(candidate), parse_version(current)), (Some(a), Some(b)) if a > b) }

struct Download { url: String, size: u64, sha256: String }
/// The release keeps one fixed tag, so its version is on the first line of the notes.
fn read_release(release: &Value, file: &str) -> Result<(String, Option<Download>), String> {
    let version = release["body"].as_str().and_then(|body| body.strip_prefix("IDE-beta ")).and_then(|rest| rest.split_whitespace().next()).filter(|version| parse_version(version).is_some()).ok_or("The latest release has no readable version.")?;
    let asset = release["assets"].as_array().into_iter().flatten().find(|asset| asset["name"] == file);
    let download = asset.and_then(|asset| {
        let sha256 = asset["digest"].as_str()?.strip_prefix("sha256:").filter(|hash| hash.len() == 64 && hash.bytes().all(|digit| digit.is_ascii_hexdigit()))?;
        Some(Download { url: asset["browser_download_url"].as_str()?.into(), size: asset["size"].as_u64().filter(|size| *size > 0)?, sha256: sha256.to_lowercase() })
    });
    Ok((version.into(), download))
}

fn save(mut from: impl Read, file: &Download, target: &Path) -> Result<(), String> {
    let part = PathBuf::from(format!("{}.part", target.display()));
    let result = (|| {
        fs::create_dir_all(target.parent().unwrap())?;
        let (mut out, mut hash, mut size, mut buffer) = (fs::File::create(&part)?, Sha256::new(), 0, vec![0; 65536]);
        loop {
            let count = from.read(&mut buffer)?;
            size += count as u64;
            if count == 0 || size > file.size { break }
            hash.update(&buffer[..count]);
            out.write_all(&buffer[..count])?;
        }
        out.sync_all()?;
        drop(out);
        let digest: String = hash.finalize().iter().map(|byte| format!("{byte:02x}")).collect();
        if size != file.size || digest != file.sha256 { return Err(std::io::Error::other("The download was damaged. It was not installed.")) }
        fs::rename(&part, target)
    })();
    if result.is_err() { let _ = fs::remove_file(&part); }
    result.map_err(|error| error.to_string())
}

/// Copies beside the target and renames, so an interrupted update never leaves half an app.
/// Windows refuses the rename while the old app is still open.
fn replace_file(source: &Path, target: &Path, patience: Duration) -> Result<(), String> {
    let staged = PathBuf::from(format!("{}.new", target.display()));
    let end = Instant::now() + patience;
    let result = fs::copy(source, &staged).and_then(|_| {
        #[cfg(unix)]
        { use std::os::unix::fs::PermissionsExt; fs::set_permissions(&staged, fs::Permissions::from_mode(0o755))? }
        loop {
            match fs::rename(&staged, target) {
                Err(_) if Instant::now() < end => std::thread::sleep(Duration::from_millis(250)),
                result => return result,
            }
        }
    });
    if result.is_err() { let _ = fs::remove_file(&staged); }
    result.map_err(|error| error.to_string())
}

/// The downloaded copy's whole job. Returns a message when the old version stays.
pub fn finish(target: &Path) -> Option<String> {
    let arguments: Vec<String> = env::var(ARGUMENTS).ok().and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_default();
    let problem = env::current_exe().map_err(|error| error.to_string()).and_then(|source| replace_file(&source, target, Duration::from_secs(60))).err();
    let mut next = process::command(target);
    LEFT_OVER.iter().for_each(|name| { next.env_remove(name); });
    if let Some(folder) = target.parent() { next.current_dir(folder); }
    let opened = next.args(arguments).spawn().err().map(|error| format!("IDE-beta could not be reopened: {error}"));
    opened.or(problem.map(|error| format!("The previous version will open again. Close every IDE-beta window before trying once more.\n\n{error}")))
}

/// Starts the new version only after this process has gone: two copies must not open the same workspace.
#[cfg(unix)]
fn open_after_exit(program: &Path) -> Result<(), String> {
    use std::os::unix::process::CommandExt;
    let mut shell = process::command("/bin/sh");
    shell.args(["-c", "while kill -0 \"$1\" 2>/dev/null; do sleep 0.2; done; shift; exec \"$@\"", "sh", &std::process::id().to_string()]).arg(program).args(env::args_os().skip(1)).current_dir("/").process_group(0);
    // Without FUSE the AppImage runs from an unpacked folder, and so must the new one.
    if env::var("APPDIR").is_ok_and(|folder| folder.contains("appimage_extracted_")) { shell.env("APPIMAGE_EXTRACT_AND_RUN", "1"); }
    for name in ["APPIMAGE", "APPDIR", "ARGV0", "OWD"] { shell.env_remove(name); }
    shell.spawn().map(drop).map_err(|error| error.to_string())
}

fn install(kind: Kind, program: &Path, ready: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        let _ = kind;
        let arguments: Vec<String> = env::args().skip(1).collect();
        return process::command(ready).env(TARGET, program).env(ARGUMENTS, serde_json::json!(arguments).to_string()).current_dir(ready.parent().unwrap()).spawn().map(drop).map_err(|error| error.to_string());
    }
    #[cfg(unix)]
    {
        if kind == Kind::AppImage { replace_file(ready, program, Duration::ZERO)?; return open_after_exit(program) }
        let script = if kind == Kind::Deb { "dpkg -i \"$1\" || apt-get install -f -y" } else { "if command -v dnf >/dev/null; then dnf install -y \"$1\"; elif command -v zypper >/dev/null; then zypper --non-interactive --allow-unsigned-rpm install \"$1\"; else rpm -U \"$1\"; fi" };
        let status = process::command("pkexec").args(["/bin/sh", "-c", script, "sh"]).arg(ready).status().map_err(|error| error.to_string())?;
        if !status.success() { return Err("The package manager did not install the update.".into()) }
        open_after_exit(program)
    }
}

pub struct Updater { app: Arc<App>, kind: Kind, program: PathBuf, working: AtomicBool, asked: Mutex<String>, ready: Mutex<String> }
impl Updater {
    pub fn start(app: Arc<App>) -> Arc<Self> {
        let (kind, program) = install_kind();
        let updater = Arc::new(Self { app, kind, program, working: AtomicBool::new(false), asked: Mutex::default(), ready: Mutex::default() });
        let own = updater.clone();
        std::thread::spawn(move || {
            own.clean_up();
            std::thread::sleep(Duration::from_secs(10));
            loop { own.check(false); std::thread::sleep(Duration::from_secs(6 * 60 * 60)); }
        });
        updater
    }
    fn folder(&self) -> PathBuf { self.app.profile.join("updates") }
    /// The copy that finished the update can need a moment to close before it can be deleted.
    fn clean_up(&self) {
        for _ in 0..8 {
            if !self.folder().exists() || fs::remove_dir_all(self.folder()).is_ok() { return }
            std::thread::sleep(Duration::from_secs(1));
        }
    }
    pub fn check(&self, manual: bool) -> &'static str {
        if self.working.swap(true, Ordering::SeqCst) { return "running" }
        let result = self.work(manual).unwrap_or_else(|error| {
            eprintln!("Update: {error}");
            if manual { self.offer_page("Could not get the update.", "Check your internet connection and try again.") }
            "error"
        });
        self.working.store(false, Ordering::SeqCst);
        result
    }
    fn ask(&self, message: &str, detail: &str, buttons: &[&str]) -> usize {
        self.app.ask("", message, detail, &buttons.iter().map(|text| text.to_string()).collect::<Vec<_>>(), buttons.len() - 1)
    }
    fn offer_page(&self, message: &str, detail: &str) {
        if self.ask(message, detail, &["Open download page", "Close"]) == 0 { let _ = open::that_detached(PAGE); }
    }
    fn work(&self, manual: bool) -> Result<&'static str, String> {
        let have = format!("You have {}.", version());
        let web = web::client(None, true);
        let offline = |_| "GitHub could not be reached.".to_string();
        let response = web.get(feed()).header("Accept", "application/vnd.github+json").timeout(Duration::from_secs(30)).send().map_err(offline)?;
        if !response.status().is_success() { return Err(format!("GitHub did not answer as expected (HTTP {}).", response.status().as_u16())) }
        let (next, file) = read_release(&response.json().map_err(offline)?, self.kind.file())?;
        if !is_newer(&next, version()) {
            if manual { self.ask("IDE-beta is up to date.", &have, &["OK"]); }
            return Ok("current");
        }
        if !manual && *self.asked.lock().unwrap() == next { return Ok("later") }
        if self.kind == Kind::Manual {
            *self.asked.lock().unwrap() = next.clone();
            self.offer_page(&format!("IDE-beta {next} is available."), &format!("{have} This copy cannot update itself, so download the new one."));
            return Ok("page");
        }
        let ready = self.folder().join(format!("{next}-{}", self.kind.file()));
        if *self.ready.lock().unwrap() != next || !ready.exists() {
            let file = file.ok_or("The latest release has no verified download.")?;
            let response = web.get(&file.url).send().map_err(offline)?;
            if !response.status().is_success() { return Err(format!("The download failed (HTTP {}).", response.status().as_u16())) }
            save(response, &file, &ready)?;
            *self.ready.lock().unwrap() = next.clone();
        }
        *self.asked.lock().unwrap() = next.clone();
        let password = if matches!(self.kind, Kind::Deb | Kind::Rpm) { " Your system will ask for your password." } else { "" };
        if self.ask(&format!("IDE-beta {next} is ready to install."), &format!("{have} Save your project before restarting.{password}"), &["Restart now", "Later"]) != 0 { return Ok("later") }
        if self.app.is_busy() {
            self.ask("The board or upload tools are busy.", "Wait for that to finish, then choose Help \u{2192} Check for Updates.", &["OK"]);
            return Ok("busy");
        }
        if let Err(error) = install(self.kind, &self.program, &ready) {
            eprintln!("Update: {error}");
            self.offer_page("The update could not be installed.", "You can keep using this version, or download the new one yourself.");
            return Ok("failed");
        }
        self.app.quit();
        Ok("installing")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn versions_are_ordered() {
        for (new, old) in [("1.0.0-beta.21", "1.0.0-beta.20"), ("1.0.0-beta.10", "1.0.0-beta.9"), ("1.0.0", "1.0.0-beta.99"), ("1.0.1-beta.1", "1.0.0")] {
            assert!(is_newer(new, old) && !is_newer(old, new) && !is_newer(new, new));
        }
        assert!(!is_newer("nonsense", "1.0.0") && parse_version("1.0").is_none());
        assert!(parse_version(VERSION).is_some());
    }
    #[test]
    fn releases_need_a_version_and_a_checksum() {
        let hash = "a".repeat(64);
        let release = |digest: &str| json!({ "body": "IDE-beta 1.0.0-beta.22\n\nBuilt from", "assets": [{ "name": "x", "size": 3, "digest": digest, "browser_download_url": "u" }] });
        let (version, file) = read_release(&release(&format!("sha256:{hash}")), "x").unwrap();
        assert_eq!((version.as_str(), file.unwrap().sha256), ("1.0.0-beta.22", hash));
        assert!(read_release(&release("md5:1"), "x").unwrap().1.is_none() && read_release(&release("md5:1"), "y").unwrap().1.is_none());
        assert!(read_release(&json!({ "body": "Something" }), "x").is_err());
    }
    #[test]
    fn damaged_downloads_are_refused() {
        let folder = tempfile::tempdir().unwrap();
        let target = folder.path().join("updates").join("app");
        let good = Download { url: String::new(), size: 3, sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad".into() };
        for data in ["abd", "ab", "abcd"] { assert!(save(data.as_bytes(), &good, &target).is_err() && !target.exists()) }
        assert_eq!(fs::read_dir(target.parent().unwrap()).unwrap().count(), 0);
        save("abc".as_bytes(), &good, &target).unwrap();
        let old = folder.path().join("old app");
        fs::write(&old, "old").unwrap();
        replace_file(&target, &old, Duration::ZERO).unwrap();
        assert_eq!(fs::read_to_string(&old).unwrap(), "abc");
        assert!(replace_file(&folder.path().join("missing"), &old, Duration::ZERO).is_err());
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 2);
    }
}
