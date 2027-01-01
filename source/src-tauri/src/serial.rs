//! The connection to the board. Every window can hold one port, and a port belongs to one window.
use serde_json::{json, Value};
use serialport::{SerialPort, SerialPortType};
use std::{
    collections::HashMap,
    io::{ErrorKind, Read, Write},
    sync::{atomic::{AtomicBool, Ordering}, Arc, Mutex},
    thread::JoinHandle,
    time::{Duration, Instant},
};

type Emit = Arc<dyn Fn(&str, Value) + Send + Sync>;
struct Connection { address: String, token: String, closing: Arc<AtomicBool>, port: Option<Arc<Mutex<Box<dyn SerialPort>>>>, reader: Option<JoinHandle<()>> }
pub struct Serial { open: Mutex<HashMap<String, Connection>>, emit: Emit }

pub fn ports() -> Vec<Value> {
    serialport::available_ports().unwrap_or_default().into_iter().map(|port| match port.port_type {
        SerialPortType::UsbPort(usb) => {
            let maker = usb.manufacturer.unwrap_or_default();
            let arduino = [&maker, usb.product.as_ref().unwrap_or(&maker)].into_iter().find(|name| name.to_lowercase().contains("arduino")).cloned().unwrap_or_default();
            let label = usb.product.filter(|name| !name.is_empty()).or(Some(maker).filter(|name| !name.is_empty())).unwrap_or_else(|| port.port_name.clone());
            json!({ "address": port.port_name, "serialNumber": usb.serial_number.unwrap_or_default(), "vid": usb.vid, "pid": usb.pid, "board": arduino, "label": label })
        }
        _ => json!({ "address": port.port_name, "serialNumber": "", "vid": null, "pid": null, "board": "", "label": port.port_name }),
    }).collect()
}

impl Serial {
    pub fn new(emit: Emit) -> Self { Self { open: Mutex::default(), emit } }

    pub fn open(&self, owner: &str, address: &str, baud: u64, token: &str) -> Result<(), String> {
        if uuid::Uuid::parse_str(token).is_err() || token.len() != 36 { return Err("Invalid serial connection identifier.".into()) }
        if !(300..=2_000_000).contains(&baud) { return Err("Unsupported baud rate.".into()) }
        let closing = Arc::new(AtomicBool::new(false));
        {
            let mut open = self.open.lock().unwrap();
            if open.contains_key(owner) { return Err("Close the existing serial connection before reopening it.".into()) }
            if open.values().any(|other| other.address == address) { return Err("This Arduino is already connected in another app window.".into()) }
            open.insert(owner.into(), Connection { address: address.into(), token: token.into(), closing: closing.clone(), port: None, reader: None });
        }
        let opened = serialport::new(address, baud as u32).timeout(Duration::from_millis(50)).dtr_on_open(true).open()
            .and_then(|port| Ok((port.try_clone()?, port)));
        let mut open = self.open.lock().unwrap();
        let (reading, writing) = match opened {
            Ok(_) if closing.load(Ordering::SeqCst) => { open.remove(owner); return Err("Serial connection cancelled.".into()) }
            Ok(pair) => pair,
            Err(error) => { open.remove(owner); return Err(error.to_string()) }
        };
        let (emit, label, id) = (self.emit.clone(), owner.to_string(), token.to_string());
        let reader = std::thread::spawn(move || {
            let problem = read(reading, &closing, |data| emit(&label, json!({ "token": id, "kind": "data", "data": data })));
            if let Some(message) = problem { emit(&label, json!({ "token": id, "kind": "error", "message": message })) }
        });
        if let Some(connection) = open.get_mut(owner) {
            connection.port = Some(Arc::new(Mutex::new(writing)));
            connection.reader = Some(reader);
        }
        Ok(())
    }

    /// Returns once the port is free again.
    pub fn close(&self, owner: &str, token: Option<&str>) {
        let reader = {
            let mut open = self.open.lock().unwrap();
            let Some(connection) = open.get_mut(owner).filter(|connection| token.is_none_or(|token| token == connection.token)) else { return };
            connection.closing.store(true, Ordering::SeqCst);
            connection.port.take().and(connection.reader.take())
        };
        if reader.is_none() {
            // Still opening: open() sees the flag and lets go of the port.
            for _ in 0..100 {
                if !self.open.lock().unwrap().contains_key(owner) { return }
                std::thread::sleep(Duration::from_millis(50));
            }
        }
        if let Some(reader) = reader { let _ = reader.join(); }
        let connection = self.open.lock().unwrap().remove(owner);
        if let Some(connection) = connection { (self.emit)(owner, json!({ "token": connection.token, "kind": "closed", "message": "" })) }
    }

    pub fn write(&self, owner: &str, token: &str, data: &[u8]) -> Result<(), String> {
        if data.len() > 65536 { return Err("Invalid serial write.".into()) }
        let port = self.open.lock().unwrap().get(owner).filter(|connection| connection.token == token && !connection.closing.load(Ordering::SeqCst))
            .and_then(|connection| connection.port.clone()).ok_or("The Arduino serial connection is closed.")?;
        let (mut port, mut rest, mut progress) = (port.lock().unwrap(), data, Instant::now());
        while !rest.is_empty() {
            match port.write(rest) {
                Ok(count) => { rest = &rest[count..]; progress = Instant::now() }
                Err(error) if matches!(error.kind(), ErrorKind::TimedOut | ErrorKind::Interrupted | ErrorKind::WouldBlock) && progress.elapsed() < Duration::from_secs(5) => {}
                Err(error) => return Err(error.to_string()),
            }
        }
        port.flush().map_err(|error| error.to_string())
    }

    pub fn in_use(&self, address: &str) -> bool { self.open.lock().unwrap().values().any(|connection| connection.address == address) }
}

/// Reads until the connection is closed here (None) or lost (the reason).
fn read(mut port: Box<dyn SerialPort>, closing: &AtomicBool, mut send: impl FnMut(&[u8])) -> Option<String> {
    let mut buffer = vec![0; 65536];
    while !closing.load(Ordering::SeqCst) {
        match port.read(&mut buffer) {
            Ok(0) => return Some("The serial device was disconnected.".into()),
            Ok(mut count) => {
                // Collect what arrives together instead of sending single letters to the window.
                std::thread::sleep(Duration::from_millis(8));
                if port.bytes_to_read().is_ok_and(|more| more > 0) && count < buffer.len() {
                    if let Ok(more) = port.read(&mut buffer[count..]) { count += more }
                }
                if !closing.load(Ordering::SeqCst) { send(&buffer[..count]) }
            }
            Err(error) if matches!(error.kind(), ErrorKind::TimedOut | ErrorKind::Interrupted | ErrorKind::WouldBlock) => {}
            Err(error) => return Some(error.to_string()),
        }
    }
    None
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::sync::mpsc;
    const TOKEN: &str = "01234567-89ab-cdef-0123-456789abcdef";

    #[test]
    fn a_port_opens_reads_writes_and_closes() {
        let (mut board, side) = serialport::TTYPort::pair().unwrap();
        let address = side.name().unwrap();
        let (send, receive) = mpsc::channel();
        let send = Mutex::new(send);
        let serial = Serial::new(Arc::new(move |owner, value| { let _ = send.lock().unwrap().send((owner.to_string(), value)); }));
        assert!(serial.open("w1", &address, 9600, "bad").is_err());
        assert!(serial.open("w1", &address, 5, TOKEN).is_err());
        assert!(serial.open("w1", "/dev/no-such-port", 9600, TOKEN).is_err());
        drop(side);
        serial.open("w1", &address, 9600, TOKEN).unwrap();
        assert!(serial.in_use(&address));
        assert!(serial.open("w1", "/dev/other", 9600, TOKEN).unwrap_err().contains("existing"));
        assert!(serial.open("w2", &address, 9600, TOKEN).unwrap_err().contains("another app window"));

        board.write_all("caf\u{e9}\n".as_bytes()).unwrap();
        let mut data = Vec::new();
        while data.len() < 6 {
            let (owner, value) = receive.recv_timeout(Duration::from_secs(3)).unwrap();
            assert_eq!((owner.as_str(), &value["kind"]), ("w1", &json!("data")));
            data.extend(value["data"].as_array().unwrap().iter().map(|byte| byte.as_u64().unwrap() as u8));
        }
        assert_eq!(data, "caf\u{e9}\n".as_bytes());

        assert!(serial.write("w1", "other", b"x").is_err());
        serial.write("w1", TOKEN, b"L1\n").unwrap();
        let mut answer = [0; 3];
        board.set_timeout(Duration::from_secs(3)).unwrap();
        board.read_exact(&mut answer).unwrap();
        assert_eq!(&answer, b"L1\n");

        serial.close("w1", Some("other"));
        assert!(serial.in_use(&address));
        serial.close("w1", Some(TOKEN));
        assert!(!serial.in_use(&address));
        assert_eq!(receive.recv_timeout(Duration::from_secs(1)).unwrap().1["kind"], "closed");
        serial.open("w2", &address, 9600, TOKEN).unwrap();
        drop(board);
        assert_eq!(receive.recv_timeout(Duration::from_secs(3)).unwrap().1["kind"], "error");
        serial.close("w2", None);
    }
}
