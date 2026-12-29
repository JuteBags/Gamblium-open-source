//! Process-tree sampling for a Chromium-family browser.
//!
//! Finds every root process of the browser (by exe name, optionally narrowed by
//! a marker in its command line such as the user-data-dir), takes all its
//! descendants, and reads CPU time and memory counters for each one.

use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::ffi::OsString;
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};

#[derive(Clone, Debug, Serialize)]
pub struct Proc {
    pub pid: u32,
    pub ppid: u32,
    /// browser, renderer, extension, gpu, utility:<Service>, crashpad-handler, ...
    pub kind: String,
    /// Chromium's own number for a page process (`--renderer-client-id`). The
    /// extension sees the same number as a frame's processId, which is how a
    /// tab is matched to its process.
    pub client_id: Option<u32>,
    /// Kernel + user CPU time since the process started.
    pub cpu_ms: u64,
    pub ws: u64,
    pub private_ws: u64,
    pub commit: u64,
}

pub struct Sampler {
    sys: System,
    exe: String,
    marker: Option<String>,
    /// Only the tree under this browser process, if set.
    pub root: Option<u32>,
}

impl Sampler {
    pub fn new(exe: &str, marker: Option<String>) -> Self {
        Self { sys: System::new(), exe: exe.to_ascii_lowercase(), marker, root: None }
    }

    pub fn sample(&mut self) -> Vec<Proc> {
        // The command line is read once per process and then kept.
        self.sys.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing().with_cmd(UpdateKind::OnlyIfNotSet),
        );

        let mut children: HashMap<u32, Vec<u32>> = HashMap::new();
        let mut roots = Vec::new();
        for (pid, p) in self.sys.processes() {
            let pid = pid.as_u32();
            if let Some(pp) = p.parent() {
                children.entry(pp.as_u32()).or_default().push(pid);
            }
            let name = p.name().to_string_lossy().to_ascii_lowercase();
            if name != self.exe {
                continue;
            }
            let hit = match &self.marker {
                None => true,
                Some(m) => p.cmd().iter().any(|a| a.to_string_lossy().contains(m.as_str())),
            };
            if hit {
                roots.push(pid);
            }
        }
        if let Some(root) = self.root {
            roots.retain(|p| *p == root);
        }

        let mut seen = HashSet::new();
        let mut stack = roots;
        while let Some(pid) = stack.pop() {
            if !seen.insert(pid) {
                continue;
            }
            if let Some(kids) = children.get(&pid) {
                stack.extend(kids.iter().copied());
            }
        }

        let mut out = Vec::with_capacity(seen.len());
        for pid in seen {
            let Some(p) = self.sys.process(sysinfo::Pid::from_u32(pid)) else { continue };
            let Some(c) = os::counters(pid) else { continue };
            out.push(Proc {
                pid,
                ppid: p.parent().map(|x| x.as_u32()).unwrap_or(0),
                // A child that is not the browser's own exe (our helper, its
                // launcher, a download opened from the browser) is not a browser process.
                kind: if p.name().to_string_lossy().eq_ignore_ascii_case(&self.exe) {
                    classify(p.cmd())
                } else {
                    "other".into()
                },
                client_id: client_id(p.cmd()),
                cpu_ms: c.cpu_ms,
                ws: c.ws,
                private_ws: c.private_ws,
                commit: c.commit,
            });
        }
        out.sort_by_key(|p| p.pid);
        out
    }
}

/// The `--renderer-client-id=N` of a page process.
pub fn client_id(cmd: &[OsString]) -> Option<u32> {
    cmd.iter().find_map(|a| a.to_string_lossy().strip_prefix("--renderer-client-id=").and_then(|v| v.parse().ok()))
}

/// The browser process that started us, found by walking up our parents.
/// Used by the native-messaging host to report on its own browser only.
pub fn browser_ancestor(exe: &str) -> Option<u32> {
    let mut sys = System::new();
    sys.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing().with_cmd(UpdateKind::Always),
    );
    let mut pid = sysinfo::Pid::from_u32(std::process::id());
    for _ in 0..8 {
        let parent = sys.process(pid)?.parent()?;
        let p = sys.process(parent)?;
        if p.name().to_string_lossy().eq_ignore_ascii_case(exe) && classify(p.cmd()) == "browser" {
            return Some(parent.as_u32());
        }
        pid = parent;
    }
    None
}

/// Chromium marks every child process with `--type=`; the browser process has none.
pub fn classify(cmd: &[OsString]) -> String {
    let args: Vec<String> = cmd.iter().map(|a| a.to_string_lossy().into_owned()).collect();
    let find = |prefix: &str| args.iter().find_map(|a| a.strip_prefix(prefix).map(str::to_owned));
    match find("--type=").as_deref() {
        None => "browser".into(),
        Some("renderer") => {
            if args.iter().any(|a| a == "--extension-process") { "extension".into() } else { "renderer".into() }
        }
        Some("gpu-process") => "gpu".into(),
        Some("utility") => match find("--utility-sub-type=") {
            Some(sub) => format!("utility:{}", sub.rsplit('.').next().unwrap_or(&sub)),
            None => "utility".into(),
        },
        Some(other) => other.to_owned(),
    }
}

/// Every running main (browser) process of `exe`, with its profile folder.
/// `None` means the default folder, i.e. the user's real profile.
pub fn browsers(exe: &str) -> Vec<(u32, Option<String>)> {
    if let Some(seen) = LOOK.with(|l| l.borrow().as_ref().filter(|(e, _)| e.eq_ignore_ascii_case(exe)).map(|(_, b)| b.clone())) {
        return seen;
    }
    let sys = named_with_cmd(exe);
    sys.processes()
        .iter()
        .filter(|(_, p)| p.name().to_string_lossy().eq_ignore_ascii_case(exe) && classify(p.cmd()) == "browser")
        .map(|(pid, p)| (pid.as_u32(), profile_of(p.cmd())))
        .collect()
}

type Look = Option<(String, Vec<(u32, Option<String>)>)>;
thread_local! {
    static LOOK: std::cell::RefCell<Look> = const { std::cell::RefCell::new(None) };
}

/// While it is held, `browsers` answers this thread from one look: for reading a list, never around
/// anything that starts or stops a browser.
pub struct OneLook;
pub fn one_look(exe: &str) -> OneLook {
    let seen = browsers(exe);
    LOOK.with(|l| *l.borrow_mut() = Some((exe.to_owned(), seen)));
    OneLook
}
impl Drop for OneLook {
    fn drop(&mut self) {
        LOOK.with(|l| *l.borrow_mut() = None);
    }
}

/// Every process by name, and the command lines of those called `exe` only. Opening each of a few
/// hundred processes for a command line nobody asked about was most of the time of every
/// `gamblium-cli` command (Dec 29 2026).
fn named_with_cmd(exe: &str) -> System {
    let mut sys = System::new();
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
    let ours: Vec<sysinfo::Pid> = sys.processes().iter().filter(|(_, p)| p.name().to_string_lossy().eq_ignore_ascii_case(exe)).map(|(pid, _)| *pid).collect();
    if !ours.is_empty() {
        sys.refresh_processes_specifics(ProcessesToUpdate::Some(&ours), true, ProcessRefreshKind::nothing().with_cmd(UpdateKind::Always));
    }
    sys
}

/// The `--user-data-dir` of a command line. Chromium keeps the last one (review 7, E1).
fn profile_of(cmd: &[OsString]) -> Option<String> {
    cmd.iter()
        .map(|a| a.to_string_lossy().into_owned())
        .filter_map(|a| a.get(..16).filter(|p| p.eq_ignore_ascii_case("--user-data-dir=")).map(|_| a[16..].trim_matches('"').to_owned()))
        .last()
}

/// The program file of a running process.
pub fn exe_of(pid: u32) -> Option<std::path::PathBuf> {
    let mut sys = System::new();
    let p = sysinfo::Pid::from_u32(pid);
    sys.refresh_processes_specifics(ProcessesToUpdate::Some(&[p]), true, ProcessRefreshKind::nothing().with_exe(UpdateKind::Always));
    sys.process(p).and_then(|p| p.exe()).map(|e| e.to_path_buf())
}

/// Stops a process and the processes it started, directly through Windows (no `taskkill` program:
/// a burst of hidden kill programs is what antivirus guessing scores as malware; owner, Nov 20 2026).
pub fn kill_tree(pid: u32) {
    let mut sys = System::new();
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
    let mut doomed = vec![sysinfo::Pid::from_u32(pid)];
    let mut i = 0;
    while i < doomed.len() {
        let parent = doomed[i];
        for (p, proc_) in sys.processes() {
            if proc_.parent() == Some(parent) && !doomed.contains(p) {
                doomed.push(*p);
            }
        }
        i += 1;
    }
    for p in doomed {
        if let Some(proc_) = sys.process(p) {
            proc_.kill();
        }
    }
}

pub fn is_running(pid: u32) -> bool {
    os::is_running(pid)
}

/// Is this process running, and is it `exe`? Asks Windows about the one process only.
pub fn is_running_as(pid: u32, exe: &str) -> bool {
    os::is_running(pid) && os::image_name(pid).is_some_and(|n| n.eq_ignore_ascii_case(exe))
}

/// True if a browser process of `exe` is running on this user-data-dir.
/// `None` means Brave's default location (no `--user-data-dir` switch).
pub fn browser_running(exe: &str, user_data_dir: Option<&std::path::Path>) -> bool {
    let tidy = |d: &str| d.to_ascii_lowercase().trim_end_matches('\\').to_owned();
    let want = user_data_dir.map(|d| tidy(&d.to_string_lossy()));
    browsers(exe).into_iter().any(|(_, dir)| dir.map(|d| tidy(&d)) == want)
}

pub struct Counters {
    pub cpu_ms: u64,
    pub ws: u64,
    pub private_ws: u64,
    pub commit: u64,
}

/// Physical memory the system could still hand out, in bytes.
pub fn system_available() -> u64 {
    os::system_available()
}

/// Stops every thread of a process. It keeps its memory and uses no CPU until thawed.
pub fn freeze(pid: u32) -> Result<(), String> {
    os::suspend_resume(pid, true)
}

/// Lets a frozen process run again.
pub fn thaw(pid: u32) -> Result<(), String> {
    os::suspend_resume(pid, false)
}

/// Asks Windows to move the process's memory out of RAM (compressed or to the
/// page file). It comes back page by page when the process touches it again.
pub fn trim(pid: u32) -> Result<(), String> {
    os::trim(pid)
}

/// Normal priority and no power throttling (EcoQoS) for a process the
/// browser runs as a background one. For the extension's process: at idle
/// priority it got almost no CPU while pages loaded, and its events arrived
/// seconds late (backend: with 15 tabs loading, the load queue held none;
/// raised, it held exactly as many as it should).
pub fn lift(pid: u32) -> Result<(), String> {
    os::lift(pid)
}

/// A page process's share of the CPU, as percent of one core (owner, Dec 18 2026: per-tab CPU
/// limit; Fable: hidden tabs only, a hard cap stutters sound and video). `None` lifts the limit.
///
/// Windows job objects with a hard CPU cap. A job is destroyed once nobody holds a handle to it,
/// and the helper is a new process per request, so a copy of the handle is left inside the page
/// process itself: the job lives exactly as long as that process, and the next request finds
/// it again by name (`Local\Gamblium-cpu-<pid>`) to change or lift the cap. A process cannot leave
/// a job; lifting sets "no limit" on it. Brave's own sandbox job stays outside (nested jobs).
pub fn cap(pid: u32, percent_of_core: Option<f64>) -> Result<(), String> {
    os::cap(pid, percent_of_core.map(|p| cpu_rate(p, cores())))
}

fn cores() -> u32 {
    std::thread::available_parallelism().map(|n| n.get() as u32).unwrap_or(1)
}

/// Job CPU rates are 1/100 of a percent of the WHOLE machine: 60% of one core on 12 threads is
/// 5% of the machine, rate 500.
pub fn cpu_rate(percent_of_core: f64, cores: u32) -> u32 {
    let r = (percent_of_core.clamp(1.0, 100.0) * 100.0 / cores.max(1) as f64).round() as u32;
    r.clamp(1, 10_000)
}

#[cfg(windows)]
mod os {
    use super::Counters;
    use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, ERROR_ACCESS_DENIED, FILETIME, HANDLE, WAIT_TIMEOUT};
    use windows_sys::Win32::System::ProcessStatus::{
        K32EmptyWorkingSet, K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS,
    };
    use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    use windows_sys::Win32::System::Threading::{
        GetProcessTimes, OpenProcess, ProcessPowerThrottling, QueryFullProcessImageNameW, WaitForSingleObject, PROCESS_SYNCHRONIZE, SetPriorityClass, SetProcessInformation,
        NORMAL_PRIORITY_CLASS, PROCESS_POWER_THROTTLING_CURRENT_VERSION, PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
        PROCESS_POWER_THROTTLING_STATE, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SET_INFORMATION, PROCESS_SET_QUOTA,
        PROCESS_SUSPEND_RESUME, PROCESS_VM_READ,
    };

    /// PROCESS_MEMORY_COUNTERS_EX2 (Windows 10 22H2 and later).
    #[repr(C)]
    #[derive(Default)]
    struct PmcEx2 {
        cb: u32,
        page_fault_count: u32,
        peak_working_set_size: usize,
        working_set_size: usize,
        quota_peak_paged_pool_usage: usize,
        quota_paged_pool_usage: usize,
        quota_peak_non_paged_pool_usage: usize,
        quota_non_paged_pool_usage: usize,
        pagefile_usage: usize,
        peak_pagefile_usage: usize,
        private_usage: usize,
        private_working_set_size: usize,
        shared_commit_usage: u64,
    }

    fn ft_ms(ft: &FILETIME) -> u64 {
        (((ft.dwHighDateTime as u64) << 32) | ft.dwLowDateTime as u64) / 10_000
    }

    pub fn counters(pid: u32) -> Option<Counters> {
        unsafe {
            let mut h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ, 0, pid);
            if h.is_null() {
                h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            }
            if h.is_null() {
                return None;
            }
            let zero = FILETIME { dwLowDateTime: 0, dwHighDateTime: 0 };
            let (mut created, mut exited, mut kernel, mut user) = (zero, zero, zero, zero);
            let times_ok = GetProcessTimes(h, &mut created, &mut exited, &mut kernel, &mut user) != 0;

            let mut pmc = PmcEx2::default();
            pmc.cb = std::mem::size_of::<PmcEx2>() as u32;
            let mem_ok =
                K32GetProcessMemoryInfo(h, &mut pmc as *mut PmcEx2 as *mut PROCESS_MEMORY_COUNTERS, pmc.cb) != 0;
            CloseHandle(h);
            if !times_ok || !mem_ok {
                return None;
            }
            Some(Counters {
                cpu_ms: ft_ms(&kernel) + ft_ms(&user),
                ws: pmc.working_set_size as u64,
                private_ws: pmc.private_working_set_size as u64,
                commit: pmc.private_usage as u64,
            })
        }
    }

    #[link(name = "ntdll")]
    extern "system" {
        fn NtSuspendProcess(handle: HANDLE) -> i32;
        fn NtResumeProcess(handle: HANDLE) -> i32;
    }

    pub fn suspend_resume(pid: u32, suspend: bool) -> Result<(), String> {
        unsafe {
            let h = OpenProcess(PROCESS_SUSPEND_RESUME, 0, pid);
            if h.is_null() {
                return Err(format!("cannot open process {pid}"));
            }
            let status = if suspend { NtSuspendProcess(h) } else { NtResumeProcess(h) };
            CloseHandle(h);
            if status < 0 {
                return Err(format!("NTSTATUS {status:#x} for process {pid}"));
            }
            Ok(())
        }
    }

    pub fn cap(pid: u32, rate: Option<u32>) -> Result<(), String> {
        use windows_sys::Win32::Foundation::{DuplicateHandle, DUPLICATE_SAME_ACCESS};
        use windows_sys::Win32::System::JobObjects::{
            AssignProcessToJobObject, CreateJobObjectW, OpenJobObjectW, SetInformationJobObject,
            JobObjectCpuRateControlInformation, JOBOBJECT_CPU_RATE_CONTROL_INFORMATION,
            JOB_OBJECT_CPU_RATE_CONTROL_ENABLE, JOB_OBJECT_CPU_RATE_CONTROL_HARD_CAP,
        };
        use windows_sys::Win32::System::Threading::{GetCurrentProcess, PROCESS_DUP_HANDLE, PROCESS_TERMINATE};
        const JOB_ALL: u32 = 0x1F_001F;
        let name: Vec<u16> = format!("Local\\Gamblium-cpu-{pid}").encode_utf16().chain(Some(0)).collect();
        unsafe {
            let mut job = OpenJobObjectW(JOB_ALL, 0, name.as_ptr());
            let fresh = job.is_null();
            if fresh {
                if rate.is_none() {
                    return Ok(()); // never limited
                }
                job = CreateJobObjectW(std::ptr::null(), name.as_ptr());
                if job.is_null() {
                    return Err(format!("could not make a CPU limit for process {pid}"));
                }
            }
            let mut info: JOBOBJECT_CPU_RATE_CONTROL_INFORMATION = std::mem::zeroed();
            if let Some(r) = rate {
                info.ControlFlags = JOB_OBJECT_CPU_RATE_CONTROL_ENABLE | JOB_OBJECT_CPU_RATE_CONTROL_HARD_CAP;
                info.Anonymous.CpuRate = r;
            }
            let set = SetInformationJobObject(job, JobObjectCpuRateControlInformation, &info as *const _ as *const core::ffi::c_void, std::mem::size_of::<JOBOBJECT_CPU_RATE_CONTROL_INFORMATION>() as u32) != 0;
            if !set {
                CloseHandle(job);
                return Err(format!("Windows refused the CPU limit for process {pid}"));
            }
            if fresh {
                let p = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE | PROCESS_DUP_HANDLE, 0, pid);
                if p.is_null() {
                    CloseHandle(job);
                    return Err(format!("cannot open process {pid}"));
                }
                let mut left: HANDLE = std::ptr::null_mut();
                let ok = AssignProcessToJobObject(job, p) != 0
                    && DuplicateHandle(GetCurrentProcess(), job, p, &mut left, 0, 0, DUPLICATE_SAME_ACCESS) != 0;
                CloseHandle(p);
                if !ok {
                    CloseHandle(job);
                    return Err(format!("could not limit process {pid}"));
                }
            }
            CloseHandle(job);
            Ok(())
        }
    }

    pub fn is_running(pid: u32) -> bool {
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE, 0, pid);
            if h.is_null() {
                // Refused: it is there, only not ours to open. Any other answer: no such process.
                return GetLastError() == ERROR_ACCESS_DENIED;
            }
            // An ended process can still be opened while somebody holds it; it is signalled then.
            let there = WaitForSingleObject(h, 0) == WAIT_TIMEOUT;
            CloseHandle(h);
            there
        }
    }

    /// The file name of a process's program.
    pub fn image_name(pid: u32) -> Option<String> {
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                return None;
            }
            let mut buf = [0u16; 1024];
            let mut len = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(h, 0, buf.as_mut_ptr(), &mut len) != 0;
            CloseHandle(h);
            ok.then(|| String::from_utf16_lossy(&buf[..len as usize]).rsplit('\\').next().unwrap_or_default().to_owned())
        }
    }

    pub fn trim(pid: u32) -> Result<(), String> {
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SET_QUOTA, 0, pid);
            if h.is_null() {
                return Err(format!("cannot open process {pid}"));
            }
            let ok = K32EmptyWorkingSet(h) != 0;
            CloseHandle(h);
            if ok { Ok(()) } else { Err(format!("could not trim process {pid}")) }
        }
    }

    pub fn lift(pid: u32) -> Result<(), String> {
        unsafe {
            let h = OpenProcess(PROCESS_SET_INFORMATION, 0, pid);
            if h.is_null() {
                return Err(format!("cannot open process {pid}"));
            }
            let prio = SetPriorityClass(h, NORMAL_PRIORITY_CLASS) != 0;
            // Execution speed throttling explicitly off (ControlMask set, StateMask clear).
            let state = PROCESS_POWER_THROTTLING_STATE {
                Version: PROCESS_POWER_THROTTLING_CURRENT_VERSION,
                ControlMask: PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
                StateMask: 0,
            };
            let eco = SetProcessInformation(
                h,
                ProcessPowerThrottling,
                &state as *const _ as *const core::ffi::c_void,
                std::mem::size_of::<PROCESS_POWER_THROTTLING_STATE>() as u32,
            ) != 0;
            CloseHandle(h);
            if prio && eco { Ok(()) } else { Err(format!("could not raise process {pid} (priority {prio}, power {eco})")) }
        }
    }

    pub fn system_available() -> u64 {
        unsafe {
            let mut m: MEMORYSTATUSEX = std::mem::zeroed();
            m.dwLength = std::mem::size_of::<MEMORYSTATUSEX>() as u32;
            if GlobalMemoryStatusEx(&mut m) != 0 { m.ullAvailPhys } else { 0 }
        }
    }
}

#[cfg(not(windows))]
mod os {
    use super::Counters;
    use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};
    fn one(pid: u32) -> System {
        let mut sys = System::new();
        sys.refresh_processes_specifics(ProcessesToUpdate::Some(&[Pid::from_u32(pid)]), true, ProcessRefreshKind::nothing());
        sys
    }
    pub fn is_running(pid: u32) -> bool {
        one(pid).process(Pid::from_u32(pid)).is_some()
    }
    pub fn image_name(pid: u32) -> Option<String> {
        one(pid).process(Pid::from_u32(pid)).map(|p| p.name().to_string_lossy().into_owned())
    }
    pub fn counters(_pid: u32) -> Option<Counters> {
        None
    }
    pub fn suspend_resume(_pid: u32, _suspend: bool) -> Result<(), String> {
        Err("only implemented on Windows".into())
    }
    pub fn cap(_pid: u32, _rate: Option<u32>) -> Result<(), String> {
        Err("CPU limits need Windows".into())
    }
    pub fn trim(_pid: u32) -> Result<(), String> {
        Err("only implemented on Windows".into())
    }
    pub fn lift(_pid: u32) -> Result<(), String> {
        Err("only implemented on Windows".into())
    }
    pub fn system_available() -> u64 {
        0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cmd(args: &[&str]) -> Vec<OsString> {
        args.iter().map(OsString::from).collect()
    }

    #[test]
    fn a_process_is_known_by_its_number_and_program() {
        let me = std::process::id();
        let mine = std::env::current_exe().unwrap().file_name().unwrap().to_string_lossy().into_owned();
        assert!(is_running(me));
        assert!(is_running_as(me, &mine));
        assert!(!is_running_as(me, "brave.exe"));
        assert!(!is_running(u32::MAX - 7));
    }

    #[test]
    fn the_last_profile_folder_counts() {
        assert_eq!(profile_of(&cmd(&["b.exe", "--user-data-dir=C:\\a", "--User-Data-Dir=\"C:\\b\""])), Some("C:\\b".into()));
        assert_eq!(profile_of(&cmd(&["b.exe", "--type=gpu-process"])), None);
    }

    #[test]
    fn classifies_chromium_process_types() {
        assert_eq!(classify(&cmd(&["brave.exe", "--user-data-dir=x"])), "browser");
        assert_eq!(classify(&cmd(&["brave.exe", "--type=renderer", "--lang=en"])), "renderer");
        assert_eq!(classify(&cmd(&["brave.exe", "--type=renderer", "--extension-process"])), "extension");
        assert_eq!(classify(&cmd(&["brave.exe", "--type=gpu-process"])), "gpu");
        assert_eq!(
            classify(&cmd(&["brave.exe", "--type=utility", "--utility-sub-type=network.mojom.NetworkService"])),
            "utility:NetworkService"
        );
        assert_eq!(classify(&cmd(&["brave.exe", "--type=utility"])), "utility");
        assert_eq!(classify(&cmd(&["brave.exe", "--type=crashpad-handler"])), "crashpad-handler");
        assert_eq!(client_id(&cmd(&["brave.exe", "--type=renderer", "--renderer-client-id=42"])), Some(42));
        assert_eq!(client_id(&cmd(&["brave.exe", "--type=gpu-process"])), None);
    }
}

#[cfg(test)]
mod cap_tests {
    #[test]
    fn rates_are_shares_of_the_whole_machine() {
        assert_eq!(super::cpu_rate(60.0, 12), 500);
        assert_eq!(super::cpu_rate(5.0, 12), 42);
        assert_eq!(super::cpu_rate(0.0, 12), 8); // at least 1% of a core
        assert_eq!(super::cpu_rate(100.0, 1), 10_000);
    }
}
