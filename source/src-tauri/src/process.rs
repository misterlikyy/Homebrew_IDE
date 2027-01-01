//! Starts command-line tools and passes their output on as whole lines.
use std::{
    io::Read,
    path::Path,
    process::{Command, Stdio},
    sync::mpsc,
    time::{Duration, Instant},
};

#[derive(Default)]
pub struct Output {
    pub code: i32,
    /// Everything the tool printed.
    pub out: String,
    /// Only its standard output.
    pub so: String,
    pub missing: bool,
}

/// Chunks can end in the middle of a line or a character, and half a compiler message
/// would never be recognised in the Problems list.
#[derive(Default)]
pub struct LineReader(Vec<u8>);
impl LineReader {
    pub fn push(&mut self, data: &[u8], line: &mut dyn FnMut(&str)) {
        for &byte in data {
            if byte == b'\n' || byte == b'\r' { self.end(line) } else { self.0.push(byte) }
        }
    }
    pub fn end(&mut self, line: &mut dyn FnMut(&str)) {
        if !self.0.is_empty() { line(&String::from_utf8_lossy(&self.0)) }
        self.0.clear();
    }
}

/// A tool started from the AppImage must use the system's own libraries.
pub fn command(program: impl AsRef<std::ffi::OsStr>) -> Command {
    let mut command = Command::new(program);
    if std::env::var_os("APPDIR").is_some() {
        for name in ["LD_LIBRARY_PATH", "GTK_PATH", "GTK_EXE_PREFIX", "GTK_DATA_PREFIX", "GIO_MODULE_DIR", "GDK_PIXBUF_MODULE_FILE", "GSETTINGS_SCHEMA_DIR", "PYTHONHOME", "PYTHONPATH"] {
            command.env_remove(name);
        }
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // no console window
    }
    command
}

pub fn run(program: &Path, args: &[&str], folder: Option<&Path>, timeout: Option<Duration>, line: &mut dyn FnMut(&str)) -> Output {
    let mut command = command(program);
    command.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    if let Some(folder) = folder { command.current_dir(folder); }
    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(error) => return Output { code: -1, missing: error.kind() == std::io::ErrorKind::NotFound, ..Default::default() },
    };
    let (send, receive) = mpsc::channel::<(bool, Vec<u8>)>();
    let pipes: [(bool, Box<dyn Read + Send>); 2] = [(true, Box::new(child.stdout.take().unwrap())), (false, Box::new(child.stderr.take().unwrap()))];
    for (standard, mut pipe) in pipes {
        let send = send.clone();
        std::thread::spawn(move || {
            let mut buffer = [0; 8192];
            while let Ok(count @ 1..) = pipe.read(&mut buffer) {
                if send.send((standard, buffer[..count].to_vec())).is_err() { break }
            }
        });
    }
    drop(send);
    let end = timeout.map(|time| Instant::now() + time);
    let (mut all, mut standard, mut timed_out) = (Vec::new(), Vec::new(), false);
    let mut lines = [LineReader::default(), LineReader::default()];
    loop {
        let wait = end.map_or(Duration::from_secs(3600), |end| end.saturating_duration_since(Instant::now()));
        match receive.recv_timeout(wait) {
            Ok((is_standard, data)) => {
                lines[is_standard as usize].push(&data, line);
                all.extend(&data);
                if is_standard { standard.extend(data) }
            }
            Err(mpsc::RecvTimeoutError::Timeout) if end.is_some() => { timed_out = true; let _ = child.kill(); break }
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }
    lines.iter_mut().rev().for_each(|reader| reader.end(line));
    let code = child.wait().ok().and_then(|status| status.code()).unwrap_or(-1);
    let mut out = String::from_utf8_lossy(&all).into_owned();
    if timed_out { out.push_str("\nBoard read timed out.") }
    Output { code: if timed_out { -1 } else { code }, out, so: String::from_utf8_lossy(&standard).into_owned(), missing: false }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn lines_arrive_whole() {
        let (mut reader, mut lines) = (LineReader::default(), Vec::new());
        let text = "main.ino:3:1: error: caf\u{e9}\r\nsecond\n\nlast".as_bytes();
        for byte in text { reader.push(&[*byte], &mut |line| lines.push(line.to_string())) }
        assert_eq!(lines, ["main.ino:3:1: error: caf\u{e9}", "second"]);
        reader.end(&mut |line| lines.push(line.to_string()));
        assert_eq!(lines.last().unwrap(), "last");
    }
    #[test]
    fn a_missing_tool_is_reported() {
        assert!(run(Path::new("no-such-tool-here"), &[], None, None, &mut |_| {}).missing);
    }
    #[cfg(unix)]
    #[test]
    fn output_code_and_timeout() {
        let sh = Path::new("/bin/sh");
        let result = run(sh, &["-c", "echo one; echo two >&2; exit 3"], None, None, &mut |_| {});
        assert_eq!((result.code, result.so.as_str()), (3, "one\n"));
        assert!(result.out.contains("two"));
        let started = Instant::now();
        let slow = run(sh, &["-c", "exec sleep 20"], None, Some(Duration::from_millis(200)), &mut |_| {});
        assert!(slow.code != 0 && slow.out.contains("timed out") && started.elapsed() < Duration::from_secs(5));
    }
}
