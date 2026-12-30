//! Native-messaging host: lets the Gamblium extension use the Rust tools.
//!
//! The browser starts this program and talks to it over stdin/stdout. Each
//! message is a 4-byte little-endian length followed by that many bytes of
//! JSON. Requests carry a "type" and an optional "id" that is echoed back.
//!
//! Every security command goes through the same scope rule as the command
//! line: this machine and network are allowed, anything else must be in the
//! scope file. The extension can add an entry to the scope file, but only as
//! an explicit request ("scope-add"), which the page sends when the user
//! confirms they own or are authorised to test that host.

use crate::{audit, procs, scan};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;

/// Name the extension uses with chrome.runtime.connectNative / sendNativeMessage.
pub const HOST_NAME: &str = "com.gamblium.host";
/// Id of the Gamblium extension. It is fixed by the "key" in its manifest.
pub const EXTENSION_ID: &str = "pbgbdlkcienglhbfadbjolphinilbpia";

/// Where browsers look for native hosts. Brave 1.99 on Windows reads Chrome's
/// key (found by test: with only the Brave key it reports "host not found").
/// Both are written; the host only accepts the Gamblium extension's id anyway.
const REG_KEYS: [&str; 2] = [
    r"HKCU\Software\Google\Chrome\NativeMessagingHosts\com.gamblium.host",
    r"HKCU\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\com.gamblium.host",
];

/// Is this first argument the one a browser gives its helper, the calling extension's address?
pub fn from_browser(arg: &str) -> bool {
    arg.starts_with("chrome-extension://")
}

/// Writes the host manifest next to the Gamblium data and points Brave at it
/// (current user only, no admin rights). With `remove`, undoes both.
pub fn install(extension_id: &str, remove: bool) -> Result<String, String> {
    use std::process::Command;
    let dir = std::env::var_os("LOCALAPPDATA").map(|d| PathBuf::from(d).join("Gamblium")).ok_or("LOCALAPPDATA is not set")?;
    let manifest = dir.join("native-host.json");
    if remove {
        for key in REG_KEYS {
            let _ = Command::new("reg").args(["delete", key, "/f"]).output();
        }
        let _ = std::fs::remove_file(&manifest);
        return Ok("native host registration removed".into());
    }
    if extension_id.len() != 32 || !extension_id.chars().all(|c| ('a'..='p').contains(&c)) {
        return Err(format!("'{extension_id}' is not an extension id (32 letters a-p)"));
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    // The program itself: it knows the browser by its first argument (from_browser). It was a batch
    // file before; that one stays where it is, for a browser that read the old registration.
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let json = json!({
        "name": HOST_NAME,
        "description": "Gamblium companion: process stats and security tools for the Gamblium extension",
        "path": exe,
        "type": "stdio",
        "allowed_origins": [format!("chrome-extension://{extension_id}/")],
    });
    std::fs::write(&manifest, serde_json::to_string_pretty(&json).unwrap()).map_err(|e| e.to_string())?;
    for key in REG_KEYS {
        let out = Command::new("reg")
            .args(["add", key, "/ve", "/t", "REG_SZ", "/d", &manifest.to_string_lossy(), "/f"])
            .output()
            .map_err(|e| e.to_string())?;
        if !out.status.success() {
            return Err(String::from_utf8_lossy(&out.stderr).into_owned());
        }
    }
    Ok(format!("native host registered for extension {extension_id}\n  manifest: {}\n  program:  {}", manifest.display(), exe.display()))
}

/// Left in Gamblium's own profile folder by `gamblium install --new` (a new install, not an
/// update): the extension shows the welcome page once more, then asks for it to be removed.
pub const WELCOME_AGAIN: &str = "gamblium-welcome-again";

/// Browsers refuse messages from a host above 1 MB.
const MAX_REPLY: usize = 1024 * 1024;
/// And they never send more than 4 GB; we accept far less, but enough for a whole-page picture:
/// up to 100000 px in slices of a busy page is tens of MB in base64. At 8 MB a real 54000 px
/// article ended the helper, and with it the session's commands (tester, Nov 14 2026).
const MAX_REQUEST: usize = 192 * 1024 * 1024;

pub fn read_message(input: &mut impl Read) -> io::Result<Option<Value>> {
    let mut len = [0u8; 4];
    match input.read_exact(&mut len) {
        Ok(()) => {}
        Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => return Ok(None), // browser closed the pipe
        Err(e) => return Err(e),
    }
    let len = u32::from_le_bytes(len) as usize;
    if len > MAX_REQUEST {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "request too large"));
    }
    let mut buf = vec![0u8; len];
    input.read_exact(&mut buf)?;
    serde_json::from_slice(&buf).map(Some).map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))
}

pub fn write_message(output: &mut impl Write, value: &Value) -> io::Result<()> {
    let mut bytes = serde_json::to_vec(value).unwrap();
    if bytes.len() > MAX_REPLY {
        bytes = serde_json::to_vec(&json!({
            "id": value["id"], "ok": false, "error": "the answer was too large to send to the browser"
        }))
        .unwrap();
    }
    output.write_all(&(bytes.len() as u32).to_le_bytes())?;
    output.write_all(&bytes)?;
    output.flush()
}

pub fn scope_file() -> Option<PathBuf> {
    std::env::var_os("LOCALAPPDATA").map(|d| PathBuf::from(d).join("Gamblium").join("scope.txt"))
}

/// A line the user may add to the scope file: a host name, *.domain, an IP
/// address or an IPv4 CIDR. One entry, no spaces, no comment characters.
pub fn valid_scope_entry(entry: &str) -> bool {
    let e = entry.trim();
    !e.is_empty()
        && e.len() <= 253
        && e != "*"
        && !e.starts_with("*.") == !e.contains('*') // a star is only allowed as the "*." prefix
        && e.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | ':' | '/' | '*'))
        && scan::parse_scope(e).len() == 1
        // "*.com" or "0.0.0.0/0" would put most of the internet in scope.
        && !matches!(scan::parse_scope(e)[0], scan::ScopeEntry::Wildcard(ref d) if !d.contains('.'))
        && !matches!(scan::parse_scope(e)[0], scan::ScopeEntry::Cidr(_, mask) if mask.count_ones() < 16)
}

fn read_scope() -> (String, Vec<scan::ScopeEntry>) {
    let text = scope_file().and_then(|f| std::fs::read_to_string(f).ok()).unwrap_or_default();
    let entries = scan::parse_scope(&text);
    (text, entries)
}

fn scope_lines(text: &str) -> Vec<String> {
    text.lines().map(|l| l.split('#').next().unwrap_or("").trim().to_owned()).filter(|l| !l.is_empty()).collect()
}

fn text<'a>(req: &'a Value, key: &str) -> Result<&'a str, String> {
    req[key].as_str().filter(|s| !s.is_empty()).ok_or(format!("'{key}' is missing"))
}

/// Handles one request. `browser_pid` is the browser that started us, if known.
pub fn handle(req: &Value, browser_pid: Option<u32>) -> Result<Value, String> {
    match req["type"].as_str().unwrap_or("") {
        // The extension runs the code that is on disk: noted in its profile folder, so the
        // launcher knows when a hidden start for new code is needed (codestamp.rs).
        "code-stamp" => {
            let stamp = req["stamp"].as_str().filter(|s| !s.is_empty() && s.len() < 200).ok_or("'stamp' is missing")?;
            let dir = profile_of(browser_pid).ok_or("the browser's profile folder is not known")?;
            std::fs::write(std::path::Path::new(&dir).join(crate::codestamp::RUNNING), stamp).map_err(|e| e.to_string())?;
            Ok(json!({ "noted": true }))
        }
        "ping" => {
            // The profile folder of the browser we belong to; null means Brave's default one.
            let dir = browser_pid
                .and_then(|pid| procs::browsers("brave.exe").into_iter().find(|(p, _)| *p == pid))
                .and_then(|(_, dir)| dir);
            // The theme this profile was last started with, so our pages can match it.
            let folder = dir.as_ref().map(std::path::PathBuf::from).or_else(crate::launch::default_user_data_dir);
            let theme = folder.as_ref().and_then(|d| crate::launch::read_launch_theme(d));
            // True when the launcher handed freezing to the extension for this start.
            let freeze = folder.as_ref().map(|d| crate::launch::read_launch_freeze(d)).unwrap_or(false);
            // True when light-only websites are darkened this start (their links get a readable colour).
            let force_dark = folder.as_ref().map(|d| crate::launch::read_launch_force_dark(d)).unwrap_or(false);
            // False for test, agent and pen-test starts: no welcome page.
            let welcome = folder.as_ref().map(|d| crate::launch::read_launch_welcome(d)).unwrap_or(true);
            // The pen-test profile (`launch --pentest`): its pages put developer tools first.
            let pentest = match (folder.as_ref(), crate::launch::pentest_user_data_dir()) {
                (Some(f), Some(p)) => crate::dl::profile_key(f) == crate::dl::profile_key(&p),
                _ => false,
            };
            // Brave's own version, from the "Last Version" file the browser keeps in
            // the profile folder ("157.1.99.57" -> "1.99.57"), for Settings' version line.
            let brave_version = folder.as_ref().and_then(|d| std::fs::read_to_string(d.join("Last Version")).ok()).and_then(|t| brave_version_of(&t));
            // Installed anew (not updated): the welcome page shows again, once (owner, Nov 14 2026).
            let new_install = folder.as_ref().is_some_and(|d| d.join(WELCOME_AGAIN).is_file());
            // The browser's own PDF page is Gamblium PDF (rebranded copy): PDFs are left to it.
            let builtin_pdf = folder.as_ref().is_some_and(|d| crate::launch::read_builtin_pdf(d));
            // A window a person looks at: the one onboarding after an update may show there.
            let seen = folder.as_ref().is_some_and(|d| crate::launch::read_launch_seen(d));
            Ok(json!({ "version": env!("CARGO_PKG_VERSION"), "browserPid": browser_pid, "userDataDir": dir, "theme": theme, "freeze": freeze, "welcome": welcome, "seen": seen, "pentest": pentest, "braveVersion": brave_version, "newInstall": new_install, "forceDark": force_dark, "builtinPdf": builtin_pdf }))
        }
        // The welcome page was opened for a new install: forget the request.
        "welcome-done" => {
            if let Some(folder) = profile_of(browser_pid).map(std::path::PathBuf::from) {
                let _ = std::fs::remove_file(folder.join(WELCOME_AGAIN));
            }
            Ok(json!({ "done": true }))
        }
        // Shows this browser's own profile folder in Explorer. Only that folder:
        // a page cannot pass a path.
        "open-folder" => {
            // A file the phone sent: its folder with the file selected. Only inside the phone
            // drop's received folder, so a page cannot open Explorer anywhere it likes.
            if let Some(path) = req.get("path").and_then(Value::as_str).filter(|p| !p.is_empty()) {
                let file = crate::phone::received_file(path).ok_or("not a file the phone sent")?;
                // canonicalize gives \\?\C:\...; Explorer wants the plain form.
                let plain = file.to_string_lossy().trim_start_matches(r"\\?\").to_owned();
                let mut cmd = std::process::Command::new("explorer.exe");
                #[cfg(windows)]
                {
                    use std::os::windows::process::CommandExt;
                    cmd.raw_arg(crate::dl::select_arg(&plain));
                }
                #[cfg(not(windows))]
                cmd.arg(crate::dl::select_arg(&plain));
                cmd.spawn().map_err(|e| e.to_string())?;
                return Ok(json!({ "opened": true }));
            }
            let folder = profile_of(browser_pid).map(std::path::PathBuf::from).or_else(crate::launch::default_user_data_dir).ok_or("the profile folder is not known")?;
            if !folder.is_dir() {
                return Err("the profile folder is not there".into());
            }
            std::process::Command::new("explorer.exe").arg(&folder).spawn().map_err(|e| e.to_string())?;
            Ok(json!({ "opened": true }))
        }

        // Opens a web address in a Tor window of this same browser. Extensions cannot open Tor
        // windows (their worker does not even see them); the browser's own --tor switch does,
        // handed to the running browser of this profile.
        // Updates (update.rs). "update-check" starts a check-and-download in its own process (the
        // extension asks once per browser start, with force) and answers with where things stand.
        "update-status" => Ok({
            crate::update::forget_stale(env!("CARGO_PKG_VERSION"));
            json!({ "current": env!("CARGO_PKG_VERSION"), "update": crate::update::state(), "ready": crate::update::ready_installer(env!("CARGO_PKG_VERSION")).is_some() })
        }),
        "update-check" => {
            crate::update::forget_stale(env!("CARGO_PKG_VERSION"));
            let st = crate::update::state();
            let age = st["at"].as_u64().map(|t| std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0).saturating_sub(t)).unwrap_or(u64::MAX);
            let force = req.get("force").and_then(Value::as_bool).unwrap_or(false);
            if force || age > 6 * 3600 || st["state"] == "error" && age > 600 {
                let me = std::env::current_exe().map_err(|e| e.to_string())?;
                crate::launch::spawn_detached(&me, &["update".into(), "--download".into()]).map_err(|e| e.to_string())?;
            }
            Ok(json!({ "current": env!("CARGO_PKG_VERSION"), "update": st, "ready": crate::update::ready_installer(env!("CARGO_PKG_VERSION")).is_some() }))
        }
        // "Restart to update": the updater's copy waits for this browser to close, installs and
        // starts Gamblium again. The extension then closes the windows.
        "update-restart" => {
            let installer = crate::update::ready_installer(env!("CARGO_PKG_VERSION")).ok_or("no update is ready")?;
            // Who asked, noted before this browser closes itself: a session comes back in its
            // window, the owner's own Gamblium comes back as itself (review 3, A7 and A15).
            let from = profile_of(browser_pid);
            let owners = matches!((&crate::install::profile_dir(), &from), (Some(m), Some(f)) if crate::dl::profile_key(m) == crate::dl::profile_key(std::path::Path::new(f)));
            let session = from.as_deref().map(std::path::Path::new).filter(|d| crate::sessions::is_session_folder(d)).and_then(|d| d.file_name()).map(|n| n.to_string_lossy().into_owned());
            // The update waits for the owner's own Gamblium to close: asked from another window while
            // it is open, this window would close, wait 10 minutes and come back with nothing
            // installed (review 9, G10). Said before anything closes.
            if !owners && users_gamblium_is_open() {
                return Err("close your own Gamblium window first (the update is installed when it is closed), then Restart to update again".into());
            }
            // Noted before the updater starts (it reads and deletes the note first thing; noted
            // after, a quick updater missed it and the note stayed for the next update: review 10,
            // H10), and taken back when the start fails (review 9, G29).
            crate::update::note_asked_by(if owners { Some("main") } else { session.as_deref() });
            if let Err(e) = crate::update::start_apply(&installer, true) {
                crate::update::note_asked_by(None);
                if !owners {
                    if let Some(id) = session.as_deref() {
                        crate::update::forget_reopen(id);
                    }
                }
                return Err(e);
            }
            Ok(json!({ "applying": true }))
        }
        // Gamblium's VPN (tor.rs): this session's traffic through the shared Tor. The extension sets
        // the proxy once the status says "on"; the browser that asks is the one listed.
        "vpn-on" => {
            let me = profile_of(browser_pid).ok_or("the browser's profile folder is not known")?;
            crate::tor::vpn_on(&me)
        }
        "vpn-off" => Ok(match profile_of(browser_pid) {
            Some(me) => crate::tor::vpn_off(&me),
            None => json!({ "state": "off" }),
        }),
        "vpn-status" => Ok(crate::tor::vpn_status()),
        // Copy text from a picture (ocr.rs): a PNG as base64, at most ~700 KB (one native message).
        "ocr" => {
            let png = req["png"].as_str().and_then(decode_base64).ok_or("'png' is missing or not base64")?;
            let (text, lang) = crate::ocr::recognise(&png)?;
            Ok(json!({ "text": text, "language": lang }))
        }
        // The phone drop (phone.rs): its own small web server on the home network.
        "phone-start" => crate::phone::start(browser_pid),
        "phone-status" => Ok(crate::phone::status()),
        "phone-stop" => Ok(crate::phone::stop()),
        "phone-firewall" => crate::phone::ask_firewall(),
        // "Always open <site> there" rules (sessions.rs), for Settings.
        "link-rules" => Ok(crate::sessions::link_rules_view()),
        "link-rule-remove" => crate::sessions::remove_link_rule(req["host"].as_str().unwrap_or("")),
        "vpn-renew" => crate::tor::vpn_renew(),
        "open-tor" => {
            // No address: an empty Tor window (the menu's "New Tor window").
            let url = req.get("url").and_then(Value::as_str).unwrap_or("");
            if !url.is_empty() && !is_web_address(url) {
                return Err("not a web address".into());
            }
            let pid = browser_pid.ok_or("the browser is not known")?;
            let exe = procs::exe_of(pid).ok_or("the browser's program is not known")?;
            let mut args = Vec::new();
            if let Some(dir) = profile_of(Some(pid)) {
                args.push(format!("--user-data-dir={dir}"));
            }
            args.push("--tor".into());
            if !url.is_empty() {
                args.push(url.to_owned());
            }
            crate::launch::spawn_detached(&exe, &args).map_err(|e| e.to_string())?;
            Ok(json!({ "opened": true }))
        }

        // A picture of what this browser's window shows, taken by Windows (any page, the
        // browser's own included). The PNG is fetched in pieces with "capture-piece".
        "capture-window" => {
            let pid = browser_pid.ok_or("the browser is not known")?;
            let n = |k: &str| req.get(k).and_then(Value::as_f64).map(|v| v.round() as i32);
            let want = match (n("left"), n("top"), n("width"), n("height")) {
                (Some(left), Some(top), Some(width), Some(height)) => Some(crate::capture::Want { left, top, width, height }),
                _ => None,
            };
            let (id, width, height, bytes) = crate::capture::capture(pid, want)?;
            Ok(json!({ "picture": id, "width": width, "height": height, "bytes": bytes, "pieceSize": CAPTURE_PIECE }))
        }
        "capture-piece" => {
            // Not "id": that field is the helper's own message number.
            let id = req.get("picture").and_then(Value::as_str).unwrap_or("");
            let index = req.get("index").and_then(Value::as_u64).unwrap_or(0) as usize;
            let (data, total) = crate::capture::piece(id, index, CAPTURE_PIECE)?;
            Ok(json!({ "data": data, "total": total }))
        }

        // Which look the browser wears: Gamblium's rebranded copy or Brave's own.
        "brand-get" => {
            let official = std::path::Path::new(crate::launch::DEFAULT_BRAVE);
            // The themes on offer are the theme presets that ship with Gamblium.
            let mut themes: Vec<String> = crate::launch::find_home()
                .and_then(|h| std::fs::read_dir(h.join("presets")).ok())
                .map(|d| {
                    d.filter_map(|e| e.ok())
                        .filter_map(|e| e.file_name().to_string_lossy().strip_prefix("theme-").and_then(|n| n.strip_suffix(".json")).map(str::to_owned))
                        .collect()
                })
                .unwrap_or_default();
            themes.sort();
            Ok(json!({
                "copy": crate::rebrand::describe(official), "official": crate::rebrand::wants_official(),
                "darkPages": crate::rebrand::wants_dark_pages(), "theme": crate::rebrand::chosen_theme(), "themes": themes,
                "incomplete": crate::rebrand::incomplete(),
            }))
        }
        "brand-set" => {
            // Any of: theme, darkPages, official, colours. All that are given are applied.
            let mut done = serde_json::Map::new();
            if let Some(theme) = req["theme"].as_str() {
                crate::rebrand::set_chosen_theme(theme)?;
                done.insert("theme".into(), json!(theme));
            }
            if let Some(dark) = req["darkPages"].as_bool() {
                crate::rebrand::set_dark_pages(dark)?;
                done.insert("darkPages".into(), json!(dark));
            }
            if let Some(official) = req["official"].as_bool() {
                crate::rebrand::set_official(official)?;
                done.insert("official".into(), json!(official));
            }
            if req.get("colours").is_some() {
                crate::rebrand::set_own_colours(&req["colours"])?;
                done.insert("colours".into(), req["colours"].clone());
            }
            if done.is_empty() {
                return Err("give theme, darkPages, official or colours".into());
            }
            Ok(Value::Object(done))
        }
        // Saved sessions: the extension has the typed text and page state of a
        // checkpoint sealed before it stores them, and opened when it restores.
        // Only the sessions key is ever used here; the key for download logins
        // cannot be reached through these requests.
        // Agents changing settings need the user's permission (permit.rs).
        // `permit-check` is what a settings command asks before it acts; with
        // no permission in force the question is written down and shown in
        // the user's own Gamblium, if that is open.
        // Logins agents may use (logins.rs): kept, listed and removed only from the owner's own
        // browser; handed to the extension for one page, only with the owner's yes.
        "login-list" | "login-save" | "login-remove" => {
            // An unknown browser counts as an agent's: the guard fails closed (review 2, 1.24).
            if profile_of(browser_pid).is_none_or(|d| std::path::Path::new(&d).join(crate::launch::AGENT_MARKER).is_file()) {
                return Err("logins for agents are kept in the owner's own Gamblium, not from an agent's browser".into());
            }
            let s = |k: &str| req[k].as_str().unwrap_or("").to_owned();
            match req["type"].as_str().unwrap_or("") {
                "login-list" => crate::logins::list(),
                "login-save" => crate::logins::save(&s("site"), &s("username"), &s("password")),
                _ => crate::logins::remove(&s("site"), &s("username")),
            }
        }
        // Developer tools, Inspect, the console, the task manager: the browser's own shortcut,
        // pressed for the person who chose it in our menu (keys.rs). Not from an agent's browser.
        "browser-tool" => {
            let pid = browser_pid.ok_or("the browser is not known")?;
            if profile_of(browser_pid).is_some_and(|d| std::path::Path::new(&d).join(crate::launch::AGENT_MARKER).is_file()) {
                return Err("not in an agent's browser".into());
            }
            let what = req["tool"].as_str().unwrap_or("");
            crate::keys::press(pid, what, req["after"].as_u64().unwrap_or(0))?;
            Ok(json!({ "pressed": what }))
        }
        // The gamblium-cli skill into an AI agent's skills folder (skillsetup.rs), from the
        // owner's own Settings only, never from an agent's browser.
        "skill-targets" | "skill-install" | "skill-bundle" => {
            if profile_of(browser_pid).is_none_or(|d| std::path::Path::new(&d).join(crate::launch::AGENT_MARKER).is_file()) {
                return Err("the skill is added from the owner's own Gamblium, not from an agent's browser".into());
            }
            match req["type"].as_str().unwrap_or("") {
                "skill-targets" => crate::skillsetup::targets(),
                "skill-install" => crate::skillsetup::install(req["agent"].as_str().unwrap_or("")),
                _ => crate::skillsetup::bundle(),
            }
        }
        "login-fill" => {
            let host = req["host"].as_str().ok_or("'host' (the page's) is missing")?;
            let now = crate::permit::now();
            let mut state = crate::permit::load();
            // Asked and given for this site and this browser only; a yes for all logins given
            // earlier still holds until it runs out (review 2, 1.6).
            let folder = profile_of(browser_pid);
            let profile = folder.as_deref().map(profile_label).unwrap_or_else(|| "an agent".into());
            let site = host.trim().trim_end_matches('.').to_ascii_lowercase();
            // Keyed by the browser's folder (its last name, a session's id), not its label: two
            // folders with one label, or a session made again under an old name, do not share a
            // yes; a browser of unknown folder gets none kept (review 9, G21).
            let who = folder.as_deref().map(|d| d.trim_end_matches(['\\', '/']).rsplit(['\\', '/']).next().unwrap_or("").to_ascii_lowercase()).unwrap_or_default();
            // A browser whose folder cannot be told gets no question (a new key each try opened a
            // new question tab every second: review 10, H14); only a yes for all logins serves it.
            if who.is_empty() && !crate::permit::allowed(&state, "logins", now) {
                return Err("this browser's folder could not be told, so no saved login is given to it without a yes for all logins; try again".into());
            }
            let key = format!("logins:{site}|{who}");
            if !crate::permit::allowed(&state, "logins", now) && !crate::permit::allowed(&state, &key, now) {
                let show = crate::permit::ask(&mut state, &key, &format!("login {host}"), &profile, now)?;
                crate::permit::save(&state)?;
                // A dialog on top of every window (dialog.rs); the question page if none can start.
                if show && crate::dialog::start(&key) {
                    return Ok(json!({ "allowed": false, "asked": true }));
                }
                let open = users_gamblium_is_open();
                if show && open {
                    let mut q = url::form_urlencoded::Serializer::new(String::new());
                    q.append_pair("what", &key);
                    show_in_users_gamblium(&format!("ui/permit.html?{}", q.finish()));
                }
                return Ok(json!({ "allowed": false, "asked": open || !show }));
            }
            match crate::logins::get(host, req["username"].as_str())? {
                Some((site, username, password)) => Ok(json!({ "allowed": true, "site": site, "username": username, "password": password })),
                None => Ok(json!({ "allowed": true, "none": true })),
            }
        }
        "permit-check" => {
            let what = req["what"].as_str().unwrap_or("settings");
            let now = crate::permit::now();
            let mut state = crate::permit::load();
            if crate::permit::allowed(&state, what, now) {
                return Ok(json!({ "allowed": true }));
            }
            let command = req["command"].as_str().unwrap_or("a settings command");
            let profile = profile_of(browser_pid).map(|d| profile_label(&d)).unwrap_or_else(|| "an agent".into());
            let show = crate::permit::ask(&mut state, what, command, &profile, now)?;
            crate::permit::save(&state)?;
            if show && crate::dialog::start(what) {
                return Ok(json!({ "allowed": false, "asked": true }));
            }
            let open = users_gamblium_is_open();
            if show && open {
                show_in_users_gamblium("ui/permit.html");
            }
            Ok(json!({ "allowed": false, "asked": open || !show }))
        }
        "permit-get" => {
            let what = req["what"].as_str().unwrap_or("settings");
            Ok(crate::permit::view(&crate::permit::load(), what, crate::permit::now()))
        }
        "permit-set" => {
            // Only a browser the user sits in may answer.
            // An unknown browser counts as an agent's: the guard fails closed (review 2, 1.24).
            if profile_of(browser_pid).is_none_or(|d| std::path::Path::new(&d).join(crate::launch::AGENT_MARKER).is_file()) {
                return Err("an agent's browser cannot give this permission; it is given in the user's own Gamblium".into());
            }
            let what = req["what"].as_str().unwrap_or("settings");
            let minutes = req["minutes"].as_i64().ok_or("'minutes' is missing")?;
            let now = crate::permit::now();
            let mut state = crate::permit::load();
            crate::permit::grant(&mut state, what, minutes, now)?;
            crate::permit::save(&state)?;
            Ok(crate::permit::view(&state, what, now))
        }
        // Named sessions (gamblium-cli) for the Sessions page: list them, make,
        // show, hide, stop or delete one, and set what one applies. Commands
        // inside a session are not reachable from here: those are an agent's.
        // Fork: a new session with this browser's sign-ins and no tabs (sessions.rs).
        "session-fork" => {
            let name = req["name"].as_str().map(str::trim).filter(|n| !n.is_empty()).ok_or("give the new session a name")?;
            let parent = req["parent"].as_str().unwrap_or("main");
            if !req["cookies"].is_array() {
                return Err("no sign-ins were sent".into());
            }
            // Where the cookies really come from: the folder of the browser this helper serves, not
            // the name it sends (a session named like Work's id passed the old check; review 6, D1).
            let from = profile_of(browser_pid);
            crate::sessions::fork_from_cookies(name, parent, from.as_deref(), &req["cookies"].to_string(), req["hidden"].as_bool().unwrap_or(false), if req["kind"] == "main" { "main" } else { "child" })
        }
        // What `gamblium-cli list` shows of the owner's own browser: its open tabs and saved tab
        // sets, sealed for this Windows user (sessions.rs CLI_VIEW). Only the owner's own profile.
        // Recently closed (owner, Nov 20 2026): each browser keeps its list; the default window
        // reads them all.
        "closed-mirror" => {
            let saved = match profile_of(browser_pid) {
                Some(f) => crate::sessions::save_closed(std::path::Path::new(&f), &req["items"])?,
                None => false,
            };
            Ok(json!({ "ok": true, "saved": saved }))
        }
        "closed-all" => Ok(crate::sessions::closed_all(profile_of(browser_pid).as_deref())),
        // An address opened in the owner's own Gamblium (from the default window's Recently
        // closed): handed to it if it runs, else it starts with it, the way its icon starts it.
        "open-in-main" => {
            let url = req["url"].as_str().unwrap_or("");
            if !is_web_address(url) {
                return Err("not a web address".into());
            }
            let own = crate::install::profile_dir().ok_or("LOCALAPPDATA is not set")?;
            let running = procs::browsers("brave.exe").into_iter().any(|(_, d)| d.as_deref().is_some_and(|d| crate::dl::profile_key(std::path::Path::new(d)) == crate::dl::profile_key(&own)));
            if running {
                let browser = crate::rebrand::copy_dir().map(|d| d.join("brave.exe")).filter(|p| p.is_file()).ok_or("the Gamblium browser copy is missing")?;
                crate::launch::spawn_detached(&browser, &[format!("--user-data-dir={}", own.display()), url.to_owned()]).map_err(|e| e.to_string())?;
            } else {
                let me = std::env::current_exe().map_err(|e| e.to_string())?;
                crate::launch::spawn_detached(&me, &["launch".into(), "--user-data-dir".into(), own.to_string_lossy().into_owned(), "--theme".into(), "moon-dark".into(), "--auto-dark".into(), "--".into(), url.to_owned()]).map_err(|e| e.to_string())?;
            }
            Ok(json!({ "ok": true }))
        }
        "cli-view" => {
            let mine = crate::install::profile_dir();
            let from = profile_of(browser_pid);
            let is_owner = matches!((&mine, &from), (Some(m), Some(f)) if crate::dl::profile_key(m) == crate::dl::profile_key(std::path::Path::new(f)));
            if !is_owner {
                // A session's own browser: its open tabs, for the Session manager and Recent sessions.
                if let Some(f) = from {
                    if crate::sessions::write_session_view(std::path::Path::new(&f), &req["view"])? {
                        return Ok(json!({ "ok": true, "session": true }));
                    }
                }
                return Ok(json!({ "skipped": "only the owner's own Gamblium and sessions are listed this way" }));
            }
            crate::sessions::write_cli_view(&req["view"])?;
            Ok(json!({ "ok": true }))
        }
        // `gamblium-cli fork <name>` from the owner's own browser: what is waiting for their yes,
        // and its end (allowed and made, or turned down). Only the owner's browser sees it.
        "fork-ask" | "fork-ask-done" => {
            // An unknown browser counts as an agent's: the guard fails closed (review 2, 1.24).
            if profile_of(browser_pid).is_none_or(|d| std::path::Path::new(&d).join(crate::launch::AGENT_MARKER).is_file()) {
                return Err("only your own Gamblium answers a fork".into());
            }
            let file = crate::sessions::fork_ask_file().ok_or("LOCALAPPDATA is not set")?;
            if req["type"] == "fork-ask-done" {
                let _ = std::fs::remove_file(&file);
                return Ok(json!({ "done": true }));
            }
            let ask: Value = std::fs::read_to_string(&file).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null);
            let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
            let fresh = ask["at"].as_u64().is_some_and(|at| now.saturating_sub(at) < crate::sessions::FORK_ASK_SECS);
            Ok(if fresh { json!({ "ask": ask }) } else { json!({ "none": true }) })
        }
        // A forked session's browser taking its sign-ins: a slice at a time, then the file goes.
        "fork-cookies" | "fork-done" => {
            let dir = browser_pid
                .and_then(|pid| procs::browsers("brave.exe").into_iter().find(|(p, _)| *p == pid))
                .and_then(|(_, dir)| dir)
                .map(std::path::PathBuf::from)
                .ok_or("the browser's profile folder is not known")?;
            if req["type"] == "fork-done" {
                let _ = std::fs::remove_file(dir.join(crate::sessions::FORK_FILE));
                return Ok(json!({ "done": true }));
            }
            let from = req["from"].as_u64().unwrap_or(0) as usize;
            Ok(crate::sessions::fork_cookies(&dir, from, 300)?.unwrap_or_else(|| json!({ "none": true })))
        }
        "named-sessions" => {
            let mut args: Vec<String> = req["args"].as_array().into_iter().flatten().filter_map(|a| a.as_str().map(str::to_owned)).collect();
            if args.is_empty() {
                args.push("list".into());
            }
            // fork / clone from the page only between named sessions: the owner's own sign-ins
            // leave through the page's own Fork button, never by name from here.
            // A fork of the owner's own Gamblium (from=main or from=default) always asks the owner
            // in their own window first (sessions::fork_from_main); any other needs from=<name>.
            if matches!(args[0].as_str(), "fork") && !args.iter().any(|a| a.starts_with("from=")) {
                return Err("the page forks a session with from=<its name> (or from=default)".into());
            }
            if !["list", "create", "open", "hide", "close", "delete", "set", "open-url", "fork", "clone", "rename", "focus", "shortcut", "shortcut-remove"].contains(&args[0].as_str()) {
                return Err(format!("'{}' is not something the Sessions page may ask", args[0]));
            }
            // Only a browser a person sits in may ask: an unknown caller (this helper run from a
            // shell) or an agent's browser counts as an agent, and gets the terminal's rules
            // (review 6/7, E2: `set Work proxy=` through the helper had no check).
            let agentish = profile_of(browser_pid).is_none_or(|d| std::path::Path::new(&d).join(crate::launch::AGENT_MARKER).is_file());
            if agentish {
                crate::sessions::cli_may(&args)?;
            }
            let answer = crate::sessions::command(&args)?;
            if args[0] == "create" {
                if let Some(name) = args.get(1) {
                    crate::sessions::mark_by(name, "page");
                }
            }
            Ok(answer)
        }
        "seal" => {
            let label = req["label"].as_str().filter(|l| !l.is_empty() && l.len() <= 200).ok_or("'label' (what the text belongs to) is missing")?;
            let text = req["text"].as_str().ok_or("'text' is missing")?;
            let key = crate::vault::key_for(crate::vault::Purpose::Sessions)?;
            let blob = crate::vault::seal_text(&key, crate::vault::Purpose::Sessions, label, text)?;
            Ok(json!({ "sealed": encode_base64(&blob) }))
        }
        "open" => {
            let label = req["label"].as_str().ok_or("'label' is missing")?;
            let blob = req["sealed"].as_str().and_then(decode_base64).ok_or("'sealed' is missing or not base64")?;
            let key = crate::vault::key_for(crate::vault::Purpose::Sessions)?;
            Ok(json!({ "text": crate::vault::open_text(&key, crate::vault::Purpose::Sessions, label, &blob)? }))
        }
        // A PDF file on this computer for Gamblium PDF (opened from Explorer, or dropped on the
        // browser), read in pieces: a helper answer must stay under 1 MB. Only files ending in
        // .pdf, and only for the extension's own pages (the extension checks who asks).
        "pdf-read" => {
            let url = req["url"].as_str().ok_or("'url' is missing")?;
            let path = url::Url::parse(url).ok().filter(|u| u.scheme() == "file").and_then(|u| u.to_file_path().ok()).ok_or("not a file address")?;
            if !path.extension().is_some_and(|e| e.eq_ignore_ascii_case("pdf")) {
                return Err("only PDF files".into());
            }
            pdf_piece(&path, req["offset"].as_u64().unwrap_or(0))
        }
        // The owner's own Gamblium, from Recent sessions on the New Tab page: started, or (already
        // running) given a new window, as its own icon would.
        // Global memory (sessions.rs): every browser of the owner reads it; onboarding writes it.
        // The floating lyrics' look (Settings > Look > Floating lyrics). Read from gamblium-lyrics
        // itself (it knows the presets); changes merged into its style.json, which an open lyrics
        // window re-reads. A new preset clears the colour / effect changes, keeps the rest.
        "lyrics-style-get" => {
            let exe = std::env::current_exe().map_err(|e| e.to_string())?.with_file_name("gamblium-lyrics.exe");
            let mut cmd = std::process::Command::new(exe);
            cmd.arg("--style-json").stdin(std::process::Stdio::null()).stderr(std::process::Stdio::null());
            let out = crate::launch::no_console_window(&mut cmd).output().map_err(|e| format!("lyrics window not installed: {e}"))?;
            let v: Value = serde_json::from_slice(&out.stdout).map_err(|e| format!("lyrics look: {e}"))?;
            Ok(json!({ "ok": true, "style": v["style"], "presets": v["presets"] }))
        }
        // The person's own seek bar knob (Settings > Floating lyrics): a PNG, JPEG or WebP picture,
        // checked by its first bytes, at most 1 MB, saved as Gamblium\lyrics\knob.png (the lyrics
        // window reads any of the three whatever the name), and the knob set to it.
        "lyrics-knob-upload" => {
            let bytes = req["data"].as_str().and_then(decode_base64).ok_or("'data' is missing or not base64")?;
            if bytes.len() > 1 << 20 {
                return Err("the picture is larger than 1 MB".into());
            }
            let png = bytes.starts_with(&[0x89, b'P', b'N', b'G']);
            let jpeg = bytes.starts_with(&[0xff, 0xd8, 0xff]);
            let webp = bytes.len() > 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP";
            if !(png || jpeg || webp) {
                return Err("only PNG, JPEG or WebP pictures".into());
            }
            let dir = std::env::var_os("LOCALAPPDATA").map(|d| PathBuf::from(d).join("Gamblium").join("lyrics")).ok_or("LOCALAPPDATA is not set")?;
            std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            std::fs::write(dir.join("knob.png"), &bytes).map_err(|e| e.to_string())?;
            let file = dir.join("style.json");
            let mut mine: serde_json::Map<String, Value> = std::fs::read_to_string(&file).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
            mine.insert("knob".into(), json!("custom"));
            std::fs::write(&file, serde_json::to_string_pretty(&mine).unwrap_or_default()).map_err(|e| e.to_string())?;
            Ok(json!({ "ok": true }))
        }
        "lyrics-style-set" => {
            let Some(changes) = req["changes"].as_object() else { return Err("lyrics-style-set needs changes".into()) };
            let dir = std::env::var_os("LOCALAPPDATA").map(|d| PathBuf::from(d).join("Gamblium").join("lyrics")).ok_or("LOCALAPPDATA is not set")?;
            let file = dir.join("style.json");
            let mut mine: serde_json::Map<String, Value> = std::fs::read_to_string(&file).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
            if changes.contains_key("preset") {
                // The same list as gamblium-lyrics style::KEEP: what a person keeps across looks.
                const KEEP: [&str; 12] = ["layout", "script", "lines", "offset_ms", "click_through", "width", "card_width", "progress_bar", "words_seek_bar", "knob", "knob_size", "knob_color"];
                mine.retain(|k, _| KEEP.contains(&k.as_str()));
            }
            for (k, v) in changes {
                // Only plain values: the file is the lyrics window's, not a place for anything else.
                if k.len() <= 40 && (v.is_string() || v.is_number() || v.is_boolean() || v.is_null()) {
                    mine.insert(k.clone(), v.clone());
                }
            }
            std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            std::fs::write(&file, serde_json::to_string_pretty(&mine).unwrap_or_default()).map_err(|e| e.to_string())?;
            Ok(json!({ "ok": true }))
        }
        "global-get" => Ok(json!({ "ok": true, "global": crate::sessions::global_get() })),
        "global-set" => {
            if !req["look"].is_object() {
                return Err("global-set needs look".into());
            }
            // A throwaway profile's welcome wrote its test name and tiles here, and the owner's
            // browser took them (Dec 30 2026): only a profile that shares the look may write it.
            if !profile_of(browser_pid).is_some_and(|p| crate::sessions::shares_look(std::path::Path::new(&p))) {
                return Ok(json!({ "ok": true, "written": false, "why": "this profile keeps its look to itself" }));
            }
            let written = crate::sessions::global_set(&req["look"], req["ifEmpty"] == true)?;
            Ok(json!({ "ok": true, "written": written }))
        }
        "start-main" => {
            // Already open (owner, Nov 16 2026: a click on Personal opened a second, small window):
            // its window comes to the front.
            if let Some(own) = crate::install::profile_dir() {
                let pid = procs::browsers("brave.exe").into_iter().find(|(_, d)| d.as_deref().is_some_and(|d| crate::dl::profile_key(std::path::Path::new(d)) == crate::dl::profile_key(&own))).map(|(p, _)| p);
                if let Some(pid) = pid {
                    if crate::capture::bring_forward(pid) {
                        return Ok(json!({ "focused": true }));
                    }
                }
            }
            let me = std::env::current_exe().map_err(|e| e.to_string())?;
            crate::launch::spawn_detached(&me.with_file_name("gamblium-app.exe"), &["--main".to_owned()]).map_err(|e| e.to_string())?;
            Ok(json!({ "started": true }))
        }
        // Downloads handed to our own downloader (see dl.rs).
        "dl-start" => {
            // Taken before the browser chose a folder (no visible hand-over): the profile's own
            // download folder, plus the folder of a routing rule.
            let mut req = req.clone();
            if req["dir"].as_str().unwrap_or("").is_empty() {
                let profile = profile_of(browser_pid).map(std::path::PathBuf::from).or_else(crate::launch::default_user_data_dir);
                // Agents' sessions save into a folder of their own, not loose in the owner's
                // Downloads (tester, Nov 14 2026).
                let agent_dir = profile.as_deref().and_then(crate::dl::agent_download_folder);
                let base = agent_dir
                    .or_else(|| profile.and_then(|p| crate::dl::profile_download_dir(&p)))
                    .or_else(|| std::env::var_os("USERPROFILE").map(|h| std::path::PathBuf::from(h).join("Downloads")));
                let dir = match (base, req["folder"].as_str().and_then(crate::dl::plain_folder)) {
                    (Some(b), Some(f)) => Some(b.join(f)),
                    (b, _) => b,
                };
                if let Some(d) = dir {
                    req["dir"] = json!(d.to_string_lossy());
                }
            }
            crate::dl::start(&req, &download_profile(browser_pid))
        }
        "dl-list" => crate::dl::list(&download_profile(browser_pid)),
        // The media saver (media.rs). cookies: the page's site's cookies from the browser, when the
        // person allowed their sign-in for it; remember: keep them sealed for that site ("always").
        "media-info" => {
            let url = text(req, "url")?;
            crate::media::info(url, req)
        }
        "media-get" => {
            let profile = profile_of(browser_pid).map(std::path::PathBuf::from).or_else(crate::launch::default_user_data_dir);
            let folder = profile.as_deref().and_then(crate::dl::agent_download_folder)
                .or_else(|| profile.and_then(|p| crate::dl::profile_download_dir(&p)))
                .or_else(|| std::env::var_os("USERPROFILE").map(|h| std::path::PathBuf::from(h).join("Downloads")))
                .ok_or("no download folder")?;
            crate::media::start(req, &download_profile(browser_pid), &folder)
        }
        // Other extensions' icons on this profile's toolbar (launch.rs ensure_pinned): read, or set
        // with `on`; the launcher acts on it at the next start.
        "toolbar-icons" => {
            let dir = profile_of(browser_pid).map(std::path::PathBuf::from).ok_or("no profile folder")?;
            let file = dir.join(crate::launch::SHOW_ICONS_FILE);
            match req["on"].as_bool() {
                Some(true) => std::fs::write(&file, "").map_err(|e| e.to_string())?,
                Some(false) if file.is_file() => std::fs::remove_file(&file).map_err(|e| e.to_string())?,
                _ => {}
            }
            Ok(json!({ "on": file.is_file() }))
        }
        "media-logins" => Ok(json!({ "sites": crate::media::login_sites() })),
        "media-login-forget" => Ok(json!({ "forgotten": crate::media::login_forget(text(req, "site")?) })),
        // Accounts and saved-login sites of the other browsers on this computer (never a password).
        "bring-scan" => Ok(crate::bring::scan()),
        "dl-cancel" | "dl-resume" | "dl-forget" => {
            let id = req["id"].as_str().unwrap_or("");
            crate::dl::mine(id, &download_profile(browser_pid))?;
            match req["type"].as_str().unwrap_or("") {
                "dl-cancel" => crate::dl::cancel(id),
                "dl-resume" => crate::dl::resume(id, req),
                _ => crate::dl::forget(id),
            }
        }
        "dl-action" => crate::dl::action(req["id"].as_str().unwrap_or(""), req["action"].as_str().unwrap_or(""), &download_profile(browser_pid), req),
        // Close this browser and start it again on the same profile, so a new
        // theme shows. A separate program does it, because we die with the browser.
        "restart" => {
            let pid = browser_pid.ok_or("the browser that started the helper is not known")?;
            let dir = procs::browsers("brave.exe").into_iter().find(|(p, _)| *p == pid).and_then(|(_, d)| d).ok_or("the main Brave profile is not restarted from here")?;
            // The launcher's hidden start for new extension code (codestamp.rs): noted, not restarted.
            let folder = std::path::Path::new(&dir);
            if folder.join(crate::codestamp::PRESTART).is_file() {
                let _ = std::fs::write(folder.join(crate::codestamp::RELOADED), "");
                return Ok(json!({ "restarting": false, "prestart": true }));
            }
            let me = std::env::current_exe().map_err(|e| e.to_string())?;
            crate::launch::relaunch_log(&format!("helper: restart asked for browser {pid} ({dir})"));
            crate::launch::spawn_outliving(&me, &["relaunch".into(), "--pid".into(), pid.to_string(), "--user-data-dir".into(), dir])
                .map_err(|e| format!("could not start the restart: {e}"))?;
            Ok(json!({ "restarting": true }))
        }

        // Per-process numbers for the browser we belong to. The page works out
        // rates from two readings and maps page processes to tabs by clientId.
        "stats" => {
            let mut sampler = procs::Sampler::new("brave.exe", None);
            sampler.root = browser_pid;
            let procs = sampler.sample();
            Ok(json!({
                "at_ms": std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0),
                "system_available_mb": procs::system_available() / (1024 * 1024),
                "processes": procs,
            }))
        }

        "freeze" | "thaw" | "trim" | "cpu-cap" => {
            let kind = req["type"].as_str().unwrap();
            // cpu-cap: {pids, percent} limits each page process to that share of one core;
            // percent null lifts it.
            let percent = req["percent"].as_f64();
            let mut sampler = procs::Sampler::new("brave.exe", None);
            sampler.root = browser_pid;
            // Only page processes of our own browser: freezing anything else hangs it.
            let allowed: Vec<u32> = sampler.sample().iter().filter(|p| p.kind == "renderer").map(|p| p.pid).collect();
            let mut done = Vec::new();
            // Asked for but not done: gone, not a page process of this browser, or refused by Windows.
            let mut skipped = Vec::new();
            for pid in req["pids"].as_array().map(|a| a.as_slice()).unwrap_or(&[]).iter().filter_map(|v| v.as_u64()) {
                let pid = pid as u32;
                if !allowed.contains(&pid) {
                    skipped.push(pid);
                    continue;
                }
                let r = match kind {
                    "freeze" => procs::freeze(pid),
                    "thaw" => procs::thaw(pid),
                    "cpu-cap" => procs::cap(pid, percent),
                    _ => procs::trim(pid),
                };
                if r.is_ok() {
                    done.push(pid);
                } else {
                    skipped.push(pid);
                }
            }
            Ok(json!({ "pids": done, "skipped": skipped }))
        }

        // The extension processes of our own browser get normal priority and
        // no power throttling (see procs::lift). Only extension processes, and
        // only this browser's.
        "lift-extension" => {
            let mut sampler = procs::Sampler::new("brave.exe", None);
            sampler.root = browser_pid;
            let mut done = Vec::new();
            let mut skipped = Vec::new();
            for p in sampler.sample().iter().filter(|p| p.kind == "extension") {
                if procs::lift(p.pid).is_ok() { done.push(p.pid) } else { skipped.push(p.pid) }
            }
            Ok(json!({ "pids": done, "skipped": skipped }))
        }

        "scope-list" => {
            // Surface malformed scope lines so the owner can fix a typo'd entry. scope-list is
            // user-initiated (the scope page / chip), not per pentest-send, so this does not spam.
            let text = read_scope().0;
            let warnings: Vec<String> = scan::scope_warnings(&text).into_iter().map(|(ln, why)| format!("line {ln}: {why}")).collect();
            for w in &warnings {
                eprintln!("scope.txt {w}");
            }
            Ok(json!({ "entries": scope_lines(&text), "file": scope_file(), "warnings": warnings }))
        }

        "scope-add" => {
            let entry = text(req, "entry")?.trim().to_ascii_lowercase();
            if !valid_scope_entry(&entry) {
                return Err(format!("'{entry}' is not a host, *.domain, IP address or network I can add"));
            }
            let file = scope_file().ok_or("LOCALAPPDATA is not set")?;
            let (text, _) = read_scope();
            let mut lines = scope_lines(&text);
            if !lines.contains(&entry) {
                if let Some(dir) = file.parent() {
                    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
                }
                let mut out = text;
                if !out.is_empty() && !out.ends_with('\n') {
                    out.push('\n');
                }
                if out.is_empty() {
                    out.push_str("# Gamblium scope: hosts and networks you own or are authorised to test.\n");
                }
                out.push_str(&entry);
                out.push('\n');
                std::fs::write(&file, out).map_err(|e| e.to_string())?;
                lines.push(entry);
            }
            Ok(json!({ "entries": lines }))
        }

        // Is this host allowed, and why. Never contacts the target (only DNS).
        "scope-check" => {
            let host = text(req, "host")?;
            let (_, scope) = read_scope();
            let ip = scan::resolve(host)?;
            let local = scan::is_local(ip);
            Ok(json!({ "host": host, "ip": ip.to_string(), "local": local, "inScope": local || scan::in_scope(host, ip, &scope) }))
        }

        // Edit & resend from the Pentest window (Repeater), with full header control so N-token
        // BOLA sends the exact identity's cookie/token. Scope-gated.
        "pentest-send" => {
            crate::use_proxy(crate::dl::proxy_of(req)?);
            let url = text(req, "url")?;
            let method = req["method"].as_str().unwrap_or("GET");
            let body = req["body"].as_str().unwrap_or("");
            let headers: Vec<(String, String)> = req["headers"]
                .as_array()
                .map(|a| a.iter().filter_map(|h| Some((h["name"].as_str()?.to_owned(), h["value"].as_str().unwrap_or("").to_owned()))).collect())
                .unwrap_or_default();
            let (_, scope) = read_scope();
            crate::pentest_send(url, method, &headers, body, &scope)
        }

        // Burst/race: fire N identical requests at one in-scope target, released together, to find a
        // check-then-act race. Scope-gated inside pentest_burst, exactly like pentest-send.
        "pentest-burst" => {
            let url = text(req, "url")?;
            let method = req["method"].as_str().unwrap_or("GET");
            let body = req["body"].as_str().unwrap_or("");
            let count = req["count"].as_u64().unwrap_or(20) as usize;
            let headers: Vec<(String, String)> = req["headers"]
                .as_array()
                .map(|a| a.iter().filter_map(|h| Some((h["name"].as_str()?.to_owned(), h["value"].as_str().unwrap_or("").to_owned()))).collect())
                .unwrap_or_default();
            let (_, scope) = read_scope();
            crate::race::pentest_burst(url, method, &headers, body, count, &scope)
        }

        // A one-line record of a burst or fuzz run (host, how many), for the owner's audit trail.
        // The person ran it from the Pentest window; secrets are never written (agentlog strips them).
        "pentest-log" => {
            let action = text(req, "action")?;
            let host = text(req, "host")?;
            let count = req["count"].as_u64().unwrap_or(0);
            crate::agentlog::write("the Pentest window", &json!({ "op": action, "host": host, "count": count }), &json!({ "ok": true }), 0);
            Ok(json!({ "ok": true }))
        }

        // Traceroute to a host: the network path a request takes to reach it (owner, Nov 30 2026).
        // Scope-gated like scan/audit: only a host you own or may test.
        "trace" => {
            let host = text(req, "host")?;
            let (_, scope) = read_scope();
            let ip = scan::resolve(host)?;
            if !scan::is_local(ip) && !scan::in_scope(host, ip, &scope) {
                return Err(format!("{host} is not in your test scope"));
            }
            let hops = scan::traceroute(host, 20)?;
            Ok(json!({ "ok": true, "host": host, "ip": ip.to_string(), "hops": hops }))
        }

        "audit" => {
            crate::use_proxy(crate::dl::proxy_of(req)?);
            let (_, scope) = read_scope();
            let report = crate::audit_report(text(req, "url")?, &scope, req["cve"].as_bool().unwrap_or(false))?;
            serde_json::to_value(report).map_err(|e| e.to_string())
        }

        "scan" => {
            let (_, scope) = read_scope();
            let targets = vec![text(req, "target")?.to_owned()];
            let results = crate::scan_targets(&targets, req["ports"].as_str(), &scope, 500, 100)?;
            serde_json::to_value(&results[0]).map_err(|e| e.to_string())
        }

        "cve" => {
            crate::use_proxy(crate::dl::proxy_of(req)?);
            let mut cves = crate::lookup_cves(text(req, "product")?, text(req, "version")?)?;
            cves.truncate(50);
            Ok(json!({ "cves": cves }))
        }

        "detect-software" => Ok(json!({ "software": audit::detect_software(text(req, "text")?) })),

        other => Err(format!("unknown request type '{other}'")),
    }
}

// ---- Agent bridge ---------------------------------------------------------------
// Lets a command-line program (an AI agent, a script) control the running
// browser through the extension, without a debugger attached.
//
//   gamblium ctl ...  --TCP on 127.0.0.1 + token-->  this host  --native port-->  extension
//
// The extension asks for the bridge ("bridge-start"); we then listen on a
// loopback port and write a small file with the port and a random token that
// only this Windows user can read. Each command from a client is forwarded to
// the extension as {"type":"ctl","id":n,"cmd":{...}} and answered when the
// extension sends {"type":"ctl-reply","id":n,"result":{...}}.

type Pending = Arc<Mutex<HashMap<u64, mpsc::Sender<Value>>>>;
type Out = Arc<Mutex<io::Stdout>>;

pub fn bridges_dir() -> Option<PathBuf> {
    std::env::var_os("LOCALAPPDATA").map(|d| PathBuf::from(d).join("Gamblium").join("bridges"))
}

fn new_token() -> io::Result<String> {
    let mut bytes = [0u8; 32];
    getrandom::getrandom(&mut bytes).map_err(|e| io::Error::other(e.to_string()))?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

/// Compares without stopping at the first difference, so timing says nothing.
pub fn same_token(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn send(out: &Out, value: &Value) -> io::Result<()> {
    write_message(&mut *out.lock().unwrap(), value)
}

/// One command from a client: a single line of JSON in, a single line out.
/// What a bridge to a person's own browser (Work, or the owner's own Gamblium) does without the
/// owner's yes: what Gamblium itself uses to close, bring back and show their windows (status, the
/// tab list, putting tabs back and to sleep, Go to session, opening an address). Reading or acting
/// on a page (text, eval, click, type, cookies, pictures, fork) is not among them.
pub const PERSON_FREE_OPS: [&str; 2] = ["info", "ping"];

/// The owner's yes for agents in their own windows ("person"), asked in that window itself (and
/// in their own Gamblium if open). Checked here, where every path to a browser passes: the CLI,
/// `gamblium ctl --profile`, scripts (review 8, F1: only gamblium-cli asked).
fn person_gate(cmd: &Value, own: bool, person: Option<&(String, String)>) -> Result<(), Value> {
    let Some((dir, label)) = person else { return Ok(()) };
    // Gamblium's own requests (sessions.rs: bringing tabs back, closing, Go to session, opening an
    // address, the owner's Fork and Clone): marked by the caller, never by the agent CLIs
    // (`gamblium-cli <session> <command>`, `gamblium ctl`). A script with the token can forge the
    // mark, as it can read the profile's files (review 2, 1.5). Review 9, G3 and G4: the tab list,
    // `open` and the rest were free to agents too, and the owner's Fork of Work was refused.
    if own {
        return Ok(());
    }
    let op = cmd["op"].as_str().unwrap_or("");
    if PERSON_FREE_OPS.contains(&op) {
        return Ok(());
    }
    let now = crate::permit::now();
    let mut state = crate::permit::load();
    if crate::permit::allowed(&state, "person", now) {
        return Ok(());
    }
    // One question per window, whatever the command: a new tab for each op name was a stream of
    // tabs (review 9, G8).
    let _ = op;
    let show = crate::permit::ask(&mut state, "person", "agent commands", label, now).unwrap_or(false);
    let _ = crate::permit::save(&state);
    // Shown in that window, and in the owner's Gamblium unless that IS the window (review 10, H12:
    // two tabs in Personal). The answer says only what was really shown (H13).
    let mut shown = false;
    let dialog = show && crate::dialog::start("person");
    if dialog {
        shown = true;
    } else if show && !dir.is_empty() {
        show_in_profile(std::path::Path::new(dir), "ui/permit.html?what=person");
        shown = true;
    }
    let owners = crate::install::profile_dir().is_some_and(|p| {
        let real = |x: &std::path::Path| std::fs::canonicalize(x).unwrap_or_else(|_| x.to_path_buf());
        real(&p) == real(std::path::Path::new(dir))
    });
    if show && !dialog && !owners && users_gamblium_is_open() {
        show_in_users_gamblium("ui/permit.html?what=person");
        shown = true;
    }
    let where_ = if dialog { "The question is on their screen" } else if shown { "The question is shown in Gamblium" } else { "Allow it in Gamblium: Settings > Agents may work in your own session windows" };
    Err(json!({ "ok": false, "error": format!("{label} is a person's own window: an agent works in it only with their yes. {where_}; try again once allowed") }))
}

/// Opens one of our pages as a tab in the browser running on `dir`.
pub fn show_in_profile(dir: &std::path::Path, page: &str) {
    if dir.as_os_str().is_empty() {
        return;
    }
    let Some(browser) = crate::rebrand::copy_dir().map(|d| d.join("brave.exe")).filter(|p| p.is_file()) else { return };
    let address = format!("chrome-extension://{EXTENSION_ID}/{page}");
    let _ = crate::launch::spawn_detached(&browser, &[format!("--user-data-dir={}", dir.display()), address]);
}

fn serve_client(stream: TcpStream, token: &str, out: &Out, pending: &Pending, next_id: &AtomicU64, who: &str, person: Option<&(String, String)>) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let mut line = String::new();
    let reply = match BufReader::new(&stream).take(MAX_REPLY as u64).read_line(&mut line) {
        Ok(n) if n > 0 => match serde_json::from_str::<Value>(&line) {
            Ok(req) if same_token(req["token"].as_str().unwrap_or(""), token) => 'served: {
                if let Err(refused) = person_gate(&req["cmd"], req["own"] == true, person) {
                    crate::agentlog::write(who, &req["cmd"], &refused, 0);
                    break 'served refused;
                }
                let id = next_id.fetch_add(1, Ordering::Relaxed);
                let (tx, rx) = mpsc::channel();
                pending.lock().unwrap().insert(id, tx);
                let wait = Duration::from_millis(req["timeout_ms"].as_u64().unwrap_or(30_000).min(120_000));
                let began = std::time::Instant::now();
                let answer = match send(out, &json!({ "type": "ctl", "id": id, "cmd": req["cmd"] })) {
                    Ok(()) => rx.recv_timeout(wait).unwrap_or_else(|_| json!({ "ok": false, "error": "the browser did not answer in time" })),
                    Err(e) => json!({ "ok": false, "error": format!("the browser is gone: {e}") }),
                };
                pending.lock().unwrap().remove(&id);
                // What the agent did, for the owner to read (agentlog.rs).
                crate::agentlog::write(who, &req["cmd"], &answer, began.elapsed().as_millis());
                answer
            }
            Ok(_) => json!({ "ok": false, "error": "wrong token" }),
            Err(e) => json!({ "ok": false, "error": format!("not JSON: {e}") }),
        },
        _ => json!({ "ok": false, "error": "empty request" }),
    };
    let mut stream = stream;
    let _ = stream.write_all(serde_json::to_string(&reply).unwrap().as_bytes());
    let _ = stream.write_all(b"\n");
}

/// "157.1.99.57" (Chromium major + Brave version) -> "1.99.57".
fn brave_version_of(text: &str) -> Option<String> {
    let t = text.trim();
    let parts: Vec<&str> = t.split('.').collect();
    if parts.len() == 4 && parts.iter().all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit())) {
        Some(parts[1..].join("."))
    } else {
        None
    }
}

/// Bytes of a picture per native message: base64 of 600 KB stays under the 1 MB limit.
const CAPTURE_PIECE: usize = 600 * 1024;

/// http or https, with a host, and nothing that a command line could take as a switch.
fn is_web_address(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    let rest = lower.strip_prefix("https://").or_else(|| lower.strip_prefix("http://"));
    rest.is_some_and(|r| !r.is_empty() && !r.starts_with('/')) && url.len() <= 8192 && !url.chars().any(|c| c.is_whitespace() || c == '"' || c.is_control())
}

/// The profile whose downloads this helper may see and touch.
fn download_profile(browser_pid: Option<u32>) -> String {
    let dir = profile_of(browser_pid).map(std::path::PathBuf::from).or_else(crate::launch::default_user_data_dir).unwrap_or_default();
    crate::dl::profile_key(&dir)
}

/// The profile folder of the browser a helper belongs to; None is Brave's default one.
fn profile_of(browser_pid: Option<u32>) -> Option<String> {
    browser_pid.and_then(|pid| procs::browsers("brave.exe").into_iter().find(|(p, _)| *p == pid)).and_then(|(_, d)| d)
}

/// A short name for a profile folder: the session's name, or what kind it is.
pub fn profile_label(dir: &str) -> String {
    let lower = dir.to_ascii_lowercase().replace('/', "\\");
    let last = dir.trim_end_matches(['\\', '/']).rsplit(['\\', '/']).next().unwrap_or(dir);
    if lower.contains("\\gamblium\\sessions\\") {
        let name = crate::sessions::display_name(std::path::Path::new(dir)).unwrap_or_else(|| last.to_owned());
        format!("the session '{name}'")
    } else if lower.trim_end_matches('\\').ends_with("agent-profile") {
        "the agent profile".into()
    } else {
        format!("the profile {last}")
    }
}

pub fn users_gamblium_is_open() -> bool {
    crate::install::profile_dir().is_some_and(|p| procs::browser_running("brave.exe", Some(&p)))
}

/// Opens one of our pages as a tab in the user's own running Gamblium.
pub fn show_in_users_gamblium(page: &str) {
    // Never starts it (owner, Nov 16 2026): a closed Personal started this way came up outside the
    // launcher, with only the question page in a window of its own.
    if !users_gamblium_is_open() {
        return;
    }
    let (Some(profile), Some(browser)) = (crate::install::profile_dir(), crate::rebrand::copy_dir().map(|d| d.join("brave.exe")).filter(|p| p.is_file())) else { return };
    let address = format!("chrome-extension://{EXTENSION_ID}/{page}");
    let _ = crate::launch::spawn_detached(&browser, &[format!("--user-data-dir={}", profile.display()), address]);
}

/// Starts the listener and writes the bridge file. Returns the port.
fn start_bridge(browser_pid: Option<u32>, out: &Out, pending: &Pending) -> Result<u16, String> {
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let token = new_token().map_err(|e| e.to_string())?;
    let dir = bridges_dir().ok_or("LOCALAPPDATA is not set")?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let user_data_dir = browser_pid
        .and_then(|pid| procs::browsers("brave.exe").into_iter().find(|(p, _)| *p == pid))
        .and_then(|(_, d)| d);
    let file = dir.join(format!("{}.json", browser_pid.unwrap_or(std::process::id())));
    let info = json!({
        "port": port, "token": token, "browserPid": browser_pid, "hostPid": std::process::id(),
        "userDataDir": user_data_dir,
        "startedAt": std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0),
    });
    let text = serde_json::to_string(&info).unwrap();
    std::fs::write(&file, &text).map_err(|e| e.to_string())?;
    // Put back when it is gone: without it no command finds this browser again (Dec 29 2026).
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(5));
        if matches!(file.try_exists(), Ok(false)) {
            let _ = std::fs::write(&file, &text);
        }
    });
    let (out, pending) = (out.clone(), pending.clone());
    let who = user_data_dir.as_deref().map(profile_label).unwrap_or_else(|| "the main profile".into());
    // A person's own browser (a person's session, or the owner's own Gamblium): its folder and name.
    // A browser whose folder is not known counts as a person's (fails closed; review 9, G17).
    let unknown = user_data_dir.is_none().then(|| (String::new(), "this browser".to_owned()));
    let person = user_data_dir.as_deref().map(std::path::Path::new).filter(|d| {
        crate::sessions::person_folder(d) || crate::sessions::person_by_content(d) || crate::install::profile_dir().is_some_and(|m| crate::dl::profile_key(&m) == crate::dl::profile_key(d))
    }).map(|d| (d.to_string_lossy().into_owned(), who.clone())).or(unknown);
    std::thread::spawn(move || {
        let next_id = Arc::new(AtomicU64::new(1));
        for stream in listener.incoming().flatten() {
            let (token, out, pending, next_id, who, person) = (token.clone(), out.clone(), pending.clone(), next_id.clone(), who.clone(), person.clone());
            std::thread::spawn(move || serve_client(stream, &token, &out, &pending, &next_id, &who, person.as_ref()));
        }
    });
    Ok(port)
}

/// Reads requests until the browser closes the pipe.
pub fn run() -> io::Result<()> {
    // Stored logins of downloads whose time is up are deleted first thing.
    crate::dl::sweep();
    crate::sessions::pack_own_soon();
    let browser_pid = procs::browser_ancestor("brave.exe");
    // The look chosen in this browser's Settings belongs to its own profile.
    let profile = browser_pid.and_then(|pid| procs::browsers("brave.exe").into_iter().find(|(p, _)| *p == pid)).and_then(|(_, d)| d);
    crate::rebrand::look_belongs_to(profile.as_deref().map(std::path::Path::new));
    // This browser's own kept archive too, once settled: sessions kept theirs until the next pack
    // (review 6, D4). It runs while the browser is in use, so in_use() holds.
    if let Some(p) = profile.as_deref() {
        crate::pack::drop_previous_if_settled(std::path::Path::new(p));
    }
    let out: Out = Arc::new(Mutex::new(io::stdout()));
    let pending: Pending = Arc::new(Mutex::new(HashMap::new()));
    let mut bridge_file: Option<PathBuf> = None;
    let mut lyrics: Option<(std::process::Child, std::process::ChildStdin)> = None;
    let stdin = io::stdin();
    let mut input = stdin.lock();
    while let Some(req) = read_message(&mut input)? {
        match req["type"].as_str().unwrap_or("") {
            // The extension answering a command we forwarded for a client.
            "ctl-reply" => {
                if let Some(tx) = req["id"].as_u64().and_then(|id| pending.lock().unwrap().remove(&id)) {
                    let _ = tx.send(req["result"].clone());
                }
                continue;
            }
            // Floating lyrics (issue #242): this connection owns a gamblium-lyrics window. Messages
            // go to it as JSON lines; its button presses come back as "lyrics-event". The window
            // closes when this connection ends (its input ends).
            "lyrics-start" => {
                if lyrics.as_mut().is_some_and(|(c, _)| matches!(c.try_wait(), Ok(None))) {
                    send(&out, &json!({ "type": "lyrics-started", "ok": true, "id": req["id"] }))?;
                    continue;
                }
                let reply = match start_lyrics(&out, crate::dl::proxy_of(&req)) {
                    Ok(pair) => {
                        lyrics = Some(pair);
                        json!({ "type": "lyrics-started", "ok": true, "id": req["id"] })
                    }
                    Err(e) => json!({ "type": "lyrics-started", "ok": false, "error": e, "id": req["id"] }),
                };
                send(&out, &reply)?;
                continue;
            }
            "lyrics" => {
                if let Some((_, input)) = lyrics.as_mut() {
                    use std::io::Write;
                    let line = format!("{}\n", req["msg"]);
                    if input.write_all(line.as_bytes()).and_then(|_| input.flush()).is_err() {
                        lyrics = None;
                        send(&out, &json!({ "type": "lyrics-event", "what": "closed" }))?;
                    }
                }
                continue;
            }
            "bridge-start" => {
                let reply = match start_bridge(browser_pid, &out, &pending) {
                    Ok(port) => {
                        bridge_file = bridges_dir().map(|d| d.join(format!("{}.json", browser_pid.unwrap_or(std::process::id()))));
                        json!({ "type": "bridge-started", "ok": true, "port": port, "id": req["id"] })
                    }
                    Err(e) => json!({ "type": "bridge-started", "ok": false, "error": e, "id": req["id"] }),
                };
                send(&out, &reply)?;
                continue;
            }
            _ => {}
        }
        let mut reply = match handle(&req, browser_pid) {
            Ok(Value::Object(map)) => Value::Object(map),
            Ok(other) => json!({ "result": other }),
            Err(e) => json!({ "ok": false, "error": e }),
        };
        if reply.get("ok").is_none() {
            reply["ok"] = json!(true);
        }
        reply["id"] = req["id"].clone();
        send(&out, &reply)?;
    }
    // Only our own file: it is named after the browser, and a helper that took over (the
    // extension restarted on a profile's first start) has written its own there meanwhile.
    // Removing that one left the session "running but not taking commands" for a minute
    // (Fable's review, Dec 18 2026).
    if let Some(f) = bridge_file {
        if bridge_file_is_ours(&f, std::process::id()) {
            let _ = std::fs::remove_file(f);
        }
    }
    // The lyrics window ends with this connection: its input closes, and it is stopped if it lingers.
    if let Some((mut child, input)) = lyrics.take() {
        drop(input);
        for _ in 0..20 {
            if !matches!(child.try_wait(), Ok(None)) {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        let _ = child.kill();
    }
    Ok(())
}

/// Starts gamblium-lyrics (beside this program) with pipes; its stdout lines (button presses) are
/// passed on to the extension as {"type":"lyrics-event", ...}.
fn start_lyrics(out: &Out, proxy: Result<Option<String>, String>) -> Result<(std::process::Child, std::process::ChildStdin), String> {
    let proxy = proxy?;
    let exe = std::env::current_exe().map_err(|e| e.to_string())?.with_file_name("gamblium-lyrics.exe");
    if !exe.is_file() {
        return Err(format!("{} is not installed", exe.display()));
    }
    let mut cmd = std::process::Command::new(&exe);
    cmd.stdin(std::process::Stdio::piped()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::null());
    // Lyrics and the song's picture are fetched the way the browser goes out (the VPN, a proxy).
    if let Some(p) = proxy {
        cmd.env("GAMBLIUM_PROXY", p);
    }
    let mut child = crate::launch::no_console_window(&mut cmd).spawn().map_err(|e| format!("could not start the lyrics window: {e}"))?;
    let input = child.stdin.take().ok_or("no input pipe")?;
    let output = child.stdout.take().ok_or("no output pipe")?;
    let out = out.clone();
    std::thread::spawn(move || {
        use std::io::BufRead;
        for line in io::BufReader::new(output).lines() {
            let Ok(line) = line else { break };
            if let Ok(mut v) = serde_json::from_str::<Value>(&line) {
                v["type"] = json!("lyrics-event");
                if send(&out, &v).is_err() {
                    break;
                }
            }
        }
        let _ = send(&out, &json!({ "type": "lyrics-event", "what": "closed" }));
    });
    Ok((child, input))
}

/// Is this bridge file (still) the one this helper wrote? A missing or unreadable one is not.
fn bridge_file_is_ours(file: &std::path::Path, my_pid: u32) -> bool {
    std::fs::read_to_string(file).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()).is_some_and(|v| v["hostPid"].as_u64() == Some(my_pid as u64))
}

// ---- The client side: `gamblium ctl` -----------------------------------------------

#[derive(Debug, serde::Deserialize)]
pub struct BridgeInfo {
    pub port: u16,
    pub token: String,
    #[serde(rename = "browserPid")]
    pub browser_pid: Option<u32>,
    #[serde(rename = "hostPid")]
    pub host_pid: u32,
    #[serde(rename = "userDataDir")]
    pub user_data_dir: Option<String>,
}

/// Bridges of browsers that are still running. Files left by dead ones are removed.
pub fn live_bridges() -> Vec<BridgeInfo> {
    let Some(dir) = bridges_dir() else { return vec![] };
    let mut out = Vec::new();
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let path = entry.path();
        let Ok(text) = std::fs::read_to_string(&path) else { continue };
        match serde_json::from_str::<BridgeInfo>(&text) {
            Ok(info) if procs::is_running(info.host_pid) => out.push(info),
            // Looked at twice before it goes: a helper that took over writes its file under this
            // same name, and one look at a busy machine can miss a process that is there.
            Ok(info) => {
                std::thread::sleep(Duration::from_millis(60));
                if std::fs::read_to_string(&path).is_ok_and(|now| now == text) && !procs::is_running(info.host_pid) {
                    let _ = std::fs::remove_file(&path);
                } else if let Some(now) = std::fs::read_to_string(&path).ok().and_then(|t| serde_json::from_str::<BridgeInfo>(&t).ok()) {
                    out.push(now);
                }
            }
            // Unreadable: perhaps being written this moment, so only an old one goes.
            Err(_) => {
                if std::fs::metadata(&path).and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|e| e.as_secs() > 60) {
                    let _ = std::fs::remove_file(&path);
                }
            }
        }
    }
    out
}

/// Picks the bridge to talk to. `which`: "agent", "main", a browser pid, or
/// part of a profile folder path. With none given there must be exactly one.
pub fn pick_bridge(mut bridges: Vec<BridgeInfo>, which: Option<&str>) -> Result<BridgeInfo, String> {
    if bridges.is_empty() {
        return Err("no Gamblium is accepting commands. Start one with: gamblium launch --agent".into());
    }
    if let Some(w) = which {
        let w = w.to_ascii_lowercase();
        bridges.retain(|b| {
            let dir = b.user_data_dir.as_deref().unwrap_or("").to_ascii_lowercase();
            match w.as_str() {
                // Gamblium's own profile is always started with its folder given.
                "main" => b.user_data_dir.is_none() || dir.replace('/', "\\").trim_end_matches('\\').ends_with(r"\gamblium\user data"),
                "agent" => dir.ends_with("agent-profile"),
                _ => b.browser_pid.map(|p| p.to_string()) == Some(w.clone()) || (!dir.is_empty() && dir.contains(&w)),
            }
        });
        if bridges.is_empty() {
            return Err(format!("no running Gamblium matches '{w}'"));
        }
    }
    if bridges.len() > 1 {
        let names: Vec<String> = bridges
            .iter()
            .map(|b| format!("{} ({})", b.browser_pid.unwrap_or(0), b.user_data_dir.as_deref().unwrap_or("main profile")))
            .collect();
        return Err(format!("more than one Gamblium is running; pick one with --profile: {}", names.join(", ")));
    }
    Ok(bridges.remove(0))
}

/// An answer as it is printed: of the tab a command worked on, only what is set. Its ten "false",
/// "null" and "" lines were a third of the text a model reads after every open and navigate.
pub fn shorter(mut answer: Value) -> Value {
    if let Some(tab) = answer.get_mut("tab").and_then(Value::as_object_mut) {
        tab.retain(|k, v| k == "loading" || !(v.is_null() || *v == json!(false) || *v == json!("")));
    }
    answer
}

/// An answer as `gamblium-cli` gives it: what the command was for, and what is out of the ordinary.
/// Everything else (sizes, counts, the title and address said again on every read) is a word away
/// with `verbose=true` (owner, Dec 29 2026: "verbosity only when they are needed").
pub fn brief(op: &str, answer: Value) -> Value {
    let mut answer = shorter(answer);
    let row = |t: &mut Value| {
        if let Some(o) = t.as_object_mut() {
            o.retain(|k, v| !matches!(k.as_str(), "icon" | "index" | "window") && !(v.is_null() || *v == json!(false) || *v == json!("") || (k == "state" && *v == json!("awake"))));
        }
    };
    if answer["ok"] == false {
        return answer; // what went wrong is never shortened
    }
    if matches!(op, "open" | "navigate" | "reload" | "full-reload" | "back" | "forward" | "activate") {
        row(&mut answer["tab"]);
    }
    if op == "list" {
        // 34 sessions were 38,000 characters: who they are, how they stand and what they hold stay.
        for s in answer["sessions"].as_array_mut().into_iter().flatten() {
            if let Some(o) = s.as_object_mut() {
                let brings = o.get("applies").is_some_and(|a| !a["proxy"].is_null() || a["extensions"].as_array().is_some_and(|e| !e.is_empty()));
                o.retain(|k, v| match k.as_str() {
                    "folder" | "use" | "by" | "tabsFrom" | "createdAt" | "closedAt" | "named" | "parentId" | "clonedFromId" => false,
                    "applies" => brings,
                    "kind" => *v != json!("main"),
                    _ => !(v.is_null() || *v == json!(false) || *v == json!("")),
                });
            }
            s["tabs"].as_array_mut().into_iter().flatten().for_each(row);
            if s["tabs"].is_null() || s["tabs"].as_array().is_some_and(Vec::is_empty) {
                s.as_object_mut().map(|o| o.remove("tabs"));
            }
        }
    }
    if op == "tabs" {
        answer["tabs"].as_array_mut().into_iter().flatten().for_each(row);
    }
    if op == "run" {
        for r in answer["results"].as_array_mut().into_iter().flatten() {
            let step = r["op"].as_str().unwrap_or_default().to_owned();
            *r = brief(&step, r.take());
            // The caller wrote the steps: which command a step was is said only where it failed.
            if let Some(o) = r.as_object_mut().filter(|o| o.get("ok") != Some(&json!(false))) {
                o.remove("op");
            }
        }
    }
    let plain = answer["pixelsPerCss"] == json!(1);
    if let Some(o) = answer.as_object_mut() {
        // Only the known repetitions go; a null or false value a command was asked for stays.
        o.retain(|k, v| match (op, k.as_str()) {
            ("text", "title" | "length") | ("tree", "title" | "nodes" | "viewport") => false,
            ("text" | "tree", "truncated") => *v == json!(true),
            ("screenshot", "bytes" | "cssPixels" | "format" | "real" | "region" | "viewport" | "timing") => false,
            ("screenshot", "screenScale" | "pixelsPerCss") => !plain,
            ("screenshot", "dataUrl" | "parts") => !v.is_null(),
            ("open" | "navigate" | "reload" | "full-reload" | "back" | "forward" | "activate", "tab") => !v.is_null(),
            _ => true,
        });
    }
    answer
}

/// Prints an answer: laid out for a person at a terminal, on one line for a program (the spaces and
/// line breaks were a fifth of what an agent read).
pub fn say(answer: &Value, laid_out: bool) {
    use std::io::IsTerminal;
    let text = if laid_out || std::io::stdout().is_terminal() { serde_json::to_string_pretty(answer).unwrap_or_default() } else { one_line(answer) };
    println!("{text}");
}

/// One line, with the space after a key that the laid-out form has: scripts that look for
/// `"ok": true` or `"id": 5` in the text go on working.
pub fn one_line(answer: &Value) -> String {
    struct Spaced;
    impl serde_json::ser::Formatter for Spaced {
        fn begin_object_value<W: ?Sized + std::io::Write>(&mut self, w: &mut W) -> std::io::Result<()> {
            w.write_all(b": ")
        }
    }
    let mut out = Vec::new();
    let _ = serde::Serialize::serialize(answer, &mut serde_json::Serializer::with_formatter(&mut out, Spaced));
    String::from_utf8(out).unwrap_or_default()
}

/// `own`: a request of Gamblium's own (sessions.rs), not an agent's; see person_gate.
pub fn ctl_as(bridge: &BridgeInfo, cmd: &Value, timeout_ms: u64, own: bool) -> Result<Value, String> {
    let req = serde_json::to_string(&json!({ "token": bridge.token, "cmd": cmd, "timeout_ms": timeout_ms, "own": own })).unwrap();
    // The browser takes 1 MB in one message; said here, not as "not JSON" from the far end.
    if req.len() > MAX_REPLY - 1024 {
        return Err(format!("that command is {} KB with its files: at most 1000 KB can be sent to the browser at once", req.len() / 1024));
    }
    let mut stream = TcpStream::connect(("127.0.0.1", bridge.port)).map_err(|e| format!("cannot reach the browser: {e}"))?;
    let _ = stream.set_read_timeout(Some(Duration::from_millis(timeout_ms + 5_000)));
    stream.write_all(req.as_bytes()).map_err(|e| e.to_string())?;
    stream.write_all(b"\n").map_err(|e| e.to_string())?;
    let mut line = String::new();
    BufReader::new(stream).read_line(&mut line).map_err(|e| format!("no answer: {e}"))?;
    serde_json::from_str(&line).map_err(|e| format!("bad answer: {e}"))
}

/// Standard base64 (with or without padding). None if the text is not base64.
/// One piece of a PDF file: 600 KB, which is 800 KB as base64.
pub fn pdf_piece(path: &std::path::Path, offset: u64) -> Result<Value, String> {
    use std::io::{Read, Seek, SeekFrom};
    const PIECE: u64 = 600 * 1024;
    let mut f = std::fs::File::open(path).map_err(|e| format!("cannot open the file ({e})"))?;
    let size = f.metadata().map_err(|e| e.to_string())?.len();
    if size > 1024 * 1024 * 1024 {
        return Err("the file is larger than 1 GB".into());
    }
    f.seek(SeekFrom::Start(offset.min(size))).map_err(|e| e.to_string())?;
    let mut buf = Vec::with_capacity(PIECE.min(size.saturating_sub(offset)) as usize);
    f.take(PIECE).read_to_end(&mut buf).map_err(|e| e.to_string())?;
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    Ok(json!({ "size": size, "offset": offset, "data": encode_base64(&buf), "name": name }))
}

pub fn encode_base64(bytes: &[u8]) -> String {
    const ABC: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = (chunk[0] as u32) << 16 | (*chunk.get(1).unwrap_or(&0) as u32) << 8 | *chunk.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            if i <= chunk.len() {
                out.push(ABC[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

pub fn decode_base64(text: &str) -> Option<Vec<u8>> {
    let mut out = Vec::with_capacity(text.len() * 3 / 4);
    let (mut acc, mut bits) = (0u32, 0u8);
    for c in text.bytes() {
        let v = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            b'=' | b'\n' | b'\r' => continue,
            _ => return None,
        };
        acc = (acc << 6) | v as u32;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
            acc &= (1 << bits) - 1;
        }
    }
    Some(out)
}

/// Arguments that are whole numbers, and those that are true/false. Everything
/// else is text, whatever it looks like (a search for "42" stays a search).
const NUMBER_KEYS: &[&str] = &[
    "tab", "window", "index", "max", "limit", "ms", "x", "y", "by", "left", "top", "width", "height", "port", "delaySec",
    "lowMemoryDelaySec", "lowMemoryMb", "status", "scrollx", "quality", "delay", "depth", "amount", "repeat", "moves", "nth", "times", "fps",
];
const FLAG_KEYS: &[&str] = &[
    "wait", "background", "on", "submit", "gone", "cve", "errors", "closeAfter", "withPages", "withSettings", "enabled",
    "routingEnabled", "secure", "httpOnly", "real", "full", "mobile", "show", "clear", "stop", "shot", "labels", "clicks", "progress",
    "block", "bodies", "landscape", "pictures",
];

/// A command's one main value, which may be given on its own (Dec 18 2026, trying the CLI as an
/// agent would: `open https://x` and `eval "document.title"` answered "is not key=value").
pub fn main_key(op: &str) -> Option<&'static str> {
    match op {
        "open" | "navigate" | "fetch" | "window-open" => Some("url"),
        "eval" => Some("code"),
        "press" => Some("key"),
        "screenshot" => Some("out"),
        _ => None,
    }
}

/// Whether `k=...` is a key for `op`. Commands without a bare main value take any plain word as
/// a key, as always (a fixed list of keys broke `scan target=`, review Dec 18 2026). eval takes
/// only its own keys, since JavaScript is full of `=`; an address's `?a=1` is never a plain word.
fn is_key(op: &str, k: &str) -> bool {
    let word = !k.is_empty() && k.chars().next().is_some_and(|c| c.is_ascii_alphabetic()) && k.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');
    match op {
        "eval" => ["tab", "code", "json", "limit", "real"].contains(&k),
        _ => word,
    }
}

/// "C:/Program Files/Git/api/users" -> "/api/users": what Git Bash made of an argument that starts
/// with a slash (Dec 29 2026). Anything else stays as it is.
fn undo_git_bash_path(v: &str) -> String {
    let b = v.as_bytes();
    if b.len() > 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && b[2] == b'/' {
        for root in ["/PortableGit/", "/Git/"] {
            if let Some(i) = v.find(root) {
                return v[i + root.len() - 1..].to_owned();
            }
        }
    }
    v.to_owned()
}

/// "tab=12 url=https://x wait=true" -> {"tab":12,"url":"https://x","wait":true}. A command with a
/// main value also takes it bare: "open https://x", "eval document.title", "press Enter".
pub fn parse_ctl_args(op: &str, pairs: &[String]) -> Result<Value, String> {
    // (x, y, real and full are tested in ctl_points_and_flags_are_typed.)
    let mut cmd = serde_json::Map::new();
    cmd.insert("op".into(), json!(op));
    for pair in pairs {
        let keyed = pair.split_once('=').filter(|(k, _)| main_key(op).is_none() || is_key(op, k));
        let (k, v) = match (keyed, main_key(op)) {
            (Some(kv), _) => kv,
            // A bare address must look like one ("open nonsense" stays an error).
            (None, Some("url")) if !cmd.contains_key("url") && !(pair.contains("://") || pair.starts_with("www.")) => {
                return Err(format!("'{pair}' is not an address: write {op} https://... or {op} url=<address>"));
            }
            // A bare picture file: screenshot <file.png|jpg|jpeg|webp>.
            (None, Some("out")) if !cmd.contains_key("out") && !["png", "jpg", "jpeg", "webp"].iter().any(|e| pair.to_ascii_lowercase().ends_with(&format!(".{e}"))) => {
                return Err(format!("'{pair}' is not a picture file: write {op} <name>.png or {op} out=<file>"));
            }
            (None, Some(main)) if !cmd.contains_key(main) => (main, pair.as_str()),
            (None, Some(main)) => return Err(format!("'{pair}' is not key=value ({op} takes one bare {main}, and it has one)")),
            (None, None) => {
                let hint = match pair.split_once('=') {
                    Some((k, _)) => format!("'{k}' is not something {op} takes"),
                    None => "write it as key=value".into(),
                };
                return Err(format!("'{pair}' is not key=value: {hint}. See: gamblium-cli help"));
            }
        };
        if k.is_empty() || k == "op" {
            return Err(format!("'{pair}' is not key=value"));
        }
        let www;
        let v = if k == "url" && v.starts_with("www.") {
            www = format!("https://{v}");
            www.as_str()
        } else {
            v
        };
        // Git Bash turns url=/api into url=C:/Program Files/Git/api before we see it.
        let unmade;
        let v = if matches!(k, "url" | "q" | "frame") {
            unmade = undo_git_bash_path(v);
            unmade.as_str()
        } else {
            v
        };
        // run: its steps from a file (or standard input), never the command line, where a shell
        // would mangle the quotes.
        if op == "run" && k == "file" {
            let text = if v == "-" {
                let mut s = String::new();
                std::io::Read::read_to_string(&mut std::io::stdin(), &mut s).map_err(|e| format!("could not read the steps from standard input: {e}"))?;
                s
            } else {
                std::fs::read_to_string(v).map_err(|e| format!("could not read {v}: {e}"))?
            };
            let steps: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|e| format!("the steps are not JSON: {e}"))?;
            let steps = if steps.is_object() && steps["steps"].is_array() { steps["steps"].clone() } else { steps };
            if !steps.is_array() {
                return Err("the steps must be a JSON list (or {\"steps\": [...]})".into());
            }
            cmd.insert("steps".into(), steps);
            continue;
        }
        let value = if NUMBER_KEYS.contains(&k) {
            json!(v.parse::<i64>().map_err(|_| format!("{k} must be a whole number, not '{v}'"))?)
        } else if FLAG_KEYS.contains(&k) {
            match v {
                "true" => json!(true),
                "false" => json!(false),
                _ => return Err(format!("{k} must be true or false, not '{v}'")),
            }
        } else if k == "id" {
            // A download id is Gamblium's own (16 hex characters, kept as text) or, for what only
            // the browser can fetch (blob:, data:), the browser's number. A recorded request's id
            // is text that looks like one.
            if op.starts_with("download") {
                if v.len() == 16 && v.chars().all(|c| c.is_ascii_hexdigit()) {
                    json!(v.to_ascii_lowercase())
                } else {
                    json!(v.parse::<i64>().map_err(|_| format!("id must be a download's id, not '{v}'"))?)
                }
            } else {
                json!(v)
            }
        } else {
            json!(v)
        };
        cmd.insert(k.to_owned(), value);
    }
    Ok(Value::Object(cmd))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn messages_survive_a_round_trip_and_end_of_input_is_clean() {
        let mut wire = Vec::new();
        write_message(&mut wire, &json!({ "type": "ping", "id": 7 })).unwrap();
        write_message(&mut wire, &json!({ "type": "stats" })).unwrap();
        let mut input = &wire[..];
        assert_eq!(read_message(&mut input).unwrap().unwrap()["id"], 7);
        assert_eq!(read_message(&mut input).unwrap().unwrap()["type"], "stats");
        assert!(read_message(&mut input).unwrap().is_none());
    }

    #[test]
    fn the_length_prefix_is_little_endian() {
        let mut wire = Vec::new();
        write_message(&mut wire, &json!({})).unwrap();
        assert_eq!(wire, vec![2, 0, 0, 0, b'{', b'}']);
    }

    #[test]
    fn an_oversized_request_is_refused() {
        let wire = (MAX_REQUEST as u32 + 1).to_le_bytes();
        assert!(read_message(&mut &wire[..]).is_err());
    }

    #[test]
    fn an_oversized_reply_becomes_an_error_the_browser_can_read() {
        let mut wire = Vec::new();
        write_message(&mut wire, &json!({ "id": 3, "blob": "x".repeat(MAX_REPLY) })).unwrap();
        let reply = read_message(&mut &wire[..]).unwrap().unwrap();
        assert_eq!(reply["ok"], false);
        assert_eq!(reply["id"], 3);
    }

    #[test]
    fn scope_entries_must_be_narrow_and_well_formed() {
        for good in ["example.com", "*.example.com", "203.0.113.7", "203.0.113.0/24", "10.0.0.0/16", "staging.my-app.io"] {
            assert!(valid_scope_entry(good), "{good}");
        }
        for bad in ["", "*", "*.com", "*.*", "exa mple.com", "example.com # mine", "0.0.0.0/0", "10.0.0.0/8", "a*b.com", "http://x.com", "x.com\ny.com"] {
            assert!(!valid_scope_entry(bad), "{bad:?}");
        }
    }

    #[test]
    fn base64_decodes_and_rejects_rubbish() {
        assert_eq!(decode_base64("aGVsbG8=").unwrap(), b"hello");
        assert_eq!(decode_base64("aGVsbG8").unwrap(), b"hello");
        assert_eq!(decode_base64("AAEC/w==").unwrap(), vec![0, 1, 2, 255]);
        assert_eq!(decode_base64("").unwrap(), Vec::<u8>::new());
        assert!(decode_base64("not base64!").is_none());
    }

    #[test]
    fn a_main_value_may_be_given_bare() {
        let v = parse_ctl_args("open", &["https://example.com/?q=1".into(), "wait=true".into()]).unwrap();
        assert_eq!(v["url"], "https://example.com/?q=1");
        assert_eq!(v["wait"], true);
        let v = parse_ctl_args("eval", &["let a = 1; a + 1".into()]).unwrap();
        assert_eq!(v["code"], "let a = 1; a + 1");
        let v = parse_ctl_args("eval", &["code=document.title".into(), "json=true".into()]).unwrap();
        assert_eq!(v["code"], "document.title");
        let v = parse_ctl_args("eval", &["[1,2].map(x => x * 2)".into()]).unwrap();
        assert_eq!(v["code"], "[1,2].map(x => x * 2)");
        assert_eq!(parse_ctl_args("press", &["Enter".into()]).unwrap()["key"], "Enter");
        assert_eq!(parse_ctl_args("open", &["www.example.com".into()]).unwrap()["url"], "https://www.example.com");
        assert!(parse_ctl_args("open", &["nonsense".into()]).unwrap_err().contains("not an address"));
        assert_eq!(parse_ctl_args("screenshot", &[r"C:\t\a b.png".into(), "full=true".into()]).unwrap()["out"], r"C:\t\a b.png");
        assert!(parse_ctl_args("screenshot", &["shot".into()]).unwrap_err().contains("not a picture file"));
        assert!(parse_ctl_args("open", &["https://a".into(), "https://b".into()]).unwrap_err().contains("one bare url"));
        assert!(parse_ctl_args("click", &["Submit".into()]).unwrap_err().contains("key=value"));
        // Any plain word is a key for commands without a bare value (scan target=, scope-add entry=).
        assert_eq!(parse_ctl_args("scan", &["target=127.0.0.1".into(), "ports=80".into()]).unwrap()["target"], "127.0.0.1");
        assert_eq!(parse_ctl_args("capture-list", &["q=captured=1".into()]).unwrap()["q"], "captured=1");
    }

    #[test]
    fn ctl_points_and_flags_are_typed() {
        let cmd = parse_ctl_args("mouse", &["x=100".into(), "y=60".into(), "action=double".into()]).unwrap();
        assert_eq!(cmd, json!({ "op": "mouse", "x": 100, "y": 60, "action": "double" }));
        let cmd = parse_ctl_args("click", &["selector=#b".into(), "real=true".into()]).unwrap();
        assert_eq!(cmd, json!({ "op": "click", "selector": "#b", "real": true }));
        assert_eq!(parse_ctl_args("screenshot", &["full=true".into()]).unwrap()["full"], true);
        assert!(parse_ctl_args("mouse", &["x=left".into()]).is_err());
    }

    #[test]
    fn ctl_arguments_become_a_command() {
        let r = parse_ctl_args("route", &["url=C:/Program Files/Git/api/users".into(), "block=true".into(), "times=2".into()]).unwrap();
        assert_eq!((r["url"].as_str(), r["block"].as_bool(), r["times"].as_i64()), (Some("/api/users"), Some(true), Some(2)));
        assert_eq!(parse_ctl_args("route", &["url=https://x.org/Git/a".into()]).unwrap()["url"], "https://x.org/Git/a");
        let cmd = parse_ctl_args("open", &["url=https://example.com/?a=1".into(), "wait=true".into(), "tab=12".into()]).unwrap();
        assert_eq!(cmd, json!({ "op": "open", "url": "https://example.com/?a=1", "wait": true, "tab": 12 }));
        // Text that looks like a number or a flag stays text where text is expected.
        let cmd = parse_ctl_args("type", &["text=true".into(), "selector=#q".into(), "name=42".into()]).unwrap();
        assert_eq!(cmd, json!({ "op": "type", "text": "true", "selector": "#q", "name": "42" }));
        assert!(parse_ctl_args("open", &["nonsense".into()]).is_err());
        assert!(parse_ctl_args("open", &["op=close".into()]).is_err());
        assert_eq!(parse_ctl_args("download-pause", &["id=7".into()]).unwrap()["id"], 7);
        assert_eq!(parse_ctl_args("capture-get", &["id=7".into()]).unwrap()["id"], "7");
        assert_eq!(parse_ctl_args("close", &["tabs=1,2,3".into()]).unwrap()["tabs"], "1,2,3");
        assert_eq!(parse_ctl_args("zoom", &["factor=1.25".into()]).unwrap()["factor"], "1.25");
        assert!(parse_ctl_args("text", &["tab=first".into()]).is_err());
        assert!(parse_ctl_args("open", &["wait=yes".into()]).is_err());
    }

    #[test]
    fn a_brief_answer_keeps_what_was_asked_for() {
        let b = brief("open", json!({ "ok": true, "tab": { "id": 5, "index": 1, "window": 3, "active": true, "state": "awake", "loading": false, "title": "T", "url": "https://a.b/", "group": null } }));
        assert_eq!(b, json!({ "ok": true, "tab": { "id": 5, "active": true, "title": "T", "url": "https://a.b/" } }));
        assert_eq!(brief("text", json!({ "ok": true, "text": "x", "length": 1, "title": "T", "truncated": false, "url": "u" })), json!({ "ok": true, "text": "x", "url": "u" }));
        assert_eq!(brief("text", json!({ "ok": true, "text": "x", "truncated": true }))["truncated"], true);
        // A value that is null, false or empty is an answer.
        for v in [json!(null), json!(false), json!("")] {
            assert_eq!(brief("eval", json!({ "ok": true, "value": v }))["value"], v);
            assert!(brief("eval", json!({ "ok": true, "value": v })).as_object().unwrap().contains_key("value"));
        }
        assert_eq!(brief("wait", json!({ "ok": true, "found": false }))["found"], false);
        let l = brief("list", json!({ "ok": true, "sessions": [{ "id": "abc234", "name": "qa", "state": "stopped", "folder": "C:\\x", "use": "...", "person": false, "kind": "main", "applies": { "proxy": null, "extensions": [], "always": true }, "tabs": [] }, { "id": "abc235", "name": "b", "state": "hidden", "test": true, "tabs": [{ "id": 3, "url": "u", "title": "t", "icon": "data:", "asleep": false }] }] }));
        assert_eq!(l["sessions"], json!([{ "id": "abc234", "name": "qa", "state": "stopped" }, { "id": "abc235", "name": "b", "state": "hidden", "test": true, "tabs": [{ "id": 3, "url": "u", "title": "t" }] }]));
        // A failure is told whole, also inside a run, whose steps are shortened each by its own command.
        let bad = json!({ "ok": false, "error": "e", "title": "T", "url": "u" });
        assert_eq!(brief("text", bad.clone()), bad);
        let r = brief("run", json!({ "ok": true, "results": [{ "step": 0, "op": "text", "ok": true, "text": "x", "title": "T" }] }));
        assert_eq!(r["results"][0], json!({ "step": 0, "ok": true, "text": "x" }));
        assert_eq!(one_line(&json!({ "id": 5, "ok": true, "t": "a: \"b\"\n" })), "{\"id\": 5,\"ok\": true,\"t\": \"a: \\\"b\\\"\\n\"}");
        // Points on a picture that is not one to one need its scale.
        assert_eq!(brief("screenshot", json!({ "ok": true, "pixelsPerCss": 2, "saved": "a.png" }))["pixelsPerCss"], 2);
        assert!(brief("screenshot", json!({ "ok": true, "pixelsPerCss": 1, "saved": "a.png" })).get("pixelsPerCss").is_none());
    }

    #[test]
    fn the_right_bridge_is_picked() {
        let b = |pid: u32, dir: Option<&str>| BridgeInfo { port: 1, token: "t".into(), browser_pid: Some(pid), host_pid: 1, user_data_dir: dir.map(str::to_owned) };
        let all = || vec![b(10, None), b(20, Some(r"C:\\Users\\x\\AppData\\Local\\Gamblium\\agent-profile")), b(30, Some(r"C:\\tmp\\work"))];
        assert_eq!(pick_bridge(all(), Some("agent")).unwrap().browser_pid, Some(20));
        assert_eq!(pick_bridge(all(), Some("main")).unwrap().browser_pid, Some(10));
        assert_eq!(pick_bridge(all(), Some("30")).unwrap().browser_pid, Some(30));
        assert_eq!(pick_bridge(all(), Some("WORK")).unwrap().browser_pid, Some(30));
        assert!(pick_bridge(all(), None).unwrap_err().contains("more than one"));
        assert!(pick_bridge(all(), Some("nope")).is_err());
        assert!(pick_bridge(vec![], None).unwrap_err().contains("gamblium launch --agent"));
        assert_eq!(pick_bridge(vec![b(10, None)], None).unwrap().browser_pid, Some(10));
    }

    #[test]
    fn tokens_are_long_random_and_compared_safely() {
        let (a, b) = (new_token().unwrap(), new_token().unwrap());
        assert_eq!(a.len(), 64);
        assert_ne!(a, b);
        assert!(same_token(&a, &a.clone()));
        assert!(!same_token(&a, &b));
        assert!(!same_token(&a, &a[..63]));
        assert!(!same_token("", &a));
    }

    #[test]
    fn unknown_and_incomplete_requests_are_errors_not_panics() {
        assert!(handle(&json!({ "type": "nope" }), None).is_err());
        // A helper's bridge file is removed only by the helper that wrote it.
        let f = std::env::temp_dir().join(format!("gamblium-bridge-{}.json", std::process::id()));
        std::fs::write(&f, json!({ "port": 1, "token": "t", "hostPid": 4242, "browserPid": 7 }).to_string()).unwrap();
        assert!(bridge_file_is_ours(&f, 4242) && !bridge_file_is_ours(&f, 4243));
        std::fs::remove_file(&f).ok();
        assert!(!bridge_file_is_ours(&f, 4242));
        assert!(handle(&json!({}), None).is_err());
        assert!(handle(&json!({ "type": "audit" }), None).unwrap_err().contains("'url' is missing"));
        assert!(handle(&json!({ "type": "scope-add", "entry": "*" }), None).is_err());
        assert_eq!(handle(&json!({ "type": "ping" }), Some(42)).unwrap()["browserPid"], 42);
        let sw = handle(&json!({ "type": "detect-software", "text": "nginx/1.18.0" }), None).unwrap();
        assert_eq!(sw["software"][0][0], "nginx");
    }

    #[test]
    fn a_public_host_is_refused_by_audit_without_a_scope_entry() {
        // 93.184.216.34 is a public address; no DNS and no connection are needed to refuse it.
        let err = crate::audit_report("http://93.184.216.34/", &[], false).unwrap_err();
        assert!(err.contains("not in a scope file"), "{err}");
    }

    #[test]
    fn brave_version_from_the_last_version_file() {
        assert_eq!(brave_version_of("157.1.99.57\n").as_deref(), Some("1.99.57"));
        assert_eq!(brave_version_of("garbage"), None);
        assert_eq!(brave_version_of("157.1.99"), None);
    }

    #[test]
    fn only_web_addresses_go_to_tor() {
        assert!(super::is_web_address("https://example.org/a?b=c"));
        assert!(super::is_web_address("http://example.org"));
        for bad in ["file:///c:/x", "https://", "https:///x", "--tor", "javascript:alert(1)", "https://a.example/ --remote-debugging-port=1", "chrome://settings"] {
            assert!(!super::is_web_address(bad), "{bad}");
        }
    }
}
