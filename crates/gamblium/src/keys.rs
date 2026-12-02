//! The browser's own tools that no extension can open (owner, Nov 30 2026: "Inspect and More
//! tools don't work"): Developer tools, Inspect, the console and the browser's task manager. The
//! menu asks the helper, and the helper presses the browser's own shortcut for the person, the
//! way they would. Only those four, only into a window of the browser that asked, and only while
//! that window is the one in front (the person just clicked in it): never into another program.

/// (name, keys as virtual-key codes). Ctrl 0x11, Shift 0x10, Esc 0x1B.
const SHORTCUTS: [(&str, &[u16]); 4] = [
    ("devtools", &[0x11, 0x10, b'I' as u16]),
    ("inspect", &[0x11, 0x10, b'C' as u16]),
    ("console", &[0x11, 0x10, b'J' as u16]),
    ("task-manager", &[0x10, 0x1B]),
];

pub fn keys_of(what: &str) -> Option<&'static [u16]> {
    SHORTCUTS.iter().find(|(n, _)| *n == what).map(|(_, k)| *k)
}

/// Presses the shortcut for `what` in the browser `pid`, once its window is in front. `after_ms`:
/// a wait first (the menu's popup closing), at most 1 s; the window has 2 s more to come forward.
pub fn press(pid: u32, what: &str, after_ms: u64) -> Result<(), String> {
    let keys = keys_of(what).ok_or("not one of the browser's tools")?;
    std::thread::sleep(std::time::Duration::from_millis(after_ms.min(1000)));
    for _ in 0..20 {
        if win::front_is(pid) {
            return win::send(keys);
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
    Err("the browser's window is not in front: press the keys on the page".into())
}

#[cfg(windows)]
mod win {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP};
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetClassNameW, GetForegroundWindow, GetWindowThreadProcessId};

    /// The window in front belongs to this browser (one of its own windows, not a page's popup in
    /// another program).
    pub fn front_is(pid: u32) -> bool {
        unsafe {
            let h = GetForegroundWindow();
            if h.is_null() {
                return false;
            }
            let mut owner = 0u32;
            GetWindowThreadProcessId(h, &mut owner);
            let mut name = [0u16; 64];
            let n = GetClassNameW(h, name.as_mut_ptr(), 64) as usize;
            owner == pid && String::from_utf16_lossy(&name[..n]) == "Chrome_WidgetWin_1"
        }
    }

    fn key(vk: u16, up: bool) -> INPUT {
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: if up { KEYEVENTF_KEYUP } else { 0 }, time: 0, dwExtraInfo: 0 } },
        }
    }

    /// Down in order, up in reverse: one press of the combination.
    pub fn send(keys: &[u16]) -> Result<(), String> {
        let mut all: Vec<INPUT> = keys.iter().map(|&k| key(k, false)).collect();
        all.extend(keys.iter().rev().map(|&k| key(k, true)));
        let sent = unsafe { SendInput(all.len() as u32, all.as_ptr(), std::mem::size_of::<INPUT>() as i32) };
        if sent as usize == all.len() {
            Ok(())
        } else {
            Err("Windows did not take the keys (a window running as administrator is in front?)".into())
        }
    }
}

#[cfg(not(windows))]
mod win {
    pub fn front_is(_pid: u32) -> bool {
        false
    }
    pub fn send(_keys: &[u16]) -> Result<(), String> {
        Err("not on this system".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_browsers_own_tools_are_pressed() {
        assert_eq!(keys_of("devtools"), Some(&[0x11u16, 0x10, b'I' as u16][..]));
        assert_eq!(keys_of("inspect").unwrap()[2], b'C' as u16);
        assert!(keys_of("alt-f4").is_none() && keys_of("").is_none());
        // A browser that is not in front gets nothing (pid 0 owns no window).
        assert!(press(0, "devtools", 0).is_err());
    }
}
