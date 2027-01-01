//! Reading the compiled program back from an Arduino Uno. Nothing here can write to the board.
use std::{collections::{HashMap, HashSet}, path::{Path, PathBuf}};

#[derive(Debug)]
pub struct Reader { pub command: PathBuf, pub config: PathBuf, pub args: Vec<String> }

pub fn read_command(properties: &str, port: &str) -> Result<Reader, String> {
    let values: HashMap<&str, &str> = properties.lines().filter_map(|line| line.split_once('=')).map(|(name, value)| (name.trim(), value.trim())).collect();
    let root = ["tools.avrdude.path", "runtime.tools.avrdude.path"].iter().filter_map(|name| values.get(name)).find(|path| !path.is_empty());
    let root = match root {
        Some(root) if !root.contains('{') && values.get("build.mcu") == Some(&"atmega328p") && values.get("upload.protocol") == Some(&"arduino") => Path::new(root),
        _ => return Err("Firmware download currently supports the classic Arduino Uno (ATmega328P) with its serial bootloader.".into()),
    };
    let config = root.join("etc").join("avrdude.conf");
    // Read only: never erase, write, or override the device signature.
    let args = ["-C", &config.to_string_lossy(), "-p", "atmega328p", "-c", "arduino", "-P", port, "-b", "115200", "-n", "-D", "-U", "flash:r:firmware.hex:i"].map(String::from).to_vec();
    Ok(Reader { command: root.join("bin").join(if cfg!(windows) { "avrdude.exe" } else { "avrdude" }), config, args })
}

fn record(line: &str) -> Option<Vec<u8>> {
    let digits = line.strip_prefix(':')?;
    if digits.is_empty() || digits.len() % 2 != 0 || !digits.bytes().all(|digit| digit.is_ascii_hexdigit()) { return None }
    (0..digits.len()).step_by(2).map(|at| u8::from_str_radix(&digits[at..at + 2], 16).ok()).collect()
}

/// Returns the number of bytes in the firmware, or why the file cannot be trusted.
pub fn validate_hex(text: &str) -> Result<usize, String> {
    let (mut base, mut end, mut addresses) = (0usize, false, HashSet::new());
    for line in text.trim().lines() {
        let data = record(line).filter(|_| !end).ok_or("The board returned invalid Intel HEX data.")?;
        if data.len() < 5 || data.len() != data[0] as usize + 5 || data.iter().fold(0u8, |sum, byte| sum.wrapping_add(*byte)) != 0 {
            return Err("The firmware checksum is invalid. Try reading the board again.".into());
        }
        let (count, address) = (data[0] as usize, u16::from_be_bytes([data[1], data[2]]) as usize);
        match data[3] {
            0 if base + address + count > 32768 => return Err("The firmware is larger than Uno flash memory.".into()),
            0 => addresses.extend((0..count).map(|at| base + address + at)),
            1 if count == 0 && address == 0 => end = true,
            kind @ (2 | 4) if count == 2 && address == 0 => base = u16::from_be_bytes([data[4], data[5]]) as usize * if kind == 2 { 16 } else { 65536 },
            _ => return Err("The board returned an unsupported Intel HEX record.".into()),
        }
    }
    if !end || addresses.is_empty() { return Err("No complete firmware was read from the board.".into()) }
    Ok(addresses.len())
}

#[cfg(test)]
mod tests {
    use super::*;
    const UNO: &str = "build.mcu=atmega328p\nupload.protocol=arduino\nruntime.tools.avrdude.path=/tools/avrdude\n";
    #[test]
    fn the_command_only_reads() {
        let reader = read_command(UNO, "/dev/ttyUSB0").unwrap();
        assert!(reader.args.contains(&"-n".into()) && reader.args.contains(&"flash:r:firmware.hex:i".into()));
        assert!(!reader.args.iter().any(|arg| arg == "-e" || arg == "-F" || arg.contains(":w:")));
        assert!(read_command(&UNO.replace("328p", "2560"), "x").is_err());
        assert!(read_command(&UNO.replace("/tools", "{runtime}"), "x").is_err());
    }
    #[test]
    fn hex_files_are_checked() {
        assert_eq!(validate_hex(":0400000001020304F2\n:00000001FF\n"), Ok(4));
        for bad in ["", ":0400000001020304F2", ":0400000001020304F3\n:00000001FF", "hello", ":00000001FF\n:0400000001020304F2", ":020000040001F9\n:0400000001020304F2\n:00000001FF"] {
            assert!(validate_hex(bad).is_err(), "{bad}");
        }
    }
}
