//! The text Loom sends Pi.
//!
//! Each phase runs as `/skill:<name> <argument>`, which makes Pi load the
//! skill even when it is user-invoked (`disable-model-invocation: true`).

use crate::ground::{Ground, InFlightKind};
use crate::phase::Phase;

/// Appended to Pi's system prompt with `--append-system-prompt`.
pub const SYSTEM: &str = r#"# Loom

You run inside Loom, a desktop app that walks the user through Matt Pocock's skills flow: start → grill-with-docs or wayfinder → prototype → to-spec → to-tickets → implement (with tdd and code-review) → retro. The user sees your messages in a chat, a road of phases on the left, and cards for questions and next steps.

- Speak the user's language. Most users here speak Spanish.
- Ask the user every question with the `loom_ask` tool, one question per call, options first with your recommendation marked, so it shows as a card with buttons. Keep plain chat questions for open answers that no options can cover.
- When the skill you are following reaches its end (the interview is settled, the spec or tickets are published, the ticket is built and reviewed, the retro is written), call `loom_phase_done` once and end your turn. Name the skill you recommend next in `next`, with any others that fit in `alternatives`. Loom starts the next skill itself, in a fresh session when the skill needs one, so do not start it yourself.
- When a skill tells you to "start" or "run" another skill after the user's yes, call `loom_phase_done` with that skill as `next` and `user_agreed: true` instead.
- When `to-tickets` publishes tickets, list them in `loom_phase_done.tickets` with their blocking edges. When `implement` finishes a ticket, put its id in `ticket_done`.
- When a skill asks for sub-agents, use the `loom_subagents` tool: it runs each task in its own fresh Pi process, in parallel, and returns their reports.
"#;

/// The prompt that opens the flow: the `start` skill with the user's words and
/// the facts Loom already looked up.
pub fn start_prompt(user_words: &str, ground: &Ground) -> String {
    let yes_no = |b: bool| if b { "sí" } else { "no" };
    let mut facts = vec![
        format!("- Carpeta: {}", ground.project.display()),
        format!(
            "- Repo con commit: {}{}",
            yes_no(ground.repo),
            if ground.repo_without_commit {
                " (repo sin commits)"
            } else {
                ""
            }
        ),
        format!(
            "- Remoto: {}",
            ground.remote.as_deref().unwrap_or("ninguno")
        ),
        format!(
            "- Skills de Matt: {}",
            if ground.skills_ok() {
                "instaladas".to_string()
            } else {
                format!("faltan {}", ground.missing_skills.join(", "))
            }
        ),
        format!("- Setup hecho: {}", yes_no(ground.setup)),
    ];
    if ground.in_flight.is_empty() {
        facts.push("- Trabajo en curso: ninguno".into());
    } else {
        for w in &ground.in_flight {
            let kind = match w.kind {
                InFlightKind::WayfinderMap => "mapa de wayfinder abierto",
                InFlightKind::SpecWithOpenTickets => "spec con tickets abiertos",
            };
            facts.push(format!(
                "- Trabajo en curso: {kind} \"{}\" ({})",
                w.title, w.location
            ));
        }
    }
    format!(
        "/skill:start {}\n\nLoom ya revisó el terreno (paso 1 de la skill), así que no hace falta repetirlo:\n{}",
        user_words.trim(),
        facts.join("\n")
    )
}

/// The prompt that runs one phase.
pub fn phase_prompt(phase: Phase, argument: Option<&str>) -> String {
    match argument.map(str::trim).filter(|a| !a.is_empty()) {
        Some(arg) => format!("/skill:{} {}", phase.skill(), arg),
        None => format!("/skill:{}", phase.skill()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn phase_prompts() {
        assert_eq!(
            phase_prompt(Phase::Implement, Some("#2")),
            "/skill:implement #2"
        );
        assert_eq!(phase_prompt(Phase::Retro, None), "/skill:retro");
        assert_eq!(phase_prompt(Phase::ToSpec, Some("  ")), "/skill:to-spec");
    }

    #[test]
    fn start_prompt_carries_the_facts() {
        let g = Ground {
            project: PathBuf::from("/tmp/lavanderia"),
            repo: false,
            repo_without_commit: false,
            remote: None,
            missing_skills: vec![],
            setup: false,
            in_flight: vec![],
        };
        let p = start_prompt("quiero una app para mi lavandería", &g);
        assert!(p.starts_with("/skill:start quiero una app para mi lavandería\n"));
        assert!(p.contains("- Repo con commit: no"));
        assert!(p.contains("- Skills de Matt: instaladas"));
    }
}
