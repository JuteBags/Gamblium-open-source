//! The gamblium-cli skill put where an AI agent finds it (owner, Nov 29 2026: "add the Gamblium
//! skill to your agent" in Settings > Agents, a drop-down of the agents installed, and a download of
//! it as one Markdown file). Each agent reads skills from a folder of its own under the user's home;
//! the skill is copied there as `gamblium-cli/` (SKILL.md and references/). Only these known
//! places are written, never a path a page names.

use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};

pub const SKILL: &str = "gamblium-cli";

/// (id, name, the agent's own folder under home, its skills folder under home)
const TARGETS: [(&str, &str, &str, &str); 7] = [
    ("claude", "Claude Code", ".claude", ".claude/skills"),
    ("codex", "Codex", ".codex", ".codex/skills"),
    ("cursor", "Cursor", ".cursor", ".cursor/skills"),
    ("opencode", "OpenCode", ".config/opencode", ".config/opencode/skill"),
    ("gemini", "Gemini CLI", ".gemini", ".gemini/skills"),
    ("copilot", "GitHub Copilot CLI", ".copilot", ".copilot/skills"),
    ("agents", "Any agent that reads ~/.agents/skills", ".agents", ".agents/skills"),
];

fn home() -> Option<PathBuf> {
    std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from)
}

/// The skill as shipped: `skills/gamblium-cli` beside the extension (installed or a checkout).
pub fn source() -> Option<PathBuf> {
    crate::launch::find_home().map(|h| h.join("skills").join(SKILL)).filter(|d| d.join("SKILL.md").is_file())
}

fn under(home: &Path, rel: &str) -> PathBuf {
    rel.split('/').fold(home.to_path_buf(), |p, part| p.join(part))
}

/// Every agent this knows, whether it is installed here (its folder exists) and whether the skill
/// is already in it.
pub fn targets_in(home: &Path) -> Vec<Value> {
    TARGETS
        .iter()
        .map(|(id, name, root, skills)| {
            let dir = under(home, skills).join(SKILL);
            json!({
                "id": id, "name": name,
                "found": under(home, root).is_dir(),
                "installed": dir.join("SKILL.md").is_file(),
                "folder": dir.display().to_string(),
            })
        })
        .collect()
}

pub fn targets() -> Result<Value, String> {
    let home = home().ok_or("the home folder is not known")?;
    Ok(json!({ "ok": true, "targets": targets_in(&home), "skill": source().is_some() }))
}

/// Copies the skill into one agent's skills folder (replacing an older copy of it).
pub fn install_in(home: &Path, src: &Path, id: &str) -> Result<Value, String> {
    let (_, name, _, skills) = TARGETS.iter().find(|t| t.0 == id).ok_or("unknown agent")?;
    let dest = under(home, skills).join(SKILL);
    let staged = dest.with_file_name(format!("{SKILL}.new"));
    let _ = fs::remove_dir_all(&staged);
    fs::create_dir_all(staged.parent().unwrap()).map_err(|e| e.to_string())?;
    let files = crate::install::copy_tree(src, &staged).map_err(|e| e.to_string())?;
    if dest.is_dir() {
        fs::remove_dir_all(&dest).map_err(|e| format!("{}: {e}", dest.display()))?;
    }
    fs::rename(&staged, &dest).map_err(|e| e.to_string())?;
    Ok(json!({ "ok": true, "agent": name, "folder": dest.display().to_string(), "files": files }))
}

pub fn install(id: &str) -> Result<Value, String> {
    let home = home().ok_or("the home folder is not known")?;
    let src = source().ok_or("the skill is not in this Gamblium (skills/gamblium-cli): reinstall Gamblium")?;
    install_in(&home, &src, id)
}

/// The skill as one Markdown file: SKILL.md, then each reference under its own heading, with the
/// links between them turned into links inside the file.
pub fn bundle_of(src: &Path) -> Result<String, String> {
    let mut out = fs::read_to_string(src.join("SKILL.md")).map_err(|e| e.to_string())?;
    let mut refs: Vec<PathBuf> = fs::read_dir(src.join("references")).map(|d| d.filter_map(|e| e.ok()).map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "md")).collect()).unwrap_or_default();
    refs.sort();
    for p in &refs {
        let file = p.file_name().unwrap().to_string_lossy().into_owned();
        let anchor = file.trim_end_matches(".md");
        out = out.replace(&format!("(references/{file})"), &format!("(#{anchor})"));
    }
    for p in &refs {
        let file = p.file_name().unwrap().to_string_lossy().into_owned();
        let anchor = file.trim_end_matches(".md");
        let body = fs::read_to_string(p).map_err(|e| e.to_string())?;
        out.push_str(&format!("\n\n---\n\n<a id=\"{anchor}\"></a>\n\n<!-- references/{file} -->\n\n{}\n", body.trim()));
    }
    Ok(out)
}

pub fn bundle() -> Result<Value, String> {
    let src = source().ok_or("the skill is not in this Gamblium (skills/gamblium-cli): reinstall Gamblium")?;
    Ok(json!({ "ok": true, "name": format!("{SKILL}.md"), "text": bundle_of(&src)? }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn found_agents_get_the_skill_and_the_bundle_is_one_file() {
        let base = std::env::temp_dir().join(format!("gamblium-skill-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let home = base.join("home");
        let src = base.join("src");
        fs::create_dir_all(home.join(".claude")).unwrap();
        fs::create_dir_all(src.join("references")).unwrap();
        fs::write(src.join("SKILL.md"), "---\nname: gamblium-cli\n---\nSee [commands](references/commands.md).").unwrap();
        fs::write(src.join("references").join("commands.md"), "# Commands\nopen").unwrap();

        let t = targets_in(&home);
        let claude = t.iter().find(|x| x["id"] == "claude").unwrap();
        assert_eq!(claude["found"], true);
        assert_eq!(claude["installed"], false);
        assert_eq!(t.iter().find(|x| x["id"] == "codex").unwrap()["found"], false);

        install_in(&home, &src, "claude").unwrap();
        assert!(home.join(".claude").join("skills").join("gamblium-cli").join("references").join("commands.md").is_file());
        assert_eq!(targets_in(&home).iter().find(|x| x["id"] == "claude").unwrap()["installed"], true);
        install_in(&home, &src, "claude").unwrap(); // again: replaced, not nested
        assert!(!home.join(".claude").join("skills").join("gamblium-cli").join("gamblium-cli").exists());
        assert!(install_in(&home, &src, "../evil").is_err());

        let one = bundle_of(&src).unwrap();
        assert!(one.contains("(#commands)") && one.contains("<a id=\"commands\"></a>") && one.contains("# Commands"));
        fs::remove_dir_all(&base).unwrap();
    }
}
