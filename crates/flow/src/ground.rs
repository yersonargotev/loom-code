//! Surveying the ground, as in step 1 of the `start` skill: repo, remote,
//! skills, setup and work in flight. These are facts, so Loom looks them up
//! itself and shows them on the left before the agent says a word.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde::Serialize;

use crate::skills;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Ground {
    pub project: PathBuf,
    /// A git repo with at least one commit.
    pub repo: bool,
    /// `git rev-parse --show-toplevel` works but there is no commit yet.
    pub repo_without_commit: bool,
    /// The first GitHub or GitLab remote URL.
    pub remote: Option<String>,
    /// Flow skills that could not be found.
    pub missing_skills: Vec<String>,
    /// `docs/agents/issue-tracker.md` exists and `CLAUDE.md`/`AGENTS.md` has
    /// an `## Agent skills` section.
    pub setup: bool,
    pub in_flight: Vec<InFlight>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct InFlight {
    pub kind: InFlightKind,
    pub title: String,
    /// A local path or an issue reference.
    pub location: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum InFlightKind {
    WayfinderMap,
    SpecWithOpenTickets,
}

impl Ground {
    pub fn skills_ok(&self) -> bool {
        self.missing_skills.is_empty()
    }

    /// The first gap to fix, in the `start` skill's order.
    pub fn first_gap(&self) -> Option<Gap> {
        if !self.skills_ok() {
            Some(Gap::Skills)
        } else if !self.repo {
            Some(Gap::Repo)
        } else if !self.setup {
            Some(Gap::Setup)
        } else {
            None
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Gap {
    Skills,
    Repo,
    Setup,
}

/// Look everything up. Never asks, never writes.
pub fn survey(project: &Path) -> Ground {
    let found = skills::discover(&skills::search_roots(project));
    survey_with_skills(project, &found)
}

pub fn survey_with_skills(
    project: &Path,
    found: &std::collections::BTreeMap<String, skills::SkillInfo>,
) -> Ground {
    let toplevel = git(project, &["rev-parse", "--show-toplevel"]).is_some();
    let has_commit = toplevel && git(project, &["rev-parse", "HEAD"]).is_some();
    let remote = if toplevel {
        git(project, &["remote", "-v"]).and_then(|out| {
            out.lines()
                .filter_map(|l| l.split_whitespace().nth(1))
                .find(|url| url.contains("github") || url.contains("gitlab"))
                .map(str::to_string)
        })
    } else {
        None
    };
    let mut in_flight = local_in_flight(project);
    if remote.as_deref().is_some_and(|r| r.contains("github")) {
        in_flight.extend(github_maps(project));
    }
    Ground {
        project: project.to_path_buf(),
        repo: has_commit,
        repo_without_commit: toplevel && !has_commit,
        remote,
        missing_skills: skills::missing_flow_skills(found)
            .into_iter()
            .map(str::to_string)
            .collect(),
        setup: setup_done(project),
        in_flight,
    }
}

fn git(dir: &Path, args: &[&str]) -> Option<String> {
    let out = Command::new("git")
        .args(args)
        .current_dir(dir)
        .output()
        .ok()?;
    out.status
        .success()
        .then(|| String::from_utf8_lossy(&out.stdout).trim().to_string())
}

pub fn setup_done(project: &Path) -> bool {
    if !project.join("docs/agents/issue-tracker.md").is_file() {
        return false;
    }
    ["CLAUDE.md", "AGENTS.md"].iter().any(|f| {
        fs::read_to_string(project.join(f))
            .map(|t| {
                t.lines()
                    .any(|l| l.trim().eq_ignore_ascii_case("## agent skills"))
            })
            .unwrap_or(false)
    })
}

/// `.scratch/<feature>/map.md` or `spec.md` beside issue files not yet done.
fn local_in_flight(project: &Path) -> Vec<InFlight> {
    let mut out = Vec::new();
    let Ok(entries) = fs::read_dir(project.join(".scratch")) else {
        return out;
    };
    let mut dirs: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_dir())
        .collect();
    dirs.sort();
    for dir in dirs {
        let open = open_issue_files(&dir);
        for (file, kind) in [
            ("map.md", InFlightKind::WayfinderMap),
            ("spec.md", InFlightKind::SpecWithOpenTickets),
        ] {
            let path = dir.join(file);
            if path.is_file() && open > 0 {
                out.push(InFlight {
                    kind,
                    title: first_heading(&path).unwrap_or_else(|| {
                        dir.file_name()
                            .unwrap_or_default()
                            .to_string_lossy()
                            .into_owned()
                    }),
                    location: path
                        .strip_prefix(project)
                        .unwrap_or(&path)
                        .display()
                        .to_string(),
                });
            }
        }
    }
    out
}

/// Issue files in a feature folder whose text does not mark them done.
fn open_issue_files(dir: &Path) -> usize {
    let mut files = Vec::new();
    collect_md(dir, &mut files);
    files
        .into_iter()
        .filter(|p| {
            let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
            name != "map.md" && name != "spec.md"
        })
        .filter(|p| {
            let text = fs::read_to_string(p).unwrap_or_default().to_lowercase();
            !(text.contains("status: done")
                || text.contains("status: resolved")
                || text.contains("status: closed")
                || text.contains("[x] done"))
        })
        .count()
}

fn collect_md(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for e in entries.flatten() {
        let p = e.path();
        if p.is_dir() {
            collect_md(&p, out);
        } else if p.extension().is_some_and(|x| x == "md") {
            out.push(p);
        }
    }
}

fn first_heading(path: &Path) -> Option<String> {
    fs::read_to_string(path)
        .ok()?
        .lines()
        .find_map(|l| l.strip_prefix("# ").map(|t| t.trim().to_string()))
}

/// Open wayfinder maps on GitHub, when `gh` is installed and signed in.
fn github_maps(project: &Path) -> Vec<InFlight> {
    let Ok(out) = Command::new("gh")
        .args([
            "issue",
            "list",
            "--label",
            "wayfinder:map",
            "--state",
            "open",
            "--json",
            "number,title",
        ])
        .current_dir(project)
        .output()
    else {
        return Vec::new();
    };
    if !out.status.success() {
        return Vec::new();
    }
    let Ok(items) = serde_json::from_slice::<Vec<serde_json::Value>>(&out.stdout) else {
        return Vec::new();
    };
    items
        .iter()
        .filter_map(|i| {
            Some(InFlight {
                kind: InFlightKind::WayfinderMap,
                title: i.get("title")?.as_str()?.to_string(),
                location: format!("#{}", i.get("number")?.as_u64()?),
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;

    #[test]
    fn empty_folder_has_every_gap() {
        let dir = tempfile::tempdir().unwrap();
        let g = survey_with_skills(dir.path(), &BTreeMap::new());
        assert!(!g.repo);
        assert!(!g.setup);
        assert_eq!(g.first_gap(), Some(Gap::Skills));
        assert!(g.in_flight.is_empty());
    }

    #[test]
    fn finds_setup_and_local_spec_in_flight() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path();
        fs::create_dir_all(p.join("docs/agents")).unwrap();
        fs::write(p.join("docs/agents/issue-tracker.md"), "local").unwrap();
        fs::write(p.join("AGENTS.md"), "# x\n\n## Agent skills\n").unwrap();
        fs::create_dir_all(p.join(".scratch/pedidos/issues")).unwrap();
        fs::write(
            p.join(".scratch/pedidos/spec.md"),
            "# Pantalla de pedidos\n",
        )
        .unwrap();
        fs::write(p.join(".scratch/pedidos/issues/01.md"), "Status: done\n").unwrap();
        fs::write(p.join(".scratch/pedidos/issues/02.md"), "Status: open\n").unwrap();
        let g = survey_with_skills(p, &BTreeMap::new());
        assert!(g.setup);
        assert_eq!(g.in_flight.len(), 1);
        assert_eq!(g.in_flight[0].title, "Pantalla de pedidos");
        assert_eq!(g.in_flight[0].kind, InFlightKind::SpecWithOpenTickets);
    }

    #[test]
    fn all_issues_done_means_nothing_in_flight() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path();
        fs::create_dir_all(p.join(".scratch/a")).unwrap();
        fs::write(p.join(".scratch/a/map.md"), "# Mapa\n").unwrap();
        fs::write(p.join(".scratch/a/01.md"), "status: resolved").unwrap();
        assert!(local_in_flight(p).is_empty());
    }

    #[test]
    fn git_repo_with_commit() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path();
        let run = |args: &[&str]| {
            Command::new("git")
                .args(args)
                .current_dir(p)
                .output()
                .unwrap();
        };
        run(&["init", "-q"]);
        let g = survey_with_skills(p, &BTreeMap::new());
        assert!(!g.repo && g.repo_without_commit);
        run(&[
            "-c",
            "user.name=t",
            "-c",
            "user.email=t@t",
            "commit",
            "-q",
            "--allow-empty",
            "-m",
            "i",
        ]);
        run(&[
            "remote",
            "add",
            "origin",
            "https://github.com/acme/lavanderia.git",
        ]);
        let g = survey_with_skills(p, &BTreeMap::new());
        assert!(g.repo);
        assert_eq!(
            g.remote.as_deref(),
            Some("https://github.com/acme/lavanderia.git")
        );
    }
}
