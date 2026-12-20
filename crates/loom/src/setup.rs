//! Getting Pi ready: Loom's bundled files on disk, Matt's skills fetched when
//! missing, and the command line that starts Pi.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use flow::skills;
use pi_rpc::PiConfig;

/// The `start` skill from this repo, bundled into the binary.
const START_FILES: [(&str, &str); 3] = [
    ("SKILL.md", include_str!("../../../skills/start/SKILL.md")),
    ("ROAD.md", include_str!("../../../skills/start/ROAD.md")),
    (
        "INSTALL.md",
        include_str!("../../../skills/start/INSTALL.md"),
    ),
];

const EXTENSION: &str = include_str!("../../../pi-extension/loom.ts");

pub const MATT_SKILLS_REPO: &str = "https://github.com/mattpocock/skills";

/// Write the bundled `start` skill and the Pi extension under Loom's home.
/// Returns the extension's path.
pub fn write_bundled_files() -> anyhow::Result<PathBuf> {
    let start = skills::managed_start_dir();
    fs::create_dir_all(&start)?;
    for (name, text) in START_FILES {
        fs::write(start.join(name), text)?;
    }
    let ext_dir = skills::loom_home().join("extension");
    fs::create_dir_all(&ext_dir)?;
    let ext = ext_dir.join("loom.ts");
    fs::write(&ext, EXTENSION)?;
    Ok(ext)
}

/// Clone Matt's skills into Loom's folder. Blocking; run it off the UI thread.
pub fn fetch_matt_skills() -> anyhow::Result<()> {
    let dir = skills::managed_matt_dir();
    if dir.join(".git").is_dir() {
        let out = Command::new("git")
            .args(["pull", "--ff-only", "-q"])
            .current_dir(&dir)
            .output()?;
        anyhow::ensure!(
            out.status.success(),
            "{}",
            String::from_utf8_lossy(&out.stderr)
        );
        return Ok(());
    }
    fs::create_dir_all(dir.parent().unwrap())?;
    let out = Command::new("git")
        .args(["clone", "--depth", "1", "-q", MATT_SKILLS_REPO])
        .arg(&dir)
        .output()?;
    anyhow::ensure!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    Ok(())
}

/// Folders Pi must load with `--skill`: Loom's own copies, since Pi does not
/// look under Loom's home. Skills the user installed for Pi are found anyway.
fn skill_args(project: &Path) -> Vec<String> {
    let mut args = Vec::new();
    let found = skills::discover(&skills::search_roots(project));
    let home = skills::loom_home();
    for info in found.values() {
        // Only Loom's copies, and only the skills Pi would not find itself.
        if info.dir.starts_with(&home) {
            args.push("--skill".to_string());
            args.push(info.dir.display().to_string());
        }
    }
    args
}

pub fn pi_config(project: &Path, extension: &Path) -> PiConfig {
    let program = std::env::var("LOOM_PI")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("pi"));
    let mut args = vec!["-e".to_string(), extension.display().to_string()];
    args.extend(skill_args(project));
    args.push("--append-system-prompt".into());
    args.push(flow::prompt::SYSTEM.into());
    PiConfig {
        program,
        args,
        cwd: project.to_path_buf(),
    }
}
