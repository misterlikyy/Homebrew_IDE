//! Requests to the internet: sharing servers, GitHub and arduino.cc.
use crate::project::{is_source, matches};
use regex::Regex;
use reqwest::{blocking::{Client, Response}, redirect::Policy};
use serde_json::{json, Map, Value};
use std::{collections::HashSet, io::Read, sync::OnceLock, time::Duration};
use url::Url;

pub fn client(timeout: Option<Duration>, redirects: bool) -> Client {
    Client::builder().user_agent("IDE-beta").timeout(timeout).connect_timeout(Duration::from_secs(20))
        .redirect(if redirects { Policy::limited(10) } else { Policy::none() }).build().expect("web client")
}

fn is_this_computer(host: &str) -> bool {
    static HOST: OnceLock<Regex> = OnceLock::new();
    matches(&HOST, r"^(localhost\.?|127(\.\d{1,3}){3}|\[::1\])$", host)
}
fn is_private(host: &str) -> bool {
    static HOST: OnceLock<Regex> = OnceLock::new();
    is_this_computer(host) || matches(&HOST, r"^(10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$", host)
}

pub fn server_url(value: &str) -> Result<String, String> {
    const ADDRESS: &str = "Use the server address only, for example https://collab.example.com.";
    let mut url = Url::parse(value.trim()).map_err(|_| "Invalid URL")?;
    if ["/health", "/health/"].contains(&url.path()) { url.set_path("/") }
    if !url.username().is_empty() || url.password().is_some() || url.query().is_some_and(|q| !q.is_empty()) || url.fragment().is_some_and(|f| !f.is_empty()) || url.path() != "/" || !["http", "https"].contains(&url.scheme()) { return Err(ADDRESS.into()) }
    // These common bind/loopback aliases should reach a normally bound localhost server.
    if matches!(url.host_str(), Some("127.0.0.0" | "0.0.0.0")) { url.set_host(Some("127.0.0.1")).map_err(|_| ADDRESS)? }
    if url.scheme() != "https" && !is_private(url.host_str().unwrap_or("")) {
        return Err("Internet collaboration servers must use HTTPS. HTTP is allowed only for localhost or private network addresses.".into());
    }
    Ok(url.origin().ascii_serialization())
}
fn kind(address: &str) -> &'static str {
    let local = Url::parse(address).ok().and_then(|url| url.host_str().map(is_this_computer)).unwrap_or(false);
    if local { "computer" } else if address.starts_with("http:") { "network" } else { "internet" }
}

/// Reads a small JSON answer. Anything longer than the protocol needs is refused.
fn answer(response: Response) -> Option<Value> {
    let mut text = String::new();
    response.take(20_001).read_to_string(&mut text).ok()?;
    if text.chars().count() > 20_000 { None } else { serde_json::from_str(&text).ok() }
}
fn is_room(value: &Value) -> bool {
    static ROOM: OnceLock<Regex> = OnceLock::new();
    value["protocol"] == 1 && value["room"].as_str().is_some_and(|room| matches(&ROOM, "^[a-f0-9-]{36}$", room))
}
fn readable(error: reqwest::Error) -> String {
    if error.is_timeout() { "The server did not answer in time.".into() } else { "The server could not be reached.".into() }
}

pub fn check_server(value: &str) -> Result<Value, String> {
    let address = server_url(value)?;
    let response = client(Some(Duration::from_secs(6)), false).get(format!("{address}/health")).send().ok().filter(|response| !response.status().is_redirection());
    let Some(response) = response else {
        return Err(format!("Cannot reach {address}. ") + &if kind(&address) == "computer" {
            "This address checks this PC only. Start the server here, or use the host PC\u{2019}s LAN address to connect from another PC.".to_string()
        } else {
            format!("Keep the server PC on, check its address, and open {address}/health in this PC\u{2019}s browser. For local sharing, both PCs must be on the same network; check the host firewall if the browser also cannot connect.")
        });
    };
    let good = response.status().is_success();
    let result = answer(response).filter(|result| good && result["ok"] == true && result["service"] == "IDE-beta collaboration" && result["protocol"] == 1)
        .ok_or_else(|| format!("This address did not return a compatible IDE-beta server health response. Check {address}/health and the server logs."))?;
    let mut details = json!({ "ok": true, "address": address, "kind": kind(&address) });
    if result["version"].as_str().is_some_and(|version| version.len() < 80) { details["version"] = result["version"].clone() }
    if result["features"].is_object() {
        let has = |name: &str| result["features"][name] == true;
        details["features"] = json!({ "hostHardware": has("hostHardware"), "visualization": has("visualization"), "shortInvitations": has("shortInvitations") });
    }
    Ok(details)
}

pub fn resolve_invitation(server: &str, code: &Value) -> Result<Value, String> {
    static CODE: OnceLock<Regex> = OnceLock::new();
    let address = server_url(server)?;
    let code = code.as_str().filter(|code| matches(&CODE, "^[A-Za-z0-9_-]{22}$", code)).ok_or("Paste a complete short invitation.")?;
    let response = client(Some(Duration::from_secs(6)), false).post(format!("{address}/api/invitations/resolve")).json(&json!({ "code": code })).send().map_err(readable)?;
    if response.status() == 404 { return Err("This server needs an update for short invitations. Use a full IDE1 invitation, or update the server ZIP in its existing folder while keeping .env.".into()) }
    let good = response.status().is_success();
    let result = answer(response).ok_or("The server returned an invalid invitation response.")?;
    if !good { return Err(result["error"].as_str().unwrap_or("Could not check this invitation.").into()) }
    if !is_room(&result) { return Err("The server returned an invalid invitation response.".into()) }
    Ok(json!({ "ok": true, "server": address, "room": result["room"], "token": code }))
}

pub fn create_session(server: &str, project: &Value, key: &Value) -> Result<Value, String> {
    static KEY: OnceLock<Regex> = OnceLock::new();
    validate_shared(project)?;
    let files: Vec<_> = project["files"].as_array().unwrap().iter().map(|file| json!({ "name": file["name"], "text": file["text"] })).collect();
    let mut body = json!({ "name": project["name"], "files": files });
    if project["circuit"].is_object() { body["circuit"] = project["circuit"].clone() }
    let mut request = client(Some(Duration::from_secs(20)), false).post(server_url(server)? + "/api/rooms").json(&body);
    if let Some(key) = key.as_str().filter(|key| !key.is_empty()) { request = request.bearer_auth(key.chars().take(256).collect::<String>()) }
    let response = request.send().map_err(readable)?;
    let good = response.status().is_success();
    let mut result = answer(response).ok_or("The server returned an invalid response.")?;
    if !good { return Err(result["error"].as_str().unwrap_or("Could not create the shared session.").into()) }
    if !is_room(&result) || !["owner", "editor", "viewer"].iter().all(|role| result["keys"][role].as_str().is_some_and(|key| matches(&KEY, "^[A-Za-z0-9_-]{43}$", key))) {
        return Err("This address is not a compatible collaboration server.".into());
    }
    result["ok"] = json!(true);
    Ok(result)
}

fn validate_shared(value: &Value) -> Result<(), String> {
    let name = value["name"].as_str().unwrap_or("");
    let files = value["files"].as_array().filter(|files| !name.trim().is_empty() && name.encode_utf16().count() <= 100 && (1..=100).contains(&files.len())).ok_or("Use a named project with 1\u{2013}100 sketch files.")?;
    let mut size = 0;
    for file in files {
        let text = file["text"].as_str().filter(|_| file["name"].as_str().is_some_and(|name| name.len() <= 120 && is_source(name))).ok_or("The shared project contains an invalid sketch file.")?;
        if text.len() > 256 * 1024 { return Err("A shared file is larger than 256 KB.".into()) }
        size += text.len();
    }
    if size > 1024 * 1024 { return Err("The shared project is larger than 1 MB.".into()) }
    if value.get("circuit").is_some() { validate_circuit(&value["circuit"])? }
    Ok(())
}
fn validate_circuit(value: &Value) -> Result<(), String> {
    static WORD: OnceLock<Regex> = OnceLock::new();
    let word = |text: &str, most: usize| text.len() <= most && matches(&WORD, "^[A-Za-z0-9_-]+$", text);
    let unsafe_name = |name: &str| ["__proto__", "constructor", "prototype"].contains(&name);
    let parts = value["parts"].as_array().filter(|parts| parts.len() <= 300 && value.to_string().encode_utf16().count() <= 200_000).ok_or("The shared visualization is too large or invalid.")?;
    let mut ids = HashSet::new();
    for part in parts {
        let text = |name: &str| part[name].as_str().unwrap_or("");
        let near = |name: &str| part[name].as_f64().is_some_and(|number| number.abs() <= 1_000_000.0);
        if !word(text("id"), 80) || !ids.insert(text("id")) || !word(text("type"), 50) || !near("x") || !near("y") || part["label"].as_str().is_none_or(|label| label.encode_utf16().count() > 160) {
            return Err("Invalid shared visualization part.".into());
        }
        if part.as_object().unwrap().keys().any(|name| unsafe_name(name)) { return Err("Invalid visualization property.".into()) }
        for group in ["pins", "props"] {
            let none = Map::new();
            let values = if part[group].is_null() { &none } else { part[group].as_object().ok_or("Invalid visualization properties.")? };
            for (name, data) in values {
                let fits = match data { Value::String(text) => text.encode_utf16().count() <= 200, Value::Number(_) | Value::Bool(_) => group == "props", _ => false };
                if !word(name, 50) || unsafe_name(name) || !fits { return Err("Invalid visualization property value.".into()) }
            }
        }
        if !part["props"]["color"].is_null() && !part["props"]["color"].is_string() { return Err("Invalid component colour.".into()) }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn server_addresses() {
        for (given, expected) in [("https://a.example/", "https://a.example"), (" http://192.168.1.5:1234/health ", "http://192.168.1.5:1234"), ("http://0.0.0.0:1234", "http://127.0.0.1:1234"), ("http://127.0.0.0:80", "http://127.0.0.1"), ("http://[::1]:5", "http://[::1]:5")] {
            assert_eq!(server_url(given).unwrap(), expected);
        }
        for bad in ["http://example.com", "ftp://10.0.0.1", "https://a:b@c.example", "https://a.example/room", "https://a.example/?x=1", "http://172.32.0.1", "nonsense"] { assert!(server_url(bad).is_err(), "{bad}") }
        assert_eq!((kind("http://127.0.0.1:1"), kind("http://10.0.0.1"), kind("https://a.example")), ("computer", "network", "internet"));
    }
    #[test]
    fn shared_projects_are_checked() {
        let good = json!({ "name": "Demo", "files": [{ "name": "main.ino", "text": "" }], "circuit": { "parts": [{ "id": "a", "type": "led", "x": 1, "y": -2.5, "label": "LED", "pins": { "a": "D2" }, "props": { "color": "red", "on": true } }] } });
        validate_shared(&good).unwrap();
        for (path, value) in [("/name", json!(" ")), ("/files", json!([])), ("/files/0/name", json!("../x.ino")), ("/files/0/text", json!("x".repeat(256 * 1024 + 1))), ("/circuit/parts/0/x", json!(1e9)), ("/circuit/parts/0/pins/a", json!(2)), ("/circuit/parts/0/props/color", json!(5)), ("/circuit/parts/0/id", json!("a b")), ("/circuit", json!(null))] {
            let mut bad = good.clone();
            *bad.pointer_mut(path).unwrap() = value;
            assert!(validate_shared(&bad).is_err(), "{path}");
        }
    }
}
