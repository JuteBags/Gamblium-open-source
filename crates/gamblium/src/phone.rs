//! Phone drop (owner, Dec 18 2026): send anything between this computer and a phone on the same
//! Wi-Fi by scanning a QR code. No app on the phone, no cloud.
//!
//! `gamblium phone serve` is a small web server of its own, started by the helper when the Phone
//! page asks and ended by Stop or after 30 minutes with no request. It listens on the home network
//! and writes `Gamblium\phone\link.json` (port, address, the phone's token, the laptop's token,
//! the key) for the helper and the laptop page.
//!
//! - The QR code holds `http://<lan address>:<port>/p/<token>/#<key>`. A browser never sends the
//!   part after `#`, so the key reaches the phone only through the camera.
//! - Everything between phone and laptop is sealed with ChaCha20-Poly1305 under that key, in
//!   1 MiB pieces, each bound to its item and place (`<id>:<n>`), so pieces cannot be swapped.
//!   The phone's side is `extension/phone/aead.js` (a page on plain http has no WebCrypto).
//! - What this does not stop: the page itself arrives over plain http, so somebody actively
//!   tampering with the Wi-Fi could change the page's script. It stops anyone merely listening.
//! - Without a shared Wi-Fi the laptop makes one (hotspot.rs): the page shows a code to join it,
//!   then this link's code with the laptop's address there. It ends with the link.
//! - The laptop page talks to `/l/<laptop token>/...`, accepted from this computer only.
//! - Received files go to `Downloads\Gamblium phone`.

use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{ChaCha20Poly1305, Key, Nonce};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpListener, TcpStream, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// A link answers only the program version that made it: the page asks for what that one knows.
const VERSION: &str = env!("CARGO_PKG_VERSION");
/// Plain bytes per sealed piece.
pub const PIECE: usize = 1 << 20;
/// No request for this long and the server ends.
const IDLE: Duration = Duration::from_secs(30 * 60);
/// Its browser closed: time enough for a restart, whose Phone page takes the link over.
const BROWSER_GONE: Duration = Duration::from_secs(60);
/// The largest file either side may send.
const MAX_FILE: u64 = 8 << 30;
/// The largest text or link.
const MAX_TEXT: usize = 1 << 20;

const PHONE_PAGE: &str = include_str!("../../../extension/phone/phone.html");
const PHONE_JS: &str = include_str!("../../../extension/phone/phone.js");
const AEAD_JS: &str = include_str!("../../../extension/phone/aead.js");

fn gamblium_dir() -> Option<PathBuf> {
    std::env::var_os("LOCALAPPDATA").map(|d| PathBuf::from(d).join("Gamblium"))
}

fn phone_dir() -> Option<PathBuf> {
    gamblium_dir().map(|g| g.join("phone"))
}

fn link_file() -> Option<PathBuf> {
    phone_dir().map(|d| d.join("link.json"))
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn random<const N: usize>() -> [u8; N] {
    let mut b = [0u8; N];
    getrandom::getrandom(&mut b).expect("random numbers");
    b
}

/// The address phones on the same network reach this computer at: the one Windows would use
/// to go out (no packet is sent). Only private ranges count.
pub fn lan_address() -> Option<Ipv4Addr> {
    let s = UdpSocket::bind("0.0.0.0:0").ok()?;
    s.connect("192.0.2.1:9").ok()?; // TEST-NET-1: a route lookup only
    match s.local_addr().ok()?.ip() {
        IpAddr::V4(ip) if is_private(ip) => Some(ip),
        _ => None,
    }
}

pub fn is_private(ip: Ipv4Addr) -> bool {
    let o = ip.octets();
    o[0] == 10 || (o[0] == 172 && (16..=31).contains(&o[1])) || (o[0] == 192 && o[1] == 168)
}

/// A file name that is safe to create in the received folder.
pub fn safe_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or("");
    let mut s: String = base
        .chars()
        .map(|c| if c.is_control() || r#"<>:"/\|?*"#.contains(c) { '_' } else { c })
        .collect::<String>()
        .trim_matches(|c: char| c == ' ' || c == '.')
        .chars()
        .take(150)
        .collect();
    let stem = s.split('.').next().unwrap_or("").to_ascii_uppercase();
    const RESERVED: [&str; 22] = ["CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9"];
    if s.is_empty() || RESERVED.contains(&stem.as_str()) {
        s = format!("file {s}").trim().to_owned();
    }
    s
}

/// `name`, or `name (2)`, `name (3)`... whichever is free in `dir`.
fn free_path(dir: &Path, name: &str) -> PathBuf {
    let p = dir.join(name);
    if !p.exists() {
        return p;
    }
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 => (&name[..i], &name[i..]),
        _ => (name, ""),
    };
    (2..).map(|n| dir.join(format!("{stem} ({n}){ext}"))).find(|p| !p.exists()).unwrap()
}

pub fn received_dir() -> PathBuf {
    let home = std::env::var_os("USERPROFILE").map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
    home.join("Downloads").join("Gamblium phone")
}

// ---------- sealing ----------

/// nonce (12) + ciphertext + tag (16), bound to `aad`.
pub fn seal(key: &[u8; 32], aad: &str, plain: &[u8]) -> Vec<u8> {
    let nonce = random::<12>();
    let ct = ChaCha20Poly1305::new(Key::from_slice(key))
        .encrypt(Nonce::from_slice(&nonce), Payload { msg: plain, aad: aad.as_bytes() })
        .expect("sealing");
    let mut out = nonce.to_vec();
    out.extend(ct);
    out
}

pub fn open(key: &[u8; 32], aad: &str, sealed: &[u8]) -> Option<Vec<u8>> {
    if sealed.len() < 28 {
        return None;
    }
    ChaCha20Poly1305::new(Key::from_slice(key))
        .decrypt(Nonce::from_slice(&sealed[..12]), Payload { msg: &sealed[12..], aad: aad.as_bytes() })
        .ok()
}

// ---------- what was exchanged ----------

#[derive(Clone)]
struct Item {
    id: String,
    /// "in" (phone to laptop) or "out" (laptop to phone).
    dir: &'static str,
    /// "file" or "text".
    kind: String,
    name: String,
    size: u64,
    /// Bytes so far (an incoming file fills piece by piece).
    got: u64,
    text: Option<String>,
    path: Option<PathBuf>,
    at: u64,
}

impl Item {
    fn view(&self, for_laptop: bool) -> Value {
        let mut v = json!({
            "id": self.id, "dir": self.dir, "kind": self.kind, "name": self.name,
            "size": self.size, "got": self.got, "done": self.got >= self.size, "at": self.at,
            "pieces": self.size.div_ceil(PIECE as u64),
        });
        if let Some(t) = &self.text {
            v["text"] = json!(t);
        }
        if for_laptop {
            if let Some(p) = &self.path {
                v["path"] = json!(p.to_string_lossy());
            }
        }
        v
    }
}

struct State {
    key: [u8; 32],
    token: String,
    ltoken: String,
    items: Vec<Item>,
    /// Incoming files still filling: id -> partial file.
    filling: HashMap<String, PathBuf>,
    /// Which pieces of each have arrived: one sent twice (a retry on bad Wi-Fi) counts once.
    pieces: HashMap<String, std::collections::HashSet<u64>>,
    phone_seen: u64,
    phone_agent: String,
    last: Instant,
    stop: bool,
    port: u16,
    /// The hotspot is on because this link switched it on: it goes off with it.
    hotspot_ours: bool,
}

// ---------- the helper's side ----------

/// Starts the server if it is not running; returns what the Phone page shows.
/// It ends with the browser that asked for it (`BROWSER_GONE`).
pub fn start(browser: Option<u32>) -> Result<Value, String> {
    if let Some(dir) = phone_dir() {
        let _ = fs::create_dir_all(&dir);
        let _ = match browser {
            Some(pid) => fs::write(dir.join("browser.pid"), pid.to_string()),
            None => fs::remove_file(dir.join("browser.pid")), // from a terminal: no browser to wait for
        };
    }
    if let Some(v) = running_link() {
        return Ok(v);
    }
    stop(); // one left from before an update runs the old program: it makes room
    let dir = phone_dir().ok_or("LOCALAPPDATA is not set")?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let _ = fs::remove_file(dir.join("link.json"));
    let me = std::env::current_exe().map_err(|e| e.to_string())?;
    crate::launch::spawn_outliving(&me, &["phone".into(), "serve".into()]).map_err(|e| format!("could not start the phone link: {e}"))?;
    let until = Instant::now() + Duration::from_secs(5);
    while Instant::now() < until {
        std::thread::sleep(Duration::from_millis(100));
        if let Some(v) = running_link() {
            return Ok(v);
        }
    }
    Err("the phone link did not start".into())
}

/// link.json of a server that is still running, with the addresses filled in.
fn running_link() -> Option<Value> {
    let v: Value = serde_json::from_slice(&fs::read(link_file()?).ok()?).ok()?;
    let pid = v["pid"].as_u64()? as u32;
    if v["version"].as_str() != Some(VERSION) || !crate::procs::is_running(pid) {
        return None;
    }
    let (ip, port) = (v["ip"].as_str()?, v["port"].as_u64()?);
    let (token, ltoken, key) = (v["token"].as_str()?, v["ltoken"].as_str()?, v["key"].as_str()?);
    // No address: no network a phone could share. The page offers the hotspot then.
    let url = if ip.is_empty() { String::new() } else { format!("http://{ip}:{port}/p/{token}/#{key}") };
    Some(json!({
        "phoneUrl": url,
        "laptopUrl": format!("http://127.0.0.1:{port}/l/{ltoken}/"),
        "address": ip, "port": port, "since": v["since"],
        "qrSvg": if url.is_empty() { String::new() } else { qr_svg(&url) },
    }))
}

/// `path` when it is a file inside the received folder (no `..` tricks), for "Show in folder".
pub fn received_file(path: &str) -> Option<PathBuf> {
    let dir = received_dir().canonicalize().ok()?;
    let p = Path::new(path).canonicalize().ok()?;
    (p.starts_with(&dir) && p.is_file()).then_some(p)
}

/// The QR code of `text` as an SVG picture (dark on light, as phone cameras expect).
pub fn qr_svg(text: &str) -> String {
    match qrcode::QrCode::with_error_correction_level(text.as_bytes(), qrcode::EcLevel::M) {
        Ok(code) => code
            .render::<qrcode::render::svg::Color>()
            .min_dimensions(220, 220)
            .dark_color(qrcode::render::svg::Color("#111214"))
            .light_color(qrcode::render::svg::Color("#ffffff"))
            .quiet_zone(true)
            .build(),
        Err(_) => String::new(),
    }
}

/// Ends the server.
pub fn stop() -> Value {
    if let Some(v) = link_file().and_then(|f| fs::read(f).ok()).and_then(|b| serde_json::from_slice::<Value>(&b).ok()) {
        if let (Some(port), Some(lt)) = (v["port"].as_u64(), v["ltoken"].as_str()) {
            let _ = ureq::post(&format!("http://127.0.0.1:{port}/l/{lt}/stop")).timeout(Duration::from_secs(2)).call();
        }
    }
    if let Some(f) = link_file() {
        let _ = fs::remove_file(f);
    }
    json!({ "state": "off" })
}

pub fn status() -> Value {
    match running_link() {
        Some(v) => json!({ "state": "on", "link": v }),
        None => json!({ "state": "off" }),
    }
}

// ---------- the server ----------

/// The browser that last opened the Phone page still runs. Started by hand (no note): yes.
fn browser_there() -> bool {
    let note = phone_dir().and_then(|d| fs::read_to_string(d.join("browser.pid")).ok());
    note.and_then(|t| t.trim().parse().ok()).is_none_or(|pid: u32| crate::procs::is_running(pid))
}

pub fn serve() -> Result<(), String> {
    let ip = lan_address().map(|ip| ip.to_string()).unwrap_or_default();
    // Every interface, so the phone reaches it on the LAN address and the laptop page on
    // 127.0.0.1; the laptop's paths refuse anything but this computer.
    let listener = TcpListener::bind(("0.0.0.0", 0)).map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let key = random::<32>();
    let st = Arc::new(Mutex::new(State {
        key,
        token: hex(&random::<16>()),
        ltoken: hex(&random::<16>()),
        items: Vec::new(),
        filling: HashMap::new(),
        pieces: HashMap::new(),
        phone_seen: 0,
        phone_agent: String::new(),
        last: Instant::now(),
        stop: false,
        port,
        hotspot_ours: false,
    }));
    {
        let s = st.lock().unwrap();
        let link = json!({
            "pid": std::process::id(), "version": VERSION, "ip": ip, "port": port,
            "token": s.token, "ltoken": s.ltoken, "key": hex(&s.key), "since": now_ms(),
        });
        let dir = phone_dir().ok_or("LOCALAPPDATA is not set")?;
        fs::create_dir_all(dir.join("out")).map_err(|e| e.to_string())?;
        fs::write(dir.join("link.json"), link.to_string()).map_err(|e| e.to_string())?;
    }
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let mut looked = Instant::now();
    let mut browser_seen = Instant::now();
    loop {
        if looked.elapsed() > Duration::from_secs(5) {
            looked = Instant::now();
            if browser_there() {
                browser_seen = looked;
            }
        }
        if browser_seen.elapsed() > BROWSER_GONE {
            break;
        }
        {
            let s = st.lock().unwrap();
            if s.stop || s.last.elapsed() > IDLE {
                break;
            }
        }
        match listener.accept() {
            Ok((stream, peer)) => {
                let st = st.clone();
                std::thread::spawn(move || {
                    let _ = stream.set_nonblocking(false);
                    let _ = stream.set_read_timeout(Some(Duration::from_secs(60)));
                    let _ = connection(stream, peer, &st);
                });
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => std::thread::sleep(Duration::from_millis(50)),
            Err(_) => std::thread::sleep(Duration::from_millis(200)),
        }
    }
    if st.lock().unwrap().hotspot_ours {
        crate::hotspot::off();
    }
    // Files the phone was given are copies: remove them. Received files stay.
    if let Some(d) = phone_dir() {
        let _ = fs::remove_dir_all(d.join("out"));
        let s = st.lock().unwrap();
        for p in s.filling.values() {
            let _ = fs::remove_file(p);
        }
        let mine = fs::read(d.join("link.json")).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok());
        if mine.is_some_and(|v| v["pid"].as_u64() == Some(std::process::id() as u64)) {
            let _ = fs::remove_file(d.join("link.json"));
        }
    }
    Ok(())
}

#[allow(dead_code)]
struct Request {
    method: String,
    path: String,
    query: HashMap<String, String>,
    headers: HashMap<String, String>,
    body: Vec<u8>,
}

fn pct_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'%' if i + 2 < b.len() => {
                match u8::from_str_radix(std::str::from_utf8(&b[i + 1..i + 3]).unwrap_or("zz"), 16) {
                    Ok(v) => {
                        out.push(v);
                        i += 3;
                        continue;
                    }
                    Err(_) => out.push(b'%'),
                }
            }
            b'+' => out.push(b' '),
            c => out.push(c),
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn read_request(stream: &mut TcpStream) -> Result<Request, String> {
    let mut r = BufReader::new(stream.try_clone().map_err(|e| e.to_string())?);
    let mut line = String::new();
    r.read_line(&mut line).map_err(|e| e.to_string())?;
    let mut parts = line.split_whitespace();
    let method = parts.next().ok_or("empty request")?.to_owned();
    let target = parts.next().ok_or("no path")?.to_owned();
    let mut headers = HashMap::new();
    loop {
        let mut h = String::new();
        r.read_line(&mut h).map_err(|e| e.to_string())?;
        let h = h.trim_end();
        if h.is_empty() {
            break;
        }
        if headers.len() > 60 {
            return Err("too many headers".into());
        }
        if let Some((k, v)) = h.split_once(':') {
            headers.insert(k.trim().to_ascii_lowercase(), v.trim().to_owned());
        }
    }
    let len: usize = headers.get("content-length").and_then(|v| v.parse().ok()).unwrap_or(0);
    // A sealed piece is PIECE + 28 bytes; a laptop upload is streamed in pieces too.
    if len > PIECE + 4096 {
        return Err("body too large".into());
    }
    let mut body = vec![0u8; len];
    r.read_exact(&mut body).map_err(|e| e.to_string())?;
    let (path, q) = target.split_once('?').unwrap_or((&target, ""));
    let query = q
        .split('&')
        .filter_map(|kv| kv.split_once('='))
        .map(|(k, v)| (pct_decode(k), pct_decode(v)))
        .collect();
    Ok(Request { method, path: path.to_owned(), query, headers, body })
}

fn respond(stream: &mut TcpStream, code: u16, ctype: &str, body: &[u8]) -> std::io::Result<()> {
    let reason = match code {
        200 => "OK",
        400 => "Bad Request",
        403 => "Forbidden",
        404 => "Not Found",
        413 => "Payload Too Large",
        _ => "Error",
    };
    write!(
        stream,
        "HTTP/1.1 {code} {reason}\r\nContent-Type: {ctype}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n",
        body.len()
    )?;
    stream.write_all(body)?;
    stream.flush()
}

fn json_reply(stream: &mut TcpStream, v: Value) -> std::io::Result<()> {
    respond(stream, 200, "application/json", v.to_string().as_bytes())
}

fn err_reply(stream: &mut TcpStream, code: u16, msg: &str) -> std::io::Result<()> {
    respond(stream, code, "application/json", json!({ "error": msg }).to_string().as_bytes())
}

/// Tokens compared in constant time.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn connection(mut stream: TcpStream, peer: SocketAddr, st: &Arc<Mutex<State>>) -> Result<(), String> {
    let req = match read_request(&mut stream) {
        Ok(r) => r,
        Err(e) => {
            let _ = err_reply(&mut stream, 400, &e);
            return Ok(());
        }
    };
    let segs: Vec<&str> = req.path.trim_start_matches('/').split('/').collect();
    let (token, ltoken) = {
        let mut s = st.lock().unwrap();
        s.last = Instant::now();
        (s.token.clone(), s.ltoken.clone())
    };
    let r = match segs.as_slice() {
        ["p", t, rest @ ..] if same(t, &token) => {
            {
                let mut s = st.lock().unwrap();
                s.phone_seen = now_ms();
                if let Some(a) = req.headers.get("user-agent") {
                    s.phone_agent = a.chars().take(200).collect();
                }
            }
            phone_route(&mut stream, &req, rest, st)
        }
        ["l", t, rest @ ..] if same(t, &ltoken) => {
            if !peer.ip().is_loopback() {
                return err_reply(&mut stream, 403, "this computer only").map_err(|e| e.to_string());
            }
            laptop_route(&mut stream, &req, rest, st)
        }
        _ => err_reply(&mut stream, 404, "not found"),
    };
    r.map_err(|e| e.to_string())
}

fn phone_route(stream: &mut TcpStream, req: &Request, rest: &[&str], st: &Arc<Mutex<State>>) -> std::io::Result<()> {
    let key = st.lock().unwrap().key;
    match (req.method.as_str(), rest) {
        ("GET", [] | [""]) => respond(stream, 200, "text/html; charset=utf-8", PHONE_PAGE.as_bytes()),
        ("GET", ["phone.js"]) => respond(stream, 200, "text/javascript; charset=utf-8", PHONE_JS.as_bytes()),
        ("GET", ["aead.js"]) => respond(stream, 200, "text/javascript; charset=utf-8", AEAD_JS.as_bytes()),
        ("GET", ["list"]) => {
            let s = st.lock().unwrap();
            let list: Vec<Value> = s.items.iter().rev().map(|i| i.view(false)).collect();
            let body = seal(&key, "list", json!({ "items": list, "laptop": computer_name() }).to_string().as_bytes());
            respond(stream, 200, "application/octet-stream", &body)
        }
        ("POST", ["new"]) => {
            let Some(plain) = open(&key, "new", &req.body) else { return err_reply(stream, 400, "could not open: wrong key?") };
            let Ok(v) = serde_json::from_slice::<Value>(&plain) else { return err_reply(stream, 400, "bad request") };
            match new_item(st, "in", &v, None) {
                Ok(id) => json_reply(stream, json!({ "id": id })),
                Err(e) => err_reply(stream, 400, &e),
            }
        }
        ("POST", ["up", id, n]) => {
            let Ok(n) = n.parse::<u64>() else { return err_reply(stream, 400, "bad piece") };
            let Some(plain) = open(&key, &format!("{id}:{n}"), &req.body) else { return err_reply(stream, 400, "could not open the piece") };
            match put_piece(st, id, n, &plain) {
                Ok(v) => json_reply(stream, v),
                Err(e) => err_reply(stream, 400, &e),
            }
        }
        ("GET", ["get", id, n]) => {
            let Ok(n) = n.parse::<u64>() else { return err_reply(stream, 400, "bad piece") };
            match read_piece(st, id, n) {
                Ok(plain) => respond(stream, 200, "application/octet-stream", &seal(&key, &format!("{id}:{n}"), &plain)),
                Err(e) => err_reply(stream, 404, &e),
            }
        }
        _ => err_reply(stream, 404, "not found"),
    }
}

fn laptop_route(stream: &mut TcpStream, req: &Request, rest: &[&str], st: &Arc<Mutex<State>>) -> std::io::Result<()> {
    match (req.method.as_str(), rest) {
        ("GET", ["status"]) => {
            let s = st.lock().unwrap();
            let list: Vec<Value> = s.items.iter().rev().map(|i| i.view(true)).collect();
            json_reply(stream, json!({ "items": list, "phoneSeen": s.phone_seen, "phoneAgent": s.phone_agent, "folder": received_dir().to_string_lossy() }))
        }
        // A new item from this computer: {kind, name, size, text?}. A file's bytes follow with "put".
        ("POST", ["new"]) => {
            let Ok(v) = serde_json::from_slice::<Value>(&req.body) else { return err_reply(stream, 400, "bad request") };
            match new_item(st, "out", &v, None) {
                Ok(id) => json_reply(stream, json!({ "id": id })),
                Err(e) => err_reply(stream, 400, &e),
            }
        }
        ("POST", ["put", id, n]) => {
            let Ok(n) = n.parse::<u64>() else { return err_reply(stream, 400, "bad piece") };
            match put_piece(st, id, n, &req.body) {
                Ok(v) => json_reply(stream, v),
                Err(e) => err_reply(stream, 400, &e),
            }
        }
        // This laptop's own Wi-Fi: on, as it is, off. What it answers carries both codes.
        ("POST", ["hotspot", "on"]) => match crate::hotspot::on() {
            Ok((v, ours)) => {
                let mut s = st.lock().unwrap();
                s.hotspot_ours |= ours;
                json_reply(stream, hotspot_view(&s, v))
            }
            Err(e) => err_reply(stream, 400, &e),
        },
        ("GET", ["hotspot"]) => {
            let now = crate::hotspot::now();
            let s = st.lock().unwrap();
            json_reply(stream, now.map_or(json!({ "on": false }), |v| hotspot_view(&s, v)))
        }
        ("POST", ["hotspot", "off"]) => {
            let ours = std::mem::take(&mut st.lock().unwrap().hotspot_ours);
            if ours {
                crate::hotspot::off();
            }
            json_reply(stream, json!({ "on": false }))
        }
        ("POST", ["stop"]) => {
            st.lock().unwrap().stop = true;
            json_reply(stream, json!({ "state": "off" }))
        }
        _ => err_reply(stream, 404, "not found"),
    }
}

fn hotspot_view(s: &State, v: Value) -> Value {
    let url = format!("http://{}:{}/p/{}/#{}", v["address"].as_str().unwrap_or(""), s.port, s.token, hex(&s.key));
    json!({
        "on": true, "ours": s.hotspot_ours, "ssid": v["ssid"], "password": v["password"], "phones": v["phones"],
        "address": v["address"], "port": s.port,
        "wifiSvg": qr_svg(v["wifi"].as_str().unwrap_or("")), "pageSvg": qr_svg(&url),
    })
}

// ---------- Windows Firewall ----------

/// Asks Windows to run `firewall-allow` below with admin rights: Windows shows its own question,
/// and the person answers it. Waits for the end, so the page can say how it went.
pub fn ask_firewall() -> Result<Value, String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, ERROR_CANCELLED};
    use windows_sys::Win32::System::Threading::{GetExitCodeProcess, WaitForSingleObject};
    use windows_sys::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};
    let wide = |s: &std::ffi::OsStr| s.encode_wide().chain([0]).collect::<Vec<u16>>();
    let me = wide(std::env::current_exe().map_err(|e| e.to_string())?.as_os_str());
    let (verb, args) = (wide("runas".as_ref()), wide("phone firewall-allow".as_ref()));
    let mut i: SHELLEXECUTEINFOW = unsafe { std::mem::zeroed() };
    i.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
    i.fMask = SEE_MASK_NOCLOSEPROCESS;
    i.lpVerb = verb.as_ptr();
    i.lpFile = me.as_ptr();
    i.lpParameters = args.as_ptr();
    unsafe {
        if ShellExecuteExW(&mut i) == 0 {
            return Err(if GetLastError() == ERROR_CANCELLED { "Nothing was changed: Windows' question was answered with No.".into() } else { "Windows could not ask for permission.".into() });
        }
        let mut code = 1;
        WaitForSingleObject(i.hProcess, 30_000);
        GetExitCodeProcess(i.hProcess, &mut code);
        CloseHandle(i.hProcess);
        if code == 0 { Ok(json!({ "allowed": true })) } else { Err("Windows Firewall did not take the change.".into()) }
    }
}

/// Lets phones reach this program, and nothing else: incoming TCP, from the local network only.
/// A "block" rule for it (left by Cancel on Windows' first question) wins over any allow, so the
/// program's own incoming rules go first.
pub fn firewall_allow() -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let program = format!("program={}", std::env::current_exe().map_err(|e| e.to_string())?.display());
    let netsh = PathBuf::from(std::env::var_os("SystemRoot").ok_or("SystemRoot is not set")?).join("System32").join("netsh.exe");
    let run = |args: &[&str]| {
        std::process::Command::new(&netsh).args(["advfirewall", "firewall"]).args(args).creation_flags(0x0800_0000).output().map_err(|e| e.to_string())
    };
    run(&["delete", "rule", "name=all", "dir=in", &program])?; // none there is fine
    let r = run(&["add", "rule", "name=Gamblium phone", "dir=in", "action=allow", "protocol=TCP", "remoteip=localsubnet", "profile=any", &program])?;
    if r.status.success() { Ok(()) } else { Err(String::from_utf8_lossy(&r.stdout).trim().to_owned()) }
}

fn computer_name() -> String {
    std::env::var("COMPUTERNAME").unwrap_or_else(|_| "Laptop".into())
}

fn new_item(st: &Arc<Mutex<State>>, dir: &'static str, v: &Value, _path: Option<PathBuf>) -> Result<String, String> {
    let kind = v["kind"].as_str().unwrap_or("file");
    let id = hex(&random::<8>());
    let mut item = Item { id: id.clone(), dir, kind: kind.into(), name: String::new(), size: 0, got: 0, text: None, path: None, at: now_ms() };
    match kind {
        "text" => {
            let t = v["text"].as_str().ok_or("no text")?;
            if t.len() > MAX_TEXT {
                return Err("text too long".into());
            }
            item.size = t.len() as u64;
            item.got = item.size;
            item.name = t.lines().next().unwrap_or("").chars().take(80).collect();
            item.text = Some(t.to_owned());
        }
        "file" => {
            let size = v["size"].as_u64().ok_or("no size")?;
            if size > MAX_FILE {
                return Err("file too large (8 GB at most)".into());
            }
            item.name = safe_name(v["name"].as_str().unwrap_or("file"));
            item.size = size;
            let path = if dir == "in" {
                let d = received_dir();
                fs::create_dir_all(&d).map_err(|e| e.to_string())?;
                let p = free_path(&d, &item.name);
                // Reserve the name now; it fills piece by piece.
                fs::File::create(&p).map_err(|e| e.to_string())?;
                p
            } else {
                let d = phone_dir().ok_or("LOCALAPPDATA is not set")?.join("out");
                fs::create_dir_all(&d).map_err(|e| e.to_string())?;
                let p = d.join(&id);
                fs::File::create(&p).map_err(|e| e.to_string())?;
                p
            };
            item.path = Some(path.clone());
            if size > 0 {
                st.lock().unwrap().filling.insert(id.clone(), path);
            }
        }
        _ => return Err("unknown kind".into()),
    }
    let mut s = st.lock().unwrap();
    s.items.push(item);
    if s.items.len() > 200 {
        // The oldest finished one; an upload still coming in is not cut off.
        let i = s.items.iter().position(|i| !s.filling.contains_key(&i.id)).unwrap_or(0);
        let gone = s.items.remove(i);
        s.filling.remove(&gone.id);
        s.pieces.remove(&gone.id);
    }
    Ok(id)
}

fn put_piece(st: &Arc<Mutex<State>>, id: &str, n: u64, data: &[u8]) -> Result<Value, String> {
    let (path, size) = {
        let s = st.lock().unwrap();
        let path = s.filling.get(id).cloned().ok_or("no such upload")?;
        let size = s.items.iter().find(|i| i.id == id).map(|i| i.size).ok_or("no such item")?;
        (path, size)
    };
    let off = n.checked_mul(PIECE as u64).ok_or("piece of the wrong size")?;
    let want = (size.saturating_sub(off)).min(PIECE as u64) as usize;
    if off >= size || data.len() != want {
        return Err("piece of the wrong size".into());
    }
    let mut f = fs::OpenOptions::new().write(true).open(&path).map_err(|e| e.to_string())?;
    f.seek(SeekFrom::Start(off)).map_err(|e| e.to_string())?;
    f.write_all(data).map_err(|e| e.to_string())?;
    let mut s = st.lock().unwrap();
    let new = s.pieces.entry(id.to_owned()).or_default().insert(n);
    let item = s.items.iter_mut().find(|i| i.id == id).ok_or("no such item")?;
    if new {
        item.got = (item.got + data.len() as u64).min(item.size);
    }
    let done = item.got >= item.size;
    if done {
        s.filling.remove(id);
        s.pieces.remove(id);
    }
    Ok(json!({ "done": done }))
}

fn read_piece(st: &Arc<Mutex<State>>, id: &str, n: u64) -> Result<Vec<u8>, String> {
    let (path, size) = {
        let s = st.lock().unwrap();
        let i = s.items.iter().find(|i| i.id == id && i.dir == "out" && i.got >= i.size).ok_or("no such file")?;
        (i.path.clone().ok_or("not a file")?, i.size)
    };
    let off = n.checked_mul(PIECE as u64).ok_or("past the end")?;
    if off >= size {
        return Err("past the end".into());
    }
    let mut f = fs::File::open(path).map_err(|e| e.to_string())?;
    f.seek(SeekFrom::Start(off)).map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; (size - off).min(PIECE as u64) as usize];
    f.read_exact(&mut buf).map_err(|e| e.to_string())?;
    Ok(buf)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sealing_round_trips_and_is_bound_to_its_place() {
        let key = [7u8; 32];
        let s = seal(&key, "ab:0", b"hello");
        assert_eq!(open(&key, "ab:0", &s).as_deref(), Some(&b"hello"[..]));
        assert_eq!(open(&key, "ab:1", &s), None);
        let mut bad = s.clone();
        bad[14] ^= 1;
        assert_eq!(open(&key, "ab:0", &bad), None);
    }

    #[test]
    fn rfc8439_vector_matches_the_phone_side() {
        // The same vector extension/phone/aead.test.mjs checks.
        let key: Vec<u8> = (0x80u8..=0x9f).collect();
        let nonce = [0x07, 0, 0, 0, 0x40, 0x41, 0x42, 0x43, 0x44, 0x45, 0x46, 0x47];
        let aad = [0x50, 0x51, 0x52, 0x53, 0xc0, 0xc1, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7];
        let msg = b"Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.";
        let ct = ChaCha20Poly1305::new(Key::from_slice(&key)).encrypt(Nonce::from_slice(&nonce), Payload { msg, aad: &aad }).unwrap();
        assert_eq!(hex(&ct[ct.len() - 16..]), "1ae10b594f09e26a7e902ecbd0600691");
    }

    #[test]
    fn qr_code_is_an_svg() {
        let svg = qr_svg("http://192.168.1.10:51562/p/fb878b9b64c8816c2906b94104da4a98/#89fd3915ec9920046bf038518281b5e6c071b1c9e0af3cb5b060cca8a6b4a7c3");
        assert!(svg.contains("<svg") && svg.contains("#111214"));
    }

    #[test]
    fn show_in_folder_only_inside_the_received_folder() {
        let d = received_dir();
        fs::create_dir_all(&d).unwrap();
        let f = d.join(format!("received-file-test-{}.txt", std::process::id()));
        fs::write(&f, b"x").unwrap();
        assert!(received_file(&f.to_string_lossy()).is_some());
        let sneaky = d.join("..").join("..").join("NTUSER.DAT");
        assert!(received_file(&sneaky.to_string_lossy()).is_none());
        assert!(received_file(r"C:\Windows\System32\notepad.exe").is_none());
        assert!(received_file(&d.to_string_lossy()).is_none(), "the folder itself is not a file");
        fs::remove_file(f).unwrap();
    }

    #[test]
    fn names_are_made_safe() {
        assert_eq!(safe_name("..\\..\\evil.exe"), "evil.exe");
        assert_eq!(safe_name("a<b>c?.txt"), "a_b_c_.txt");
        assert_eq!(safe_name("CON.txt"), "file CON.txt");
        assert_eq!(safe_name(""), "file");
        assert_eq!(safe_name("photo 1.jpg"), "photo 1.jpg");
    }

    #[test]
    fn only_private_addresses_count() {
        assert!(is_private("192.168.1.4".parse().unwrap()));
        assert!(is_private("10.0.0.2".parse().unwrap()));
        assert!(is_private("172.20.1.1".parse().unwrap()));
        assert!(!is_private("172.32.1.1".parse().unwrap()));
        assert!(!is_private("8.8.8.8".parse().unwrap()));
    }

    #[test]
    fn query_text_is_decoded() {
        assert_eq!(pct_decode("a%20b+c%2F"), "a b c/");
        assert_eq!(pct_decode("100%"), "100%");
    }
}
