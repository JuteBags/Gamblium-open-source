mod agentlog;
mod audit;
mod capture;
mod codestamp;
mod dialog;
mod bring;
mod dl;
mod host;
mod pack;
mod update;
mod install;
mod keys;
mod launch;
mod mcp;
mod media;
mod logins;
mod ocr;
mod permit;
mod hotspot;
mod phone;
mod private;
mod procs;
mod race;
mod rebrand;
mod scan;
mod sessions;
mod shortcuts;
mod skillsetup;
mod tor;
mod vault;

use clap::{Parser, Subcommand};
use procs::{Proc, Sampler};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;
use std::time::{Duration, Instant};

#[derive(Parser)]
#[command(name = "gamblium", version, about = "Gamblium companion CLI")]
struct Cli {
    #[command(subcommand)]
    cmd: Cmd,
}

#[derive(Subcommand)]
enum Cmd {
    /// CPU and memory of a browser's whole process tree, grouped by process type.
    Stats {
        /// Executable name of the browser.
        #[arg(long, default_value = "brave.exe")]
        exe: String,
        /// Only trees whose root command line contains this text (e.g. a user-data-dir).
        #[arg(long)]
        marker: Option<String>,
        /// Seconds to measure CPU over. 0 = one memory snapshot, no CPU rate.
        #[arg(long, default_value_t = 30)]
        duration: u64,
        /// Seconds between samples while measuring.
        #[arg(long, default_value_t = 5)]
        interval: u64,
        /// How many of the busiest processes to list.
        #[arg(long, default_value_t = 8)]
        top: usize,
        /// Print one JSON object instead of a table.
        #[arg(long)]
        json: bool,
    },
    /// Configure and start the browser: Gamblium's rebranded copy of Brave when it is there, else the official Brave (never renamed).
    Launch(LaunchArgs),
    /// Install Gamblium for you: its own folder, the helper, and Start-menu and
    /// desktop shortcuts with the Gamblium icon. No admin rights needed.
    Install {
        /// Uninstall instead. Your Gamblium profile is kept.
        #[arg(long)]
        remove: bool,
        /// A new install, not an update (the installer says so): the welcome page shows at the
        /// next start, even in a profile that has been through it before.
        #[arg(long)]
        new: bool,
        /// Close every Gamblium browser first, the owner's own too (the installer passes this).
        #[arg(long)]
        close_browsers: bool,
        /// Show what would happen without doing it.
        #[arg(long)]
        dry_run: bool,
    },
    /// Close every browser running from Gamblium's browser folder (your own Gamblium, sessions,
    /// agent and test windows) and stop packing: what the installer does before it starts.
    CloseAll,
    /// Start a magnet link or a .torrent file in Gamblium's downloader and
    /// show the Downloads page, or show a PDF file in Gamblium PDF. Windows
    /// runs this for clicked magnet links and PDFs opened with Gamblium.
    Open {
        /// A magnet link, the address or path of a .torrent file, or a PDF file.
        address: String,
    },
    /// Where a link from another program may open (JSON): your own Gamblium and the sessions
    /// open in a window. Asked by gamblium-app.exe --link before it shows its question.
    #[command(hide = true)]
    LinkOptions,
    /// The "always open there" rule for a link, if it has one (JSON: { choice } or {}).
    #[command(hide = true)]
    LinkRule {
        url: String,
    },
    /// Makes a choice the rule for a link's site (the tick in the link question).
    #[command(hide = true)]
    LinkRuleSet {
        url: String,
        choice: String,
    },
    /// Gamblium's VPN over Tor (tor.rs): `up` starts the shared Tor and waits until it is
    /// connected (run by the helper in a program of its own), `status` says where it stands,
    /// `down` stops it for every session.
    #[command(hide = true)]
    Vpn {
        what: String,
    },
    /// The media saver (media.rs): `run <id>` (a save started by the helper), `info <url>`,
    /// `get <url> [quality]` (a height, best or audio; uses the site's kept login), `logins`,
    /// `forget <site>`.
    #[command(hide = true)]
    Media {
        what: String,
        arg: Option<String>,
        quality: Option<String>,
    },
    /// Limits a page process to a share of one core (procs::cap), or lifts it with "off". For checks.
    #[command(hide = true)]
    CpuCap {
        pid: u32,
        percent: String,
    },
    /// Text in a picture, by Windows' own recognition (ocr.rs). For checks.
    #[command(hide = true)]
    Ocr {
        file: std::path::PathBuf,
    },
    /// The phone drop's web server (phone.rs; started by the helper): `serve`, `status`, `stop`.
    #[command(hide = true)]
    Phone {
        what: String,
    },
    /// Shows an agent's open permission question as a dialog and records the answer (dialog.rs;
    /// started by the helper and gamblium-cli).
    #[command(hide = true)]
    PermitAsk {
        what: String,
    },
    /// Opens a link from another program where the person chose: personal, session:<id>, new or
    /// temp (gamblium-app.exe --link, after its question).
    #[command(hide = true)]
    OpenLink {
        choice: String,
        url: String,
    },
    /// Named browser sessions that work with no window. This is what the
    /// `gamblium-cli` program runs; `gamblium cli help` lists its commands.
    Cli {
        #[arg(trailing_var_arg = true, allow_hyphen_values = true)]
        args: Vec<String>,
    },
    /// Make a private copy of Brave that shows Gamblium's mark and name instead
    /// of Brave's lion (about 1 GB). The installed Brave is not changed. Run it
    /// again after every Brave update; until then the official Brave is started.
    Rebrand {
        /// Delete the copy and go back to the official Brave.
        #[arg(long)]
        remove: bool,
        /// Keep the copy but start Brave with its own name and logo from now on.
        #[arg(long, conflicts_with_all = ["remove", "on"])]
        off: bool,
        /// Use the rebranded copy again after --off.
        #[arg(long, conflicts_with = "remove")]
        on: bool,
        /// Say what would be done, but do nothing.
        #[arg(long)]
        dry_run: bool,
        /// Path to the installed brave.exe.
        #[arg(long, default_value = launch::DEFAULT_BRAVE)]
        brave: PathBuf,
    },
    /// Updates: check and download a newer release (--download), say where things stand
    /// (--status), or install a downloaded one (--apply, run by the updater's own copy).
    Update {
        #[arg(long)]
        download: bool,
        #[arg(long)]
        status: bool,
        /// Install now if an update is ready and Gamblium is closed (the shortcut does this).
        #[arg(long)]
        apply_if_ready: bool,
        #[arg(long, value_name = "INSTALLER")]
        apply: Option<PathBuf>,
        /// Start Gamblium after installing.
        #[arg(long)]
        start: bool,
    },
    /// Packs the owner's own Gamblium profile while it is closed (pack.rs), small on disk until
    /// it starts again. Started in the background by the helper; does nothing while it runs.
    #[command(hide = true)]
    PackOwn,
    /// Packs or unpacks one profile folder (for checks on a copy). Refuses a folder in use.
    #[command(hide = true)]
    PackDir {
        dir: PathBuf,
        #[arg(long)]
        unpack: bool,
        /// At idle CPU priority, as after a session closes.
        #[arg(long)]
        background: bool,
    },
    /// Used by the helper: close one browser and start it again on the same
    /// profile folder, so a newly chosen theme shows.
    #[command(hide = true)]
    Relaunch {
        #[arg(long)]
        pid: u32,
        #[arg(long)]
        user_data_dir: PathBuf,
    },
    /// Brave policies Gamblium wrote for this Windows user: list or remove them.
    Policies {
        /// Remove every policy Gamblium wrote.
        #[arg(long)]
        remove: bool,
    },
    /// Started by the browser, not by people: lets the Gamblium extension use these tools.
    #[command(hide = true)]
    NativeHost {
        /// The browser passes the calling extension's origin and a window handle.
        #[arg(hide = true, trailing_var_arg = true, allow_hyphen_values = true)]
        _from_browser: Vec<String>,
    },
    /// Register this program with Brave so the Gamblium extension can talk to it.
    InstallHost {
        /// The extension's id (32 letters, shown on brave://extensions).
        #[arg(long, default_value = host::EXTENSION_ID)]
        extension_id: String,
        /// Remove the registration instead.
        #[arg(long)]
        remove: bool,
    },
    /// Control a running Gamblium from the command line (for AI agents and scripts).
    /// Examples: `ctl tabs`, `ctl open url=https://example.com wait=true`,
    /// `ctl text tab=12`, `ctl click selector=#go`, `ctl screenshot out=page.png`.
    Ctl {
        /// What to do. `gamblium ctl help` lists every command; docs/agent-cli.md
        /// explains them. Groups: tabs, windows, reading a page, acting on a page,
        /// downloads, network capture, security tools, settings, memory, sessions, cookies.
        op: String,
        /// Details as key=value, e.g. tab=12 url=https://example.com selector=#q text=hello
        args: Vec<String>,
        /// Which running Gamblium: agent, main, a browser process id, or part of
        /// its profile folder. Needed only when more than one is running.
        #[arg(long)]
        profile: Option<String>,
        /// Seconds to wait for the browser to answer.
        #[arg(long, default_value_t = 30)]
        timeout: u64,
    },
    /// Close Brave windows that were started on a separate profile folder, for
    /// example after a test. The real (default) profile is never closed by this.
    Close {
        /// Close the Brave running on this profile folder.
        #[arg(long)]
        user_data_dir: Option<PathBuf>,
        /// Close the agent profile.
        #[arg(long)]
        agent: bool,
        /// Close the pen-test profile.
        #[arg(long)]
        pentest: bool,
        /// Close every Brave started on a folder under the system temp directory
        /// (throwaway test profiles left open by a test run).
        #[arg(long)]
        all_temp: bool,
        /// Executable name of the browser.
        #[arg(long, default_value = "brave.exe")]
        exe: String,
    },
    /// Experiment: freeze page processes so they use no CPU, keeping their state.
    Freeze {
        /// Process ids to freeze. Only page (renderer) processes are accepted.
        #[arg(long, value_delimiter = ',')]
        pid: Vec<u32>,
        /// Or: measure for 5 s and freeze the N busiest page processes of the tree.
        #[arg(long, conflicts_with = "pid")]
        busiest: Option<usize>,
        /// Executable name of the browser.
        #[arg(long, default_value = "brave.exe")]
        exe: String,
        /// Only trees whose root command line contains this text.
        #[arg(long)]
        marker: Option<String>,
        /// Also push the frozen processes' memory out of RAM.
        #[arg(long)]
        trim: bool,
    },
    /// Let frozen page processes run again.
    Thaw {
        #[arg(long, value_delimiter = ',', required = true)]
        pid: Vec<u32>,
    },
    /// Experiment: move the memory of idle page processes out of RAM. Nothing is
    /// lost; a page takes its memory back as it touches it again.
    Trim {
        /// Executable name of the browser.
        #[arg(long, default_value = "brave.exe")]
        exe: String,
        /// Only trees whose root command line contains this text.
        #[arg(long)]
        marker: Option<String>,
        /// A page process counts as idle if it used almost no CPU for this many seconds.
        #[arg(long, default_value_t = 10)]
        idle_sec: u64,
        /// CPU milliseconds allowed within the window to still count as idle.
        #[arg(long, default_value_t = 20)]
        max_cpu_ms: u64,
    },
    /// Web security audit of one page: missing protections, weak cookies, unsafe
    /// cross-origin settings, disclosed versions. Two plain GET requests, no attacks.
    Audit {
        /// Page to check, e.g. https://staging.example.com/login
        #[arg(long)]
        url: String,
        /// Scope file (see `scan`). Needed for anything outside your own machine and network.
        #[arg(long)]
        scope: Option<PathBuf>,
        /// Also look up known vulnerabilities (CVEs) for the software versions the
        /// server discloses. Sends those product names and versions to nvd.nist.gov.
        #[arg(long)]
        cve: bool,
        /// Print JSON instead of text.
        #[arg(long)]
        json: bool,
    },
    /// Known vulnerabilities (CVEs) for one product version, from the US National
    /// Vulnerability Database. Sends the product name and version to nvd.nist.gov.
    Cve {
        /// e.g. apache, nginx, openssh, openssl, php, tomcat, iis
        #[arg(long)]
        product: String,
        #[arg(long)]
        version: String,
        /// How many to list, worst first.
        #[arg(long, default_value_t = 10)]
        top: usize,
        #[arg(long)]
        json: bool,
    },
    /// TCP port scan. Only your own machine and network, or targets in your scope file.
    Scan {
        /// Host names or IP addresses.
        #[arg(long, value_delimiter = ',', required = true)]
        target: Vec<String>,
        /// Ports, e.g. "80,443,8000-8100". Default: about 55 common service ports.
        #[arg(long)]
        ports: Option<String>,
        /// File listing what you are authorised to test: one host, *.domain, IP or
        /// IPv4 CIDR per line. Needed for anything outside your own machine and network.
        #[arg(long)]
        scope: Option<PathBuf>,
        /// Milliseconds to wait for each port.
        #[arg(long, default_value_t = 500)]
        timeout_ms: u64,
        /// Ports tried at the same time.
        #[arg(long, default_value_t = 100)]
        workers: usize,
        /// Print JSON instead of a table.
        #[arg(long)]
        json: bool,
    },
}

#[derive(clap::Args)]
struct LaunchArgs {
    /// lean, balanced or performance: how soon hidden tabs are put to sleep.
    /// Default: lean, or performance for --agent (a frozen tab cannot answer an agent).
    #[arg(long)]
    preset: Option<String>,
    /// JSON file {name, local_state, preferences, args} laid over the preset. Repeatable.
    #[arg(long)]
    preset_file: Vec<PathBuf>,
    /// Use this profile folder. Without it: Gamblium's own profile (`Gamblium\User Data`), the one
    /// the Gamblium icon opens.
    #[arg(long, conflicts_with = "pentest")]
    user_data_dir: Option<PathBuf>,
    /// Start on Brave's OWN profile (BraveSoftware\User Data) instead of Gamblium's. Changes that
    /// profile's settings; never needed for normal use.
    #[arg(long, conflicts_with_all = ["user_data_dir", "agent", "pentest"])]
    brave_profile: bool,
    /// Use the separate agent profile (its own folder, safe to drive by automation).
    #[arg(long, conflicts_with = "pentest")]
    agent: bool,
    /// With --agent: run with no window at all. Control it with `gamblium ctl`,
    /// end it with `gamblium close --agent`.
    #[arg(long, requires = "agent")]
    hidden: bool,
    /// Use the separate pen-test profile. Only for targets you own or are authorised to test.
    #[arg(long)]
    pentest: bool,
    /// Brave profile inside the folder, e.g. "Default" or "Profile 1".
    #[arg(long)]
    profile_directory: Option<String>,
    /// Open a debugging port. Not allowed on the main profile.
    #[arg(long)]
    debug_port: Option<u16>,
    /// Do not open Gamblium's welcome page in this profile. Implied by
    /// --debug-port, --agent and --pentest: test, automation and pen-test
    /// profiles never ask "What should I call you?".
    #[arg(long)]
    skip_welcome: bool,
    /// Send this profile's traffic through a proxy, e.g. http://127.0.0.1:8080 (Burp, mitmproxy).
    #[arg(long)]
    proxy: Option<String>,
    /// Route this pen-test profile through Tor instead of your own proxy (reuses Brave's bundled
    /// Tor). Hides your source IP from the target; not perfect anonymity. Needs --pentest.
    #[arg(long, conflicts_with = "proxy")]
    tor: bool,
    /// Write TLS session keys to this file so Wireshark can decrypt a capture, QUIC included.
    /// Not allowed on the main profile.
    #[arg(long)]
    tls_keylog: Option<PathBuf>,
    /// Wear a Gamblium theme, e.g. moon-dark (the default look), felt-dark, burgundy-dark
    /// (any presets/theme-<name>.json).
    #[arg(long)]
    theme: Option<String>,
    /// With --theme: colour the browser through the profile's own settings only, without the
    /// theme add-on (a new profile then shows no "Installed theme ... Undo" bar).
    #[arg(long)]
    no_theme_extension: bool,
    /// Make every website dark, including sites that only have a light design.
    /// The browser recolours pages itself; no extension or page script is involved.
    #[arg(long)]
    force_dark: bool,
    /// Follow what was chosen in Gamblium's Settings: the user's own colours
    /// for the frame (under a Look of Auto their background decides light or dark, which websites
    /// are told), and light-only websites made dark when the look is dark,
    /// unless that was switched off. The shortcuts start Gamblium this way.
    #[arg(long)]
    auto_dark: bool,
    /// Do not load the Gamblium extension.
    #[arg(long)]
    no_extension: bool,
    /// Keep Brave's extras (skip presets/debloat.json).
    #[arg(long)]
    no_debloat: bool,
    /// Also write the preset's Brave policies for this Windows user. They remove
    /// what settings cannot (menu entries for Leo, VPN, Wallet, Rewards), apply
    /// to every Brave profile of yours, and show "Managed by your organization".
    /// Undo with `gamblium policies --remove`.
    #[arg(long)]
    apply_policies: bool,
    /// Path to brave.exe.
    #[arg(long, default_value = launch::DEFAULT_BRAVE)]
    brave: PathBuf,
    /// Start the official Brave even if a rebranded copy exists.
    #[arg(long)]
    official: bool,
    /// Leave the per-app GPU preference alone.
    #[arg(long)]
    no_gpu_pref: bool,
    /// Show what would change and the command line, but do nothing.
    #[arg(long)]
    dry_run: bool,
    /// Do every one-time step of a start (settings, private windows, new extension code) and stop
    /// before the window opens: a profile made ready ahead, so its real start is quick.
    #[arg(long)]
    prepare_only: bool,
    /// Extra switches passed to Brave unchanged (after `--`).
    #[arg(last = true)]
    extra: Vec<String>,
}

#[derive(Serialize, Default, Clone)]
struct Group {
    procs: usize,
    /// Percent of ONE core, averaged over the window.
    cpu_pct: f64,
    private_ws_mb: f64,
    commit_mb: f64,
    ws_mb: f64,
}

#[derive(Serialize)]
struct TopProc {
    pid: u32,
    kind: String,
    cpu_pct: f64,
    private_ws_mb: f64,
}

#[derive(Serialize)]
struct Report {
    exe: String,
    marker: Option<String>,
    window_sec: f64,
    cores: usize,
    total: Group,
    /// total.cpu_pct divided by the number of logical cores.
    cpu_pct_of_machine: f64,
    by_kind: BTreeMap<String, Group>,
    top: Vec<TopProc>,
    system_available_mb: f64,
    /// Sum of CPU seconds since each process started (for harnesses that diff it).
    cpu_sec_total: f64,
}

const MB: f64 = 1024.0 * 1024.0;

/// A PDF file on this computer (Explorer's "Open with Gamblium" passes its path).
fn pdf_file(address: &str) -> Option<std::path::PathBuf> {
    let p = std::path::Path::new(address.trim_matches('"'));
    let pdf = p.extension().is_some_and(|e| e.eq_ignore_ascii_case("pdf"));
    (pdf && p.is_file()).then(|| std::fs::canonicalize(p).map(|c| plain_path(&c)).unwrap_or_else(|_| p.to_path_buf()))
}

/// `canonicalize` gives `\\?\C:\...`; a file address wants `C:\...`.
fn plain_path(p: &std::path::Path) -> std::path::PathBuf {
    let s = p.to_string_lossy();
    match s.strip_prefix(r"\\?\") {
        Some(rest) if !rest.starts_with("UNC\\") => std::path::PathBuf::from(rest),
        _ => p.to_path_buf(),
    }
}

fn main() {
    // The browser starts its helper directly, with the extension's address as the first argument
    // (host::install): no batch file and no cmd.exe for every question the extension asks.
    if std::env::args().nth(1).is_some_and(|a| host::from_browser(&a)) {
        if let Err(e) = host::run() {
            eprintln!("native host: {e}");
            std::process::exit(1);
        }
        return;
    }
    let cli = Cli::parse();
    match cli.cmd {
        Cmd::Stats { exe, marker, duration, interval, top, json } => {
            let report = stats(&exe, marker, duration, interval.max(1), top);
            if report.total.procs == 0 {
                eprintln!("no running process tree found for {exe}");
                std::process::exit(2);
            }
            if json {
                println!("{}", serde_json::to_string(&report).unwrap());
            } else {
                print_table(&report);
            }
        }
        Cmd::Open { address } => {
            if let Some(file) = pdf_file(&address) {
                // The file's address; the extension sends a file:// PDF to Gamblium PDF.
                let Ok(url) = url::Url::from_file_path(&file) else {
                    eprintln!("error: '{address}' is not a file path");
                    std::process::exit(2);
                };
                // In the neutral window, which belongs to no session (owner, Nov 16 2026); only if
                // that cannot be made, in the owner's own Gamblium as before.
                if let Err(e) = sessions::open_neutral(url.as_str()) {
                    eprintln!("note: the neutral window could not open it ({e}); opening it in your own Gamblium");
                    let me = std::env::current_exe().unwrap_or_default();
                    let profile = install::profile_dir();
                    let copy = rebrand::copy_dir().map(|d| d.join("brave.exe")).filter(|p| p.is_file());
                    let running = profile.as_deref().map(|p| procs::browser_running("brave.exe", Some(p))).unwrap_or(false);
                    let _ = match (running, copy, profile) {
                        (true, Some(browser), Some(profile)) => launch::spawn_detached(&browser, &[format!("--user-data-dir={}", profile.display()), url.to_string()]),
                        _ => launch::spawn_detached(&me.with_file_name("gamblium-app.exe"), &["--".to_owned(), url.to_string()]),
                    };
                }
                return;
            }
            if !dl::is_torrent(&address) {
                eprintln!("error: '{address}' is not a magnet link or a .torrent file");
                std::process::exit(2);
            }
            // With the VPN on in the owner's Gamblium a torrent is not started: its peers would see
            // the real address. The Downloads page opens with the link and says so.
            if install::profile_dir().is_some_and(|d| tor::vpn_used_by(&d)) {
                let page = format!("chrome-extension://{}/ui/downloads.html?torrent={}", host::EXTENSION_ID, url::form_urlencoded::byte_serialize(address.as_bytes()).collect::<String>());
                if let (Some(browser), Some(profile)) = (rebrand::copy_dir().map(|d| d.join("brave.exe")).filter(|p| p.is_file()), install::profile_dir()) {
                    let _ = launch::spawn_detached(&browser, &[format!("--user-data-dir={}", profile.display()), page]);
                }
                println!("not started: Tor is on, and a torrent would show your real address");
                return;
            }
            // The seeding time the owner chose in Settings is the extension's to
            // know; from outside the browser a torrent stops when it is whole.
            // A clicked magnet link belongs to the user's own Gamblium profile.
            let profile = crate::install::profile_dir().map(|d| dl::profile_key(&d)).unwrap_or_default();
            match dl::start(&serde_json::json!({ "url": address }), &profile) {
                Ok(v) => println!("started {}", v["download"].as_str().unwrap_or("")),
                Err(e) => {
                    eprintln!("error: {e}");
                    std::process::exit(1);
                }
            }
            // Show it: a tab in the running Gamblium, or start Gamblium.
            let me = std::env::current_exe().unwrap_or_default();
            let profile = install::profile_dir();
            let page = format!("chrome-extension://{}/ui/downloads.html", host::EXTENSION_ID);
            let copy = rebrand::copy_dir().map(|d| d.join("brave.exe")).filter(|p| p.is_file());
            let running = profile.as_deref().map(|p| procs::browser_running("brave.exe", Some(p))).unwrap_or(false);
            let _ = match (running, copy, profile) {
                (true, Some(browser), Some(profile)) => launch::spawn_detached(&browser, &[format!("--user-data-dir={}", profile.display()), page]),
                // Closed: the owner's own Gamblium with the Downloads page (with nothing, the starter
                // opens a No session window; review 2, 1.23).
                _ => launch::spawn_detached(&me.with_file_name("gamblium-app.exe"), &["--".to_owned(), page]),
            };
        }
        Cmd::Install { remove, new, close_browsers, dry_run } => {
            let result = if remove {
                install::remove(dry_run)
            } else {
                launch::find_home()
                    .ok_or("cannot find the Gamblium folder (extension/, presets/). Set GAMBLIUM_HOME".to_string())
                    .and_then(|home| install::install(&home, dry_run, close_browsers))
                    .map(|mut lines| {
                        if !dry_run {
                            // Windows keeps a program's name per path (MuiCache) and shows the
                            // old one in Task Manager after an update: a friend's install read
                            // "Brave" for a while. Drop the cached name; Windows reads it again.
                            if let Some(exe) = rebrand::copy_dir().map(|d| d.join("brave.exe")) {
                                let key = r"HKCU\Software\Classes\Local Settings\Software\Microsoft\Windows\Shell\MuiCache";
                                for v in ["FriendlyAppName", "ApplicationCompany"] {
                                    let _ = std::process::Command::new("reg").args(["delete", key, "/v", &format!("{}.{v}", exe.display()), "/f"]).output();
                                }
                            }
                        }
                        if new && !dry_run {
                            if let Some(profile) = install::profile_dir() {
                                let _ = std::fs::create_dir_all(&profile);
                                if std::fs::write(profile.join(host::WELCOME_AGAIN), "").is_ok() {
                                    lines.push("new install: the welcome page shows at the next start".into());
                                }
                            }
                        }
                        // The installed patchers may be newer than the copy: make it again now
                        // (or at the next start, if a Gamblium runs from it).
                        let app = std::env::var_os("LOCALAPPDATA").map(|d| std::path::PathBuf::from(d).join("Gamblium").join("app"));
                        if let (false, Some(app)) = (dry_run, app.filter(|a| a.join("tools").join("rebrand").is_dir())) {
                            if let Some(line) = rebrand::refresh_if_needed(std::path::Path::new(launch::DEFAULT_BRAVE), &app) {
                                lines.push(line);
                            }
                        }
                        lines
                    })
            };
            match result {
                Ok(lines) => lines.iter().for_each(|l| println!("{l}")),
                Err(e) => {
                    eprintln!("error: {e}");
                    std::process::exit(1);
                }
            }
        }
        Cmd::Rebrand { remove, off, on, dry_run, brave } => {
            let result = if off || on {
                rebrand::set_official(off).map(|_| vec![if off {
                    "Brave's own name and logo will show the next time Gamblium starts. Undo with: gamblium rebrand --on".to_owned()
                } else {
                    "Gamblium's name and mark will show the next time Gamblium starts.".to_owned()
                }])
            } else if remove {
                rebrand::remove().map(|was| vec![if was { "removed the copy; the official Brave is used again".to_owned() } else { "there was no copy".to_owned() }])
            } else {
                launch::find_home().ok_or("the Gamblium folder was not found. Set GAMBLIUM_HOME".to_owned()).and_then(|home| rebrand::make(&brave, &home, dry_run))
            };
            match result {
                Ok(lines) => lines.iter().for_each(|l| println!("{l}")),
                Err(e) => {
                    eprintln!("error: {e}");
                    std::process::exit(1);
                }
            }
        }
        Cmd::Update { download, status, apply_if_ready, apply, start } => {
            // GAMBLIUM_UPDATE_AS: act as another version (tests only: lets a check find an older release).
            let pretend = std::env::var("GAMBLIUM_UPDATE_AS").ok();
            let current = pretend.as_deref().unwrap_or(env!("CARGO_PKG_VERSION"));
            if let Some(installer) = apply {
                if let Err(e) = update::apply(&installer, start) {
                    eprintln!("error: {e}");
                    std::process::exit(1);
                }
            } else if apply_if_ready {
                // Exit 0: the update is being installed (and will start Gamblium); 3: nothing to do.
                // Only when no Gamblium browser runs at all: a session's window (Work) was closed
                // for the update without asking (review 2, P0 1.3).
                let open = install::profile_dir().is_some_and(|p| procs::browser_running("brave.exe", Some(&p))) || update::any_gamblium_browser();
                match update::ready_installer(current) {
                    Some(installer) if !open => match update::start_apply(&installer, true) {
                        Ok(()) => println!("installing the update; Gamblium starts when it is done"),
                        Err(e) => {
                            eprintln!("error: {e}");
                            std::process::exit(3);
                        }
                    },
                    _ => std::process::exit(3),
                }
            } else if download {
                match update::check_and_download(current) {
                    Ok(v) => println!("{v}"),
                    Err(e) => {
                        eprintln!("error: {e}");
                        std::process::exit(1);
                    }
                }
            } else {
                let _ = status;
                update::forget_stale(current);
                println!("{}", serde_json::json!({ "current": current, "update": update::state() }));
            }
        }
        Cmd::PackDir { dir, unpack, background } => {
            // After a close: a moment first, so a session opened again at once is seen starting
            // (its lockfile) and left alone (review 2, 1.7).
            if background && !unpack {
                if !crate::pack::nap(10) {
                    return;
                }
                // Still held (closing slowly, or opened again): looked at again for 5 minutes, then
                // left for the next close (review 2, 1.12).
                let t = std::time::Instant::now();
                while crate::pack::in_use(&dir) || procs::browser_running("brave.exe", Some(&dir)) {
                    if t.elapsed() > Duration::from_secs(300) || !crate::pack::nap(15) {
                        return;
                    }
                }
                if crate::pack::is_packed(&dir) || crate::pack::updating() {
                    return;
                }
            }
            #[cfg(windows)]
            if background {
                unsafe {
                    use windows_sys::Win32::System::Threading::{GetCurrentProcess, SetPriorityClass, IDLE_PRIORITY_CLASS};
                    SetPriorityClass(GetCurrentProcess(), IDLE_PRIORITY_CLASS);
                }
            }
            if procs::browser_running("brave.exe", Some(&dir)) || crate::pack::in_use(&dir) {
                eprintln!("error: a browser has {} open", dir.display());
                std::process::exit(1);
            }
            let t = std::time::Instant::now();
            let r = if unpack { crate::pack::wait_unpacked(&dir).map(|b| format!("unpacked: {b}")) } else { crate::pack::pack_locked(&dir, || true).map(|b| format!("packed: {b}")) };
            match r {
                Ok(m) => println!("{m} in {:.1} s, now {} MB", t.elapsed().as_secs_f32(), crate::pack::size_of(&dir) / 1_048_576),
                Err(e) => {
                    eprintln!("error: {e}");
                    std::process::exit(1);
                }
            }
        }
        Cmd::PackOwn => {
            // Idle CPU priority: packing yields the processor to what the person does (disk priority is not lowered).
            #[cfg(windows)]
            unsafe {
                use windows_sys::Win32::System::Threading::{GetCurrentProcess, SetPriorityClass, IDLE_PRIORITY_CLASS};
                SetPriorityClass(GetCurrentProcess(), IDLE_PRIORITY_CLASS);
            }
            let Some(own) = install::profile_dir() else { return };
            if crate::pack::updating() {
                return;
            }
            let closed = || {
                !procs::browser_running("brave.exe", Some(&own))
                    && crate::sessions::closed_at(&own).is_some_and(|t| crate::sessions::now_ms().saturating_sub(t) > 120_000)
            };
            if !closed() {
                return;
            }
            let before = crate::pack::size_of(&own);
            match crate::pack::pack_locked(&own, closed) {
                Ok(true) => launch::relaunch_log(&format!("pack-own: {} MB -> {} MB", before / 1_048_576, crate::pack::size_of(&own) / 1_048_576)),
                Ok(false) => {}
                Err(e) => launch::relaunch_log(&format!("pack-own: not packed: {e}")),
            }
        }
        Cmd::Relaunch { pid, user_data_dir } => {
            // Out of the browser's process tree first: a forced close of a session's browser takes
            // its whole tree (taskkill /T), and this program descends from it through the helper.
            // A copy started by this one, which then ends at once, belongs to no tree of the
            // browser's (its parent is gone), so it lives to start the browser again.
            if std::env::var_os("GAMBLIUM_RELAUNCH_FREE").is_none() {
                std::env::set_var("GAMBLIUM_RELAUNCH_FREE", "1");
                let me = std::env::current_exe().unwrap_or_default();
                let args = vec!["relaunch".to_owned(), "--pid".to_owned(), pid.to_string(), "--user-data-dir".to_owned(), user_data_dir.to_string_lossy().into_owned()];
                if launch::spawn_outliving(&me, &args).is_ok() {
                    return;
                }
            }
            // This copy is free of the tree; the marker must not reach the browser it starts (its
            // helpers would inherit it and skip the step next time).
            std::env::remove_var("GAMBLIUM_RELAUNCH_FREE");
            // Let the helper's answer reach the page first.
            std::thread::sleep(std::time::Duration::from_millis(700));
            // A named session is closed its own way (tabs noted) and, if it had a window, opened in
            // one again (owner, Nov 16 2026: Work closed at an update and stayed closed).
            let sessions = std::env::var_os("LOCALAPPDATA").map(|d| PathBuf::from(d).join("Gamblium").join("sessions"));
            if let (Some(root), Some(name)) = (sessions, user_data_dir.file_name()) {
                if user_data_dir.parent().is_some_and(|p| crate::dl::profile_key(p) == crate::dl::profile_key(&root)) {
                    let id = name.to_string_lossy().into_owned();
                    let kind = crate::sessions::restart_kind(&user_data_dir);
                    let _ = crate::sessions::command(&["close".to_owned(), id.clone(), if kind == "none" { "" } else { "--keep-unpacked" }.to_owned()]);
                    if kind == "none" {
                        launch::relaunch_log(&format!("relaunch {pid}: session {id} closed; its next command starts it"));
                        return;
                    }
                    match crate::sessions::start_again(&id, kind) {
                        Ok(()) if crate::sessions::restart_kind(&user_data_dir) != "none" => launch::relaunch_log(&format!("relaunch {pid}: session {id} back ({kind})")),
                        Ok(()) => launch::relaunch_log(&format!("relaunch {pid}: session {id} was started but does not run")),
                        Err(e) => launch::relaunch_log(&format!("relaunch {pid}: session {id} did not start again: {e}")),
                    }
                    return;
                }
            }
            let log = |s: &str| launch::relaunch_log(&format!("relaunch {pid}: {s}"));
            log(&format!("closing {}", user_data_dir.display()));
            launch::stop_whole_browser(pid, &user_data_dir);
            // A big profile (many tabs) can take a while to close. Starting again before it has
            // gone hands the start to the closing browser, and then nothing is open at all
            // (owner, Nov 15 2026). So: up to 60 s.
            let t0 = std::time::Instant::now();
            while procs::browser_running("brave.exe", Some(&user_data_dir)) && t0.elapsed() < std::time::Duration::from_secs(60) {
                std::thread::sleep(std::time::Duration::from_millis(250));
            }
            let still = procs::browser_running("brave.exe", Some(&user_data_dir));
            log(&format!("closed after {:.1} s{}", t0.elapsed().as_secs_f32(), if still { " (STILL RUNNING)" } else { "" }));
            // Gamblium's own profile starts the way its shortcut does; any other
            // folder starts with the same options the shortcut would use.
            let me = std::env::current_exe().unwrap_or_default();
            let own = std::env::var_os("LOCALAPPDATA").map(|d| PathBuf::from(d).join("Gamblium").join("User Data"));
            let starter = me.with_file_name("gamblium-app.exe");
            let is_own = own.as_deref().is_some_and(|o| crate::dl::profile_key(o) == crate::dl::profile_key(&user_data_dir));
            let start = || {
                // --main: the owner's own Gamblium itself. With nothing, the starter opens the way
                // Settings says (a No session window), and Gamblium never came back (Nov 16 2026).
                let same = |o: Option<PathBuf>| o.is_some_and(|o| crate::dl::profile_key(&o) == crate::dl::profile_key(&user_data_dir));
                if is_own && starter.is_file() {
                    launch::spawn_detached(&starter, &["--main".to_owned()])
                } else if same(launch::agent_user_data_dir()) {
                    // The agent profile: as an agent's browser again, with no window if it had none
                    // (review 3, A12).
                    let mut args = vec!["launch".to_owned(), "--agent".to_owned()];
                    if launch::was_hidden(&user_data_dir) {
                        args.push("--hidden".to_owned());
                    }
                    launch::spawn_detached(&me, &args)
                } else if same(launch::pentest_user_data_dir()) {
                    // The pen-test profile with its proxy: started again by the person, who chose it.
                    launch::relaunch_log(&format!("relaunch {pid}: the pen-test profile is not started again by itself (its proxy and scope are chosen at start)"));
                    Ok(())
                } else {
                    launch::spawn_detached(&me, &["launch".into(), "--theme".into(), "moon-dark".into(), "--auto-dark".into(), "--user-data-dir".into(), user_data_dir.to_string_lossy().into_owned()])
                }
            };
            // Started, then checked: if no browser runs on the profile 20 s later, once more.
            for attempt in 1..=2 {
                if let Err(e) = start() {
                    log(&format!("start {attempt} failed: {e}"));
                    continue;
                }
                let t1 = std::time::Instant::now();
                while !procs::browser_running("brave.exe", Some(&user_data_dir)) && t1.elapsed() < std::time::Duration::from_secs(20) {
                    std::thread::sleep(std::time::Duration::from_millis(500));
                }
                if procs::browser_running("brave.exe", Some(&user_data_dir)) {
                    log(&format!("back after start {attempt} ({:.1} s)", t1.elapsed().as_secs_f32()));
                    break;
                }
                log(&format!("start {attempt}: no browser after 20 s"));
            }
        }
        Cmd::Policies { remove } => match launch::remove_policies(!remove) {
            Ok(names) if names.is_empty() => println!("Gamblium has written no Brave policies."),
            Ok(names) if remove => println!("removed: {}", names.join(", ")),
            Ok(names) => println!("written by Gamblium (remove with --remove): {}", names.join(", ")),
            Err(e) => {
                eprintln!("error: {e}");
                std::process::exit(1);
            }
        },
        Cmd::NativeHost { .. } => {
            if let Err(e) = host::run() {
                eprintln!("native host: {e}");
                std::process::exit(1);
            }
        }
        Cmd::InstallHost { extension_id, remove } => {
            match host::install(&extension_id, remove) {
                Ok(msg) => println!("{msg}"),
                Err(e) => {
                    eprintln!("error: {e}");
                    std::process::exit(1);
                }
            }
        }
        Cmd::Ctl { op, args, profile, timeout } => {
            let run = || -> Result<serde_json::Value, String> {
                if op == "list" {
                    let list: Vec<_> = host::live_bridges()
                        .iter()
                        .map(|b| serde_json::json!({ "browserPid": b.browser_pid, "profile": b.user_data_dir.as_deref().unwrap_or("main profile") }))
                        .collect();
                    return Ok(serde_json::json!({ "ok": true, "running": list }));
                }
                // `help` with no browser running: the command reference that ships in this program.
                if op == "help" && host::live_bridges().is_empty() {
                    let doc = include_str!("../../../docs/agent-cli.md");
                    let reference = doc.split("<!-- commands:start").nth(1).and_then(|s| s.split_once("-->")).map(|x| x.1).unwrap_or(doc);
                    let reference = reference.split("<!-- commands:end").next().unwrap_or(reference).trim();
                    return Ok(serde_json::json!({
                        "ok": true,
                        "running": false,
                        "note": "No Gamblium is running. Start one with: gamblium launch --agent (add --hidden for no window).",
                        "reference": reference,
                    }));
                }
                // Checked before a browser is looked for, so a mistyped command says so.
                if chain_steps(&op, &args)?.is_none() {
                    host::parse_ctl_args(&op, &args)?;
                }
                let bridge = host::pick_bridge(host::live_bridges(), profile.as_deref())?;
                ctl_with(&bridge, &op, &args, timeout)
            };
            match run() {
                Ok(answer) => {
                    println!("{}", serde_json::to_string_pretty(&host::shorter(answer.clone())).unwrap());
                    if answer["ok"] == false {
                        std::process::exit(1);
                    }
                }
                Err(e) => {
                    println!("{}", serde_json::json!({ "ok": false, "error": e }));
                    std::process::exit(1);
                }
            }
        }
        Cmd::Cli { args } => std::process::exit(sessions::run(&args)),
        Cmd::LinkOptions => println!("{}", sessions::link_options()),
        Cmd::LinkRule { url } => println!("{}", sessions::link_rule_for(&url).map(|c| serde_json::json!({ "choice": c })).unwrap_or_else(|| serde_json::json!({}))),
        Cmd::LinkRuleSet { url, choice } => match sessions::set_link_rule(&url, &choice) {
            Ok(v) => println!("{v}"),
            Err(e) => {
                eprintln!("error: {e}");
                std::process::exit(2);
            }
        },
        Cmd::Media { what, arg, quality } => {
            let out: Result<serde_json::Value, String> = match (what.as_str(), arg.as_deref()) {
                ("run", Some(id)) => media::run(id).map(|_| serde_json::json!({ "ok": true })),
                ("info", Some(url)) => media::info(url, &serde_json::Value::Null),
                ("get", Some(url)) => {
                    let q = quality.as_deref().unwrap_or("best");
                    let q = q.parse::<u64>().map(serde_json::Value::from).unwrap_or_else(|_| serde_json::json!(q));
                    let folder = std::env::var_os("USERPROFILE").map(|h| std::path::PathBuf::from(h).join("Downloads")).unwrap_or_default();
                    let started = media::start(&serde_json::json!({ "url": url, "quality": q, "lyrics": q == "audio" }), "cli", &folder);
                    // From a terminal: wait for it and say where it went.
                    match started {
                        Ok(v) => {
                            let id = v["download"].as_str().unwrap_or("").to_owned();
                            let file = dl::dir().map(|d| d.join(format!("{id}.json"))).unwrap_or_default();
                            loop {
                                std::thread::sleep(std::time::Duration::from_millis(500));
                                let s: serde_json::Value = std::fs::read_to_string(&file).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
                                match s["state"].as_str() {
                                    Some("done") => break Ok(serde_json::json!({ "ok": true, "path": s["path"], "lyrics": s["lyrics"] })),
                                    Some("error") => break Err(s["error"].as_str().unwrap_or("failed").to_owned()),
                                    _ => {}
                                }
                            }
                        }
                        Err(e) => Err(e),
                    }
                }
                ("logins", _) => Ok(serde_json::json!({ "sites": media::login_sites() })),
                ("forget", Some(site)) => Ok(serde_json::json!({ "forgotten": media::login_forget(site) })),
                _ => Err("media run <id> | info <url> | get <url> [quality] | logins | forget <site>".into()),
            };
            match out {
                Ok(v) => println!("{}", serde_json::to_string_pretty(&v).unwrap_or_default()),
                Err(e) => {
                    eprintln!("error: {e}");
                    std::process::exit(1);
                }
            }
        }
        Cmd::CpuCap { pid, percent } => {
            let p = if percent == "off" { None } else { percent.parse::<f64>().ok() };
            match procs::cap(pid, p) {
                Ok(()) => println!("{}", serde_json::json!({ "pid": pid, "percent": p })),
                Err(e) => {
                    eprintln!("error: {e}");
                    std::process::exit(1);
                }
            }
        }
        Cmd::Ocr { file } => match std::fs::read(&file).map_err(|e| e.to_string()).and_then(|b| ocr::recognise(&b)) {
            Ok((text, lang)) => println!("{}", serde_json::json!({ "language": lang, "text": text })),
            Err(e) => {
                eprintln!("error: {e}");
                std::process::exit(1);
            }
        },
        Cmd::Phone { what } => match what.as_str() {
            "serve" => {
                if let Err(e) = phone::serve() {
                    eprintln!("error: {e}");
                    std::process::exit(1);
                }
            }
            "start" => match phone::start(None) {
                Ok(v) => println!("{v}"),
                Err(e) => {
                    eprintln!("error: {e}");
                    std::process::exit(1);
                }
            },
            "status" => println!("{}", phone::status()),
            "stop" => println!("{}", phone::stop()),
            // Run with admin rights by phone::ask_firewall, after Windows has asked the person.
            "firewall-allow" => {
                if let Err(e) = phone::firewall_allow() {
                    eprintln!("error: {e}");
                    std::process::exit(1);
                }
            }
            _ => {
                eprintln!("error: serve, start, status or stop");
                std::process::exit(2);
            }
        },
        Cmd::Vpn { what } => match what.as_str() {
            "up" => match tor::vpn_up() {
                Ok(port) => println!("{}", serde_json::json!({ "state": "on", "port": port })),
                Err(e) => {
                    eprintln!("error: {e}");
                    std::process::exit(1);
                }
            },
            "status" => println!("{}", tor::vpn_status()),
            "down" => {
                tor::stop_kind(tor::Kind::Vpn);
                println!("{}", serde_json::json!({ "state": "off" }));
            }
            other => {
                eprintln!("error: '{other}': vpn up | status | down");
                std::process::exit(2);
            }
        },
        Cmd::PermitAsk { what } => match dialog::permit_ask(&what) {
            Ok(true) => {}
            Ok(false) | Err(_) => std::process::exit(1),
        },
        Cmd::OpenLink { choice, url } => match sessions::open_link(&choice, &url) {
            Ok(v) => println!("{v}"),
            Err(e) => {
                eprintln!("{e}");
                std::process::exit(1);
            }
        },
        Cmd::CloseAll => {
            let n = update::close_every_browser();
            println!("closed {n} Gamblium browser(s)");
        }
        Cmd::Close { user_data_dir, agent, pentest, all_temp, exe } => {
            let mut wanted: Vec<String> = Vec::new();
            if let Some(d) = user_data_dir {
                wanted.push(d.to_string_lossy().into_owned());
            }
            if agent {
                wanted.extend(launch::agent_user_data_dir().map(|d| d.to_string_lossy().into_owned()));
            }
            if pentest {
                wanted.extend(launch::pentest_user_data_dir().map(|d| d.to_string_lossy().into_owned()));
                // A pen-test session routed through Tor leaves its tor running; close stops it too.
                tor::stop();
            }
            if wanted.is_empty() && !all_temp {
                eprintln!("error: say which one: --user-data-dir, --agent, --pentest or --all-temp");
                std::process::exit(1);
            }
            let norm = |d: &str| d.to_ascii_lowercase().replace('/', "\\").trim_end_matches('\\').to_owned();
            let wanted: Vec<String> = wanted.iter().map(|d| norm(d)).collect();
            let mut closed = 0;
            for (pid, dir) in procs::browsers(&exe) {
                // No folder on the command line = the user's real profile. Never touched.
                let Some(dir) = dir else { continue };
                if !(wanted.contains(&norm(&dir)) || (all_temp && launch::is_temp_folder(&dir))) {
                    continue;
                }
                close_browser(pid, std::path::Path::new(&dir));
                closed += 1;
            }
            println!("closed {closed} Brave window group(s)");
        }
        Cmd::Freeze { pid, busiest, exe, marker, trim } => {
            let mut sampler = Sampler::new(&exe, marker);
            let before = sampler.sample();
            let targets: Vec<u32> = match busiest {
                None => pid,
                Some(n) => {
                    std::thread::sleep(Duration::from_secs(5));
                    let cpu0: HashMap<u32, u64> = before.iter().map(|p| (p.pid, p.cpu_ms)).collect();
                    let mut used: Vec<(u64, u32)> = sampler
                        .sample()
                        .iter()
                        .filter(|p| p.kind == "renderer")
                        .map(|p| (p.cpu_ms.saturating_sub(cpu0.get(&p.pid).copied().unwrap_or(p.cpu_ms)), p.pid))
                        .filter(|(ms, _)| *ms > 0)
                        .collect();
                    used.sort_unstable_by(|a, b| b.cmp(a));
                    used.into_iter().take(n).map(|(_, pid)| pid).collect()
                }
            };
            // Freezing the browser, GPU or network process would hang every tab.
            let renderers: std::collections::HashSet<u32> =
                before.iter().filter(|p| p.kind == "renderer").map(|p| p.pid).collect();
            let mut frozen = Vec::new();
            for p in targets {
                if !renderers.contains(&p) {
                    eprintln!("skipped {p}: not a page process of {exe}");
                    continue;
                }
                match procs::freeze(p).and_then(|_| if trim { procs::trim(p) } else { Ok(()) }) {
                    Ok(()) => frozen.push(p.to_string()),
                    Err(e) => eprintln!("failed {p}: {e}"),
                }
            }
            println!("{}", frozen.join(","));
        }
        Cmd::Trim { exe, marker, idle_sec, max_cpu_ms } => {
            let mut sampler = Sampler::new(&exe, marker);
            let before = sampler.sample();
            std::thread::sleep(Duration::from_secs(idle_sec));
            let after = sampler.sample();
            let cpu0: HashMap<u32, u64> = before.iter().map(|p| (p.pid, p.cpu_ms)).collect();
            let total = |ps: &[Proc]| ps.iter().map(|p| p.private_ws).sum::<u64>() as f64 / MB;
            let mut trimmed = 0;
            for p in after.iter().filter(|p| p.kind == "renderer") {
                // Only processes that existed for the whole window and stayed quiet.
                let Some(c0) = cpu0.get(&p.pid) else { continue };
                if p.cpu_ms.saturating_sub(*c0) <= max_cpu_ms && procs::trim(p.pid).is_ok() {
                    trimmed += 1;
                }
            }
            let renderers = after.iter().filter(|p| p.kind == "renderer").count();
            let now = sampler.sample();
            println!(
                "trimmed {trimmed} of {renderers} page processes; private memory {:.0} MB -> {:.0} MB; system available {:.0} MB",
                total(&after),
                total(&now),
                procs::system_available() as f64 / MB
            );
        }
        Cmd::Thaw { pid } => {
            for p in pid {
                if let Err(e) = procs::thaw(p) {
                    eprintln!("failed {p}: {e}");
                }
            }
        }
        Cmd::Audit { url, scope, cve, json } => {
            if let Err(e) = run_audit(&url, scope, cve, json) {
                eprintln!("error: {e}");
                std::process::exit(1);
            }
        }
        Cmd::Cve { product, version, top, json } => match lookup_cves(&product, &version) {
            Ok(cves) if json => println!("{}", serde_json::to_string(&cves).unwrap()),
            Ok(cves) => print_cves(&product, &version, &cves, top),
            Err(e) => {
                eprintln!("error: {e}");
                std::process::exit(1);
            }
        },
        Cmd::Scan { target, ports, scope, timeout_ms, workers, json } => {
            if let Err(e) = run_scan(target, ports, scope, timeout_ms, workers, json) {
                eprintln!("error: {e}");
                std::process::exit(1);
            }
        }
        Cmd::Launch(args) => {
            if let Err(e) = run_launch(args) {
                eprintln!("error: {e}");
                std::process::exit(1);
            }
        }
    }
}

/// Sends one command to a running Gamblium and returns its answer.
/// `file=<path>` is read and sent; `out=<path>` saves the answer to a file.
/// `ctl_with` as Gamblium's own request (sessions.rs: the owner's Fork and Clone, after the
/// terminal's own check in `cli_may`): a person's window answers it without asking.
fn ctl_with_own(bridge: &host::BridgeInfo, op: &str, args: &[String], timeout: u64) -> Result<serde_json::Value, String> {
    OWN_REQUEST.with(|o| o.set(true));
    let r = ctl_with(bridge, op, args, timeout);
    OWN_REQUEST.with(|o| o.set(false));
    r
}
thread_local! {
    static OWN_REQUEST: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// `click ref=ref_3 then wait ms=5000 then screenshot out=a.png`: commands chained in one call
/// (owner, Nov 29 2026: Claude in Chrome's browser_batch). They go as one `run`; a step's out=
/// is saved from that step's answer. A tab= in the first step is every step's tab unless a step
/// names its own.
pub fn chain_steps(op: &str, args: &[String]) -> Result<Option<Vec<serde_json::Value>>, String> {
    if !args.iter().any(|a| a == "then") {
        return Ok(None);
    }
    let mut steps = Vec::new();
    let mut words: Vec<&String> = Vec::new();
    let mut name = op.to_owned();
    let mut iter = args.iter().peekable();
    loop {
        let next = iter.next();
        if next.is_none() || next.is_some_and(|a| a == "then") {
            if name == "run" {
                return Err("a chain cannot hold a run".into());
            }
            let pass: Vec<String> = words.iter().map(|s| s.to_string()).collect();
            steps.push(host::parse_ctl_args(&name, &pass)?);
            words.clear();
            match next {
                None => break,
                Some(_) => {
                    name = iter.next().filter(|a| !a.contains('=') && a.as_str() != "then").ok_or("`then` must be followed by a command")?.to_owned();
                }
            }
        } else if let Some(a) = next {
            words.push(a);
        }
    }
    Ok(Some(steps))
}

/// out=<path> on an answer: a picture (one or in slices) is written as the file; another answer
/// as JSON. A file already there is replaced, and the answer says so (owner, Nov 29 2026).
fn save_out(answer: &mut serde_json::Value, out: &str) -> Result<(), String> {
    let existed = std::path::Path::new(out).is_file();
    save_out_file(answer, out)?;
    if existed && answer["saved"] == out {
        answer["overwrote"] = serde_json::json!(true);
        answer["note"] = serde_json::json!(format!("{out} was there already and has been replaced"));
    }
    Ok(())
}

// Stage beside the destination so a failed encode, flush or rename leaves the old export intact.
fn write_export<T>(out: &str, write: impl FnOnce(&mut std::fs::File) -> Result<T, String>) -> Result<T, String> {
    let mut nonce = [0; 8];
    getrandom::getrandom(&mut nonce).map_err(|e| e.to_string())?;
    let tmp = std::path::Path::new(out).with_file_name(format!(".gamblium-{:016x}.tmp", u64::from_le_bytes(nonce)));
    let mut file = std::fs::File::create_new(&tmp).map_err(|e| format!("{out}: {e}"))?;
    let result = write(&mut file);
    drop(file);
    let result = result.and_then(|value| {
        std::fs::rename(&tmp, out).map_err(|e| format!("{out}: {e}"))?;
        Ok(value)
    });
    if result.is_err() {
        let _ = std::fs::remove_file(tmp);
    }
    result
}

fn save_out_file(answer: &mut serde_json::Value, out: &str) -> Result<(), String> {
    use std::io::Write;
    if answer["ok"] == false {
        return Ok(());
    }
    if let Some(parts) = answer["parts"].as_array() {
        // A long page comes in slices; they become one picture here.
        let mut pngs = Vec::new();
        for p in parts {
            let data = p.as_str().unwrap_or_default();
            pngs.push(host::decode_base64(data.split_once(',').map(|x| x.1).unwrap_or(data)).ok_or("the browser sent a broken image")?);
        }
        let (w, h) = write_export(out, |file| capture::join_pngs(&pngs, std::io::BufWriter::new(file)))?;
        answer["parts"] = serde_json::Value::Null;
        answer["slices"] = serde_json::json!(pngs.len());
        answer["width"] = serde_json::json!(w);
        answer["height"] = serde_json::json!(h);
        answer["bytes"] = serde_json::json!(std::fs::metadata(out).map(|m| m.len()).unwrap_or(0));
        answer["saved"] = serde_json::json!(out);
    } else if let Some(data) = answer["dataUrl"].as_str() {
        let b64 = data.split_once(',').map(|x| x.1).unwrap_or(data);
        let bytes = host::decode_base64(b64).ok_or("the browser sent a broken image")?;
        write_export(out, |file| file.write_all(&bytes).map_err(|e| format!("{out}: {e}")))?;
        answer["dataUrl"] = serde_json::Value::Null;
        answer["bytes"] = serde_json::json!(bytes.len());
        answer["saved"] = serde_json::json!(out);
    } else if answer["ok"] == true {
        let body = if answer["session"].is_object() { answer["session"].clone() } else { answer.clone() };
        let bytes = serde_json::to_vec_pretty(&body).map_err(|e| e.to_string())?;
        write_export(out, |file| file.write_all(&bytes).map_err(|e| format!("{out}: {e}")))?;
        *answer = serde_json::json!({ "ok": true, "saved": out });
    }
    Ok(())
}

fn ctl_with(bridge: &host::BridgeInfo, op: &str, args: &[String], timeout: u64) -> Result<serde_json::Value, String> {
    if let Some(mut steps) = chain_steps(op, args)? {
        for st in steps.iter_mut() {
            take_files(st)?;
        }
        let outs: Vec<Option<String>> = steps.iter().map(|s| s["out"].as_str().map(str::to_owned)).collect();
        let mut cmd = serde_json::json!({ "op": "run", "steps": steps });
        if let Some(t) = cmd["steps"][0]["tab"].as_i64() {
            cmd["tab"] = serde_json::json!(t);
        }
        let mut answer = host::ctl_as(bridge, &cmd, timeout * 1000, OWN_REQUEST.with(|o| o.get()))?;
        if let Some(results) = answer["results"].as_array_mut() {
            for r in results.iter_mut() {
                let i = r["step"].as_u64().unwrap_or(u64::MAX) as usize;
                if let Some(Some(out)) = outs.get(i) {
                    if r["ok"] != false {
                        save_out(r, out)?;
                    }
                }
            }
        }
        return Ok(answer);
    }
    let mut cmd = host::parse_ctl_args(op, args)?;
    take_files(&mut cmd)?;
    let mut answer = host::ctl_as(bridge, &cmd, timeout * 1000, OWN_REQUEST.with(|o| o.get()))?;
    // out=<path>: save the result to a file instead of printing it all.
    if let Some(out) = cmd["out"].as_str() {
        save_out(&mut answer, out)?;
    }
    Ok(answer)
}

/// The files a command names, read here (or, for upload, made whole paths): the browser's side
/// cannot open them.
fn take_files(cmd: &mut serde_json::Value) -> Result<(), String> {
    let op = cmd["op"].as_str().unwrap_or("").to_owned();
    // upload files=<path,...>: whole paths of files that exist, so the browser can read them.
    if op == "upload" {
        if let Some(list) = cmd["files"].as_str().map(str::to_owned) {
            cmd["files"] = serde_json::json!(upload_paths(&list)?);
        }
        return Ok(());
    }
    let Some(file) = cmd["file"].as_str().map(str::to_owned) else { return Ok(()) };
    // route file=<path>: the bytes a request is answered with.
    if op == "route" {
        let bytes = std::fs::read(&file).map_err(|e| format!("{file}: {e}"))?;
        if bytes.len() > 700 * 1024 {
            return Err(format!("{file} is larger than 700 KB: serve it from a local address and use to=<address>"));
        }
        cmd["bodyBase64"] = serde_json::json!(host::encode_base64(&bytes));
        cmd["filename"] = serde_json::json!(std::path::Path::new(&file).file_name().map(|n| n.to_string_lossy().into_owned()));
    } else {
        // A checkpoint (session-import) or a sign-in file (state-load): its content is sent.
        let text = std::fs::read_to_string(&file).map_err(|e| format!("{file}: {e}"))?;
        let key = if op == "state-load" { "state" } else { "session" };
        cmd[key] = serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|e| format!("{file} is not JSON: {e}"))?;
    }
    if let Some(o) = cmd.as_object_mut() {
        o.remove("file");
    }
    Ok(())
}

/// `upload files=a.pdf,C:\x\b.png` -> whole paths, each an existing file, 200 MB at most in all.
fn upload_paths(list: &str) -> Result<Vec<String>, String> {
    let mut out = Vec::new();
    let mut total = 0u64;
    for part in list.split(',').map(str::trim).filter(|p| !p.is_empty()) {
        let whole = std::path::absolute(part).map_err(|e| format!("{part}: {e}"))?;
        let meta = std::fs::metadata(&whole).map_err(|e| format!("{}: {e}", whole.display()))?;
        if !meta.is_file() {
            return Err(format!("{} is not a file", whole.display()));
        }
        total += meta.len();
        out.push(whole.to_string_lossy().into_owned());
    }
    if out.is_empty() {
        return Err("files= names no file".into());
    }
    if total > 200 * 1024 * 1024 {
        return Err("the files come to more than 200 MB".into());
    }
    Ok(out)
}

/// Asks Brave to close its windows; if it has not gone after a few seconds,
/// stops it and marks the exit as clean so the next start does not restore tabs.
fn close_browser(pid: u32, user_data_dir: &std::path::Path) {
    launch::stop_whole_browser(pid, user_data_dir);
    println!("closed {} (pid {pid})", user_data_dir.display());
}
fn load_scope(scope_file: &Option<PathBuf>) -> Result<Vec<scan::ScopeEntry>, String> {
    match scope_file {
        Some(f) => Ok(scan::parse_scope(
            &std::fs::read_to_string(f).map_err(|e| format!("scope file {}: {e}", f.display()))?,
        )),
        None => Ok(Vec::new()),
    }
}

/// The address of a target we are allowed to touch, or an error. There is no
/// switch that skips this.
pub(crate) fn authorised(target: &str, scope: &[scan::ScopeEntry]) -> Result<std::net::IpAddr, String> {
    let ip = scan::resolve(target)?;
    if !scan::is_local(ip) && !scan::in_scope(target, ip, scope) {
        return Err(format!(
            "{target} ({ip}) is not on your own machine or network and is not in a scope file. Only test what you own or are authorised to test: list it in a file and pass --scope <file>."
        ));
    }
    Ok(ip)
}

thread_local! {
    /// The proxy the security tools' requests of this helper go through (the VPN, a SOCKS proxy).
    static TOOL_PROXY: std::cell::RefCell<Option<String>> = const { std::cell::RefCell::new(None) };
}

pub(crate) fn use_proxy(proxy: Option<String>) {
    TOOL_PROXY.with(|p| *p.borrow_mut() = proxy);
}

fn web_agent() -> ureq::AgentBuilder {
    let b = ureq::AgentBuilder::new();
    match TOOL_PROXY.with(|p| p.borrow().clone()) {
        // One that cannot be read must not mean "directly": this one refuses every request.
        Some(p) => b.proxy(ureq::Proxy::new(&p).unwrap_or_else(|_| ureq::Proxy::new("socks5://127.0.0.1:1").expect("a plain address"))),
        None => b,
    }
}

fn http_get(url: &str, origin: Option<&str>) -> Result<(u16, audit::Headers), String> {
    let agent = web_agent()
        .timeout(Duration::from_secs(15))
        .redirects(0)
        .user_agent("gamblium-audit/0.1")
        .build();
    let mut req = agent.get(url);
    if let Some(o) = origin {
        req = req.set("Origin", o);
    }
    let resp = match req.call() {
        Ok(r) => r,
        Err(ureq::Error::Status(_, r)) => r, // 4xx and 5xx still carry headers worth reading
        Err(e) => return Err(format!("{url}: {e}")),
    };
    let mut names = resp.headers_names();
    names.sort();
    names.dedup();
    let mut headers = Vec::new();
    for name in names {
        for v in resp.all(&name) {
            headers.push((name.to_ascii_lowercase(), v.to_owned()));
        }
    }
    Ok((resp.status(), headers))
}

pub(crate) fn lookup_cves(product: &str, version: &str) -> Result<Vec<audit::Cve>, String> {
    let (vendor, name) = audit::cpe_for(product).ok_or(format!(
        "'{product}' is not in the product table yet (apache, nginx, openssh, openssl, php, tomcat, iis, ...)"
    ))?;
    let url = audit::nvd_url(vendor, name, version);
    let body = web_agent()
        .timeout(Duration::from_secs(40))
        .user_agent("gamblium-audit/0.1")
        .build()
        .get(&url)
        .call()
        .map_err(|e| format!("NVD lookup failed: {e}"))?
        .into_string()
        .map_err(|e| format!("NVD answer unreadable: {e}"))?;
    let json: serde_json::Value = serde_json::from_str(&body).map_err(|e| format!("NVD answer is not JSON: {e}"))?;
    Ok(audit::parse_nvd(&json))
}

fn print_cves(product: &str, version: &str, cves: &[audit::Cve], top: usize) {
    println!("{product} {version}: {} known vulnerabilities in the NVD", cves.len());
    for c in cves.iter().take(top) {
        let score = c.score.map(|s| format!("{s:.1}")).unwrap_or("-".into());
        // NVD descriptions contain line breaks; keep each CVE on one line.
        let summary: String = c.summary.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(110).collect();
        println!("  {:<16} {:>4} {:<8} {}  {}", c.id, score, c.severity.as_deref().unwrap_or("-"), c.published, summary);
    }
}

#[derive(Serialize, Debug)]
pub(crate) struct AuditReport {
    url: String,
    ip: String,
    status: u16,
    findings: Vec<audit::Finding>,
    software: Vec<(String, String)>,
    fronting: audit::Fronting,
    cves: BTreeMap<String, Vec<audit::Cve>>,
}

/// Audits one page. `scope` is what the user may test beyond their own machine and network.
/// Send one request the tester composed in the Pentest window's Edit & resend (Repeater). Full
/// header control — including Cookie and Authorization, which the browser's own fetch cannot set —
/// so N-token BOLA works: the exact identity's cookie/token is sent, nothing is auto-attached.
/// Scope-gated: only a host the tester is authorised to test. Redirects are not followed (a signed
/// cookie must not travel to another host). No payloads, no automation.
pub(crate) fn pentest_send(url: &str, method: &str, headers: &[(String, String)], body: &str, scope: &[scan::ScopeEntry]) -> Result<serde_json::Value, String> {
    let parsed = url::Url::parse(url).map_err(|e| format!("bad URL: {e}"))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("only http and https".into());
    }
    let host = parsed.host_str().ok_or("the URL has no host")?.trim_matches(|c| c == '[' || c == ']');
    authorised(host, scope)?; // refuses a host not in scope
    let m = method.to_ascii_uppercase();
    if !["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].contains(&m.as_str()) {
        return Err(format!("method {m} is not allowed"));
    }
    let agent = web_agent().timeout(Duration::from_secs(20)).redirects(0).build();
    let mut req = agent.request(&m, url);
    for (name, value) in headers {
        // Let the tester set any header, Cookie and Authorization included. Drop only hop-by-hop
        // and length headers ureq manages itself.
        if name.is_empty() || name.starts_with(':') || matches!(name.to_ascii_lowercase().as_str(), "content-length" | "connection" | "host" | "accept-encoding") {
            continue;
        }
        req = req.set(name, value);
    }
    let started = std::time::Instant::now();
    let resp = match if body.is_empty() { req.call() } else { req.send_string(body) } {
        Ok(r) => r,
        Err(ureq::Error::Status(_, r)) => r,
        Err(e) => return Err(format!("the request did not go through: {e}")),
    };
    let ms = started.elapsed().as_millis();
    let status = resp.status();
    let status_text = resp.status_text().to_owned();
    let mut names = resp.headers_names();
    names.sort();
    names.dedup();
    let mut out_headers = Vec::new();
    for name in &names {
        for v in resp.all(name) {
            out_headers.push(serde_json::json!({ "name": name, "value": v }));
        }
    }
    // Read the body with a cap (2 MB), so a huge response cannot exhaust memory.
    use std::io::Read;
    let mut buf = Vec::new();
    resp.into_reader().take(2_000_000).read_to_end(&mut buf).map_err(|e| format!("reading the response: {e}"))?;
    let text = String::from_utf8_lossy(&buf).into_owned();
    Ok(serde_json::json!({ "ok": true, "status": status, "statusText": status_text, "headers": out_headers, "body": text, "ms": ms, "host": host }))
}

pub(crate) fn audit_report(url: &str, scope: &[scan::ScopeEntry], cve: bool) -> Result<AuditReport, String> {
    let parsed = url::Url::parse(url).map_err(|e| format!("bad URL: {e}"))?;
    let https = match parsed.scheme() {
        "https" => true,
        "http" => false,
        other => return Err(format!("only http and https can be audited, not {other}")),
    };
    let host = parsed.host_str().ok_or("the URL has no host")?.trim_matches(|c| c == '[' || c == ']');
    let ip = authorised(host, scope)?;

    let (status, headers) = http_get(url, None)?;
    let cors = http_get(url, Some(audit::PROBE_ORIGIN)).ok().map(|(_, h)| h);
    let findings = audit::analyse(https, scan::is_local(ip), &headers, cors.as_ref());
    let disclosed: Vec<&str> =
        headers.iter().filter(|(k, _)| k == "server" || k == "x-powered-by").map(|(_, v)| v.as_str()).collect();
    let software = audit::detect_software(&disclosed.join(" "));
    let mut cves = BTreeMap::new();
    if cve {
        for (product, version) in &software {
            if audit::cpe_for(product).is_some() {
                match lookup_cves(product, version) {
                    Ok(list) => {
                        cves.insert(format!("{product} {version}"), list);
                    }
                    Err(e) => eprintln!("{product} {version}: {e}"),
                }
            }
        }
    }
    let fronting = audit::fronting(&headers);
    Ok(AuditReport { url: url.to_owned(), ip: ip.to_string(), status, findings, software, fronting, cves })
}

fn run_audit(url: &str, scope_file: Option<PathBuf>, cve: bool, json: bool) -> Result<(), String> {
    let report = audit_report(url, &load_scope(&scope_file)?, cve)?;
    if json {
        println!("{}", serde_json::to_string(&report).unwrap());
        return Ok(());
    }
    println!("{} ({}) answered {}: {} findings", report.url, report.ip, report.status, report.findings.len());
    for f in &report.findings {
        let sev = format!("{:?}", f.severity).to_uppercase();
        println!("  [{sev:<6}] {}", f.title);
        println!("           {}", f.detail);
    }
    for (product, version) in &report.software {
        println!("  software: {product} {version}");
    }
    for (name, list) in &report.cves {
        let (product, version) = name.split_once(' ').unwrap_or((name, ""));
        print_cves(product, version, list, 5);
    }
    Ok(())
}

/// Scans targets after checking every one of them against the scope.
pub(crate) fn scan_targets(
    targets: &[String],
    ports: Option<&str>,
    scope: &[scan::ScopeEntry],
    timeout_ms: u64,
    workers: usize,
) -> Result<Vec<scan::ScanResult>, String> {
    let ports = match ports {
        Some(spec) => scan::parse_ports(spec)?,
        None => scan::COMMON_PORTS.to_vec(),
    };
    // Check every target before the first packet leaves.
    let mut resolved = Vec::new();
    for t in targets {
        resolved.push((t.clone(), authorised(t, scope)?));
    }
    Ok(resolved.into_iter().map(|(t, ip)| scan::scan(&t, ip, &ports, Duration::from_millis(timeout_ms), workers)).collect())
}

fn run_scan(
    targets: Vec<String>,
    ports: Option<String>,
    scope_file: Option<PathBuf>,
    timeout_ms: u64,
    workers: usize,
    json: bool,
) -> Result<(), String> {
    let results = scan_targets(&targets, ports.as_deref(), &load_scope(&scope_file)?, timeout_ms, workers)?;
    if json {
        println!("{}", serde_json::to_string(&results).unwrap());
        return Ok(());
    }
    for r in &results {
        println!("{} ({}): {} of {} ports open", r.target, r.ip, r.open.len(), r.ports_scanned);
        for p in &r.open {
            println!("  {:>5}/tcp  {}", p.port, p.banner.as_deref().unwrap_or(""));
        }
    }
    Ok(())
}

/// The look of a profile that was never given one.
const DEFAULT_THEME: &str = "moon-dark";

fn run_launch(mut a: LaunchArgs) -> Result<(), String> {
    let folder = if a.user_data_dir.is_some() {
        a.user_data_dir.clone()
    } else if a.agent {
        launch::agent_user_data_dir()
    } else if a.pentest {
        launch::pentest_user_data_dir()
    } else {
        None
    };
    // A closed profile is kept packed (pack.rs): unpacked here, before anything reads it, after a
    // pack at work has finished.
    // A person's session (Work) is their window: never an agent's browser, never unseen, from any
    // caller (review 5, C4: `gamblium launch --agent --hidden --user-data-dir <Work>`).
    let mut guarded = false;
    // A browser has one profile folder: the launcher's own --user-data-dir. One given again after
    // `--` (any case) is refused for every start: Chromium keeps the last, so it chose the folder
    // past every check (review 8, F2).
    if a.extra.iter().any(|x| x.trim_start_matches(['-', '/']).split('=').next().unwrap_or("").eq_ignore_ascii_case("user-data-dir")) {
        return Err("give the profile folder with --user-data-dir before `--`, once".into());
    }
    if let Some(f) = &folder {
        // Nor with a debugging port or a TLS key log: either reads every sign-in (review 6, D5).
        // Switches by name, any case; a second --user-data-dir or headless after `--` too (Chromium
        // keeps the last one; review 7, E1). The owner's own Gamblium (Personal) is guarded the same.
        let switch = |x: &String| x.trim_start_matches(['-', '/']).split('=').next().unwrap_or("").to_ascii_lowercase();
        let debugger = a.debug_port.is_some()
            || a.tls_keylog.is_some()
            || a.extra.iter().map(switch).any(|s| ["remote-debugging-port", "remote-debugging-pipe", "ssl-key-log-file", "user-data-dir", "headless", "load-extension", "log-net-log"].contains(&s.as_str()));
        // Compared as real paths (`app\..\User Data`, short names; review 8, F3).
        let real = |p: &std::path::Path| std::fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
        let owners = crate::install::profile_dir().is_some_and(|m| crate::dl::profile_key(&real(&m)) == crate::dl::profile_key(&real(f)));
        guarded = owners || crate::sessions::person_folder(f) || crate::sessions::person_by_content(&real(f));
        if owners && !a.dry_run {
            let _ = std::fs::write(f.join(crate::sessions::OWNER_MARK), "This is the owner's own Gamblium profile: never an agent's.\n");
        }
        if (a.agent || a.hidden || debugger) && guarded {
            return Err("that folder is a person's session: it starts only as their own window".into());
        }
        if guarded {
            // A proxy only as the person set it for that session (its note), and no preset file:
            // either could send its traffic through a reader's proxy or add switches unchecked
            // (review 8, F4).
            let theirs = crate::sessions::note_proxy(f);
            if a.proxy.as_deref().is_some_and(|p| Some(p) != theirs.as_deref()) {
                return Err("that folder is a person's own profile: its proxy is set by them, on the Sessions page".into());
            }
            if !a.preset_file.is_empty() {
                return Err("that folder is a person's own profile: preset files are not applied to it".into());
            }
            if a.extra.iter().map(switch).any(|s| s.starts_with("ignore-certificate-errors")) {
                return Err("that folder is a person's own profile: certificate checks stay on".into());
            }
            // After `--` only what a window needs: addresses and files, and the window's place and
            // size. A deny-list always missed one (review 10, H6: --auth-server-allowlist=* gave the
            // Windows sign-in to any site, --host-rules, --disable-web-security; review 9, G12/G13).
            const WINDOW_ONLY: [&str; 7] = ["start-maximized", "start-fullscreen", "window-size", "window-position", "new-window", "incognito", "single-argument"];
            if let Some(bad) = a.extra.iter().find(|x| (x.starts_with('-') || x.starts_with('/')) && !WINDOW_ONLY.contains(&switch(x).as_str())) {
                return Err(format!("that folder is a person's own profile: the switch {bad} is not passed to it (only addresses, files and the window's place and size are)"));
            }
        }
    }
    if let Some(f) = &folder {
        crate::pack::mark_launching(f);
        if crate::pack::wait_unpacked(f).map_err(|e| format!("could not unpack the profile: {e}"))? {
            eprintln!("note: the profile was packed while closed; unpacked");
        }
    }
    rebrand::look_belongs_to(folder.as_deref());
    // Started from a shortcut: the theme chosen on the welcome page or in
    // Settings wins over the shortcut's default, if its preset still exists.
    if a.auto_dark {
        if let Some(chosen) = rebrand::chosen_theme() {
            let exists = launch::find_home().map(|h| h.join("presets").join(format!("theme-{chosen}.json")).is_file()).unwrap_or(false);
            if exists {
                a.theme = Some(chosen);
            }
        }
    }
    // Every Gamblium profile wears the same look until one is chosen for it:
    // test windows, named sessions and the agent profile included. Brave's
    // own profile (no folder given) is left as it is.
    if a.theme.is_none() {
        if let Some(folder) = &folder {
            let has_default = launch::find_home().map(|h| h.join("presets").join(format!("theme-{DEFAULT_THEME}.json")).is_file()).unwrap_or(false);
            if has_default && launch::read_launch_theme(folder).is_none() {
                a.theme = Some(DEFAULT_THEME.into());
            }
        }
    }
    let LaunchArgs { brave, dry_run, profile_directory, debug_port, no_gpu_pref, mut extra, .. } = a;
    // Gamblium's own browser: the installed copy (which came with the package,
    // or was made from the installed Brave and still matches it), or else the
    // one in the folder this program was started from (a package not installed).
    // The copy is made again by itself when it is out of date (owner: nobody should have to run
    // `gamblium rebrand`). Only when no Gamblium runs from it; otherwise at a later start.
    // From the installed programs only: a test window with GAMBLIUM_HOME on a branch must never
    // remake everybody's copy with that branch's patchers.
    let installed_home = std::env::var_os("LOCALAPPDATA").map(|d| std::path::PathBuf::from(d).join("Gamblium").join("app"));
    if !dry_run && !a.official && std::env::var_os("GAMBLIUM_HOME").is_none() {
        if let Some(home) = installed_home.filter(|h| h.join("tools").join("rebrand").is_dir()) {
            if let Some(line) = rebrand::refresh_if_needed(&brave, &home) {
                println!("{line}");
            }
        }
    }
    let brave = match (a.official || rebrand::wants_official(), rebrand::copy_dir()) {
        (false, Some(copy)) => match rebrand::state(&brave, &copy) {
            rebrand::Copy::Fresh(exe) => {
                println!("browser: Gamblium's rebranded copy of Brave");
                exe
            }
            rebrand::Copy::Stale { copy, installed } => {
                println!("note: the rebranded copy is for Brave {copy} but Brave {installed} is installed, and it could not be made again now (in use?). Starting the official Brave; the copy is refreshed at a later start.");
                brave
            }
            rebrand::Copy::None => match rebrand::packaged_browser() {
                Some(exe) => {
                    println!("browser: the one inside this Gamblium package");
                    exe
                }
                None => brave,
            },
        },
        _ => brave,
    };
    if !brave.is_file() {
        return Err(format!("no browser to start: this Gamblium has none of its own (run `gamblium install` from the full package) and Brave is not installed at {}", brave.display()));
    }
    // None = Brave's default folder, which Brave finds by itself: only with --brave-profile.
    // A bare `gamblium launch` opened the owner's Brave profile with Gamblium's browser (Dec 18
    // 2026, while reopening windows after an install): it now means Gamblium's own profile.
    // --agent with --user-data-dir: an agent profile in a folder of the caller's choosing.
    let custom_dir = if a.user_data_dir.is_some() {
        a.user_data_dir.clone()
    } else if a.agent {
        Some(launch::agent_user_data_dir().ok_or("LOCALAPPDATA is not set")?)
    } else if a.pentest {
        Some(launch::pentest_user_data_dir().ok_or("LOCALAPPDATA is not set")?)
    } else if a.brave_profile {
        None
    } else {
        Some(launch::own_user_data_dir().ok_or("LOCALAPPDATA is not set")?)
    };
    let new_folder = custom_dir.as_deref().is_some_and(launch::is_new_profile_folder);
    if new_folder && !dry_run {
        if let Some(dir) = custom_dir.as_deref() {
            let _ = std::fs::create_dir_all(dir);
            let n = launch::seed_ad_block(dir);
            if n > 0 {
                println!("ad blocking: {n} filter lists ready from the first page");
            }
        }
    }

    // Layers, later ones win: built-in preset, debloat, new-profile defaults,
    // theme, then the caller's own preset files.
    let preset_name = a.preset.clone().unwrap_or_else(|| if a.agent { "performance".into() } else { "lean".into() });
    let mut preset =
        launch::builtin(&preset_name).ok_or(format!("unknown preset '{preset_name}' (lean, balanced, performance)"))?;
    if a.agent {
        // Brave asks where to save every download. An agent cannot answer a
        // Save-as dialog, so the agent profile saves to the download folder.
        preset.preferences.insert("download.prompt_for_download".into(), serde_json::json!(false));
    }
    // A person's own window (Personal, Work, any session shown in a window) always runs the
    // installed Gamblium, whatever GAMBLIUM_HOME says (owner, Nov 24 2026: Personal and Work were
    // started from a shell that pointed at a development checkout, and ran its unstamped copy).
    let person_window = (guarded || folder.is_none()) && !a.agent && !a.pentest && !a.hidden && a.debug_port.is_none();
    let installed = std::env::var_os("LOCALAPPDATA").map(|d| std::path::PathBuf::from(d).join("Gamblium").join("app")).filter(|h| h.join("extension").join("manifest.json").is_file());
    let home = match (person_window, installed) {
        (true, Some(app)) => {
            if std::env::var_os("GAMBLIUM_HOME").is_some_and(|h| std::path::PathBuf::from(h) != app) {
                println!("note: GAMBLIUM_HOME is ignored for a person's own window; it runs the installed Gamblium");
            }
            Some(app)
        }
        _ => launch::find_home(),
    };
    let mut extension_freezes = false;
    let overlay = |preset: &mut launch::Preset, f: &std::path::Path| {
        launch::overlay_preset_file(preset, f).map_err(|e| format!("preset file {}: {e}", f.display()))
    };
    if let Some(home) = &home {
        let presets = home.join("presets");
        if !a.no_debloat && presets.join("debloat.json").is_file() {
            overlay(&mut preset, &presets.join("debloat.json"))?;
        }
        if new_folder && presets.join("new-profile.json").is_file() {
            overlay(&mut preset, &presets.join("new-profile.json"))?;
        }
        if let Some(theme) = &a.theme {
            if theme.is_empty() || !theme.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
                return Err(format!("'{theme}' is not a theme name"));
            }
            // A theme is a preset: one seed colour in the profile prefs colours
            // the whole browser. An old-style theme extension is loaded too if
            // one exists under theme/<name>.
            let f = presets.join(format!("theme-{theme}.json"));
            let dir = home.join("theme").join(theme);
            let has_extension = dir.join("manifest.json").is_file();
            if !f.is_file() && !has_extension {
                return Err(format!("no theme named '{theme}' (looked for {})", f.display()));
            }
            if f.is_file() {
                overlay(&mut preset, &f)?;
            }
            if has_extension && !a.no_theme_extension {
                preset.args.push(format!("--load-extension={}", dir.display()));
            }
        }
        if !a.no_extension {
            let extension = if a.agent && !dry_run {
                launch::agent_extension(&home.join("extension")).map_err(|e| format!("agent extension: {e}"))?
            } else {
                home.join("extension")
            };
            preset.args.push(format!("--load-extension={}", extension.display()));
            // The extension does the freezing. In an agent's browser too: there
            // it freezes tabs the agent has left alone for two minutes and
            // wakes a tab when a command comes for it (an idle hidden session
            // used 16% of one core with its tabs awake: tester).
            extension_freezes = if a.agent { true } else { launch::freeze_by_extension(&mut preset) };
        }
    } else {
        if a.theme.is_some() {
            return Err("--theme needs the Gamblium folder (extension/, theme/, presets/). Set GAMBLIUM_HOME".into());
        }
        println!("note: Gamblium folder not found, so no extension, theme or debloat. Set GAMBLIUM_HOME to fix.");
    }
    for f in &a.preset_file {
        overlay(&mut preset, f)?;
    }
    // The look is dark unless the theme says light or the user's own background is light.
    let theme_name = a.theme.as_deref().unwrap_or("");
    let mut dark_look = if theme_name.ends_with("-auto") { !launch::windows_apps_are_light() } else { !theme_name.ends_with("-light") };
    if a.auto_dark {
        if let Some((accent, bg)) = rebrand::own_colours() {
            // A Look of Dark or Light is the person's choice; the background decides only under Auto.
            let theme_decides = theme_name.ends_with("-dark") || theme_name.ends_with("-light");
            dark_look = rebrand::apply_own_colours(&mut preset, accent, bg, dark_look, theme_decides);
            println!("your own colours: the browser is {} and tells websites so", if dark_look { "dark" } else { "light" });
        }
    }
    if a.force_dark || (a.auto_dark && dark_look && rebrand::wants_dark_pages()) {
        preset.args.push(launch::FORCE_DARK_SWITCH.to_owned());
    }
    if a.apply_policies {
        let written = launch::apply_policies(&preset.policies, dry_run)?;
        let tag = if dry_run { "would be written" } else { "written" };
        println!("policies {tag} for this Windows user: {}", if written.is_empty() { "none in this preset".into() } else { written.join(", ") });
    }
    let main_profile = custom_dir.is_none();
    if debug_port.is_some() && main_profile {
        return Err("a debugging port is not allowed on the main profile: an attached debugger stops tabs from sleeping. Use --agent, --pentest or --user-data-dir".into());
    }
    if a.tls_keylog.is_some() && main_profile {
        return Err("--tls-keylog is not allowed on the main profile: it would write the keys of every logged-in session to disk. Use --pentest".into());
    }
    if a.agent && !dry_run {
        // Says to the helper: this browser is an agent's. Such a browser may
        // ask for permission to change settings but can never give it.
        if let Some(folder) = &folder {
            let _ = std::fs::create_dir_all(folder).and_then(|_| std::fs::write(folder.join(launch::AGENT_MARKER), "This profile is driven by agents.\n"));
        }
    } else if guarded && !dry_run {
        // A person's own profile started as their window: a marker left by an earlier hidden start
        // made the helper treat it as an agent's browser for good (review 5, C5).
        if let Some(folder) = &folder {
            let _ = std::fs::remove_file(folder.join(launch::AGENT_MARKER));
        }
    }
    if a.agent {
        // An agent's window is usually covered, minimised or not there at all.
        // Its pages must keep running at full speed anyway, and the short
        // debugger attachment used for real input must not put up a warning bar.
        for s in [
            "--disable-backgrounding-occluded-windows",
            "--disable-renderer-backgrounding",
            "--disable-background-timer-throttling",
            "--silent-debugger-extension-api",
        ] {
            extra.push(s.into());
        }
    }
    if a.hidden {
        extra.push("--headless=new".into());
        // A browser nobody sees is not heard either (a video an agent opened played aloud).
        extra.push("--mute-audio".into());
        println!("hidden: no window will open. Control it with `gamblium ctl`, end it with `gamblium close --agent`.");
    }
    if a.pentest {
        println!("pen-test profile: only test targets you own or are authorised to test.");
        // Keep Brave's own update and filter-list traffic out of the capture.
        extra.push("--disable-background-networking".into());
        extra.push("--disable-component-update".into());
    }
    // Tor as the proxy (owner, Nov 30 2026): only for a pen-test profile, and in place of --proxy.
    let proxy = if a.tor {
        if !a.pentest {
            return Err("--tor is for a pen-test profile: add --pentest".into());
        }
        println!("Starting Tor (Brave's bundled client); this can take up to a minute on a cold start\u{2026}");
        let port = tor::start()?;
        println!("Tor is up. This session's traffic goes through 127.0.0.1:{port} (SOCKS).");
        println!("Note: Tor hides your source IP from the target, but it is not perfect anonymity \u{2014} a login,");
        println!("WebRTC, or the browser's fingerprint can still identify you, and exit nodes see plain http.");
        Some(format!("socks5://127.0.0.1:{port}"))
    } else {
        a.proxy.clone()
    };
    if let Some(p) = &proxy {
        extra.push(format!("--proxy-server={p}"));
        if a.pentest {
            // Chromium skips the proxy for localhost; a local test target must go through it too.
            extra.push("--proxy-bypass-list=<-loopback>".into());
        }
        if main_profile {
            println!("note: ALL traffic of the main profile, logged-in sessions included, will go through {p}");
        }
    }
    if let Some(f) = &a.tls_keylog {
        extra.push(format!("--ssl-key-log-file={}", f.display()));
        println!("TLS keys will be written to {} (anyone with this file can decrypt the capture)", f.display());
    }
    let prefs_dir = match &custom_dir {
        Some(d) => d.clone(),
        None => launch::default_user_data_dir().ok_or("LOCALAPPDATA is not set")?,
    };
    let exe_name = brave.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let running = procs::browser_running(&exe_name, custom_dir.as_deref());
    let tag = if dry_run { "would change" } else { "changed" };

    println!("preset: {}   profile folder: {}", preset.name, prefs_dir.display());
    if running {
        // Brave rewrites Local State on exit, and switches only apply at start.
        println!("Brave is already running on this folder: prefs and switches are NOT applied this time.");
        println!("Close every Brave window of this profile and launch again to apply them.");
    } else {
        // Ours: any folder of Gamblium's (own profile, agents, sessions, tests), never Brave's own.
        let ours = custom_dir.is_some() && launch::default_user_data_dir().is_none_or(|brave| brave != prefs_dir);
        if !dry_run && launch::ensure_first_run_marker(&prefs_dir, ours).map_err(|e| format!("First Run marker: {e}"))? {
            println!("new profile folder: marked as already set up, so Brave keeps our settings");
        }
        // Lets Gamblium's own pages follow the theme. Without --theme the last
        // note stays, because the theme itself stays in the profile.
        // A test window, an agent's or a pen-test profile: no welcome page in
        // front (it stole the owner's screen during test runs).
        let welcome = !(a.skip_welcome || debug_port.is_some() || a.agent || a.pentest);
        if !dry_run && (a.theme.is_some() || extension_freezes || !welcome || prefs_dir.join(launch::LAUNCH_INFO_FILE).exists()) {
            let seen = !(debug_port.is_some() || a.agent || a.pentest || a.hidden);
            launch::write_launch_info(&prefs_dir, a.theme.as_deref(), extension_freezes, welcome, seen).map_err(|e| format!("launch note: {e}"))?;
        }
        let force_dark = preset.args.iter().any(|x| x.contains("WebContentsForceDark"));
        if !dry_run && (force_dark || prefs_dir.join(launch::LAUNCH_INFO_FILE).exists()) {
            launch::note_force_dark(&prefs_dir, force_dark).map_err(|e| format!("launch note: {e}"))?;
        }
        if !dry_run {
            // GAMBLIUM_PDF_BY_EXTENSION: tests that drive the extension's own PDF tab (tools/pdf-check.mjs).
            launch::note_builtin_pdf(&prefs_dir, rebrand::has_builtin_pdf(&brave) && std::env::var_os("GAMBLIUM_PDF_BY_EXTENSION").is_none()).map_err(|e| format!("launch note: {e}"))?;
            let _ = launch::note_hidden(&prefs_dir, a.hidden);
        }
        let changed = launch::apply_local_state(&prefs_dir, &preset.local_state, dry_run)
            .map_err(|e| format!("Local State: {e}"))?;
        if changed.is_empty() {
            println!("prefs: already as wanted");
        }
        for k in &changed {
            println!("prefs {tag}: {k} = {}", preset.local_state[k]);
        }
        if !preset.preferences.is_empty() {
            let profile = profile_directory.as_deref().unwrap_or("Default");
            let changed = launch::apply_preferences(&prefs_dir, profile, &preset.preferences, dry_run)
                .map_err(|e| format!("Preferences: {e}"))?;
            for k in &changed {
                println!("profile prefs {tag} ({profile}): {k} = {}", preset.preferences[k]);
            }
        }
        if ours {
            let profile = profile_directory.as_deref().unwrap_or("Default");
            if launch::ensure_pinned(&prefs_dir, profile, host::EXTENSION_ID, dry_run).map_err(|e| format!("Preferences: {e}"))? {
                println!("profile prefs {tag} ({profile}): Gamblium's button pinned at the right end of the toolbar");
            }
            // Translation off once for profiles made before it was the default (#231; owner's yes,
            // Nov 14 2026): no "Translate this page?" bubble popping up by itself. Once only, so a
            // person who turns it back on keeps it.
            // The bookmarks bar off once (owner, Nov 14 2026: a whole row for one tab-groups
            // button). 1 = never shown. Once only: someone who turns it back on keeps it.
            let bar = prefs_dir.join("gamblium-bookmark-bar-off");
            if !dry_run && !bar.exists() {
                let mut off = serde_json::Map::new();
                off.insert("bookmark_bar.visibility_state".into(), serde_json::json!(1));
                launch::apply_preferences(&prefs_dir, profile, &off, false).map_err(|e| format!("Preferences: {e}"))?;
                let _ = std::fs::write(&bar, "");
                println!("profile prefs changed ({profile}): bookmarks bar hidden (once)");
            }
            let marker = prefs_dir.join("gamblium-translate-off");
            if !dry_run && !marker.exists() {
                let mut off = serde_json::Map::new();
                off.insert("translate.enabled".into(), serde_json::json!(false));
                launch::apply_preferences(&prefs_dir, profile, &off, false).map_err(|e| format!("Preferences: {e}"))?;
                let _ = std::fs::write(&marker, "");
                println!("profile prefs changed ({profile}): translate.enabled = false (once)");
            }
        }
    }
    // The preference is a registry entry named after the program's path. A
    // browser run from an unpacked package may be deleted tomorrow, so
    // nothing is written for it; the installed one gets it.
    let tried_in_place = rebrand::packaged_browser().is_some_and(|p| p == brave);
    if tried_in_place {
        println!("GPU preference: not written for a package that is not installed");
    } else if !no_gpu_pref {
        match launch::ensure_gpu_preference(&brave, dry_run) {
            Ok(true) => println!("GPU preference {tag}: integrated GPU for {}", brave.display()),
            Ok(false) => println!("GPU preference: already set"),
            Err(e) => println!("GPU preference: could not set ({e})"),
        }
    }
    let mut args =
        launch::build_args(custom_dir.as_deref(), profile_directory.as_deref(), debug_port, &preset, &extra);
    // One profile folder, the launcher's own, for EVERY start: a preset file's args (or the
    // presets under GAMBLIUM_HOME) could add a second one, which Chromium takes (review 9, G1).
    {
        let udd = args.iter().filter(|x| x.trim_start_matches(['-', '/']).split('=').next().unwrap_or("").eq_ignore_ascii_case("user-data-dir")).count();
        // None but the launcher's own: a start with no folder of its own took one from a preset
        // and skipped every person check (review 10, H1).
        let allowed = usize::from(custom_dir.is_some());
        if udd > allowed {
            return Err("a preset gives a --user-data-dir: a browser starts on one profile folder, the one given to the launcher".into());
        }
    }
    // The final switches too, for Work and Personal: a preset file's args and the inherited
    // SSLKEYLOGFILE reach the browser without passing the gate above (review 7, E1).
    if guarded {
        let name = |x: &String| x.trim_start_matches(['-', '/']).split('=').next().unwrap_or("").to_ascii_lowercase();
        let names: Vec<String> = args.iter().map(name).collect();
        let bad = names.iter().filter(|n| *n == "user-data-dir").count() > 1
            || names.iter().any(|n| ["remote-debugging-port", "remote-debugging-pipe", "ssl-key-log-file", "headless", "log-net-log"].contains(&n.as_str()));
        if bad {
            return Err("that folder is a person's own profile: it starts only as their own window, with no debugger, key log or second profile".into());
        }
        std::env::remove_var("SSLKEYLOGFILE");
    }
    // A new profile's first window fills the screen (owner, Nov 14 2026: it opened small). The
    // browser remembers the size afterwards, so later starts are the person's own choice. Not for
    // test, agent, pen-test or hidden starts.
    let first_window = new_folder || prefs_dir.join(host::WELCOME_AGAIN).is_file(); // a new profile, or a new install over a kept one
    if first_window && !a.hidden && !a.agent && !a.pentest && debug_port.is_none() && !a.skip_welcome {
        args.push("--start-maximized".into());
    }
    println!("command: \"{}\" {}", brave.display(), args.join(" "));
    if dry_run {
        return Ok(());
    }
    // A folder with no saved tabs yet keeps none from the hidden starts below (owner, Nov 20 2026:
    // No session windows opened on about:blank, the hidden start's page, instead of New Tab).
    let saved_tabs = |d: &std::path::Path| ["Sessions", "Sessions_Encrypted"].iter().any(|n| d.join("Default").join(n).is_dir());
    let had_saved_tabs = saved_tabs(&prefs_dir);
    // Once per profile: let our extension work in private and Tor windows too.
    let loads_extension = args.iter().any(|x| x.starts_with("--load-extension="));
    if loads_extension && !running && !a.hidden && !a.agent && private::failed_before(&prefs_dir, host::EXTENSION_ID) {
        println!("private windows: not tried again (it failed before; delete gamblium-private-access.failed in the profile folder to retry)");
    } else if loads_extension && !running && !a.hidden && !a.agent && !private::already_done(&prefs_dir, host::EXTENSION_ID) {
        // The hidden start must not leave its invisible window as the profile's last one.
        let placement = launch::window_placement(&prefs_dir);
        let allowed = private::allow(&brave, &prefs_dir, &args, host::EXTENSION_ID);
        launch::put_back_window_placement(&prefs_dir, placement);
        match allowed {
            Ok(()) => println!("private windows: the Gamblium extension is now allowed in private and Tor windows"),
            Err(e) => println!("private windows: could not switch the extension on there ({e}); it can be done by hand under Extensions > Gamblium > Allow in Private"),
        }
    }
    // New extension code since this profile last ran (an install while it was closed): taken in a
    // hidden start first, so the window opens on it instead of closing itself once or twice.
    if loads_extension && !running {
        let ext = args.iter().find_map(|x| x.strip_prefix("--load-extension=")).into_iter().flat_map(|l| l.split(',')).map(PathBuf::from).find(|d| d.join("code-stamp.js").is_file());
        if let Some(stamp) = ext.as_deref().and_then(codestamp::installed_stamp) {
            if !had_saved_tabs && !prefs_dir.join(codestamp::RUNNING).is_file() {
                // A new profile loads the extension for the first time: it is the current code.
                let _ = std::fs::write(prefs_dir.join(codestamp::RUNNING), &stamp);
            } else if codestamp::wanted(&prefs_dir, &stamp) {
                let placement = launch::window_placement(&prefs_dir);
                println!("{}", codestamp::refresh(&brave, &prefs_dir, &args, &stamp));
                launch::put_back_window_placement(&prefs_dir, placement);
            }
        }
    }
    if !had_saved_tabs {
        for n in ["Sessions", "Sessions_Encrypted"] {
            let _ = std::fs::remove_dir_all(prefs_dir.join("Default").join(n));
        }
    }
    if a.prepare_only {
        println!("prepared: the profile's one-time steps are done; no window opened");
        return Ok(());
    }
    let pid = launch::spawn_detached_pid(&brave, &args).map_err(|e| format!("could not start Brave: {e}"))?;
    if std::env::var_os("GAMBLIUM_REPORT_LAUNCH_PID").is_some() {
        println!("gamblium-launched-pid={pid}");
    }
    Ok(())
}

fn stats(exe: &str, marker: Option<String>, duration: u64, interval: u64, top: usize) -> Report {
    let mut sampler = Sampler::new(exe, marker.clone());
    let start = Instant::now();
    let mut last = sampler.sample();
    let mut prev_cpu: HashMap<u32, u64> = last.iter().map(|p| (p.pid, p.cpu_ms)).collect();
    // CPU milliseconds used inside the window, per process. Summed per interval
    // so a process that exits still counts up to its last sample.
    let mut used: HashMap<u32, (String, u64)> = HashMap::new();

    let deadline = start + Duration::from_secs(duration);
    while Instant::now() < deadline {
        let left = deadline - Instant::now();
        std::thread::sleep(left.min(Duration::from_secs(interval)));
        last = sampler.sample();
        for p in &last {
            // A process first seen now spent all its CPU time inside the window.
            let before = prev_cpu.get(&p.pid).copied().unwrap_or(0);
            let e = used.entry(p.pid).or_insert_with(|| (p.kind.clone(), 0));
            e.1 += p.cpu_ms.saturating_sub(before);
        }
        prev_cpu = last.iter().map(|p| (p.pid, p.cpu_ms)).collect();
    }
    let window = start.elapsed().as_secs_f64();
    let pct = |ms: u64| if duration == 0 { 0.0 } else { ms as f64 / 1000.0 / window * 100.0 };

    let mut by_kind: BTreeMap<String, Group> = BTreeMap::new();
    let mut total = Group::default();
    for p in &last {
        for g in [by_kind.entry(p.kind.clone()).or_default(), &mut total] {
            g.procs += 1;
            g.private_ws_mb += p.private_ws as f64 / MB;
            g.commit_mb += p.commit as f64 / MB;
            g.ws_mb += p.ws as f64 / MB;
        }
    }
    for (kind, ms) in used.values() {
        by_kind.entry(kind.clone()).or_default().cpu_pct += pct(*ms);
        total.cpu_pct += pct(*ms);
    }

    let alive: HashMap<u32, &Proc> = last.iter().map(|p| (p.pid, p)).collect();
    let mut top_procs: Vec<TopProc> = if duration == 0 {
        last.iter()
            .map(|p| TopProc { pid: p.pid, kind: p.kind.clone(), cpu_pct: 0.0, private_ws_mb: p.private_ws as f64 / MB })
            .collect()
    } else {
        used.iter()
            .map(|(pid, (kind, ms))| TopProc {
                pid: *pid,
                kind: kind.clone(),
                cpu_pct: pct(*ms),
                private_ws_mb: alive.get(pid).map(|p| p.private_ws as f64 / MB).unwrap_or(0.0),
            })
            .collect()
    };
    if duration == 0 {
        top_procs.sort_by(|a, b| b.private_ws_mb.total_cmp(&a.private_ws_mb));
    } else {
        top_procs.sort_by(|a, b| b.cpu_pct.total_cmp(&a.cpu_pct));
    }
    top_procs.truncate(top);

    let cores = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1);
    Report {
        exe: exe.to_owned(),
        marker,
        window_sec: window,
        cores,
        cpu_pct_of_machine: total.cpu_pct / cores as f64,
        total,
        by_kind,
        top: top_procs,
        system_available_mb: procs::system_available() as f64 / MB,
        cpu_sec_total: last.iter().map(|p| p.cpu_ms).sum::<u64>() as f64 / 1000.0,
    }
}

fn print_table(r: &Report) {
    println!(
        "{} tree: {} processes, window {:.0} s, {} logical cores",
        r.exe, r.total.procs, r.window_sec, r.cores
    );
    println!("{:<28} {:>5} {:>10} {:>11} {:>10}", "process type", "procs", "CPU %core", "private MB", "commit MB");
    let row = |name: &str, g: &Group| {
        println!("{:<28} {:>5} {:>10.2} {:>11.0} {:>10.0}", name, g.procs, g.cpu_pct, g.private_ws_mb, g.commit_mb)
    };
    let mut kinds: Vec<_> = r.by_kind.iter().collect();
    kinds.sort_by(|a, b| b.1.cpu_pct.total_cmp(&a.1.cpu_pct).then(b.1.private_ws_mb.total_cmp(&a.1.private_ws_mb)));
    for (k, g) in kinds {
        row(k, g);
    }
    row("TOTAL", &r.total);
    println!(
        "CPU: {:.2}% of one core = {:.2}% of the machine. System available: {:.0} MB",
        r.total.cpu_pct, r.cpu_pct_of_machine, r.system_available_mb
    );
    println!("busiest processes:");
    for t in &r.top {
        println!("  pid {:>6}  {:<26} {:>7.2} %core  {:>6.0} MB", t.pid, t.kind, t.cpu_pct, t.private_ws_mb);
    }
}

#[cfg(test)]
mod chain_tests {
    use super::chain_steps;

    fn args(s: &str) -> Vec<String> {
        s.split(' ').map(str::to_owned).collect()
    }

    #[test]
    fn then_chains_commands_into_steps() {
        let steps = chain_steps("click", &args("tab=4 ref=ref_3 then wait ms=5000 then screenshot out=a.png")).unwrap().unwrap();
        assert_eq!(steps.len(), 3);
        assert_eq!(steps[0]["op"], "click");
        assert_eq!(steps[0]["tab"], 4);
        assert_eq!(steps[1]["op"], "wait");
        assert_eq!(steps[1]["ms"], 5000);
        assert_eq!(steps[2]["out"], "a.png");
        assert!(chain_steps("click", &args("ref=ref_3")).unwrap().is_none(), "no then: one command");
        assert!(chain_steps("click", &args("ref=ref_3 then")).is_err(), "then needs a command");
        assert!(chain_steps("click", &args("ref=ref_3 then x=1")).is_err());
        assert!(chain_steps("click", &args("ref=ref_3 then run file=x.json")).is_err());
    }
}

#[cfg(test)]
mod out_tests {
    #[test]
    fn failed_stitch_preserves_old_export_and_leaves_no_partial_file() {
        let dir = std::env::temp_dir().join(format!("gamblium-stitch-{}", std::process::id()));
        std::fs::create_dir(&dir).unwrap();
        let f = dir.join("screen.png");
        let path = f.to_str().unwrap();
        let broken = || serde_json::json!({ "ok": true, "parts": ["data:image/png;base64,iVBORw0KGgo="] });
        std::fs::write(&f, b"original").unwrap();
        assert!(super::save_out(&mut broken(), path).is_err());
        assert_eq!(std::fs::read(&f).unwrap(), b"original");
        std::fs::remove_file(&f).unwrap();
        assert!(super::save_out(&mut broken(), path).is_err());
        std::fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn failed_exports_do_not_replace_a_good_json_file() {
        use std::io::Write;
        let dir = std::env::temp_dir().join(format!("gamblium-export-{}", std::process::id()));
        std::fs::create_dir(&dir).unwrap();
        let f = dir.join("session.json");
        let path = f.to_str().unwrap();
        let mut answer = serde_json::json!({ "ok": true, "session": { "name": "qa" } });
        super::save_out(&mut answer, path).unwrap();
        let original = std::fs::read(&f).unwrap();
        assert_eq!(serde_json::from_slice::<serde_json::Value>(&original).unwrap(), serde_json::json!({"name":"qa"}));
        let result = super::write_export(path, |file| {
            file.write_all(b"partial").unwrap();
            Err::<(), _>("write failed".to_string())
        });
        assert_eq!(result.unwrap_err(), "write failed");
        let mut failed = serde_json::json!({ "ok": false, "dataUrl": "YWJj" });
        super::save_out(&mut failed, path).unwrap();
        assert!(failed.get("saved").is_none());
        assert_eq!(std::fs::read(&f).unwrap(), original);
        std::fs::remove_file(&f).unwrap();
        std::fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn out_replaces_a_file_and_says_so() {
        let f = std::env::temp_dir().join(format!("gamblium-out-{}.png", std::process::id()));
        let path = f.to_string_lossy().into_owned();
        let _ = std::fs::remove_file(&f);
        let pic = || serde_json::json!({ "ok": true, "dataUrl": "data:image/png;base64,iVBORw0KGgo=" });
        let mut first = pic();
        super::save_out(&mut first, &path).unwrap();
        assert!(first["overwrote"].is_null());
        let mut again = pic();
        super::save_out(&mut again, &path).unwrap();
        assert_eq!(again["overwrote"], true);
        assert!(again["note"].as_str().unwrap().contains("replaced"));
        std::fs::remove_file(&f).unwrap();
    }
}

#[cfg(test)]
mod scope_gate_tests {
    use super::authorised;
    use super::scan::parse_scope;

    // The scope gate must fail CLOSED: with no scope (a missing, empty or all-junk scope file parses
    // to nothing), only the user's own machine/network is reachable and every public target is
    // refused; a public target is reachable ONLY when it is explicitly listed. All the probes/sends
    // (pentest_send, pentest_burst, scan, trace, audit, cve) go through authorised(), so this is the
    // single default-deny guarantee. (Defensive-review request from Codex, Dec 30 2026.)
    #[test]
    fn missing_or_invalid_scope_blocks_public_targets_by_default() {
        let none = parse_scope(""); // what a missing / empty scope file yields
        assert!(none.is_empty());
        assert!(authorised("8.8.8.8", &none).is_err(), "a public IP must be refused with no scope");
        assert!(authorised("127.0.0.1", &none).is_ok(), "loopback is always allowed");
        assert!(authorised("192.168.1.10", &none).is_ok(), "a private/own-network address is allowed");

        // An invalid scope file still fails closed. parse_scope is permissive — an unparsable line
        // becomes an inert Host entry rather than being dropped — but an inert host matches no real
        // target, so junk never widens scope: a public target is still refused.
        let junk = parse_scope("# just a comment\n   \nbad/99\nnot a valid line!!\n");
        assert!(authorised("1.1.1.1", &junk).is_err(), "junk scope lines must not let a public target through");

        // A public target passes ONLY when explicitly in scope.
        let scoped = parse_scope("8.8.8.8\n*.example.com\n");
        assert!(authorised("8.8.8.8", &scoped).is_ok());
        assert!(authorised("1.1.1.1", &scoped).is_err(), "a target not listed stays refused");
    }
}
