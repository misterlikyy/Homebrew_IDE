//! Collects the interface files next to the engine, so the app is one single file.
use std::{fs, path::Path};

const INTERFACE: [&str; 6] = ["index.html", "workspace.js", "serial-runtime.js", "collaboration-ui.js", "collaboration-hardware.js", "collaboration.bundle.js"];

fn main() {
    let target = Path::new("ui");
    fs::create_dir_all(target.join("fonts")).unwrap();
    let copy = |name: &str| {
        let source = Path::new("..").join(name);
        println!("cargo:rerun-if-changed={}", source.display());
        fs::copy(&source, target.join(name)).unwrap_or_else(|error| panic!("{name}: {error}. Run \"npm run build:collab\" in source first."));
    };
    INTERFACE.iter().for_each(|name| copy(name));
    copy("fonts/RussoOne-Regular.ttf");
    println!("cargo:rerun-if-env-changed=IDE_UPDATE_FEED");
    tauri_build::build();
}
