//! A desktop (and Start menu) shortcut for one session, so a double-click opens it (issue #6,
//! Dec 18 2026). The shortcut runs `gamblium-app.exe --session #<id>` (no console window); the id
//! never changes, so a renamed session's shortcut still works, and is renamed with it. Personal's
//! runs `gamblium-app.exe --main`. A deleted session takes its shortcuts with it.
//!
//! What was made is written down in `Gamblium\shortcuts.json` ({ "<id>" | "default": [paths] }), so
//! rename and delete touch only our own files, never one the person made or moved.

use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};

/// Where the list of made shortcuts is kept.
fn store() -> Option<PathBuf> {
    std::env::var_os("LOCALAPPDATA").map(|d| PathBuf::from(d).join("Gamblium").join("shortcuts.json"))
}

fn load() -> Value {
    store().and_then(|f| fs::read_to_string(f).ok()).and_then(|t| serde_json::from_str(&t).ok()).filter(Value::is_object).unwrap_or_else(|| json!({}))
}

fn save(v: &Value) -> Result<(), String> {
    let f = store().ok_or("LOCALAPPDATA is not set")?;
    if let Some(d) = f.parent() {
        fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    fs::write(&f, serde_json::to_string_pretty(v).unwrap_or_default()).map_err(|e| e.to_string())
}

/// The shortcut's file name for a session: "Work - Gamblium.lnk". Characters Windows refuses in a
/// file name become "_".
pub fn file_name(label: &str) -> String {
    let clean: String = label.chars().map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { '_' } else { c }).collect();
    let clean = clean.trim().trim_end_matches('.').trim();
    let clean = if clean.is_empty() { "Session" } else { clean };
    format!("{clean} - Gamblium.lnk")
}

/// The PowerShell that writes one shortcut.
pub fn script(lnk: &Path, target: &Path, args: &str, icon: &Path, label: &str) -> String {
    let q = |s: &str| format!("'{}'", s.replace('\'', "''"));
    let workdir = target.parent().map(|p| p.to_string_lossy().into_owned()).unwrap_or_default();
    format!(
        "$s = (New-Object -ComObject WScript.Shell).CreateShortcut({}); $s.TargetPath = {}; $s.Arguments = {}; $s.IconLocation = {}; \
         $s.WorkingDirectory = {}; $s.Description = {}; $s.Save()",
        q(&lnk.to_string_lossy()),
        q(&target.to_string_lossy()),
        q(args),
        q(&icon.to_string_lossy()),
        q(&workdir),
        q(&format!("Opens {label} in Gamblium")),
    )
}

fn powershell(script: &str) -> Result<String, String> {
    let mut cmd = std::process::Command::new("powershell.exe");
    // UTF-8 out, or a folder with a letter such as "é" in its path is not found.
    cmd.args(["-NoProfile", "-NonInteractive", "-Command", &format!("[Console]::OutputEncoding = [Text.Encoding]::UTF8; {script}")]);
    let out = crate::launch::no_console_window(&mut cmd).output().map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_owned());
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_owned())
}

/// The person's Desktop and Start-menu Programs folders (either may live in OneDrive).
fn folders(desktop: bool, start_menu: bool) -> Result<Vec<PathBuf>, String> {
    let out = powershell("[Environment]::GetFolderPath('Desktop'); [Environment]::GetFolderPath('Programs')")?;
    let mut lines = out.lines().map(|l| PathBuf::from(l.trim()));
    let (d, p) = (lines.next(), lines.next());
    Ok([(desktop, d), (start_menu, p)].into_iter().filter_map(|(want, f)| f.filter(|f| want && f.is_dir())).collect())
}

/// Makes the shortcuts of one session. `key`: its id, or "default" for Personal; `label`: its
/// name; `args`: what gamblium-app.exe is started with.
pub fn make(key: &str, label: &str, args: &str, desktop: bool, start_menu: bool) -> Result<Value, String> {
    let me = std::env::current_exe().map_err(|e| e.to_string())?;
    let target = me.with_file_name("gamblium-app.exe");
    if !target.is_file() {
        return Err(format!("{} is missing: install Gamblium first", target.display()));
    }
    let ico = me.with_file_name("gamblium.ico");
    let icon = if ico.is_file() { ico } else { target.clone() };
    let mut made = Vec::new();
    for folder in folders(desktop, start_menu)? {
        let lnk = folder.join(file_name(label));
        powershell(&script(&lnk, &target, args, &icon, label))?;
        made.push(lnk);
    }
    if made.is_empty() {
        return Err("no Desktop or Start menu folder was found".into());
    }
    let mut all = load();
    let mut list: Vec<String> = paths(&all, key).into_iter().filter(|p| Path::new(p).is_file()).collect();
    for m in &made {
        let m = m.to_string_lossy().into_owned();
        if !list.contains(&m) {
            list.push(m);
        }
    }
    all[key] = json!(list);
    save(&all)?;
    Ok(json!({ "ok": true, "shortcuts": made }))
}

fn paths(all: &Value, key: &str) -> Vec<String> {
    all[key].as_array().into_iter().flatten().filter_map(|p| p.as_str().map(str::to_owned)).collect()
}

/// The session's shortcuts that are still there.
pub fn of(key: &str) -> Vec<String> {
    paths(&load(), key).into_iter().filter(|p| Path::new(p).is_file()).collect()
}

/// Removes the session's shortcuts (the ones Gamblium made); answers how many went.
pub fn remove(key: &str) -> usize {
    let mut all = load();
    let gone = paths(&all, key).iter().filter(|p| fs::remove_file(p).is_ok()).count();
    if let Some(o) = all.as_object_mut() {
        o.remove(key);
    }
    let _ = save(&all);
    gone
}

/// How many session shortcuts are there, of every session.
pub fn count() -> usize {
    load().as_object().map_or(0, |o| o.keys().map(|k| of(k).len()).sum())
}

/// Removes every session's shortcuts (uninstall); answers how many went.
pub fn remove_all() -> usize {
    let keys: Vec<String> = load().as_object().map(|o| o.keys().cloned().collect()).unwrap_or_default();
    keys.iter().map(|k| remove(k)).sum()
}

/// A renamed session's shortcuts take the new name (they keep working either way, by id).
pub fn renamed(key: &str, label: &str) {
    let mut all = load();
    let mut list = Vec::new();
    for p in paths(&all, key) {
        let old = PathBuf::from(&p);
        if !old.is_file() {
            continue;
        }
        let new = old.with_file_name(file_name(label));
        let kept = if new != old && !new.exists() && fs::rename(&old, &new).is_ok() { new } else { old };
        list.push(kept.to_string_lossy().into_owned());
    }
    if list.is_empty() {
        return;
    }
    all[key] = json!(list);
    let _ = save(&all);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_shortcut_is_named_after_its_session_and_never_an_invalid_file_name() {
        assert_eq!(file_name("Work"), "Work - Gamblium.lnk");
        assert_eq!(file_name("a/b: c?"), "a_b_ c_ - Gamblium.lnk");
        assert_eq!(file_name("  ..  "), "Session - Gamblium.lnk");
        assert_eq!(file_name("my work."), "my work - Gamblium.lnk");
    }

    #[test]
    fn the_script_quotes_every_value_and_passes_the_id() {
        let s = script(Path::new(r"C:\Users\O'Neil\Desktop\Work - Gamblium.lnk"), Path::new(r"C:\a\gamblium-app.exe"), "--session #k3f9qa", Path::new(r"C:\a\gamblium.ico"), "O'Neil's work");
        assert!(s.contains(r"CreateShortcut('C:\Users\O''Neil\Desktop\Work - Gamblium.lnk')"));
        assert!(s.contains("$s.Arguments = '--session #k3f9qa'"));
        assert!(s.contains("$s.WorkingDirectory = 'C:\\a'"));
        assert!(s.contains("Opens O''Neil''s work in Gamblium"));
    }
}
