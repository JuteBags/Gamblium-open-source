//! Tor as the proxy for a pen-test session (owner, Nov 30 2026: "if they have no proxy, let them
//! use the Tor proxy Brave already ships"). It reuses Brave's own bundled tor client (the
//! tor-client-updater component), starts it as a local SOCKS proxy, waits for it to bootstrap, and
//! hands the port to `launch` so the pen-test profile runs through it (`--proxy-server=socks5://…`).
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

fn data_dir() -> Option<PathBuf> {
    gamblium_dir().map(|g| g.join("tor-pentest"))
}

fn pid_file() -> Option<PathBuf> {
    data_dir().map(|d| d.join("tor.pid"))
}

/// A free loopback port, for tor's SOCKS listener.
fn free_port() -> Result<u16, String> {
    let l = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    l.local_addr().map(|a| a.port()).map_err(|e| e.to_string())
}

/// The running tor's pid, if our pid file names one that is alive.
pub fn running_pid() -> Option<u32> {
    let pid = pid_file()?.pipe(fs::read_to_string).ok()?.trim().parse::<u32>().ok()?;
    crate::procs::exe_of(pid).map(|_| pid)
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
    let tor = find().ok_or("Brave's Tor client is not downloaded yet. Open one Tor window once (menu \u{2192} New private window with Tor), then try again.")?;
    stop(); // a fresh start, no stale listener
    let dir = data_dir().ok_or("LOCALAPPDATA is not set")?;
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

    let child = spawn(&tor, &args)?;
    if let Some(f) = pid_file() {
        let _ = fs::write(&f, child.to_string());
    }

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
            stop();
            return Err("Tor did not connect within 90 s (a firewall or a blocked network?). The session was not started through Tor.".into());
        }
        std::thread::sleep(Duration::from_millis(500));
    }
}

/// Stops the tor we started, if any, and clears its pid file.
pub fn stop() {
    if let Some(pid) = running_pid() {
        crate::procs::kill_tree(pid);
    }
    if let Some(f) = pid_file() {
        let _ = fs::remove_file(f);
    }
}

#[cfg(windows)]
fn spawn(exe: &Path, args: &[String]) -> Result<u32, String> {
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const CREATE_BREAKAWAY_FROM_JOB: u32 = 0x0100_0000;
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
    fn a_free_port_is_returned() {
        let p = free_port().unwrap();
        assert!(p > 0);
    }

    #[test]
    fn pid_and_data_paths_sit_under_gamblium() {
        // With LOCALAPPDATA set, the data dir is Gamblium\tor-pentest.
        if let Some(d) = data_dir() {
            assert!(d.ends_with("tor-pentest"));
            assert!(pid_file().unwrap().ends_with("tor.pid"));
        }
    }
}
