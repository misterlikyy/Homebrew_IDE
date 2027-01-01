//! Project files: checking, opening and saving them.
use regex::Regex;
use serde_json::{json, Value};
use std::{collections::HashSet, fs, path::{Path, PathBuf}, sync::OnceLock};

pub const SOURCES: [&str; 5] = ["ino", "h", "hpp", "cpp", "c"];

pub fn matches(cell: &'static OnceLock<Regex>, pattern: &str, text: &str) -> bool {
    cell.get_or_init(|| Regex::new(pattern).unwrap()).is_match(text)
}
pub fn is_source(name: &str) -> bool {
    static NAME: OnceLock<Regex> = OnceLock::new();
    matches(&NAME, r"^[A-Za-z0-9_][A-Za-z0-9_.\-]*\.(?i:ino|hpp|h|cpp|c)$", name)
}
fn is_ino(name: &str) -> bool { name.to_ascii_lowercase().ends_with(".ino") }
fn name(file: &Value) -> &str { file["name"].as_str().unwrap_or("") }

pub fn validate(value: &Value) -> Result<(), String> {
    let files = value["files"].as_array().filter(|files| !files.is_empty() && value["format"] == "ide-beta-project" && value["version"].as_f64() == Some(1.0)).ok_or("Choose an IDE-beta project file.")?;
    let mut names = HashSet::new();
    if !files.iter().all(|file| is_source(name(file)) && file["text"].is_string() && names.insert(name(file).to_lowercase())) {
        return Err("The project contains an invalid or duplicate file.".into());
    }
    if !files.iter().any(|file| is_ino(name(file))) { return Err("The project needs at least one .ino file.".into()) }
    Ok(())
}

/// Like the interface, files with other encodings are read as far as possible.
pub fn read(path: &Path) -> Result<String, String> {
    let data = fs::read(path).map_err(|error| error.to_string())?;
    Ok(String::from_utf8_lossy(&data).into_owned())
}
pub fn file_name(path: &Path) -> String { path.file_name().unwrap_or_default().to_string_lossy().into_owned() }
fn is_bundle(path: &Path) -> bool { path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("ideproj")) }

pub fn open(paths: &[PathBuf]) -> Result<Value, String> {
    if let Some(bundle) = paths.iter().find(|path| is_bundle(path)) {
        if paths.len() != 1 { return Err("Open one .ideproj project at a time.".into()) }
        let value: Value = serde_json::from_str(read(bundle)?.trim_start_matches('\u{feff}')).map_err(|error| error.to_string())?;
        validate(&value)?;
        return Ok(json!({ "ok": true, "project": value, "path": bundle }));
    }
    let files = paths.iter().map(|path| Ok(json!({ "name": file_name(path), "text": read(path)? }))).collect::<Result<Vec<_>, String>>()?;
    let names: Vec<_> = files.iter().map(|file| file["name"].clone()).collect();
    let value = json!({ "format": "ide-beta-project", "version": 1, "name": paths[0].file_stem().unwrap_or_default().to_string_lossy(), "files": files, "open": names, "active": names[0] });
    validate(&value)?;
    Ok(json!({ "ok": true, "project": value, "path": "" }))
}

/// The suggested name for a project that has not been saved yet.
pub fn suggested_name(value: &Value) -> String {
    let name = value["name"].as_str().filter(|name| !name.is_empty()).unwrap_or("Arduino project");
    name.chars().map(|letter| if r#"<>:"/\|?*"#.contains(letter) { '_' } else { letter }).collect::<String>() + ".ideproj"
}
pub fn with_extension(path: PathBuf) -> PathBuf {
    if is_bundle(&path) { path } else { PathBuf::from(path.into_os_string().into_string().unwrap_or_default() + ".ideproj") }
}
/// Writes beside the project and renames, so a failed save never damages the old file.
pub fn save(value: &Value, file: &Path) -> Result<(), String> {
    let temporary = PathBuf::from(format!("{}.{}.tmp", file.display(), uuid::Uuid::new_v4()));
    let result = fs::write(&temporary, serde_json::to_string_pretty(value).unwrap()).and_then(|_| fs::rename(&temporary, file));
    if result.is_err() { let _ = fs::remove_file(&temporary); }
    result.map_err(|error| error.to_string())
}

/// Writes the sketch into a temporary folder. The first .ino file becomes the main sketch file.
pub fn write_sketch(files: &Value) -> Result<(tempfile::TempDir, PathBuf), String> {
    let single;
    let list = match files { Value::String(text) => { single = vec![json!({ "name": "uno_bench_sketch.ino", "text": text })]; &single }, _ => files.as_array().ok_or("The project needs a .ino file.")? };
    let main = list.iter().position(|file| name(file).eq_ignore_ascii_case("main.ino")).or_else(|| list.iter().position(|file| is_ino(name(file)))).ok_or("The project needs a .ino file.")?;
    validate(&json!({ "format": "ide-beta-project", "version": 1, "files": list }))?;
    let others: HashSet<_> = list.iter().enumerate().filter(|(at, _)| *at != main).map(|(_, file)| name(file).to_lowercase()).collect();
    let mut sketch = "uno_bench_sketch".to_string();
    let mut suffix = 1;
    while others.contains(&format!("{sketch}.ino")) { sketch = format!("uno_bench_sketch_{suffix}"); suffix += 1; }
    let failed = |error: std::io::Error| error.to_string();
    let parent = tempfile::Builder::new().prefix("ide-build-").tempdir().map_err(failed)?;
    let folder = parent.path().join(&sketch);
    fs::create_dir(&folder).map_err(failed)?;
    for (at, file) in list.iter().enumerate() {
        let name = if at == main { format!("{sketch}.ino") } else { name(file).to_string() };
        fs::write(folder.join(name), file["text"].as_str().unwrap_or("")).map_err(failed)?;
    }
    Ok((parent, folder))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn project(names: &[&str]) -> Value {
        json!({ "format": "ide-beta-project", "version": 1, "name": "A/B", "files": names.iter().map(|name| json!({ "name": name, "text": format!("// {name}") })).collect::<Vec<_>>() })
    }
    #[test]
    fn projects_are_checked() {
        assert!(validate(&project(&["main.ino", "a.h"])).is_ok());
        for names in [&["a.h"][..], &[], &["main.ino", "A.h", "a.h"], &["../main.ino"], &["main.ino", "x.exe"], &["main.ino", ".h"]] { assert!(validate(&project(names)).is_err(), "{names:?}") }
        assert!(validate(&json!({ "files": [] })).is_err());
    }
    #[test]
    fn saved_projects_open_again() {
        let folder = tempfile::tempdir().unwrap();
        let file = with_extension(folder.path().join("My project"));
        save(&project(&["main.ino"]), &file).unwrap();
        assert_eq!(open(&[file.clone()]).unwrap()["project"], project(&["main.ino"]));
        assert!(save(&project(&["main.ino"]), &folder.path().join("missing").join("x.ideproj")).is_err());
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 1);
        assert_eq!(suggested_name(&project(&[])), "A_B.ideproj");
        let sketch = folder.path().join("blink.ino");
        fs::write(&sketch, "void setup(){}").unwrap();
        assert_eq!(open(&[sketch.clone()]).unwrap()["project"]["name"], "blink");
        assert!(open(&[file, sketch]).is_err());
    }
    #[test]
    fn the_main_sketch_gets_a_free_name() {
        let (_keep, folder) = write_sketch(&project(&["uno_bench_sketch.ino", "main.ino", "a.h"])["files"]).unwrap();
        assert_eq!(file_name(&folder), "uno_bench_sketch_1");
        assert_eq!(read(&folder.join("uno_bench_sketch_1.ino")).unwrap(), "// main.ino");
        assert!(folder.join("uno_bench_sketch.ino").exists() && folder.join("a.h").exists());
        assert!(write_sketch(&json!("void setup(){}")).is_ok());
    }
}
