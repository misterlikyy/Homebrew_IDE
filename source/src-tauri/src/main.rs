//! IDE-beta: the windows, and the commands the interface can use.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod arduino;
mod firmware;
mod legacy;
mod process;
mod project;
mod serial;
mod update;
mod web;

use serde_json::{json, Value};
use std::{
    borrow::Cow,
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::{atomic::{AtomicUsize, Ordering}, mpsc, Arc, Mutex, OnceLock},
    time::Duration,
};
use tauri::{utils::assets::{AssetKey, AssetsIter, CspHash}, webview::Color, AppHandle, Assets, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent, Wry};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

/// The newest interface this engine can run. See "Interface updates" in docs/development.md.
const API_LEVEL: u64 = 9;
const INTERFACE: &str = include_str!("../ui/index.html");

struct Window { view: String, owner: String }
pub struct App {
    handle: AppHandle,
    /// Same folder as the Electron versions, so installed upload tools are found again.
    profile: PathBuf,
    arduino: arduino::Arduino,
    serial: serial::Serial,
    windows: Mutex<HashMap<String, Window>>,
    window_count: AtomicUsize,
    question_count: AtomicUsize,
    questions: Mutex<HashMap<usize, (String, mpsc::Sender<usize>)>>,
    updater: OnceLock<Arc<update::Updater>>,
}

fn starting_check() -> bool { std::env::args().any(|argument| argument == "--smoke-test") }

/* ---------- interface updates: a newer index.html can be installed without a new app ---------- */
fn meta(html: &str, name: &str) -> u64 {
    let start = html.char_indices().nth(4000).map_or(html, |(end, _)| &html[..end]);
    start.split_once(&format!("<meta name=\"{name}\" content=\"")).and_then(|(_, rest)| rest.split('"').next()).and_then(|number| number.parse().ok()).unwrap_or(0)
}
fn installed_interface(profile: &Path) -> Option<String> {
    let html = project::read(&profile.join("ui").join("index.html")).ok()?;
    (meta(&html, "ide-api") <= API_LEVEL && meta(&html, "ide-build") > meta(INTERFACE, "ide-build")).then_some(html)
}
struct Interface { bundled: Box<dyn Assets<Wry>>, profile: PathBuf }
impl Assets<Wry> for Interface {
    fn setup(&self, app: &tauri::App) { self.bundled.setup(app) }
    fn get(&self, key: &AssetKey) -> Option<Cow<'_, [u8]>> {
        let newer = (key.as_ref() == "/index.html").then(|| installed_interface(&self.profile)).flatten();
        newer.map(|html| html.into_bytes().into()).or_else(|| self.bundled.get(key))
    }
    fn iter(&self) -> Box<AssetsIter<'_>> { self.bundled.iter() }
    fn csp_hashes(&self, path: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> { self.bundled.csp_hashes(path) }
}

impl App {
    /* ---------- talking to the interface ---------- */
    fn tell(&self, window: &str, event: &str, value: &Value) {
        if let Some(window) = self.handle.get_webview_window(window) { let _ = window.eval(format!("window.__ide?.event({}, {value})", json!(event))); }
    }
    fn output(&self, window: &str, line: &str) { self.tell(window, "output", &json!(line)) }
    fn current_window(&self) -> Option<WebviewWindow> {
        let windows = self.handle.webview_windows();
        windows.values().find(|window| window.is_focused().unwrap_or(false)).or_else(|| windows.values().next()).cloned()
    }
    /// Shows a question in the window ("" for the one in use) and waits for the number of the chosen button.
    fn ask(&self, window: &str, message: &str, detail: &str, buttons: &[String], default: usize) -> usize {
        let cancel = buttons.len() - 1;
        let Some(window) = self.handle.get_webview_window(window).or_else(|| self.current_window()) else { return cancel };
        let (send, receive) = mpsc::channel();
        let id = self.question_count.fetch_add(1, Ordering::SeqCst);
        self.questions.lock().unwrap().insert(id, (window.label().into(), send));
        self.tell(window.label(), "question", &json!({ "id": id, "message": message, "detail": detail, "buttons": buttons, "focus": default }));
        receive.recv().unwrap_or(cancel)
    }
    /// A window that closes or reloads cannot answer any more.
    fn forget_questions(&self, window: &str) { self.questions.lock().unwrap().retain(|_, (owner, _)| owner != window) }

    fn open_dialog(&self, window: &str, title: &str, kind: &str, extensions: &[&str], many: bool) -> Vec<PathBuf> {
        #[cfg(debug_assertions)]
        if let Some(file) = std::env::var_os("IDE_TEST_FILE") { return vec![file.into()] }
        let mut dialog = self.handle.dialog().file().add_filter(kind, extensions);
        if !title.is_empty() { dialog = dialog.set_title(title) }
        if let Some(window) = self.handle.get_webview_window(window) { dialog = dialog.set_parent(&window) }
        let files = if many { dialog.blocking_pick_files().unwrap_or_default() } else { dialog.blocking_pick_file().into_iter().collect() };
        files.into_iter().filter_map(|file| file.into_path().ok()).collect()
    }
    fn save_dialog(&self, window: &str, title: &str, suggested: &Path, kind: &str, extensions: &[&str]) -> Option<PathBuf> {
        #[cfg(debug_assertions)]
        if let Some(file) = std::env::var_os("IDE_TEST_FILE") { return Some(file.into()) }
        let mut dialog = self.handle.dialog().file().add_filter(kind, extensions).set_file_name(project::file_name(suggested));
        if let Some(folder) = suggested.parent().filter(|folder| folder.is_dir()) { dialog = dialog.set_directory(folder) }
        if !title.is_empty() { dialog = dialog.set_title(title) }
        if let Some(window) = self.handle.get_webview_window(window) { dialog = dialog.set_parent(&window) }
        dialog.blocking_save_file().and_then(|file| file.into_path().ok())
    }

    /* ---------- windows: each one is its own workspace, "view" opens one part of another ---------- */
    fn new_window(self: &Arc<Self>, options: &Value, before: &str) -> tauri::Result<usize> {
        let (view, owner) = (options["view"].as_str().unwrap_or(""), match &options["owner"] { Value::String(text) => text.clone(), Value::Number(number) => number.to_string(), _ => String::new() });
        if view == "proj" {
            let existing = self.windows.lock().unwrap().iter().find(|(_, window)| window.view == view && window.owner == owner).map(|(label, _)| label.clone());
            if let Some(window) = existing.and_then(|label| self.handle.get_webview_window(&label)) { focus(&window); return Ok(number(window.label())) }
        }
        let id = self.window_count.fetch_add(1, Ordering::SeqCst);
        let label = format!("w{id}");
        // Windows are numbered by their place, because saved workspaces belong to "window 1", "window 2"…
        let ((width, height), (least_width, least_height)) = match view { "" => ((1280., 860.), (760., 520.)), "proj" => ((1360., 900.), (900., 600.)), _ => ((920., 720.), (520., 360.)) };
        let query = url::form_urlencoded::Serializer::new(format!("index.html?ws={id}")).finish();
        let address = if view.is_empty() { query } else { format!("{query}&{}", url::form_urlencoded::Serializer::new(String::new()).append_pair("view", view).append_pair("owner", &owner).finish()) };
        let mut script = include_str!("bridge.js").replace("\"__PLATFORM__\"", if cfg!(windows) { "'win32'" } else { "'linux'" }).replace("\"__BEFORE__\"", before).replace("\"__CHECK__\"", &starting_check().to_string());
        #[cfg(debug_assertions)]
        if let Ok(port) = std::env::var("IDE_TEST_PORT") { script += &include_str!("bridge-test.js").replace("\"__PORT__\"", &port).replace("\"__WINDOW__\"", &id.to_string()) }
        script.insert(0, ';');
        let mut builder = WebviewWindowBuilder::new(&self.handle, &label, WebviewUrl::App(address.into()))
            .title("IDE-beta").inner_size(width, height).min_inner_size(least_width, least_height).visible(!starting_check()).background_color(Color(10, 20, 38, 255))
            .data_directory(self.profile.join("webview")).disable_drag_drop_handler().initialization_script(script)
            .on_document_title_changed(|window, title| { let _ = window.set_title(&title); });
        // A minimised window still reads the board and feeds the windows linked to it.
        #[cfg(windows)]
        { builder = builder.additional_browser_args("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-renderer-backgrounding") }
        if let Some((position, scale)) = self.current_window().filter(|window| window.is_focused().unwrap_or(false)).and_then(|window| Some((window.outer_position().ok()?, window.scale_factor().ok()?))) {
            let place = position.to_logical::<f64>(scale);
            builder = builder.position(place.x + 34., place.y + 34.);
        }
        self.windows.lock().unwrap().insert(label.clone(), Window { view: view.into(), owner });
        let window = builder.build().inspect_err(|_| { self.windows.lock().unwrap().remove(&label); })?;
        let app = self.clone();
        window.clone().on_window_event(move |event| match event {
            // Ask the page to save first, as a browser would. It closes the window itself.
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                app.stop_reusing(&label);
                let _ = window.eval("window.__ide ? window.__ide.close() : window.__TAURI_INTERNALS__.invoke('call', { name: 'window:closed', args: [] })");
                let window = window.clone();
                std::thread::spawn(move || { std::thread::sleep(Duration::from_secs(2)); let _ = window.destroy(); });
            }
            WindowEvent::Destroyed => {
                app.windows.lock().unwrap().remove(&label);
                app.forget_questions(&label);
                let (app, label) = (app.clone(), label.clone());
                std::thread::spawn(move || app.serial.close(&label, None));
            }
            _ => {}
        });
        Ok(id)
    }
    /// A closing visualization must not be used when it is opened again.
    fn stop_reusing(&self, window: &str) { if let Some(closing) = self.windows.lock().unwrap().get_mut(window) { closing.view.clear() } }
    fn quit(&self) { self.handle.webview_windows().values().for_each(|window| { let _ = window.close(); }) }
    fn reload_all(&self) { self.handle.webview_windows().values().for_each(|window| { let _ = window.eval("location.reload()"); }) }

    fn install_interface(&self, window: &str) -> Result<Value, String> {
        let files = self.open_dialog(window, "Choose the interface update", "Interface file", &["html"], false);
        let Some(file) = files.first() else { return Ok(json!({ "ok": false, "cancelled": true })) };
        let html = project::read(file)?;
        let build = meta(&html, "ide-build");
        if build == 0 { return Err("That file is not an interface update for this app.".into()) }
        if meta(&html, "ide-api") > API_LEVEL { return Err("This update needs a newer IDE-beta. Download the latest app first.".into()) }
        if build <= meta(INTERFACE, "ide-build") { return Err(format!("The built-in interface is already as new as this update (build {build}).")) }
        let folder = self.profile.join("ui");
        fs::create_dir_all(&folder).and_then(|_| fs::write(folder.join("index.html"), html)).map_err(|error| error.to_string())?;
        self.reload_all();
        Ok(json!({ "ok": true, "build": build }))
    }

    /* ---------- commands ---------- */
    fn call(self: &Arc<Self>, window: &str, name: &str, args: &[Value]) -> Result<Value, String> {
        let arg = |at: usize| args.get(at).unwrap_or(&Value::Null);
        let text = |at: usize| arg(at).as_str().unwrap_or("");
        let done = || Ok(json!({ "ok": true }));
        let write = |path: &Path| fs::write(path, text(0)).map_err(|error| error.to_string());
        match name {
            "serial:native:ports" => Ok(json!({ "ok": true, "ports": serial::ports() })),
            "serial:native:open" => {
                if self.board_is_busy() { return Err("Wait for the current board operation to finish.".into()) }
                self.serial.open(window, text(0), arg(1).as_u64().unwrap_or(0), text(2))?;
                self.prefer_port(text(0));
                Ok(json!({ "ok": true, "token": text(2), "address": text(0) }))
            }
            "serial:native:write" => {
                let data: Option<Vec<u8>> = arg(1).as_array().and_then(|bytes| bytes.iter().map(|byte| byte.as_u64().and_then(|byte| byte.try_into().ok())).collect());
                self.serial.write(window, text(0), &data.ok_or("Invalid serial write.")?)?;
                done()
            }
            "serial:native:close" => { self.serial.close(window, Some(text(0))); done() }
            "serial:describe" => Ok(json!(self.all_ports())),
            "serial:prefer" => { self.prefer_port(text(0)); done() }

            "cli:check" => Ok(self.check_tools()),
            "cli:installCore" => Ok(self.install_tools(window)),
            "cli:compile" => self.compile(window, arg(0), arg(1)),
            "cli:upload" => self.upload(window, arg(0), arg(1)),
            "cli:readFirmware" => self.read_firmware(window, arg(0)),
            "pkg:search" => Ok(self.search(arg(0), arg(1))),
            "pkg:installed" => Ok(self.installed()),
            "pkg:install" => Ok(self.package(window, "install", arg(0), arg(1))),
            "pkg:upgrade" => Ok(self.package(window, "upgrade", arg(0), arg(1))),
            "pkg:remove" => Ok(self.package(window, "uninstall", arg(0), arg(1))),
            "pkg:boards" => Ok(self.boards()),
            "pkg:urls" => Ok(self.addresses(window, arg(0), arg(1))),

            "collab:check" => web::check_server(text(0)),
            "collab:resolve" => web::resolve_invitation(text(0), arg(1)).map_err(|error| format!("Could not join: {error}")),
            "collab:create" => web::create_session(text(0), arg(1), arg(2)).map_err(|error| format!("Could not create session: {error}")),

            "file:open" => {
                let files = self.open_dialog(window, "", "Arduino files", &project::SOURCES, false);
                let Some(file) = files.first() else { return Ok(Value::Null) };
                Ok(project::read(file).map_or_else(|error| json!({ "error": error }), |text| json!({ "name": project::file_name(file), "text": text, "path": file })))
            }
            "file:save" => {
                let name = Some(text(1)).filter(|name| !name.is_empty()).unwrap_or("sketch.ino");
                let Some(file) = self.save_dialog(window, "", Path::new(name), "Arduino files", &project::SOURCES) else { return Ok(json!({ "ok": false, "cancelled": true })) };
                write(&file)?;
                Ok(json!({ "ok": true, "path": file }))
            }
            "file:write" => Ok(json!(fs::write(text(0), text(1)).is_ok())),
            "project:open" => {
                let kinds: Vec<_> = ["ideproj"].into_iter().chain(project::SOURCES).collect();
                let files = self.open_dialog(window, "Open project or Arduino sketch files", "IDE-beta projects and sketches", &kinds, true);
                if files.is_empty() { Ok(json!({ "cancelled": true })) } else { project::open(&files) }
            }
            "project:save" => {
                project::validate(arg(0))?;
                let existing = Some(PathBuf::from(text(1))).filter(|path| path.extension().is_some_and(|kind| kind.eq_ignore_ascii_case("ideproj")));
                let file = match existing {
                    Some(file) if arg(2) != &json!(true) => file,
                    existing => {
                        let suggested = existing.unwrap_or_else(|| project::suggested_name(arg(0)).into());
                        let Some(file) = self.save_dialog(window, "Save IDE-beta project", &suggested, "IDE-beta project", &["ideproj"]) else { return Ok(json!({ "cancelled": true })) };
                        project::with_extension(file)
                    }
                };
                project::save(arg(0), &file)?;
                Ok(json!({ "ok": true, "path": file }))
            }

            "clipboard:write" => {
                if !arg(0).is_string() || text(0).encode_utf16().count() > 4096 { return Err("The copied text is too large.".into()) }
                self.clipboard(|clipboard| clipboard.set_text(text(0)))?;
                done()
            }
            "clipboard:read" => Ok(json!(self.clipboard(|clipboard| clipboard.get_text()).unwrap_or_default())),

            "window:new" => self.new_window(arg(0), "null").map(|id| json!(id)).map_err(|error| error.to_string()),
            "window:focus" => { if let Some(window) = self.handle.get_webview_window(&format!("w{}", arg(0).as_str().map_or_else(|| arg(0).to_string(), String::from))) { focus(&window) } done() }
            "window:close" => {
                let label = format!("w{}", arg(0).as_str().map_or_else(|| arg(0).to_string(), String::from));
                if label != window { if let Some(other) = self.handle.get_webview_window(&label) { let _ = other.close(); } }
                done()
            }
            "window:loaded" => { self.forget_questions(window); self.serial.close(window, None); done() }
            "window:closed" => { self.stop_reusing(window); if let Some(window) = self.handle.get_webview_window(window) { let _ = window.destroy(); } done() }
            "answer" => {
                let waiting = self.questions.lock().unwrap().remove(&(arg(0).as_u64().unwrap_or(0) as usize));
                if let Some((_, send)) = waiting { let _ = send.send(arg(1).as_u64().unwrap_or(0) as usize); }
                done()
            }

            "ui:info" => {
                let (bundled, newer) = (meta(INTERFACE, "ide-build"), installed_interface(&self.profile));
                Ok(json!({ "build": newer.as_ref().map_or(bundled, |html| meta(html, "ide-build")), "bundled": bundled, "external": newer.is_some() }))
            }
            "ui:install" => self.install_interface(window),
            "ui:reset" => { let _ = fs::remove_file(self.profile.join("ui").join("index.html")); self.reload_all(); done() }
            "app:checkUpdates" => Ok(json!(self.updater.get().map_or("unavailable", |updater| updater.check(true)))),
            "storage:moved" => {
                fs::write(self.profile.join("projects-moved"), update::VERSION).map_err(|error| error.to_string())?;
                let missing = arg(0).as_array().map_or(0, Vec::len);
                if missing > 0 { self.ask(window, "Some saved work from the previous version did not fit.", "It is still in the previous version\u{2019}s storage. Install Beta 20 again to open it.", &["OK".into()], 0); }
                done()
            }
            "startup" => {
                let ok = arg(0) == &json!(true);
                println!("{}", json!({ "startup": ok, "platform": std::env::consts::OS, "version": update::VERSION }));
                self.handle.exit(if ok { 0 } else { 1 });
                done()
            }
            _ => Err(format!("Unknown command {name}")),
        }
    }
    fn clipboard<T>(&self, action: impl FnOnce(&mut arboard::Clipboard) -> Result<T, arboard::Error>) -> Result<T, String> {
        // Kept open: on Linux the copied text belongs to the program that copied it.
        static CLIPBOARD: Mutex<Option<arboard::Clipboard>> = Mutex::new(None);
        let mut clipboard = CLIPBOARD.lock().unwrap();
        if clipboard.is_none() { *clipboard = arboard::Clipboard::new().ok() }
        action(clipboard.as_mut().ok_or("The clipboard is not available.")?).map_err(|error| error.to_string())
    }
}
fn number(label: &str) -> usize { label.trim_start_matches('w').parse().unwrap_or(0) }
fn focus(window: &WebviewWindow) { let _ = window.unminimize(); let _ = window.set_focus(); }

/// Every command answers with a value. Problems come back as { ok: false, error }, which the interface shows.
#[tauri::command]
async fn call(window: WebviewWindow, app: tauri::State<'_, Arc<App>>, name: String, args: Vec<Value>) -> Result<Value, String> {
    let (app, label) = (app.inner().clone(), window.label().to_string());
    tauri::async_runtime::spawn_blocking(move || app.call(&label, &name, &args).unwrap_or_else(|error| json!({ "ok": false, "error": error }))).await.map_err(|error| error.to_string())
}

/// Same folder as the Electron versions. Checks must not touch the real one.
fn profile_folder() -> PathBuf {
    if starting_check() { return std::env::temp_dir().join(format!("ide-startup-{}", std::process::id())) }
    let named = std::env::var_os(if cfg!(windows) { "APPDATA" } else { "XDG_CONFIG_HOME" }).map(PathBuf::from).filter(|folder| folder.is_absolute());
    named.or_else(|| std::env::home_dir().map(|home| home.join(if cfg!(windows) { "AppData/Roaming" } else { ".config" }))).unwrap_or_default().join("ide-alpha")
}

/// For problems before any window can open.
#[cfg(windows)]
fn explain(message: &str) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR};
    let wide = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<_>>();
    unsafe { MessageBoxW(std::ptr::null_mut(), wide(message).as_ptr(), wide("IDE-beta").as_ptr(), MB_ICONERROR) };
}

fn main() {
    // With NVIDIA's own driver, WebKitGTK shows an empty window unless this is off.
    #[cfg(target_os = "linux")]
    if Path::new("/proc/driver/nvidia").exists() && std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() { unsafe { std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1") } }

    #[cfg(windows)]
    if tauri::webview_version().is_err() {
        explain("IDE-beta needs Microsoft Edge WebView2, which is missing on this computer. Install the Evergreen version from the page that opens now, then start IDE-beta again.");
        let _ = open::that_detached("https://developer.microsoft.com/microsoft-edge/webview2/");
        std::process::exit(1);
    }

    let finishing = std::env::var_os(update::TARGET).map(PathBuf::from);
    let profile = profile_folder();
    let mut context = tauri::generate_context!();
    let bundled = context.set_assets(Box::new(Nothing));
    context.set_assets(Box::new(Interface { bundled, profile: profile.clone() }));

    tauri::Builder::default().plugin(tauri_plugin_dialog::init()).invoke_handler(tauri::generate_handler![call]).setup(move |tauri| {
        let handle = tauri.handle().clone();
        if let Some(target) = finishing {
            std::thread::spawn(move || {
                if let Some(problem) = update::finish(&target) { handle.dialog().message(problem).title("IDE-beta was not updated").kind(MessageDialogKind::Error).blocking_show(); }
                handle.exit(0);
            });
            return Ok(());
        }
        fs::create_dir_all(&profile)?;
        let events = handle.clone();
        let app = Arc::new(App {
            serial: serial::Serial::new(Arc::new(move |window, value| {
                if let Some(window) = events.get_webview_window(window) { let _ = window.eval(format!("window.__ide?.event(\"serial\", {value})")); }
            })),
            handle, arduino: Default::default(), windows: Mutex::default(), window_count: AtomicUsize::new(1), question_count: AtomicUsize::new(1), questions: Mutex::default(), updater: OnceLock::new(), profile,
        });
        tauri.manage(app.clone());

        let moved = app.profile.join("projects-moved").exists() || starting_check();
        let (before, problem) = if moved { (None, None) } else { match legacy::read(&app.profile) { Ok(found) => (found, None), Err(error) => (None, Some(error)) } };
        app.new_window(&Value::Null, &before.map_or("null".into(), |values| Value::Object(values).to_string()))?;
        if let Some(error) = problem {
            let app = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_secs(2));
                app.ask("", "Your saved projects from the previous version could not be read.", &format!("They have not been changed. Install Beta 20 again to open them.\n\n{error}"), &["OK".into()], 0);
            });
        }
        if starting_check() {
            let handle = app.handle.clone();
            std::thread::spawn(move || { std::thread::sleep(Duration::from_secs(30)); eprintln!("Startup check timed out"); handle.exit(1) });
        } else if cfg!(not(debug_assertions)) || option_env!("IDE_UPDATE_FEED").is_some() {
            let _ = app.updater.set(update::Updater::start(app.clone()));
        }
        Ok(())
    }).build(context).expect("IDE-beta could not start").run(|_, event| {
        if let tauri::RunEvent::Exit = event { if starting_check() { let _ = fs::remove_dir_all(profile_folder()); } }
    });
}

/// Stands in for the bundled files for the moment they are being wrapped.
struct Nothing;
impl Assets<Wry> for Nothing {
    fn get(&self, _: &AssetKey) -> Option<Cow<'_, [u8]>> { None }
    fn iter(&self) -> Box<AssetsIter<'_>> { Box::new(std::iter::empty()) }
    fn csp_hashes(&self, _: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> { Box::new(std::iter::empty()) }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_newer_interfaces_replace_the_bundled_one() {
        let (build, api) = (meta(INTERFACE, "ide-build"), meta(INTERFACE, "ide-api"));
        assert!(build > 0 && api > 0 && api <= API_LEVEL);
        let profile = tempfile::tempdir().unwrap();
        fs::create_dir(profile.path().join("ui")).unwrap();
        let file = profile.path().join("ui").join("index.html");
        for (build, api, used) in [(build + 1, api, true), (build, api, false), (build + 1, API_LEVEL + 1, false)] {
            fs::write(&file, format!("<meta name=\"ide-build\" content=\"{build}\"><meta name=\"ide-api\" content=\"{api}\">")).unwrap();
            assert_eq!(installed_interface(profile.path()).is_some(), used);
        }
    }
}
