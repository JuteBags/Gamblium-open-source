//! An agent's permission question as a Windows dialog on top of every window, like UAC (owner,
//! Nov 29 2026: "why does it open in a tab and not pop up like a normal UAC prompt?"). Started by
//! the helper or gamblium-cli as `gamblium permit-ask <what>`, its own process; the question's
//! wording comes from the question Gamblium wrote down (permit.rs), never from the command line,
//! so a program cannot start a dialog that says something else. The person's click is the answer.

use serde_json::Value;

/// (minutes, button text); 0 is "Don't allow".
const ANSWERS: [(i64, &str); 6] = [
    (30, "Allow for 30 minutes"),
    (60, "Allow for 1 hour"),
    (120, "Allow for 2 hours"),
    (360, "Allow for 6 hours"),
    (-1, "Always allow\nDon't ask again (change it in Settings > Agents)"),
    (0, "Don't allow"),
];

/// What the dialog says for a question: (main line, details).
pub fn wording(what: &str, command: &str, profile: &str) -> (String, String) {
    if what == "person" {
        (
            format!("An agent wants to work in your window \u{201c}{profile}\u{201d}"),
            "It could read its pages and act in them with your sign-ins (your accounts, your organisation's).".into(),
        )
    } else if let Some(rest) = what.strip_prefix("logins:") {
        let site = rest.split('|').next().unwrap_or(rest);
        (
            format!("An agent wants to sign in to {site} with your saved login"),
            format!("Gamblium types it into the site's own page in \u{201c}{profile}\u{201d}; the agent never sees it."),
        )
    } else if what == "logins" {
        ("An agent wants to use your saved logins".into(), format!("From \u{201c}{profile}\u{201d}."))
    } else {
        ("An agent wants to change Gamblium's settings".into(), format!("{command}, from \u{201c}{profile}\u{201d}."))
    }
}

/// The latest open question for `what`: (command, profile).
pub fn pending(state: &Value, what: &str, now: u64) -> Option<(String, String)> {
    crate::permit::asks(state, now)
        .into_iter()
        .rev()
        .find(|a| a["what"] == what)
        .map(|a| (a["command"].as_str().unwrap_or("").to_owned(), a["profile"].as_str().unwrap_or("an agent").to_owned()))
}

/// `gamblium permit-ask <what>`: shows the open question and records the answer. Ok(false): no
/// dialog could be shown (the caller then shows the question page instead).
pub fn permit_ask(what: &str) -> Result<bool, String> {
    let now = crate::permit::now();
    let state = crate::permit::load();
    let Some((command, profile)) = pending(&state, what, now) else { return Ok(true) }; // answered meanwhile
    let (main, details) = wording(what, &command, &profile);
    let Some(minutes) = win::ask(what, &main, &details)? else { return Ok(true) };
    let mut state = crate::permit::load();
    if minutes != 0 {
        crate::permit::grant(&mut state, what, minutes, crate::permit::now())?;
    } else {
        // "Don't allow": the question is settled, no yes kept.
        state["asks"] = serde_json::json!(crate::permit::asks(&state, now).into_iter().filter(|a| a["what"] != what).collect::<Vec<_>>());
    }
    crate::permit::save(&state)?;
    Ok(true)
}

/// Starts the dialog for `what` in its own process (it must outlive the helper's message). False
/// when it could not be started: show the question page instead.
pub fn start(what: &str) -> bool {
    let Ok(me) = std::env::current_exe() else { return false };
    let me = me.with_file_name("gamblium.exe");
    me.is_file() && crate::launch::spawn_outliving(&me, &["permit-ask".into(), what.into()]).is_ok()
}

#[cfg(not(windows))]
mod win {
    pub fn ask(_what: &str, _main: &str, _details: &str) -> Result<Option<i64>, String> {
        Err("no dialog here".into())
    }
}

#[cfg(windows)]
mod win {
    use super::ANSWERS;
    use windows_sys::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS, HWND, LPARAM, S_OK, WPARAM};
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::System::Threading::CreateMutexW;
    use windows_sys::Win32::UI::Controls::*;
    use windows_sys::Win32::UI::HiDpi::{SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};
    use std::sync::atomic::{AtomicI32, Ordering};
    use std::sync::Mutex;
    use windows_sys::Win32::UI::WindowsAndMessaging::{FlashWindow, SendMessageW, SetForegroundWindow, SetWindowPos, HWND_TOPMOST, IDCANCEL, SWP_NOMOVE, SWP_NOSIZE, WM_USER};

    /// Seconds before an unanswered dialog goes away (nothing granted; the agent may ask again).
    const WAIT_S: i32 = 300;
    const FIRST: i32 = 3000;
    static SHOWN: AtomicI32 = AtomicI32::new(-1);
    static FOOTER: Mutex<Vec<u16>> = Mutex::new(Vec::new());

    /// The footer for `left` seconds to go, counting down like the link chooser's.
    fn footer(left: i32) -> String {
        let (m, s) = (left / 60, left % 60);
        format!("Closes in {m}:{s:02} without allowing anything. Cancel allows nothing.")
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(Some(0)).collect()
    }

    unsafe extern "system" fn callback(hwnd: HWND, msg: i32, wparam: WPARAM, _lparam: LPARAM, _data: isize) -> i32 {
        if msg == TDN_CREATED {
            // On top of every window like UAC; in front if Windows lets it, else it flashes.
            SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE);
            if SetForegroundWindow(hwnd) == 0 {
                FlashWindow(hwnd, 1);
            }
        } else if msg == TDN_TIMER {
            let left = (WAIT_S - (wparam as i32) / 1000).max(0);
            if left == 0 {
                SendMessageW(hwnd, (WM_USER + 102) as u32, IDCANCEL as usize, 0); // TDM_CLICK_BUTTON
            } else if SHOWN.swap(left, Ordering::Relaxed) != left {
                if let Ok(mut f) = FOOTER.lock() {
                    *f = wide(&footer(left));
                    SendMessageW(hwnd, (WM_USER + 108) as u32, TDE_FOOTER as usize, f.as_ptr() as isize); // TDM_SET_ELEMENT_TEXT
                }
            }
        }
        S_OK
    }

    /// The answer in minutes, None when closed or timed out. Err when no dialog could be shown.
    pub fn ask(what: &str, main: &str, details: &str) -> Result<Option<i64>, String> {
        // One dialog per question at a time.
        let name = wide(&format!("Local\\GambliumPermit-{}", what.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '_' }).collect::<String>()));
        let _mutex = unsafe { CreateMutexW(std::ptr::null(), 0, name.as_ptr()) };
        if unsafe { GetLastError() } == ERROR_ALREADY_EXISTS {
            return Ok(None);
        }
        let texts: Vec<(i32, Vec<u16>)> = ANSWERS.iter().enumerate().map(|(i, (_, t))| (FIRST + i as i32, wide(t))).collect();
        let buttons: Vec<TASKDIALOG_BUTTON> = texts.iter().map(|(n, t)| TASKDIALOG_BUTTON { nButtonID: *n, pszButtonText: t.as_ptr() }).collect();
        // The link chooser's look (gamblium-app.exe --link): Gamblium's own icon and name, a Cancel.
        let title = wide("Gamblium");
        let main_w = wide(main);
        let content = wide(details);
        *FOOTER.lock().unwrap() = wide(&footer(WAIT_S));
        let footer_ptr = FOOTER.lock().unwrap().as_ptr();
        unsafe {
            SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
            let mut c: TASKDIALOGCONFIG = std::mem::zeroed();
            c.cbSize = std::mem::size_of::<TASKDIALOGCONFIG>() as u32;
            c.hInstance = GetModuleHandleW(std::ptr::null());
            c.dwFlags = TDF_USE_COMMAND_LINKS | TDF_CALLBACK_TIMER | TDF_ALLOW_DIALOG_CANCELLATION;
            c.pszWindowTitle = title.as_ptr();
            c.dwCommonButtons = TDCBF_CANCEL_BUTTON;
            c.Anonymous1.pszMainIcon = 1 as _; // the program's own icon (resource 1), as the link chooser
            c.pszMainInstruction = main_w.as_ptr();
            c.pszContent = content.as_ptr();
            c.cButtons = buttons.len() as u32;
            c.pButtons = buttons.as_ptr();
            c.nDefaultButton = FIRST + ANSWERS.len() as i32 - 1; // Enter: Don't allow
            c.pszFooter = footer_ptr;
            c.pfCallback = Some(callback);
            let mut pressed = 0i32;
            let hr = TaskDialogIndirect(&c, &mut pressed, std::ptr::null_mut(), std::ptr::null_mut());
            if hr != S_OK {
                return Err(format!("no dialog could be shown ({hr:#x})"));
            }
            let i = pressed - FIRST;
            Ok((0..ANSWERS.len() as i32).contains(&i).then(|| ANSWERS[i as usize].0))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_wording_comes_from_the_question_written_down() {
        let mut state = serde_json::json!({});
        let now = crate::permit::now();
        crate::permit::ask(&mut state, "person", "agent commands", "Work", now).unwrap();
        let (command, profile) = pending(&state, "person", now).unwrap();
        let (main, _) = wording("person", &command, &profile);
        assert!(main.contains("\u{201c}Work\u{201d}"));
        assert!(pending(&state, "settings", now).is_none());
        assert!(wording("logins:github.com|ab12", "login github.com", "x").0.contains("sign in to github.com"));
        assert!(ANSWERS.iter().all(|(m, _)| crate::permit::CHOICES.contains(m)));
    }
}
