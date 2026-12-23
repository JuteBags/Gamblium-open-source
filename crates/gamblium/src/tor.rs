//! Tor as the proxy for a pen-test session (owner, Nov 30 2026: "if they have no proxy, let them
//! use the Tor proxy Brave already ships"). It reuses Brave's own bundled tor client (the
//! tor-client-updater component), starts it as a local SOCKS proxy, waits for it to bootstrap, and
//! hands the port to `launch` so the pen-test profile runs through it (`--proxy-server=socks5://…`).
//!
//! The same client is Gamblium's VPN (owner, Dec 18 2026: "a built-in VPN using the Tor Brave
//! provides, rerouted so it can be used in a normal session"): one shared tor for every session that
//! switches the VPN on (`Kind::Vpn`, its own folder, never stopped by a pen-test start), started by
//! `gamblium vpn up` in a program of its own so the helper is never held for the half minute tor
//! needs. The sessions using it are listed; when the last one switches off or closes, it stops.
//!
//! Honest limits, told to the user at start: Tor hides the source IP from the target and gives a
//! fresh exit, but it is not perfect anonymity — the browser can still leak through WebRTC, a login,
//! or a fingerprint, and exit nodes see plain http. It is a layer, not a cloak.

use std::fs;
use std::io::{BufRead, BufReader};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

/// Brave's Tor client component id (tor-client-updater).
const TOR_COMPONENT: &str = "cpoalefficncklhjfpglfiplenlpccdb";

fn gamblium_dir() -> Option<PathBuf> {
    std::env::var_os("LOCALAPPDATA").map(|d| PathBuf::from(d).join("Gamblium"))
}

/// The newest bundled tor executable, e.g. `.components/<id>/<ver>/tor-0.4.9.16-win32-brave-0`.
pub fn find() -> Option<PathBuf> {
    let base = gamblium_dir()?.join(".components").join(TOR_COMPONENT);
    let mut versions: Vec<PathBuf> = fs::read_dir(&base).ok()?.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect();
    versions.sort(); // version folders sort newest last
    for ver in versions.into_iter().rev() {
        let tor = fs::read_dir(&ver).ok()?.flatten().map(|e| e.path()).find(|p| {
            p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with("tor-") && n.contains("-win32-brave") && !n.ends_with("torrc"))
        });
        if let Some(t) = tor {
            return Some(t);
        }
    }
    None
}

/// Which tor: a pen-test session's (restarted for each such session) or the VPN's (shared).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind {
    Pentest,
    Vpn,
}

fn dir_of(kind: Kind) -> Option<PathBuf> {
    gamblium_dir().map(|g| g.join(match kind {
        Kind::Pentest => "tor-pentest",
        Kind::Vpn => "tor-vpn",
    }))
}

fn file_of(kind: Kind, name: &str) -> Option<PathBuf> {
    dir_of(kind).map(|d| d.join(name))
}

/// The percentage of the last "Bootstrapped NN%" line in tor's notice log.
pub fn bootstrap_progress(log: &str) -> Option<u8> {
    log.lines().rev().find_map(|l| {
        let at = l.find("Bootstrapped ")? + "Bootstrapped ".len();
        l[at..].split('%').next()?.trim().parse().ok()
    })
}

/// A free loopback port, for tor's SOCKS listener.
fn free_port() -> Result<u16, String> {
    let l = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    l.local_addr().map(|a| a.port()).map_err(|e| e.to_string())
}

/// The running tor of this kind, if our pid file names one that is alive.
fn running_pid_of(kind: Kind) -> Option<u32> {
    let pid = file_of(kind, "tor.pid")?.pipe(fs::read_to_string).ok()?.trim().parse::<u32>().ok()?;
    // A pid Windows gave to another program since: only a tor counts.
    crate::procs::exe_of(pid).filter(|e| e.to_string_lossy().to_ascii_lowercase().contains("tor-")).map(|_| pid)
}

trait Pipe: Sized {
    fn pipe<R>(self, f: impl FnOnce(Self) -> R) -> R {
        f(self)
    }
}
impl<T> Pipe for T {}

/// Starts Brave's tor as a SOCKS proxy and waits for it to bootstrap. Returns the SOCKS port.
/// A tor already started by us is stopped first, so the session gets a fresh circuit.
pub fn start() -> Result<u16, String> {
    start_kind(Kind::Pentest)
}

/// Starts (or, for the VPN, reuses a connected) tor of this kind; returns its SOCKS port.
pub fn start_kind(kind: Kind) -> Result<u16, String> {
    let tor = find().ok_or("Brave's Tor client is not downloaded yet. Open one Tor window once (menu \u{2192} New private window with Tor), then try again.")?;
    if kind == Kind::Vpn {
        if let (Some(_), Some(port)) = (running_pid_of(Kind::Vpn), connected_port(Kind::Vpn)) {
            return Ok(port);
        }
    }
    stop_kind(kind); // a fresh start, no stale listener
    let dir = dir_of(kind).ok_or("LOCALAPPDATA is not set")?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let port = free_port()?;
    let log = dir.join("notice.log");
    let _ = fs::remove_file(&log);
    let geoip = tor.with_file_name("tor-geoip");
    let geoip6 = tor.with_file_name("tor-geoip6");

    let mut args: Vec<String> = vec![
        "--SocksPort".into(),
        format!("127.0.0.1:{port}"),
        "--DataDirectory".into(),
        dir.display().to_string(),
        "--ControlPort".into(),
        "0".into(),
        "--CookieAuthentication".into(),
        "0".into(),
        "--AvoidDiskWrites".into(),
        "1".into(),
        "--Log".into(),
        format!("notice file {}", log.display()),
    ];
    if geoip.is_file() {
        args.push("--GeoIPFile".into());
        args.push(geoip.display().to_string());
    }
    if geoip6.is_file() {
        args.push("--GeoIPv6File".into());
        args.push(geoip6.display().to_string());
    }

    let _ = fs::remove_file(dir.join("error.txt"));
    let child = spawn(&tor, &args)?;
    let _ = fs::write(dir.join("tor.pid"), child.to_string());
    let _ = fs::write(dir.join("tor.port"), port.to_string());

    // Wait for "Bootstrapped 100%" in the notice log (up to 90 s). Tor on a cold start can take
    // half a minute.
    let deadline = Instant::now() + Duration::from_secs(90);
    loop {
        if let Ok(file) = fs::File::open(&log) {
            for line in BufReader::new(file).lines().map_while(Result::ok) {
                if line.contains("Bootstrapped 100%") {
                    return Ok(port);
                }
            }
        }
        if Instant::now() >= deadline {
            stop_kind(kind);
            return Err("Tor did not connect within 90 s (a firewall or a blocked network?). The session was not started through Tor.".into());
        }
        std::thread::sleep(Duration::from_millis(500));
    }
}

/// Stops the tor we started, if any, and clears its pid file.
pub fn stop() {
    stop_kind(Kind::Pentest);
}

pub fn stop_kind(kind: Kind) {
    if let Some(pid) = running_pid_of(kind) {
        crate::procs::kill_tree(pid);
    }
    for f in ["tor.pid", "tor.port"] {
        if let Some(f) = file_of(kind, f) {
            let _ = fs::remove_file(f);
        }
    }
}

/// The SOCKS port of a running tor of this kind that has finished connecting.
fn connected_port(kind: Kind) -> Option<u16> {
    let log = fs::read_to_string(file_of(kind, "notice.log")?).ok()?;
    (bootstrap_progress(&log) == Some(100)).then_some(())?;
    file_of(kind, "tor.port")?.pipe(fs::read_to_string).ok()?.trim().parse().ok()
}

// ---- The VPN ---------------------------------------------------------------------

/// Where the VPN stands: "on" (with its port), "starting" (with tor's progress), "error" (why),
/// or "off". Sessions that use it but whose browser is gone are dropped first, and a tor nobody
/// uses any more is stopped.
pub fn vpn_status() -> serde_json::Value {
    let users = vpn_users_pruned();
    let pid = running_pid_of(Kind::Vpn);
    if pid.is_some() && users.is_empty() {
        stop_kind(Kind::Vpn);
        return serde_json::json!({ "state": "off" });
    }
    if pid.is_some() {
        if let Some(port) = connected_port(Kind::Vpn) {
            return serde_json::json!({ "state": "on", "port": port, "users": users.len() });
        }
        let progress = file_of(Kind::Vpn, "notice.log").and_then(|f| fs::read_to_string(f).ok()).and_then(|l| bootstrap_progress(&l)).unwrap_or(0);
        return serde_json::json!({ "state": "starting", "progress": progress });
    }
    if let Some(e) = file_of(Kind::Vpn, "error.txt").and_then(|f| fs::read_to_string(f).ok()) {
        return serde_json::json!({ "state": "error", "error": e.trim() });
    }
    // Being started by `gamblium vpn up` (its tor not spawned yet).
    if file_of(Kind::Vpn, "starting").is_some_and(|f| f.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|a| a.as_secs() < 120)) {
        return serde_json::json!({ "state": "starting", "progress": 0 });
    }
    serde_json::json!({ "state": "off" })
}

/// `gamblium vpn up`, in a program of its own: starts the shared tor and notes how it went.
pub fn vpn_up() -> Result<u16, String> {
    let dir = dir_of(Kind::Vpn).ok_or("LOCALAPPDATA is not set")?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mark = dir.join("starting");
    let _ = fs::write(&mark, "");
    let r = start_kind(Kind::Vpn);
    let _ = fs::remove_file(&mark);
    if let Err(e) = &r {
        let _ = fs::write(dir.join("error.txt"), e);
    }
    r
}

fn users_file() -> Option<PathBuf> {
    file_of(Kind::Vpn, "users.json")
}

fn vpn_users() -> Vec<String> {
    users_file().and_then(|f| fs::read_to_string(f).ok()).and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn save_users(list: &[String]) {
    if let Some(f) = users_file() {
        if let Some(d) = f.parent() {
            let _ = fs::create_dir_all(d);
        }
        let _ = fs::write(f, serde_json::to_string(list).unwrap_or_default());
    }
}

/// The sessions using the VPN whose browser still runs.
fn vpn_users_pruned() -> Vec<String> {
    let running: Vec<String> = crate::procs::browsers(crate::sessions::BROWSER_EXE).into_iter().filter_map(|(_, d)| d).map(|d| d.to_ascii_lowercase()).collect();
    let all = vpn_users();
    let kept: Vec<String> = all.iter().filter(|u| running.contains(&u.to_ascii_lowercase())).cloned().collect();
    if kept.len() != all.len() {
        save_users(&kept);
    }
    kept
}

/// Whether the browser running on this profile has the VPN on.
pub fn vpn_used_by(profile: &Path) -> bool {
    let me = crate::dl::profile_key(profile);
    vpn_users_pruned().iter().any(|u| crate::dl::profile_key(Path::new(u)) == me)
}

/// A session switches the VPN on: listed, and the shared tor started if it is not running.
pub fn vpn_on(profile: &str) -> Result<serde_json::Value, String> {
    find().ok_or("Brave's Tor client is not downloaded yet. Open one Tor window once (menu \u{2192} New private window with Tor), then try again.")?;
    let mut users = vpn_users_pruned();
    if !users.iter().any(|u| u.eq_ignore_ascii_case(profile)) {
        users.push(profile.to_owned());
        save_users(&users);
    }
    let st = vpn_status();
    if st["state"] == "off" || st["state"] == "error" {
        if let Some(e) = file_of(Kind::Vpn, "error.txt") {
            let _ = fs::remove_file(e);
        }
        if let Some(d) = dir_of(Kind::Vpn) {
            let _ = fs::create_dir_all(&d);
            let _ = fs::write(d.join("starting"), "");
        }
        let me = std::env::current_exe().map_err(|e| e.to_string())?;
        crate::launch::spawn_outliving(&me, &["vpn".into(), "up".into()]).map_err(|e| format!("could not start Tor: {e}"))?;
        return Ok(serde_json::json!({ "state": "starting", "progress": 0 }));
    }
    Ok(st)
}

/// A session switches the VPN off; the last one out stops tor.
pub fn vpn_off(profile: &str) -> serde_json::Value {
    let users: Vec<String> = vpn_users_pruned().into_iter().filter(|u| !u.eq_ignore_ascii_case(profile)).collect();
    save_users(&users);
    if users.is_empty() {
        stop_kind(Kind::Vpn);
    }
    serde_json::json!({ "state": "off", "others": users.len() })
}

/// A new exit for everyone on the VPN: tor is started again (new circuits).
pub fn vpn_renew() -> Result<serde_json::Value, String> {
    stop_kind(Kind::Vpn);
    let me = std::env::current_exe().map_err(|e| e.to_string())?;
    if let Some(d) = dir_of(Kind::Vpn) {
        let _ = fs::create_dir_all(&d);
        let _ = fs::write(d.join("starting"), "");
    }
    crate::launch::spawn_outliving(&me, &["vpn".into(), "up".into()]).map_err(|e| format!("could not start Tor: {e}"))?;
    Ok(serde_json::json!({ "state": "starting", "progress": 0 }))
}

#[cfg(windows)]
fn spawn(exe: &Path, args: &[String]) -> Result<u32, String> {
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const CREATE_BREAKAWAY_FROM_JOB: u32 = 0x0100_0000;
    // tor outlives us: our own output handles must not pass to it, or whoever reads our output
    // (a script, the helper) waits for tor to end (seen: `gamblium vpn up` never returned).
    crate::launch::keep_our_output_to_ourselves();
    Command::new(exe)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW | CREATE_BREAKAWAY_FROM_JOB)
        .spawn()
        .map(|c| c.id())
        .map_err(|e| format!("could not start Tor: {e}"))
}

#[cfg(not(windows))]
fn spawn(exe: &Path, args: &[String]) -> Result<u32, String> {
    use std::process::{Command, Stdio};
    Command::new(exe)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(|c| c.id())
        .map_err(|e| format!("could not start Tor: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tor_progress_is_read_from_its_log() {
        let log = "Dec 18 Bootstrapped 5% (conn): Connecting\nDec 18 Bootstrapped 45% (requesting_descriptors)\nother line";
        assert_eq!(bootstrap_progress(log), Some(45));
        assert_eq!(bootstrap_progress("Bootstrapped 100% (done): Done"), Some(100));
        assert_eq!(bootstrap_progress("nothing yet"), None);
    }

    #[test]
    fn the_vpn_has_its_own_folder() {
        if let (Some(v), Some(p)) = (dir_of(Kind::Vpn), dir_of(Kind::Pentest)) {
            assert!(v.ends_with("tor-vpn") && p.ends_with("tor-pentest"));
        }
    }

    #[test]
    fn a_free_port_is_returned() {
        let p = free_port().unwrap();
        assert!(p > 0);
    }

}
