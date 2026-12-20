//! Finding skills on disk: Matt Pocock's skills and the `start` skill.
//!
//! Loom looks where the agents install skills, then in its own folder, where
//! it can fetch Matt's skills itself. The folders it finds are passed to Pi
//! with `--skill`, so Pi sees them even when they live outside Pi's own paths.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

/// A skill found on disk.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SkillInfo {
    pub name: String,
    pub description: String,
    /// `disable-model-invocation: true`: only an explicit `/skill:name` starts it.
    pub user_invoked: bool,
    /// The folder that holds `SKILL.md`.
    pub dir: PathBuf,
}

/// Where Loom keeps its own copy of the skills.
pub fn loom_home() -> PathBuf {
    if let Ok(dir) = std::env::var("LOOM_HOME") {
        return PathBuf::from(dir);
    }
    let base = std::env::var("XDG_DATA_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|_| home().join(".local").join("share"));
    base.join("loom")
}

pub fn home() -> PathBuf {
    std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("."))
}

/// The folder Loom clones `mattpocock/skills` into.
pub fn managed_matt_dir() -> PathBuf {
    loom_home().join("skills").join("mattpocock")
}

/// The folder Loom writes its bundled `start` skill into.
pub fn managed_start_dir() -> PathBuf {
    loom_home().join("skills").join("start")
}

/// Roots searched for skills, most specific first.
pub fn search_roots(project: &Path) -> Vec<PathBuf> {
    let h = home();
    vec![
        project.join(".pi").join("skills"),
        project.join(".agents").join("skills"),
        project.join(".claude").join("skills"),
        h.join(".pi").join("agent").join("skills"),
        h.join(".agents").join("skills"),
        h.join(".claude").join("skills"),
        h.join(".codex").join("skills"),
        loom_home().join("skills"),
    ]
}

/// Every skill under the given roots, first one found wins on a name clash.
pub fn discover(roots: &[PathBuf]) -> BTreeMap<String, SkillInfo> {
    let mut found = BTreeMap::new();
    for root in roots {
        walk(root, 0, &mut found);
    }
    found
}

fn walk(dir: &Path, depth: usize, found: &mut BTreeMap<String, SkillInfo>) {
    if depth > 5 {
        return;
    }
    let skill_md = dir.join("SKILL.md");
    if skill_md.is_file() {
        if let Some(info) = read_skill(&skill_md) {
            found.entry(info.name.clone()).or_insert(info);
        }
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut dirs: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_dir())
        .filter(|p| {
            let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
            !name.starts_with('.') && name != "node_modules"
        })
        .collect();
    dirs.sort();
    for d in dirs {
        walk(&d, depth + 1, found);
    }
}

/// Parse the front matter of a `SKILL.md`.
pub fn read_skill(path: &Path) -> Option<SkillInfo> {
    let text = fs::read_to_string(path).ok()?;
    let fm = parse_front_matter(&text)?;
    let name = fm.get("name")?.clone();
    Some(SkillInfo {
        description: fm.get("description").cloned().unwrap_or_default(),
        user_invoked: fm
            .get("disable-model-invocation")
            .map(|v| v == "true")
            .unwrap_or(false),
        dir: path.parent()?.to_path_buf(),
        name,
    })
}

/// A small YAML front-matter reader: top-level `key: value` lines only, which
/// is all the skill spec needs here.
pub fn parse_front_matter(text: &str) -> Option<BTreeMap<String, String>> {
    let mut lines = text.lines();
    if lines.next()?.trim() != "---" {
        return None;
    }
    let mut map = BTreeMap::new();
    for line in lines {
        if line.trim() == "---" {
            return Some(map);
        }
        if line.starts_with(' ') || line.starts_with('\t') {
            continue;
        }
        if let Some((k, v)) = line.split_once(':') {
            let v = v.trim();
            let v = v
                .strip_prefix('"')
                .and_then(|v| v.strip_suffix('"'))
                .or_else(|| v.strip_prefix('\'').and_then(|v| v.strip_suffix('\'')))
                .unwrap_or(v);
            map.insert(k.trim().to_string(), v.replace("\\\"", "\""));
        }
    }
    None
}

/// The skills the flow needs, by name.
pub const FLOW_SKILLS: [&str; 11] = [
    "setup-matt-pocock-skills",
    "grill-with-docs",
    "wayfinder",
    "prototype",
    "to-spec",
    "to-tickets",
    "implement",
    "tdd",
    "code-review",
    "diagnosing-bugs",
    "retro",
];

/// Names in [`FLOW_SKILLS`] that are not installed.
pub fn missing_flow_skills(found: &BTreeMap<String, SkillInfo>) -> Vec<&'static str> {
    FLOW_SKILLS
        .into_iter()
        .filter(|n| !found.contains_key(*n))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_front_matter() {
        let fm = parse_front_matter(
            "---\nname: to-spec\ndescription: \"Turn it into a spec: no interview.\"\ndisable-model-invocation: true\n---\n# Body\n",
        )
        .unwrap();
        assert_eq!(fm["name"], "to-spec");
        assert_eq!(fm["description"], "Turn it into a spec: no interview.");
        assert_eq!(fm["disable-model-invocation"], "true");
    }

    #[test]
    fn no_front_matter() {
        assert!(parse_front_matter("# Just a doc").is_none());
    }

    #[test]
    fn discovers_nested_skills_first_wins() {
        let a = tempfile::tempdir().unwrap();
        let b = tempfile::tempdir().unwrap();
        let write = |root: &Path, sub: &str, name: &str, desc: &str| {
            let d = root.join(sub);
            fs::create_dir_all(&d).unwrap();
            fs::write(
                d.join("SKILL.md"),
                format!(
                    "---\nname: {name}\ndescription: {desc}\ndisable-model-invocation: true\n---\n"
                ),
            )
            .unwrap();
        };
        write(a.path(), "engineering/to-spec", "to-spec", "first");
        write(b.path(), "to-spec", "to-spec", "second");
        write(b.path(), "x/y/retro", "retro", "r");
        let found = discover(&[a.path().to_path_buf(), b.path().to_path_buf()]);
        assert_eq!(found["to-spec"].description, "first");
        assert!(found["to-spec"].user_invoked);
        assert!(found.contains_key("retro"));
        let missing = missing_flow_skills(&found);
        assert!(!missing.contains(&"to-spec"));
        assert!(missing.contains(&"implement"));
    }
}
