//! Projects and settings saved by the Electron versions (up to Beta 20) are in a Chromium database.
//! They are read once from a copy. The original is never changed, so an older version still opens.
use rusty_leveldb::{LdbIterator, Options, DB};
use serde_json::{Map, Value};
use std::{fs, path::Path};

const ORIGIN: &[u8] = b"_file://\0";

fn text(data: &[u8]) -> Option<String> {
    match data.split_first()? {
        (0, rest) => Some(String::from_utf16_lossy(&rest.chunks_exact(2).map(|pair| u16::from_le_bytes([pair[0], pair[1]])).collect::<Vec<_>>())),
        (1, rest) => Some(rest.iter().map(|&byte| byte as char).collect()),
        _ => None,
    }
}

/// None when there is nothing to bring over.
pub fn read(profile: &Path) -> Result<Option<Map<String, Value>>, String> {
    let source = profile.join("Local Storage").join("leveldb");
    if !source.join("CURRENT").exists() { return Ok(None) }
    let failed = |error: std::io::Error| error.to_string();
    let copy = tempfile::Builder::new().prefix("ide-projects-").tempdir().map_err(failed)?;
    for entry in fs::read_dir(&source).map_err(failed)? {
        let entry = entry.map_err(failed)?;
        if entry.file_name() != "LOCK" { fs::copy(entry.path(), copy.path().join(entry.file_name())).map_err(failed)?; }
    }
    let options = Options { create_if_missing: false, ..Default::default() };
    let mut database = DB::open(copy.path(), options).map_err(|error| error.to_string())?;
    let mut entries = database.new_iter().map_err(|error| error.to_string())?;
    let mut found = Map::new();
    while let Some((key, value)) = entries.next() {
        if let (Some(key), Some(value)) = (key.strip_prefix(ORIGIN).and_then(text), text(&value)) { found.insert(key, value.into()); }
    }
    Ok(Some(found).filter(|found| !found.is_empty()))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn projects_are_read_and_the_original_stays() {
        let profile = tempfile::tempdir().unwrap();
        assert_eq!(read(profile.path()), Ok(None));
        let folder = profile.path().join("Local Storage").join("leveldb");
        fs::create_dir_all(&folder).unwrap();
        let mut database = DB::open(&folder, Options::default()).unwrap();
        let wide = |text: &str| std::iter::once(0).chain(text.encode_utf16().flat_map(u16::to_le_bytes)).collect::<Vec<u8>>();
        let big = "\u{1f680} za\u{17c}\u{f3}\u{142}\u{107}".repeat(5000);
        database.put(b"_file://\0\x01ide.project.v2.1", &wide(&big)).unwrap();
        database.put(b"_file://\0\x01theme", b"\x01d\xe9").unwrap();
        database.put(b"_https://other.example\0\x01theme", b"\x01no").unwrap();
        database.put(b"_file://\0\x01gone", b"\x01x").unwrap();
        database.delete(b"_file://\0\x01gone").unwrap();
        database.flush().unwrap();
        drop(database);
        let before = fs::read_dir(&folder).unwrap().count();
        let found = read(profile.path()).unwrap().unwrap();
        assert_eq!(found.len(), 2);
        assert_eq!((found["ide.project.v2.1"].as_str(), found["theme"].as_str()), (Some(big.as_str()), Some("d\u{e9}")));
        assert_eq!(fs::read_dir(&folder).unwrap().count(), before);
        fs::write(folder.join("CURRENT"), "broken\n").unwrap();
        assert!(read(profile.path()).is_err());
    }
}
