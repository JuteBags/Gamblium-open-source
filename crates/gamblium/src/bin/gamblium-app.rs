//! The program the Gamblium shortcuts point at. It has no window and no
//! console: it starts `gamblium.exe launch` on Gamblium's own profile folder
//! and exits. Anything given on its command line is passed along.

#![windows_subsystem = "windows"]

use std::path::PathBuf;
use std::process::Command;

// No note on screen while a start takes long (owner, Nov 16 2026: "it always shows up, it doesn't
// look good; make it background"): the start happens quietly, as before review 2's 1.21.
fn main() {
    start();
}

/// `Gamblium\updating` set within 30 minutes by an updater still running: an update is being
/// installed (pack.rs set_updating; a killed updater's flag is ignored, review 10, H11).
fn updating(local: &std::ffi::OsStr) -> bool {
    let f = PathBuf::from(local).join("Gamblium").join("updating");
    let fresh = std::fs::metadata(&f).and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|e| e.as_secs() < 1800);
    fresh && std::fs::read_to_string(&f).ok().and_then(|t| t.trim().parse::<u32>().ok()).is_none_or(pid_alive)
}

/// The process with this id is still running (the updater that set the flag).
#[cfg(windows)]
fn pid_alive(pid: u32) -> bool {
    use windows_sys::Win32::Foundation::{CloseHandle, STILL_ACTIVE};
    use windows_sys::Win32::System::Threading::{GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
    unsafe {
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if h.is_null() {
            return false;
        }
        let mut code = 0u32;
        let ok = GetExitCodeProcess(h, &mut code) != 0;
        CloseHandle(h);
        ok && code == STILL_ACTIVE as u32
    }
}
#[cfg(not(windows))]
fn pid_alive(_pid: u32) -> bool {
    true
}

/// A web address a link may bring (the same rule as sessions::link_ok): http or https, one
/// piece, nothing a browser would take as a switch; or the file:// address of a PDF or web page on
/// this computer (sessions::file_link_ok).
fn link_ok(url: &str) -> bool {
    let low = url.to_ascii_lowercase();
    let one_piece = url.len() <= 8192 && !url.chars().any(|c| c.is_whitespace() || c.is_control());
    let web = low.starts_with("http://") || low.starts_with("https://");
    let path = low.split(['?', '#']).next().unwrap_or("");
    let file = low.starts_with("file:///") && [".pdf", ".htm", ".html"].iter().any(|x| path.ends_with(x));
    one_piece && (web || file)
}

/// What one argument from Windows or another program asks to open, with the chooser (owner, Dec 1
/// 2026: "when Claude automatically opens an HTML ... make the pop-up there also"; a PDF too): a
/// web address, or a PDF / web page file on this computer as its file:// address. `None` for
/// anything else (a magnet link, a .torrent, a switch).
fn chooser_address(arg: &std::ffi::OsStr) -> Option<String> {
    let raw = arg.to_string_lossy();
    let text = raw.trim_matches('"');
    let low = text.to_ascii_lowercase();
    if low.starts_with("http://") || low.starts_with("https://") {
        return link_ok(text).then(|| text.to_owned());
    }
    let path = std::path::Path::new(text);
    if ![".pdf", ".htm", ".html"].iter().any(|x| low.ends_with(x)) || !path.is_file() {
        return None;
    }
    let full = std::path::absolute(path).ok()?;
    url::Url::from_file_path(&full).ok().map(|u| u.to_string()).filter(|u| link_ok(u))
}

/// A session id from a shortcut ("#k3f9qa" or "k3f9qa"), as "#k3f9qa"; nothing that could be a
/// switch or another word.
fn session_id(arg: &str) -> Option<String> {
    let id = arg.trim().trim_start_matches('#');
    (!id.is_empty() && id.len() <= 40 && id.chars().all(|c| c.is_ascii_alphanumeric())).then(|| format!("#{id}"))
}

/// The site a web link's rule would be kept under, as the tick shows it ("github.com").
fn site_of(url: &str) -> Option<String> {
    let host = url::Url::parse(url).ok()?.host_str()?.to_ascii_lowercase();
    Some(host.strip_prefix("www.").unwrap_or(&host).to_owned())
}

/// The question's wording and what happens with no answer, by what is being opened.
fn what_is_opened(url: &str) -> (&'static str, &'static str) {
    let low = url.to_ascii_lowercase();
    let path = low.split(['?', '#']).next().unwrap_or("");
    if low.starts_with("file:") && path.ends_with(".pdf") {
        // As before the question: a PDF opened from Explorer went to a window of no session.
        ("Where should this PDF open?", "temp")
    } else if low.starts_with("file:") {
        // As before: a web page file opened in the owner's own Gamblium.
        ("Where should this page open?", "personal")
    } else {
        ("Where should this link open?", "new")
    }
}

/// A link from another program (owner, Nov 24 2026): it asks where to open it, the owner's own
/// Gamblium, a session open in a window, a new session or a temporary window, and opens it in a
/// new session after 30 s with no answer. Cancel opens nothing. Asked here, in the program
/// Windows started for the click, so the question may come to the front.
/// GAMBLIUM_LINK_PICK=<choice> answers without the question (tests).
fn link(dir: &std::path::Path, url: &str) {
    if !link_ok(url) {
        return;
    }
    let hidden = |c: &mut Command| {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            c.creation_flags(0x0800_0000);
        }
    };
    // A site with an "always open there" rule: no question.
    if !url.to_ascii_lowercase().starts_with("file:") {
        let mut rule = Command::new(dir.join("gamblium.exe"));
        rule.arg("link-rule").arg(url);
        hidden(&mut rule);
        let choice = rule.output().ok().and_then(|o| serde_json::from_slice::<serde_json::Value>(&o.stdout).ok()).and_then(|v| v["choice"].as_str().map(str::to_owned));
        if let Some(choice) = choice {
            #[cfg(windows)]
            unsafe {
                windows_sys::Win32::UI::WindowsAndMessaging::AllowSetForegroundWindow(u32::MAX);
            }
            let mut open = Command::new(dir.join("gamblium.exe"));
            open.arg("open-link").arg(&choice).arg(url);
            hidden(&mut open);
            let _ = open.spawn();
            return;
        }
    }
    let mut ask = Command::new(dir.join("gamblium.exe"));
    ask.arg("link-options");
    hidden(&mut ask);
    let options: Vec<(String, String, bool)> = ask
        .output()
        .ok()
        .and_then(|o| serde_json::from_slice::<serde_json::Value>(&o.stdout).ok())
        .and_then(|v| v["options"].as_array().cloned())
        .unwrap_or_default()
        .iter()
        .filter_map(|o| Some((o["id"].as_str()?.to_owned(), o["name"].as_str()?.to_owned(), o["open"] == true)))
        .collect();
    let (title, fallback) = what_is_opened(url);
    // The tick ("always open <site> there") is offered for web links only.
    let site = (!url.to_ascii_lowercase().starts_with("file:")).then(|| site_of(url)).flatten();
    let (choice, always) = match std::env::var("GAMBLIUM_LINK_PICK") {
        Ok(c) if !c.is_empty() => (Some(c), std::env::var("GAMBLIUM_LINK_ALWAYS").is_ok()),
        _ => question::ask(url, &options, title, fallback, site.as_deref()),
    };
    let Some(choice) = choice else { return };
    if always && choice != "new" && site.is_some() {
        let mut set = Command::new(dir.join("gamblium.exe"));
        set.arg("link-rule-set").arg(url).arg(&choice);
        hidden(&mut set);
        let _ = set.status();
    }
    #[cfg(windows)]
    unsafe {
        // The browser that opens it may come to the front.
        windows_sys::Win32::UI::WindowsAndMessaging::AllowSetForegroundWindow(u32::MAX);
    }
    let mut open = Command::new(dir.join("gamblium.exe"));
    open.arg("open-link").arg(&choice).arg(url);
    hidden(&mut open);
    let _ = open.spawn();
}

#[cfg(not(windows))]
mod question {
    pub fn ask(_url: &str, _options: &[(String, String, bool)], _title: &str, fallback: &str, _site: Option<&str>) -> (Option<String>, bool) {
        (Some(fallback.into()), false)
    }
}

#[cfg(windows)]
mod question {
    use std::sync::atomic::{AtomicI32, Ordering};
    use std::sync::Mutex;
    use windows_sys::Win32::Foundation::{HWND, LPARAM, S_OK, WPARAM};
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::UI::Controls::*;
    use windows_sys::Win32::UI::HiDpi::{SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};
    use windows_sys::Win32::UI::WindowsAndMessaging::{SendMessageW, SetForegroundWindow, IDCANCEL, WM_USER};

    /// Seconds before the link opens by itself where the question says (`fallback`).
    pub const WAIT_S: i32 = 30;
    /// The button pressed when the time runs out, and its name for the footer.
    static FALLBACK_BTN: AtomicI32 = AtomicI32::new(NEW);
    static FALLBACK_NAME: Mutex<String> = Mutex::new(String::new());
    const NEW: i32 = 2000;
    const TEMP: i32 = 2001;
    const FIRST: i32 = 1000;
    static SHOWN: AtomicI32 = AtomicI32::new(-1);
    static FOOTER: Mutex<Vec<u16>> = Mutex::new(Vec::new());

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(Some(0)).collect()
    }

    /// The footer for `left` seconds to go.
    pub fn footer(left: i32) -> String {
        let name = FALLBACK_NAME.lock().map(|n| n.clone()).unwrap_or_default();
        let name = if name.is_empty() { "a new session".to_owned() } else { name };
        format!("Opens in {name} in {left} s if nothing is chosen. Cancel opens nothing.")
    }

    unsafe extern "system" fn callback(hwnd: HWND, msg: i32, wparam: WPARAM, _lparam: LPARAM, _data: isize) -> i32 {
        if msg == TDN_CREATED {
            SetForegroundWindow(hwnd);
        } else if msg == TDN_TIMER {
            let left = (WAIT_S - (wparam as i32) / 1000).max(0);
            if left == 0 {
                SendMessageW(hwnd, (WM_USER + 102) as u32, FALLBACK_BTN.load(Ordering::Relaxed) as usize, 0); // TDM_CLICK_BUTTON
            } else if SHOWN.swap(left, Ordering::Relaxed) != left {
                if let Ok(mut f) = FOOTER.lock() {
                    *f = wide(&footer(left));
                    SendMessageW(hwnd, (WM_USER + 108) as u32, TDE_FOOTER as usize, f.as_ptr() as isize); // TDM_SET_ELEMENT_TEXT
                }
            }
        }
        S_OK
    }

    /// The question; the chosen option's id, or None (Cancel, closed).
    pub fn ask(url: &str, options: &[(String, String, bool)], heading: &str, fallback: &str, site: Option<&str>) -> (Option<String>, bool) {
        let shown_url: String = if url.chars().count() > 140 { url.chars().take(139).collect::<String>() + "…" } else { url.to_owned() };
        let mut texts: Vec<(i32, Vec<u16>)> = Vec::new();
        let mut ids: Vec<(i32, String)> = Vec::new();
        for (i, (id, name, open)) in options.iter().enumerate() {
            let note = if id == "personal" {
                if *open { "Your own Gamblium, in a new tab" } else { "Your own Gamblium (starts it)" }
            } else {
                "Open now, in a new tab"
            };
            let n = FIRST + i as i32;
            texts.push((n, wide(&format!("{name}\n{note}"))));
            ids.push((n, id.clone()));
        }
        texts.push((NEW, wide("New session\nA fresh session of its own, kept")));
        texts.push((TEMP, wide("Temporary window\nNo session: nothing is kept once it is closed")));
        // What happens with no answer: that option is the default button and the footer names it.
        let personal = ids.iter().find(|(_, id)| id == "personal").map(|(n, _)| *n);
        let personal_name = options.iter().find(|o| o.0 == "personal").map(|o| o.1.clone()).unwrap_or_else(|| "your own Gamblium".into());
        let (btn, label) = match (fallback, personal) {
            ("temp", _) => (TEMP, "a temporary window".to_owned()),
            ("personal", Some(n)) => (n, personal_name),
            _ => (NEW, "a new session".to_owned()),
        };
        FALLBACK_BTN.store(btn, Ordering::Relaxed);
        if let Ok(mut n) = FALLBACK_NAME.lock() {
            *n = label;
        }
        let buttons: Vec<TASKDIALOG_BUTTON> = texts.iter().map(|(n, t)| TASKDIALOG_BUTTON { nButtonID: *n, pszButtonText: t.as_ptr() }).collect();
        let title = wide("Gamblium");
        let main = wide(heading);
        let content = wide(&shown_url);
        *FOOTER.lock().unwrap() = wide(&footer(WAIT_S));
        let footer_ptr = FOOTER.lock().unwrap().as_ptr();
        let tick = site.map(|s| wide(&format!("Always open {s} there (no question next time; change it in Settings)")));
        unsafe {
            SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
            let mut c: TASKDIALOGCONFIG = std::mem::zeroed();
            c.cbSize = std::mem::size_of::<TASKDIALOGCONFIG>() as u32;
            c.hInstance = GetModuleHandleW(std::ptr::null());
            c.dwFlags = TDF_USE_COMMAND_LINKS | TDF_CALLBACK_TIMER | TDF_ALLOW_DIALOG_CANCELLATION;
            c.dwCommonButtons = TDCBF_CANCEL_BUTTON;
            c.pszWindowTitle = title.as_ptr();
            c.Anonymous1.pszMainIcon = 1 as _; // the program's own icon (resource 1)
            c.pszMainInstruction = main.as_ptr();
            c.pszContent = content.as_ptr();
            c.cButtons = buttons.len() as u32;
            c.pButtons = buttons.as_ptr();
            c.nDefaultButton = btn;
            c.pszFooter = footer_ptr;
            c.pfCallback = Some(callback);
            if let Some(t) = &tick {
                c.pszVerificationText = t.as_ptr();
            }
            let mut pressed = 0i32;
            let mut ticked = 0i32;
            if TaskDialogIndirect(&c, &mut pressed, std::ptr::null_mut(), &mut ticked) != S_OK {
                // No dialog could be shown: the default, as if the time ran out.
                return (Some(fallback.into()), false);
            }
            let choice = match pressed {
                NEW => Some("new".into()),
                TEMP => Some("temp".into()),
                x if x == IDCANCEL => None,
                x => ids.iter().find(|(n, _)| *n == x).map(|(_, id)| id.clone()),
            };
            (choice, ticked != 0)
        }
    }
}

fn start() {
    let Ok(me) = std::env::current_exe() else { return };
    let Some(dir) = me.parent() else { return };
    let Some(local) = std::env::var_os("LOCALAPPDATA") else { return };
    let profile = PathBuf::from(&local).join("Gamblium").join("User Data");
    // An update being installed: wait for it, so the browser is not
    // started from files the installer is replacing (review 9, G30). At most 10 minutes.
    for _ in 0..1200 {
        if !updating(&local) {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(500));
    }

    let extra: Vec<_> = std::env::args_os().skip(1).collect();
    // A session's desktop shortcut (issue #6): that session in front, or started in its window.
    if extra.len() == 2 && extra[0] == "--session" {
        if let Some(id) = session_id(&extra[1].to_string_lossy()) {
            let mut go = Command::new(dir.join("gamblium.exe"));
            go.args(["cli", "go", &id]);
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                go.creation_flags(0x0800_0000);
                // The session's window may come to the front.
                unsafe { windows_sys::Win32::UI::WindowsAndMessaging::AllowSetForegroundWindow(u32::MAX) };
            }
            let _ = go.status();
        }
        return;
    }
    // A link clicked in another program, with Gamblium the default browser: where to open it.
    if extra.len() == 2 && extra[0] == "--link" {
        link(dir, &extra[1].to_string_lossy());
        return;
    }
    // A PDF or web page file opened with Gamblium (Explorer, or a program such as an agent opening
    // what it made), or a web address handed straight to this program: the same question as a
    // clicked link, where to open it (owner, Dec 1 2026). A window already running opens it at once.
    if let [only] = extra.as_slice() {
        if let Some(url) = chooser_address(only) {
            link(dir, &url);
            return;
        }
    }
    // A clicked magnet link (Windows passes it as the only argument) or a
    // .torrent file goes to the downloader, which then shows its page.
    if let [only] = extra.as_slice() {
        let text = only.to_string_lossy().to_ascii_lowercase();
        if text.starts_with("magnet:") || text.ends_with(".torrent") {
            let mut cmd = Command::new(dir.join("gamblium.exe"));
            cmd.arg("open").arg(only);
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                cmd.creation_flags(0x0800_0000);
            }
            let _ = cmd.spawn();
            return;
        }
    }
    // A downloaded update is installed first while Gamblium is closed; the updater then starts
    // Gamblium itself (exit 0). Anything else (3: nothing ready) starts it as usual.
    if extra.is_empty() {
        let mut up = Command::new(dir.join("gamblium.exe"));
        up.args(["update", "--apply-if-ready"]);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            up.creation_flags(0x0800_0000);
        }
        if up.status().is_ok_and(|s| s.success()) {
            return;
        }
    }
    // The icon with nothing else (owner, Nov 16 2026): Gamblium starts the way Settings says, a
    // neutral window that belongs to no session, or the session closed last. Only when that is
    // the owner's own Gamblium (or the step fails) does this start it, with a New Tab page in
    // front of the tabs it brings back. `--main` starts the owner's own Gamblium directly.
    let main_only = extra.len() == 1 && extra[0] == "--main";
    let mut extra = extra;
    if extra.is_empty() || main_only {
        if !main_only {
            let mut begin = Command::new(dir.join("gamblium.exe"));
            begin.args(["cli", "begin"]);
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                begin.creation_flags(0x0800_0000);
            }
            if let Ok(out) = begin.output() {
                let said = String::from_utf8_lossy(&out.stdout);
                if out.status.success() && !said.contains("\"launch\": \"default\"") && !said.contains("\"launch\":\"default\"") {
                    return;
                }
            }
        }
        // Nothing on top of the windows it brings back: an address here opened a New Tab window
        // of its own at every start (owner, Nov 16 2026). With nothing to bring back the browser
        // opens its New Tab page anyway.
        extra = vec![];
    }
    let mut cmd = Command::new(dir.join("gamblium.exe"));
    cmd.arg("launch").arg("--user-data-dir").arg(profile);
    // The starting look, until the owner picks a scheme. A shortcut that passes
    // its own --theme wins.
    if !extra.iter().any(|a| a == "--theme") {
        cmd.arg("--theme").arg("moon-dark").arg("--auto-dark");
    }
    cmd.args(extra);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    // Waited for (it ends once the browser is started), so the note stays while a packed profile
    // is unpacked.
    let _ = cmd.status();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn files_and_addresses_get_the_question_with_their_own_wording() {
        let dir = std::env::temp_dir().join(format!("gamblium-app-t{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        for f in ["r.pdf", "p.html", "x.torrent"] {
            std::fs::write(dir.join(f), "x").unwrap();
        }
        let pdf = chooser_address(dir.join("r.pdf").as_os_str()).expect("a PDF file asks");
        assert!(pdf.starts_with("file:///") && pdf.ends_with("r.pdf"), "{pdf}");
        assert_eq!(what_is_opened(&pdf), ("Where should this PDF open?", "temp"));
        let page = chooser_address(dir.join("p.html").as_os_str()).expect("a web page file asks");
        assert_eq!(what_is_opened(&page), ("Where should this page open?", "personal"));
        let quoted = format!("\"{}\"", dir.join("r.pdf").display());
        assert!(chooser_address(std::ffi::OsStr::new(&quoted)).is_some());
        assert_eq!(chooser_address(std::ffi::OsStr::new("https://example.com/a")).as_deref(), Some("https://example.com/a"));
        assert_eq!(what_is_opened("https://example.com/a"), ("Where should this link open?", "new"));
        // Not for the question: torrents, magnets, missing files, switches, other schemes.
        for other in [dir.join("x.torrent").display().to_string(), dir.join("gone.pdf").display().to_string(), "magnet:?xt=urn:btih:abc".into(), "--main".into(), "javascript:alert(1)".into(), "https://a.com b".into()] {
            assert!(chooser_address(std::ffi::OsStr::new(&other)).is_none(), "{other}");
        }
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_session_shortcut_names_its_session_by_id_only() {
        assert_eq!(session_id("#k3f9qa").as_deref(), Some("#k3f9qa"));
        assert_eq!(session_id("k3f9qa").as_deref(), Some("#k3f9qa"));
        for bad in ["", "#", "--main", "a b", "x;calc", &"a".repeat(41)] {
            assert!(session_id(bad).is_none(), "{bad}");
        }
    }
}
