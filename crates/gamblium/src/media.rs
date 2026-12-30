//! Media saver (owner, Dec 18 2026): save a video or its sound from YouTube, Dailymotion,
//! Instagram and the other sites yt-dlp knows, from the right-click menu.
//!
//! - **Pinned tools.** yt-dlp and a small ffmpeg (stream copy only) ship inside the installer at
//!   versions this build was tested with (`tools/media-tools.txt`), in `app\media`. Nothing is
//!   fetched at run time, so every install of a version behaves the same.
//! - **Jobs.** A save is a download record like gamblium-dl's (`Gamblium\downloads\<id>.args.json`
//!   with `kind: "media"`, and `<id>.json` for its state), so the Downloads page lists it and its
//!   Pause / Resume / Cancel work. `gamblium media run <id>` runs yt-dlp and turns its progress
//!   lines into that state file.
//! - **Logins.** Sites such as Instagram need the person's sign-in. The cookies reach yt-dlp over
//!   a Windows named pipe that only this Windows user may open: no copy of the login is ever
//!   written to disk (tools/ytdlp-login-check.mjs). The owner wants to be asked once per site:
//!   "always" keeps that site's cookies sealed (vault.rs, its own key, `Gamblium\media\logins`),
//!   refreshed from the browser on each save, and used by the CLI too.
//! - **Lyrics.** For a song, the synced lyrics (lrclib) are saved beside it as `.lrc`.
//! - Not saved: DRM services (yt-dlp refuses them) and anything the person is not signed in to.

use serde_json::{json, Value};
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// Where yt-dlp and ffmpeg are: `app\media` beside our programs, or `GAMBLIUM_MEDIA_TOOLS`.
pub fn tools_dir() -> Option<PathBuf> {
    if let Some(d) = std::env::var_os("GAMBLIUM_MEDIA_TOOLS").map(PathBuf::from).filter(|d| d.join(ytdlp_name()).is_file()) {
        return Some(d);
    }
    let me = std::env::current_exe().ok()?;
    let d = me.parent()?.join("media");
    d.join(ytdlp_name()).is_file().then_some(d)
}

fn ytdlp_name() -> &'static str {
    if cfg!(windows) { "yt-dlp.exe" } else { "yt-dlp" }
}

fn media_dir() -> Option<PathBuf> {
    std::env::var_os("LOCALAPPDATA").map(|d| PathBuf::from(d).join("Gamblium").join("media"))
}

/// The site a login belongs to: the address's host without `www.`/`m.`, folded to the
/// registrable part for the sites that spread logins over subdomains.
pub fn site_of(url: &str) -> String {
    let host = url::Url::parse(url).ok().and_then(|u| u.host_str().map(str::to_ascii_lowercase)).unwrap_or_default();
    if host.parse::<std::net::IpAddr>().is_ok() || host.starts_with('[') {
        return host;
    }
    let parts: Vec<&str> = host.split('.').collect();
    if parts.len() >= 2 {
        let two = parts[parts.len() - 2..].join(".");
        // A second-level public suffix (co.uk, com.au...) keeps three labels.
        if parts.len() >= 3 && ["co", "com", "org", "net", "ac", "gov"].contains(&parts[parts.len() - 2]) {
            return parts[parts.len() - 3..].join(".");
        }
        return two;
    }
    host
}

// ---------- cookies as yt-dlp reads them ----------

/// Netscape cookie-file text from the browser's cookies (chrome.cookies objects). Expired ones
/// are left out; session cookies get a day.
pub fn netscape(cookies: &[Value], now: u64) -> String {
    let mut out = String::from("# Netscape HTTP Cookie File\n");
    for c in cookies {
        let (Some(domain), Some(name), Some(value)) = (c["domain"].as_str(), c["name"].as_str(), c["value"].as_str()) else { continue };
        if [domain, name, value].iter().any(|s| s.contains(['\t', '\n', '\r'])) {
            continue;
        }
        let expires = c["expirationDate"].as_f64().map(|e| e as u64).unwrap_or(now + 86_400);
        if expires <= now {
            continue;
        }
        let host_only = c["hostOnly"].as_bool().unwrap_or(false);
        let dom = if host_only { domain.trim_start_matches('.').to_owned() } else if domain.starts_with('.') { domain.to_owned() } else { format!(".{domain}") };
        let sub = if host_only { "FALSE" } else { "TRUE" };
        let secure = if c["secure"].as_bool().unwrap_or(false) { "TRUE" } else { "FALSE" };
        let path = c["path"].as_str().unwrap_or("/");
        out.push_str(&format!("{dom}\t{sub}\t{path}\t{secure}\t{expires}\t{name}\t{value}\n"));
    }
    out
}

/// Cookie lines still valid at `now` (a kept jar loses what has expired).
fn unexpired(jar: &str, now: u64) -> String {
    jar.lines()
        .filter(|l| l.starts_with('#') || l.split('\t').nth(4).and_then(|e| e.parse::<u64>().ok()).is_some_and(|e| e > now))
        .map(|l| format!("{l}\n"))
        .collect()
}

// ---------- logins kept for a site ("always") ----------

fn login_file(site: &str) -> Option<PathBuf> {
    let ok = !site.is_empty() && site.len() < 100 && site.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-');
    ok.then(|| media_dir().map(|d| d.join("logins").join(format!("{site}.sealed")))).flatten()
}

pub fn login_keep(site: &str, jar: &str) -> Result<(), String> {
    let f = login_file(site).ok_or("not a site name")?;
    let key = crate::vault::key_for(crate::vault::Purpose::Media)?;
    let blob = crate::vault::seal_text(&key, crate::vault::Purpose::Media, site, jar)?;
    fs::create_dir_all(f.parent().unwrap()).map_err(|e| e.to_string())?;
    fs::write(&f, blob).map_err(|e| e.to_string())
}

pub fn login_load(site: &str) -> Option<String> {
    let blob = fs::read(login_file(site)?).ok()?;
    let key = crate::vault::key_for(crate::vault::Purpose::Media).ok()?;
    let jar = crate::vault::open_text(&key, crate::vault::Purpose::Media, site, &blob).ok()?;
    Some(unexpired(&jar, now()))
}

pub fn login_forget(site: &str) -> bool {
    login_file(site).is_some_and(|f| fs::remove_file(f).is_ok())
}

pub fn login_sites() -> Vec<String> {
    let Some(d) = media_dir().map(|d| d.join("logins")) else { return Vec::new() };
    let mut v: Vec<String> = fs::read_dir(d).into_iter().flatten().flatten().filter_map(|e| e.file_name().to_string_lossy().strip_suffix(".sealed").map(str::to_owned)).collect();
    v.sort();
    v
}

// ---------- the pipe that hands the cookies over ----------

/// Serves `jar` on a named pipe that only this Windows user can open, for as long as the
/// returned guard lives. Every connection may read it (yt-dlp opens it more than once); what
/// yt-dlp writes back at exit is not kept.
#[cfg(windows)]
pub struct JarPipe {
    pub path: String,
    stop: std::sync::Arc<std::sync::atomic::AtomicBool>,
}

#[cfg(windows)]
impl Drop for JarPipe {
    fn drop(&mut self) {
        self.stop.store(true, std::sync::atomic::Ordering::SeqCst);
        // Wake each waiting ConnectNamedPipe so its thread ends.
        for _ in 0..4 {
            let _ = fs::File::open(&self.path);
        }
    }
}

#[cfg(windows)]
pub fn serve_jar(jar: String) -> Result<JarPipe, String> {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;
    use windows_sys::Win32::Foundation::{CloseHandle, LocalFree, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::Security::Authorization::ConvertStringSecurityDescriptorToSecurityDescriptorW;
    use windows_sys::Win32::Security::SECURITY_ATTRIBUTES;
    use windows_sys::Win32::Storage::FileSystem::{ReadFile, WriteFile, PIPE_ACCESS_DUPLEX};
    use windows_sys::Win32::System::Pipes::{ConnectNamedPipe, CreateNamedPipeW, PeekNamedPipe, PIPE_READMODE_BYTE, PIPE_REJECT_REMOTE_CLIENTS, PIPE_TYPE_BYTE, PIPE_UNLIMITED_INSTANCES, PIPE_WAIT};

    let mut rnd = [0u8; 12];
    getrandom::getrandom(&mut rnd).map_err(|e| e.to_string())?;
    let path = format!(r"\\.\pipe\gamblium-media-{}", rnd.iter().map(|b| format!("{b:02x}")).collect::<String>());
    let wide: Vec<u16> = path.encode_utf16().chain(Some(0)).collect();
    // Owner only (OW = the creator, this user): the default would let every account read it.
    let sddl: Vec<u16> = "D:P(A;;GA;;;OW)".encode_utf16().chain(Some(0)).collect();
    let stop = Arc::new(AtomicBool::new(false));
    let data = Arc::new(jar.into_bytes());
    // Several instances wait at once: between one reader leaving and the next instance being
    // made, a lone instance left yt-dlp's open() failing with "Invalid argument" (pipe busy).
    for _ in 0..4 {
        // A HANDLE is a raw pointer, which a thread may not take: it travels as a number.
        let first = make_instance(&wide, &sddl, data.len())? as usize;
        let (stop2, wide2, sddl2, data) = (stop.clone(), wide.clone(), sddl.clone(), data.clone());
        std::thread::spawn(move || {
            let mut h = first as windows_sys::Win32::Foundation::HANDLE;
            loop {
                unsafe {
                    let connected = ConnectNamedPipe(h, std::ptr::null_mut()) != 0 || windows_sys::Win32::Foundation::GetLastError() == 535; // ERROR_PIPE_CONNECTED
                    if stop2.load(Ordering::SeqCst) {
                        CloseHandle(h);
                        return;
                    }
                    // yt-dlp opens the jar to read it, and again at exit to save it. The saving
                    // one writes at once: it is read until yt-dlp closes it (closing on it first
                    // made yt-dlp crash at exit). A reader writes nothing: it gets the jar.
                    let mut writer = false;
                    if connected {
                        for _ in 0..30 {
                            let mut avail = 0u32;
                            if PeekNamedPipe(h, std::ptr::null_mut(), 0, std::ptr::null_mut(), &mut avail, std::ptr::null_mut()) == 0 {
                                break;
                            }
                            if avail > 0 {
                                writer = true;
                                break;
                            }
                            std::thread::sleep(std::time::Duration::from_millis(5));
                        }
                    }
                    if connected && writer {
                        let mut buf = [0u8; 4096];
                        let mut n = 0u32;
                        while ReadFile(h, buf.as_mut_ptr(), buf.len() as u32, &mut n, std::ptr::null_mut()) != 0 && n > 0 {}
                    } else if connected {
                        let mut written = 0u32;
                        WriteFile(h, data.as_ptr(), data.len() as u32, &mut written, std::ptr::null_mut());
                        // Then this end is closed, not disconnected: what was written stays in the
                        // pipe for the reader, which then sees a broken pipe = end of file.
                        // DisconnectNamedPipe instead threw the reader out ("not connected",
                        // Python's "Invalid argument"), and waiting for yt-dlp to write back
                        // deadlocked both. Its save of the jar at exit goes nowhere, as intended.
                    }
                    CloseHandle(h);
                }
                match make_instance(&wide2, &sddl2, data.len()) {
                    Ok(next) => h = next,
                    Err(_) => return,
                }
            }
        });
    }
    return Ok(JarPipe { path, stop });

    fn make_instance(wide: &[u16], sddl: &[u16], size: usize) -> Result<windows_sys::Win32::Foundation::HANDLE, String> {
        unsafe {
            let mut sd: *mut core::ffi::c_void = std::ptr::null_mut();
            if ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl.as_ptr(), 1, &mut sd as *mut _ as *mut _, std::ptr::null_mut()) == 0 {
                return Err("could not make the pipe's access rule".into());
            }
            let sa = SECURITY_ATTRIBUTES { nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32, lpSecurityDescriptor: sd, bInheritHandle: 0 };
            let h = CreateNamedPipeW(wide.as_ptr(), PIPE_ACCESS_DUPLEX, PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS, PIPE_UNLIMITED_INSTANCES, (size as u32).max(1 << 16) + 4096, 1 << 16, 0, &sa);
            LocalFree(sd as _);
            if h == INVALID_HANDLE_VALUE {
                return Err("could not open the pipe for the login".into());
            }
            Ok(h)
        }
    }
}

#[cfg(not(windows))]
pub struct JarPipe {
    pub path: String,
}
#[cfg(not(windows))]
pub fn serve_jar(_jar: String) -> Result<JarPipe, String> {
    Err("logins for the media saver need Windows".into())
}

/// The cookies for `url`: the browser's fresh ones if given (kept sealed when `remember`), else
/// the ones kept for its site. None when there are none.
/// A private window's save uses only the cookies it brings: nothing is kept, nothing kept is used.
fn jar_for(url: &str, cookies: Option<&[Value]>, remember: bool, private: bool) -> Option<String> {
    let site = site_of(url);
    if private {
        return cookies.filter(|c| !c.is_empty()).map(|c| netscape(c, now()));
    }
    if let Some(c) = cookies.filter(|c| !c.is_empty()) {
        let jar = netscape(c, now());
        if remember || login_file(&site).is_some_and(|f| f.is_file()) {
            let _ = login_keep(&site, &jar);
        }
        return Some(jar);
    }
    login_load(&site)
}

// ---------- asking yt-dlp ----------

/// YouTube's player may require a JavaScript runtime to unlock formats. QuickJS (1.8 MB, pinned
/// beside yt-dlp) does it but costs about 20 s a page (measured: -F 22.5 s against 3 s), so it is
/// used only when an attempt without it fails in a way that says it is needed.
pub fn needs_js(stderr: &str) -> bool {
    let l = stderr.to_ascii_lowercase();
    ["javascript", "js runtime", "challenge", "requested format is not available", "only images are available", "n function", "signature", "no video formats found"].iter().any(|k| l.contains(k))
}

fn js_args(tools: &Path) -> Option<Vec<String>> {
    let qjs = tools.join(if cfg!(windows) { "qjs.exe" } else { "qjs" });
    qjs.is_file().then(|| vec!["--js-runtimes".into(), format!("quickjs:{}", qjs.to_string_lossy())])
}

fn ytdlp() -> Result<(PathBuf, PathBuf), String> {
    let d = tools_dir().ok_or("The media saver's tools are not installed (yt-dlp). Reinstall Gamblium.")?;
    Ok((d.join(ytdlp_name()), d))
}

/// yt-dlp's proxy argument. `socks5h`: the proxy looks the names up too.
pub fn proxy_args(proxy: Option<&str>) -> Vec<String> {
    proxy.map(|p| vec!["--proxy".into(), p.replacen("socks5://", "socks5h://", 1)]).unwrap_or_default()
}

fn base_args(tools: &Path) -> Vec<String> {
    let cache = media_dir().map(|d| d.join("cache").to_string_lossy().into_owned()).unwrap_or_default();
    let mut a = vec!["--no-playlist".into(), "--no-warnings".into(), "--ignore-config".into(), "--ffmpeg-location".into(), tools.to_string_lossy().into_owned()];
    if !cache.is_empty() {
        a.extend(["--cache-dir".into(), cache]);
    }
    a
}

fn hidden(cmd: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    cmd
}

/// What can be saved from `url`: title, length, and the choices (qualities with sizes, sound only).
/// A stream the page itself played (stream capture) comes with the page as `referer` and the tab's
/// `title`: a bare playlist has no title of its own.
/// `req`: { cookies?, remember?, referer?, title?, private?, proxy? }.
pub fn info(url: &str, req: &Value) -> Result<Value, String> {
    let cookies = req["cookies"].as_array().map(|a| a.as_slice());
    let (remember, private) = (req["remember"] == true, req["private"] == true);
    let (referer, title) = (req["referer"].as_str(), req["title"].as_str());
    let proxy = crate::dl::proxy_of(req)?;
    let proxy = proxy.as_deref();
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err("not a web address".into());
    }
    let jar = jar_for(url, cookies, remember, private);
    // Without the sign-in first where that is quick and complete (YouTube: 2.7 s, every quality to
    // 4K; signed in, YouTube wants its JavaScript challenge solved, 20-60 s with QuickJS). The
    // sign-in is used only when that fails (age-restricted, members-only, private, a bot check).
    let v = match jar {
        Some(j) if anon_first(&site_of(url)) => read_info(url, None, referer, proxy).or_else(|_| read_info(url, Some(j), referer, proxy)),
        j => read_info(url, j, referer, proxy),
    }
    .map_err(|stderr| said_error(&stderr, jar_used(cookies, url, private)))?;
    let mut s = summary(&v);
    if s["qualities"].as_array().is_some_and(|q| q.is_empty()) && s["audio"].is_null() && v["_type"] == "playlist" {
        return Err("No video was found on this page that can be saved.".into());
    }
    if let Some(t) = title.map(file_title).filter(|t| !t.is_empty()) {
        s["title"] = json!(t);
        s["track"] = json!(t);
    }
    Ok(s)
}

/// A tab's title as a file name: no characters Windows refuses, no control characters, at most
/// 150 characters.
pub fn file_title(t: &str) -> String {
    let clean: String = t.chars().map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { ' ' } else { c }).collect();
    let words: Vec<&str> = clean.split_whitespace().collect();
    let joined = words.join(" ");
    let cut: String = joined.chars().take(150).collect();
    cut.trim_end_matches(['.', ' ']).to_owned()
}

/// Sites read without the sign-in first (see `info`).
pub fn anon_first(site: &str) -> bool {
    site == "youtube.com"
}

/// yt-dlp's reading of a page; Err holds what it said.
fn read_info(url: &str, jar: Option<String>, referer: Option<&str>, proxy: Option<&str>) -> Result<Value, String> {
    let (exe, tools) = ytdlp()?;
    let pipe = match jar {
        Some(j) => Some(serve_jar(j)?),
        None => None,
    };
    let mut args = base_args(&tools);
    // A post with several videos (X, Instagram) answers as a list; a page listing hundreds is cut.
    args.extend(["-J".into(), "--playlist-items".into(), "1:12".into()]);
    args.extend(proxy_args(proxy));
    if let Some(r) = referer.filter(|r| r.starts_with("http://") || r.starts_with("https://")) {
        args.extend(["--referer".into(), r.into()]);
    }
    if let Some(p) = &pipe {
        args.extend(["--cookies".into(), p.path.clone()]);
    }
    args.extend(["--".into(), url.into()]);
    let mut out = hidden(Command::new(&exe).args(&args).stdin(Stdio::null())).output().map_err(|e| e.to_string())?;
    if !out.status.success() && needs_js(&String::from_utf8_lossy(&out.stderr)) {
        if let Some(js) = js_args(&tools) {
            let mut again = js;
            again.extend(args.iter().cloned());
            out = hidden(Command::new(&exe).args(&again).stdin(Stdio::null())).output().map_err(|e| e.to_string())?;
        }
    }
    drop(pipe);
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).into_owned());
    }
    serde_json::from_slice(&out.stdout).map_err(|_| "ERROR: yt-dlp gave no answer for this page".to_string())
}

fn jar_used(cookies: Option<&[Value]>, url: &str, private: bool) -> bool {
    cookies.is_some_and(|c| !c.is_empty()) || !private && login_file(&site_of(url)).is_some_and(|f| f.is_file())
}

/// yt-dlp's error, said for a person.
pub fn said_error(stderr: &str, had_login: bool) -> String {
    let line = stderr.lines().rev().find(|l| l.contains("ERROR")).unwrap_or(stderr.lines().last().unwrap_or("")).trim();
    let l = line.to_ascii_lowercase();
    if l.contains("drm") {
        return "This video is protected (DRM) and can't be saved.".into();
    }
    if l.contains("login") || l.contains("sign in") || l.contains("http error 403") || l.contains("http error 401") || l.contains("cookies") || l.contains("private") || l.contains("rate-limit") {
        return if had_login { "The site wants a sign-in this login doesn't have. Open the video in Gamblium while signed in and try again.".into() } else { "The site wants you signed in. Sign in on the site in Gamblium, then save again.".into() };
    }
    if l.contains("unsupported url") {
        return "No video was found on this page that can be saved.".into();
    }
    let short = line.trim_start_matches("ERROR:").trim();
    if short.is_empty() { "The video could not be read.".into() } else { short.chars().take(240).collect() }
}

/// The choices from yt-dlp's -J answer. A post with several videos: those of the first, and all of
/// them in `items`, each with its place `n` in the post (what a save names as `item`).
pub fn summary(v: &Value) -> Value {
    if v["_type"] == "playlist" {
        let list = v["entries"].as_array().cloned().unwrap_or_default();
        let items: Vec<Value> = list.iter().enumerate().filter(|(_, e)| e["formats"].as_array().is_some_and(|f| !f.is_empty())).map(|(i, e)| {
            let mut s = one_summary(e);
            s["n"] = json!(i + 1);
            s["ids"] = json!(media_ids(e));
            s
        }).collect();
        let mut first = items.first().cloned().unwrap_or_else(|| one_summary(v));
        if items.len() > 1 {
            first["items"] = json!(items);
        }
        return first;
    }
    one_summary(v)
}

/// The site's own names for a video, from its picture and file addresses: the sheet finds the
/// clicked player among a post's videos by them (extension/mediapick.js has the same rule).
fn media_ids(v: &Value) -> Vec<String> {
    let formats = v["formats"].as_array().map(|f| f.as_slice()).unwrap_or_default();
    let mut ids: Vec<String> = Vec::new();
    for u in std::iter::once(&v["thumbnail"]).chain(formats.iter().map(|f| &f["url"])).filter_map(|u| u.as_str()) {
        let path = u.split(['?', '#']).next().unwrap_or("").splitn(4, '/').nth(3).unwrap_or("");
        for s in path.split('/') {
            let s = match s.rsplit_once('.') {
                Some((a, e)) if (2..=5).contains(&e.len()) && e.chars().all(|c| c.is_ascii_alphanumeric()) => a,
                _ => s,
            };
            if (10..=200).contains(&s.len()) && s.bytes().any(|b| b.is_ascii_digit()) && !ids.iter().any(|x| x == s) && ids.len() < 60 {
                ids.push(s.to_owned());
            }
        }
    }
    ids
}

fn one_summary(v: &Value) -> Value {
    let formats = v["formats"].as_array().cloned().unwrap_or_default();
    let dur = v["duration"].as_f64().unwrap_or(0.0);
    let size_of = |f: &Value| f["filesize"].as_u64().or(f["filesize_approx"].as_u64()).or_else(|| f["tbr"].as_f64().map(|kbps| (kbps * 1000.0 / 8.0 * dur) as u64)).filter(|s| *s > 0);
    // Best sound alone, preferring m4a (it goes into mp4 without re-encoding).
    let audio: Vec<&Value> = formats.iter().filter(|f| f["vcodec"].as_str() == Some("none") && f["acodec"].as_str() != Some("none") && !f["protocol"].as_str().is_some_and(|p| p.starts_with("mhtml"))).collect();
    let best_audio = audio.iter().max_by(|a, b| {
        // X names no sound codec and gives the bit rate as tbr only.
        let rate = |f: &Value| f["abr"].as_f64().or(f["tbr"].as_f64()).unwrap_or(0.0) as i64;
        let ka = (a["ext"].as_str() == Some("m4a"), rate(a));
        let kb = (b["ext"].as_str() == Some("m4a"), rate(b));
        ka.cmp(&kb)
    });
    let audio_size = best_audio.and_then(|f| size_of(f));
    // One choice per height: the best video at that height, with its sound added if separate.
    let mut by_height: std::collections::BTreeMap<u64, u64> = Default::default();
    for f in &formats {
        let Some(h) = f["height"].as_u64().filter(|h| *h >= 144) else { continue };
        if f["vcodec"].as_str() == Some("none") {
            continue;
        }
        // No codec named at all (X's plain files): one file with picture and sound.
        let with_sound = f["acodec"].as_str() != Some("none");
        let size = size_of(f).map(|s| if with_sound { s } else { s + audio_size.unwrap_or(0) }).unwrap_or(0);
        let e = by_height.entry(h).or_insert(0);
        if size > *e {
            *e = size;
        }
    }
    let qualities: Vec<Value> = by_height.iter().rev().map(|(h, s)| json!({ "height": h, "label": format!("{h}p"), "size": if *s > 0 { json!(s) } else { Value::Null } })).collect();
    let music = v["track"].is_string() || v["artist"].is_string() || v["categories"].as_array().is_some_and(|c| c.iter().any(|x| x.as_str() == Some("Music")));
    json!({
        "title": v["title"], "site": site_name(v["extractor_key"].as_str().unwrap_or(""), v["webpage_url_domain"].as_str()), "duration": dur, "thumbnail": v["thumbnail"],
        "isLive": v["is_live"].as_bool().unwrap_or(false),
        "qualities": qualities,
        "audio": best_audio.map(|f| json!({ "ext": f["ext"], "size": size_of(f) })),
        "music": music,
        "artist": v["artist"].as_str().or(v["creator"].as_str()).or(v["uploader"].as_str()),
        "track": v["track"].as_str().or(v["title"].as_str()),
    })
}

/// The site's name as people write it ("YouTube", not yt-dlp's "Youtube").
pub fn site_name(key: &str, domain: Option<&str>) -> String {
    let known = [("Youtube", "YouTube"), ("YoutubeTab", "YouTube"), ("Dailymotion", "Dailymotion"), ("Instagram", "Instagram"), ("InstagramStory", "Instagram"), ("Twitter", "X"), ("TikTok", "TikTok"), ("Vimeo", "Vimeo"), ("Facebook", "Facebook"), ("Reddit", "Reddit"), ("SoundCloud", "SoundCloud"), ("Twitch", "Twitch"), ("TwitchVod", "Twitch"), ("BiliBili", "Bilibili"), ("Generic", "")];
    match known.iter().find(|(k, _)| *k == key) {
        Some((_, "")) | None if key == "Generic" || key.is_empty() => domain.unwrap_or("").trim_start_matches("www.").to_owned(),
        Some((_, name)) => (*name).to_owned(),
        None => key.to_owned(),
    }
}

// ---------- a save, as a download record ----------

/// Starts saving: {url, quality: <height>|"best"|"audio", lyrics, cookies?, remember?}.
pub fn start(req: &Value, profile: &str, folder: &Path) -> Result<Value, String> {
    let url = req["url"].as_str().filter(|u| u.starts_with("http://") || u.starts_with("https://")).ok_or("not a web address")?;
    ytdlp()?;
    let quality = match &req["quality"] {
        Value::Number(n) => n.as_u64().filter(|h| (144..=4320).contains(h)).map(|h| h.to_string()).ok_or("bad quality")?,
        Value::String(s) if s == "best" || s == "audio" => s.clone(),
        Value::Null => "best".into(),
        _ => return Err("quality: a height, best or audio".into()),
    };
    let cookies = req["cookies"].as_array().map(|a| a.as_slice());
    let remember = req["remember"].as_bool().unwrap_or(false);
    // Fresh cookies are kept sealed (always-sites) or only for this job's life (vault, a day).
    let private = req["private"] == true;
    let proxy = crate::dl::proxy_of(req)?;
    let jar = jar_for(url, cookies, remember, private);
    let d = crate::dl::dir().ok_or("LOCALAPPDATA is not set")?;
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    let mut rnd = [0u8; 8];
    getrandom::getrandom(&mut rnd).map_err(|e| e.to_string())?;
    let id: String = rnd.iter().map(|b| format!("{b:02x}")).collect();
    let cookie_until = jar.as_deref().and_then(|j| crate::vault::store(&d, &id, &site_of(url), j, now(), None).ok());
    let asked = json!({
        "id": id, "kind": "media", "url": url, "started": now(), "profile": profile,
        "item": req["item"].as_u64().filter(|n| (1..=99).contains(n)).unwrap_or(1),
        "quality": quality, "lyrics": req["lyrics"].as_bool().unwrap_or(false), "folder": folder.to_string_lossy(),
        "cookie": jar.is_some(), "cookieUntil": cookie_until, "args": [], "private": private, "proxy": proxy,
        "referer": req["referer"].as_str().filter(|r| r.starts_with("http://") || r.starts_with("https://")),
        "title": req["title"].as_str().map(file_title).filter(|t| !t.is_empty()),
    });
    fs::write(d.join(format!("{id}.args.json")), asked.to_string()).map_err(|e| e.to_string())?;
    fs::write(d.join(format!("{id}.json")), json!({ "state": "starting", "updated": now(), "kind": "media" }).to_string()).map_err(|e| e.to_string())?;
    run_detached(&id)?;
    Ok(json!({ "download": id }))
}

pub fn run_detached(id: &str) -> Result<(), String> {
    let me = std::env::current_exe().map_err(|e| e.to_string())?;
    crate::launch::spawn_outliving(&me, &["media".into(), "run".into(), id.into()]).map_err(|e| e.to_string())
}

/// The yt-dlp arguments for a save.
pub fn save_args(quality: &str, folder: &Path, tools: &Path) -> Vec<String> {
    let mut a = base_args(tools);
    match quality {
        "audio" => a.extend(["-f".into(), "ba[ext=m4a]/ba/b".into()]),
        // Highest resolution first; at that resolution H.264 and AAC in MP4, which every player
        // opens (YouTube otherwise picks AV1, which some players cannot show).
        "best" => a.extend(["-f".into(), "bv*+ba/b".into(), "-S".into(), "res,vcodec:h264,acodec:aac,ext:mp4:m4a".into(), "--merge-output-format".into(), "mp4/mkv".into()]),
        h => a.extend(["-f".into(), format!("bv*[height<={h}]+ba/b[height<={h}]/b"), "-S".into(), format!("res:{h},vcodec:h264,acodec:aac,ext:mp4:m4a"), "--merge-output-format".into(), "mp4/mkv".into()]),
    }
    a.extend([
        "--newline".into(),
        "--progress-template".into(),
        "download:GPROG %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s %(progress.speed)s".into(),
        "--print".into(),
        "after_move:GPATH %(filepath)s".into(),
        "--print".into(),
        "before_dl:GMETA %(duration)s\t%(artist,creator,uploader)s\t%(track,title)s".into(),
        "-P".into(),
        folder.to_string_lossy().into_owned(),
        "-o".into(),
        "%(title).150B [%(id)s].%(ext)s".into(),
        "--windows-filenames".into(),
        "--no-mtime".into(),
    ]);
    a
}

/// Reels and posts have no title worth a file name ("Video by ..."): they are saved as
/// `<poster's username>_<when it was posted>`, in this computer's time (owner, Dec 23 2026). The
/// second and later videos of one post get their number too, or they would share one name.
pub fn post_name(url: &str, item: u64, utc_offset: i64) -> Option<String> {
    // Each site keeps the username in another field; the others hold a display name or a number.
    let who = match site_of(url).as_str() {
        "instagram.com" => "channel,uploader,uploader_id",
        "x.com" | "twitter.com" => "uploader_id,uploader",
        "tiktok.com" => "uploader,channel,uploader_id",
        "facebook.com" | "fb.watch" => "uploader,uploader_id",
        _ => return None,
    };
    let when = "%Y-%m-%d_%H-%M-%S";
    let nth = if item > 1 { format!("_{item}") } else { String::new() };
    Some(format!("%({who}|video).60B_%(timestamp{utc_offset:+}>{when},epoch{utc_offset:+}>{when})s{nth}.%(ext)s"))
}

/// Seconds this computer's clock is ahead of UTC now.
#[cfg(windows)]
fn utc_offset() -> i64 {
    use windows_sys::Win32::System::Time::{GetTimeZoneInformation, TIME_ZONE_INFORMATION};
    let mut z: TIME_ZONE_INFORMATION = unsafe { std::mem::zeroed() };
    let extra = match unsafe { GetTimeZoneInformation(&mut z) } {
        1 => z.StandardBias,
        2 => z.DaylightBias,
        _ => 0,
    };
    -60 * i64::from(z.Bias + extra)
}
#[cfg(not(windows))]
fn utc_offset() -> i64 {
    0
}

/// The persisted job id separates even simultaneous streams with identical
/// titles and resolutions. Retries keep the same partial file and no URL is exposed.
fn with_page(args: &mut Vec<String>, referer: Option<&str>, title: Option<&str>, job: &str) {
    if let Some(r) = referer {
        args.extend(["--referer".into(), r.into()]);
    }
    if title.is_some() || referer.is_some() {
        let t = title.map(file_title).filter(|t| !t.is_empty()).unwrap_or_else(|| "Stream".into());
        if let Some(i) = args.iter().position(|a| a == "-o") {
            args[i + 1] = format!("{}%(height& [{{}}p]|)s [{job}].%(ext)s", t.replace('%', "%%"));
        }
    }
}

/// One line of yt-dlp's output, read into the job's state.
#[derive(Debug, PartialEq)]
pub enum Line {
    Progress { done: u64, total: Option<u64>, speed: f64 },
    Path(String),
    Meta { duration: f64, artist: String, track: String },
    Other,
}

pub fn parse_line(l: &str) -> Line {
    let num = |s: &str| s.parse::<f64>().ok();
    if let Some(r) = l.strip_prefix("GPROG ") {
        let p: Vec<&str> = r.split_whitespace().collect();
        let done = p.first().and_then(|s| num(s)).unwrap_or(0.0) as u64;
        let total = p.get(1).and_then(|s| num(s)).or_else(|| p.get(2).and_then(|s| num(s))).map(|t| t as u64);
        let speed = p.get(3).and_then(|s| num(s)).unwrap_or(0.0);
        return Line::Progress { done, total, speed };
    }
    if let Some(p) = l.strip_prefix("GPATH ") {
        return Line::Path(p.trim().to_owned());
    }
    if let Some(m) = l.strip_prefix("GMETA ") {
        let p: Vec<&str> = m.split('\t').collect();
        let clean = |s: Option<&&str>| s.map(|s| s.trim()).filter(|s| *s != "NA").unwrap_or("").to_owned();
        return Line::Meta { duration: p.first().and_then(|s| num(s.trim())).unwrap_or(0.0), artist: clean(p.get(1)), track: clean(p.get(2)) };
    }
    Line::Other
}

/// `gamblium media run <id>`: the save itself, writing its state file as it goes.
pub fn run(id: &str) -> Result<(), String> {
    if !crate::dl::valid_id(id) {
        return Err("not a download id".into());
    }
    let d = crate::dl::dir().ok_or("LOCALAPPDATA is not set")?;
    let asked: Value = serde_json::from_str(&fs::read_to_string(d.join(format!("{id}.args.json"))).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    let state_file = d.join(format!("{id}.json"));
    let url = asked["url"].as_str().unwrap_or("").to_owned();
    let (exe, tools) = ytdlp()?;
    let folder = PathBuf::from(asked["folder"].as_str().unwrap_or("."));
    let _ = fs::create_dir_all(&folder);
    let mut args = save_args(asked["quality"].as_str().unwrap_or("best"), &folder, &tools);
    if let (Some(name), Some(i)) = (post_name(&url, asked["item"].as_u64().unwrap_or(1), utc_offset()), args.iter().position(|a| a == "-o")) {
        args[i + 1] = name;
        // X names no sound codec, and yt-dlp then makes an .mkv, which phones do not play. These
        // sites serve only what MP4 holds.
        if let Some(m) = args.iter().position(|a| a == "mp4/mkv") {
            args[m] = "mp4".into();
        }
    }
    with_page(&mut args, asked["referer"].as_str(), asked["title"].as_str(), id);
    // One video of a post with several, never all of them.
    args.extend(["--playlist-items".into(), asked["item"].as_u64().unwrap_or(1).to_string()]);
    args.extend(proxy_args(asked["proxy"].as_str()));
    // The login: this job's sealed copy, else the site's kept one.
    let jar = asked["cookieUntil"].as_u64().and_then(|u| crate::vault::load(&d, id, &site_of(&url), u, now()).ok()).or_else(|| if asked["private"] == true { None } else { login_load(&site_of(&url)) });
    // As in `info`: without the sign-in first where that is quick, with it only if that fails.
    let mut anon = jar.is_some() && anon_first(&site_of(&url));
    let mut pipe: Option<JarPipe> = None;
    let write = |v: Value| {
        let tmp = state_file.with_extension("json.tmp");
        if fs::write(&tmp, v.to_string()).is_ok() {
            let _ = fs::rename(&tmp, &state_file);
        }
    };
    let me = std::process::id();
    let mut with_js = false;
    loop {
        let mut run_args: Vec<String> = if with_js { js_args(&tools).unwrap_or_default().into_iter().chain(args.iter().cloned()).collect() } else { args.clone() };
        if let (false, Some(j)) = (anon, &jar) {
            if pipe.is_none() {
                pipe = Some(serve_jar(j.clone())?);
            }
            run_args.extend(["--cookies".into(), pipe.as_ref().map(|p| p.path.clone()).unwrap_or_default()]);
        }
        run_args.extend(["--".into(), url.clone()]);
        let mut child = hidden(Command::new(&exe).args(&run_args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped())).spawn().map_err(|e| e.to_string())?;
        let mut st = json!({ "state": "running", "kind": "media", "pid": me, "updated": now(), "done": 0, "total": null, "speed": 0, "path": null, "connections": 1 });
        write(st.clone());
        let err = child.stderr.take().map(|e| std::thread::spawn(move || { let mut s = String::new(); let _ = std::io::Read::read_to_string(&mut BufReader::new(e), &mut s); s }));
        let (mut meta, mut part_total, mut finished_parts) = (None, 0u64, 0u64);
        let mut last_write = 0u64;
        for line in BufReader::new(child.stdout.take().unwrap()).lines().map_while(Result::ok) {
            match parse_line(&line) {
                Line::Progress { done, total, speed } => {
                    // Video and sound come as two downloads: the sizes add up.
                    if let Some(t) = total {
                        if t != part_total && done < t / 50 && part_total > 0 {
                            finished_parts += part_total;
                        }
                        part_total = t;
                    }
                    st["done"] = json!(finished_parts + done);
                    st["total"] = json!(finished_parts + part_total.max(done));
                    st["speed"] = json!(speed);
                }
                Line::Path(p) => st["path"] = json!(p),
                Line::Meta { duration, artist, track } => meta = Some((duration, artist, track)),
                Line::Other => {}
            }
            st["updated"] = json!(now());
            if now() != last_write {
                last_write = now();
                write(st.clone());
            }
        }
        let ok = child.wait().map(|s| s.success()).unwrap_or(false);
        let stderr = err.and_then(|t| t.join().ok()).unwrap_or_default();
        // Without the sign-in it failed: once more with it.
        if !ok && anon {
            anon = false;
            with_js = false;
            continue;
        }
        // Once more with the JavaScript runtime when YouTube asked for one.
        if !ok && !with_js && needs_js(&stderr) && js_args(&tools).is_some() {
            with_js = true;
            continue;
        }
        drop(pipe);
        st["updated"] = json!(now());
        st["speed"] = json!(0);
        if ok {
            st["state"] = json!("done");
            if let Some(t) = st["total"].as_u64() {
                st["done"] = json!(t);
            }
            if asked["lyrics"].as_bool() == Some(true) {
                if let (Some(path), Some((dur, artist, track))) = (st["path"].as_str().map(str::to_owned), meta) {
                    st["lyrics"] = json!(save_lyrics(Path::new(&path), &artist, &track, dur, asked["proxy"].as_str()).is_ok());
                }
            }
            crate::vault::remove(&d, id);
        } else {
            st["state"] = json!("error");
            st["error"] = json!(said_error(&stderr, asked["cookie"].as_bool() == Some(true)));
        }
        write(st);
        return Ok(());
    }
}

/// The synced lyrics of a song from lrclib, saved beside it as `<name>.lrc`.
pub fn save_lyrics(media: &Path, artist: &str, track: &str, duration: f64, proxy: Option<&str>) -> Result<PathBuf, String> {
    let mut agent = ureq::AgentBuilder::new();
    if let Some(p) = proxy {
        agent = agent.proxy(ureq::Proxy::new(p).map_err(|e| e.to_string())?);
    }
    let agent = agent.timeout(std::time::Duration::from_secs(15)).user_agent("Gamblium (https://github.com/JuteBags/Gamblium-open-source)").build();
    let mut req = agent.get("https://lrclib.net/api/get").query("track_name", track).query("artist_name", artist);
    if duration > 0.0 {
        req = req.query("duration", &format!("{}", duration.round() as u64));
    }
    let body = req.call().map_err(|e| e.to_string())?.into_string().map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_str(&body).map_err(|e| e.to_string())?;
    let lrc = v["syncedLyrics"].as_str().filter(|s| !s.trim().is_empty()).ok_or("no synced lyrics")?;
    let out = media.with_extension("lrc");
    fs::write(&out, lrc).map_err(|e| e.to_string())?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sites_fold_to_where_the_login_lives() {
        assert_eq!(site_of("https://www.instagram.com/reel/x/"), "instagram.com");
        assert_eq!(site_of("https://m.youtube.com/watch?v=1"), "youtube.com");
        assert_eq!(site_of("https://www.dailymotion.com/video/x"), "dailymotion.com");
        assert!(anon_first(&site_of("https://www.youtube.com/watch?v=1")) && !anon_first(&site_of("https://www.instagram.com/reel/x/")));
        assert!(needs_js("ERROR: [youtube] abc: No video formats found!; please report this issue"));
        assert_eq!(site_of("https://www.bbc.co.uk/iplayer"), "bbc.co.uk");
        assert_eq!(site_of("http://127.0.0.1:8080/v"), "127.0.0.1");
    }

    #[test]
    fn cookies_become_a_netscape_jar_without_expired_or_broken_ones() {
        let now = 1_000_000;
        let c = vec![
            json!({ "domain": ".instagram.com", "name": "sessionid", "value": "abc", "path": "/", "secure": true, "expirationDate": 2_000_000.0 }),
            json!({ "domain": "www.instagram.com", "hostOnly": true, "name": "csrftoken", "value": "t", "path": "/", "secure": true }),
            json!({ "domain": ".instagram.com", "name": "old", "value": "x", "expirationDate": 10.0 }),
            json!({ "domain": ".instagram.com", "name": "bad", "value": "a\tb" }),
        ];
        let jar = netscape(&c, now);
        assert!(jar.contains(".instagram.com\tTRUE\t/\tTRUE\t2000000\tsessionid\tabc\n"));
        assert!(jar.contains("www.instagram.com\tFALSE\t/\tTRUE\t1086400\tcsrftoken\tt\n"));
        assert!(!jar.contains("old") && !jar.contains("bad"));
        assert!(!unexpired(&jar, 1_500_000).contains("csrftoken"));
        assert!(unexpired(&jar, 1_500_000).contains("sessionid"));
    }

    #[test]
    fn progress_lines_are_read() {
        assert_eq!(parse_line("GPROG 1048576 4194304 NA 524288.5"), Line::Progress { done: 1048576, total: Some(4194304), speed: 524288.5 });
        assert_eq!(parse_line("GPROG 100 NA 9000 NA"), Line::Progress { done: 100, total: Some(9000), speed: 0.0 });
        assert_eq!(parse_line("GPATH C:\\x\\a [b].mp4"), Line::Path("C:\\x\\a [b].mp4".into()));
        assert_eq!(parse_line("GMETA 212\tQueen\tBohemian Rhapsody"), Line::Meta { duration: 212.0, artist: "Queen".into(), track: "Bohemian Rhapsody".into() });
        assert_eq!(parse_line("[youtube] x: Downloading webpage"), Line::Other);
    }

    #[test]
    fn site_names_are_written_as_people_write_them() {
        assert_eq!(site_name("Youtube", Some("youtube.com")), "YouTube");
        assert_eq!(site_name("Generic", Some("www.example.com")), "example.com");
        assert_eq!(site_name("Peertube", None), "Peertube");
    }

    #[test]
    fn the_js_runtime_only_when_asked_for() {
        assert!(needs_js("ERROR: [youtube] x: Requested format is not available. Use --list-formats"));
        assert!(needs_js("WARNING: n challenge solving failed"));
        assert!(!needs_js("ERROR: Unsupported URL: https://example.com/"));
    }

    #[test]
    fn errors_are_said_for_a_person() {
        assert_eq!(said_error("ERROR: [Netflix] This video is DRM protected", false), "This video is protected (DRM) and can't be saved.");
        assert!(said_error("ERROR: [Instagram] x: Requested content is not available, rate-limit reached or login required. Use --cookies", false).contains("signed in"));
        assert!(said_error("ERROR: Unsupported URL: https://example.com/", false).contains("No video"));
    }

    #[test]
    fn captured_streams_keep_their_own_output_across_retries() {
        let output = |job, title, referer| {
            let mut args = save_args("best", Path::new("downloads"), Path::new("tools"));
            with_page(&mut args, referer, title, job);
            args[args.iter().position(|arg| arg == "-o").unwrap() + 1].clone()
        };
        let page = Some("https://sample.invalid/watch?private=redacted");
        let a = "0000000000000001";
        let b = "0000000000000002";
        let first = output(a, Some("Sample / name"), page);
        assert_ne!(first, output(b, Some("Sample / name"), page));
        assert_ne!(first, output(b, Some("Sample : name"), page));
        assert_eq!(first, output(a, Some("Sample / name"), page));
        assert!(!first.contains("private"));
        assert_ne!(output(a, None, page), output(b, None, page));
        assert_eq!(output(a, None, None), "%(title).150B [%(id)s].%(ext)s");
    }

    #[test]
    fn quality_picks_the_height_and_prefers_mp4() {
        let mut s = save_args("best", Path::new("C:\\d"), Path::new("C:\\t"));
        with_page(&mut s, Some("https://site.example/watch"), Some("Show: part 1/2 | 100% \"live\""), "0123456789abcdef");
        let o = s.iter().position(|a| a == "-o").unwrap();
        assert_eq!(s[o + 1], "Show part 1 2 100%% live%(height& [{}p]|)s [0123456789abcdef].%(ext)s");
        assert!(s.windows(2).any(|w| w[0] == "--referer" && w[1] == "https://site.example/watch"));
        assert_eq!(file_title("  a\tb  ..  "), "a b");
        let a = save_args("720", Path::new("C:\\d"), Path::new("C:\\t"));
        let f = a.iter().position(|x| x == "-f").unwrap();
        assert_eq!(a[f + 1], "bv*[height<=720]+ba/b[height<=720]/b");
        assert!(a.contains(&"res:720,vcodec:h264,acodec:aac,ext:mp4:m4a".to_string()));
        let au = save_args("audio", Path::new("C:\\d"), Path::new("C:\\t"));
        assert!(au.contains(&"ba[ext=m4a]/ba/b".to_string()));
    }

    #[test]
    fn posts_are_named_by_who_and_when() {
        assert_eq!(post_name("https://www.instagram.com/reel/abc/", 1, 19800).unwrap(), "%(channel,uploader,uploader_id|video).60B_%(timestamp+19800>%Y-%m-%d_%H-%M-%S,epoch+19800>%Y-%m-%d_%H-%M-%S)s.%(ext)s");
        assert!(post_name("https://x.com/a/status/1", 2, -3600).unwrap().ends_with("timestamp-3600>%Y-%m-%d_%H-%M-%S,epoch-3600>%Y-%m-%d_%H-%M-%S)s_2.%(ext)s"));
        assert!(post_name("https://www.youtube.com/watch?v=x", 1, 0).is_none());
    }

    #[test]
    fn a_video_is_known_by_the_sites_names_for_it() {
        let v = json!({ "thumbnail": "https://pbs.twimg.com/tweet_video_thumb/HaHsm3BbIAAof0m.jpg?name=orig", "formats": [{ "url": "https://video.twimg.com/amplify_video/2135608698689245184/vid/avc1/320x320/7XLpZ2SaE80pgPf6.mp4?tag=29" }] });
        assert_eq!(media_ids(&v), ["HaHsm3BbIAAof0m", "2135608698689245184", "7XLpZ2SaE80pgPf6"]);
    }

    #[test]
    fn a_post_with_several_videos_gives_a_choice() {
        // As X answers: no codecs named, sound as separate streams with a total bit rate only.
        let video = |h: u64| json!({ "ext": "mp4", "height": h, "vcodec": null, "acodec": null, "tbr": h, "protocol": "https" });
        let sound = json!({ "ext": "mp4", "vcodec": "none", "acodec": null, "tbr": 128, "protocol": "m3u8_native" });
        let one = json!({ "id": "a", "title": "T", "duration": 10.0, "extractor_key": "Twitter", "formats": [sound, video(320), video(720)] });
        let gif = json!({ "id": "b", "title": "T", "duration": null, "extractor_key": "Twitter", "formats": [{ "ext": "mp4", "height": null }] });
        let s = summary(&json!({ "_type": "playlist", "entries": [one, gif] }));
        assert_eq!(s["qualities"][0]["height"], 720);
        assert_eq!(s["audio"]["ext"], "mp4");
        assert_eq!(s["items"].as_array().unwrap().len(), 2);
        assert_eq!((s["items"][0]["n"].as_u64(), s["items"][1]["n"].as_u64()), (Some(1), Some(2)));
        let alone = summary(&json!({ "_type": "playlist", "entries": [{ "title": "photo" }, one] }));
        assert!(alone["items"].is_null() && alone["n"] == 2);
    }

    #[test]
    fn choices_from_an_answer() {
        let v = json!({ "title": "T", "duration": 100.0, "extractor_key": "Youtube", "formats": [
            { "format_id": "140", "vcodec": "none", "acodec": "mp4a", "ext": "m4a", "abr": 128.0, "filesize": 1_600_000 },
            { "format_id": "137", "vcodec": "avc1", "acodec": "none", "height": 1080, "ext": "mp4", "filesize": 20_000_000 },
            { "format_id": "18", "vcodec": "avc1", "acodec": "mp4a", "height": 360, "ext": "mp4", "filesize": 5_000_000 },
        ]});
        let s = summary(&v);
        assert_eq!(s["qualities"][0]["height"], 1080);
        assert_eq!(s["qualities"][0]["size"], 21_600_000);
        assert_eq!(s["qualities"][1]["size"], 5_000_000);
        assert_eq!(s["audio"]["size"], 1_600_000);
    }
}
