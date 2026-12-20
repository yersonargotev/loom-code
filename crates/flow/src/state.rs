//! Where the work stands on the road, and what to offer next.
//!
//! The agent reports the end of each phase with the `loom_phase_done` tool
//! (see `pi-extension/loom.ts`); [`FlowState::finish`] records it and
//! [`FlowState::offer`] turns it into the next-step card.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::phase::{OnRamp, Phase};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum StepStatus {
    Pending,
    Active,
    Done,
    Skipped,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StepState {
    pub phase: Phase,
    pub optional: bool,
    pub status: StepStatus,
    /// The agent's one-line summary of the last run.
    pub summary: Option<String>,
    pub runs: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Ticket {
    /// `#12` on GitHub, or a path under `.scratch/`.
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub blocked_by: Vec<String>,
    #[serde(default)]
    pub done: bool,
}

/// What the agent reports when a phase reaches its end.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PhaseDone {
    pub phase: String,
    #[serde(default)]
    pub summary: String,
    /// The skill the agent recommends next.
    #[serde(default)]
    pub next: Option<String>,
    /// Other skills that also fit.
    #[serde(default)]
    pub alternatives: Vec<String>,
    /// Argument for the next skill (a ticket, a map, the user's words).
    #[serde(default)]
    pub next_argument: Option<String>,
    /// Tickets published by `to-tickets`.
    #[serde(default)]
    pub tickets: Vec<Ticket>,
    /// The ticket a `/implement` run finished.
    #[serde(default)]
    pub ticket_done: Option<String>,
    /// The user already said yes to `next` in the conversation.
    #[serde(default)]
    pub user_agreed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NextStep {
    pub phase: Phase,
    pub argument: Option<String>,
}

impl NextStep {
    pub fn label(&self) -> String {
        match (&self.argument, self.phase) {
            (Some(arg), Phase::Implement) => format!("{} {}", self.phase.title(), arg),
            _ => self.phase.title().to_string(),
        }
    }
}

/// The card shown at a phase boundary.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Offer {
    pub recommended: NextStep,
    pub others: Vec<NextStep>,
    /// Start without asking: the user already agreed in the chat.
    pub start_now: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct FlowState {
    pub on_ramp: Option<OnRamp>,
    pub road: Vec<StepState>,
    pub active: Option<Phase>,
    #[serde(default)]
    pub active_argument: Option<String>,
    #[serde(default)]
    pub tickets: Vec<Ticket>,
    /// The last phase report, kept so the offer survives a restart.
    #[serde(default)]
    pub last_report: Option<PhaseDone>,
}

impl FlowState {
    pub fn path(project: &Path) -> PathBuf {
        project.join(".loom").join("flow.json")
    }

    pub fn load(project: &Path) -> FlowState {
        fs::read_to_string(Self::path(project))
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, project: &Path) -> anyhow::Result<()> {
        let path = Self::path(project);
        fs::create_dir_all(path.parent().unwrap())?;
        fs::write(&path, serde_json::to_string_pretty(self)?)?;
        Ok(())
    }

    pub fn choose_on_ramp(&mut self, ramp: OnRamp) {
        if self.on_ramp == Some(ramp) && !self.road.is_empty() {
            return;
        }
        self.on_ramp = Some(ramp);
        self.road = ramp
            .road()
            .into_iter()
            .map(|s| StepState {
                phase: s.phase,
                optional: s.optional,
                status: StepStatus::Pending,
                summary: None,
                runs: 0,
            })
            .collect();
    }

    /// A phase starts. Pending optional steps before it are skipped.
    pub fn begin(&mut self, phase: Phase, argument: Option<String>) {
        if self.on_ramp.is_none()
            && let Some(ramp) = OnRamp::from_phase(phase)
        {
            self.choose_on_ramp(ramp);
        }
        if let Some(idx) = self.road.iter().position(|s| s.phase == phase) {
            for s in &mut self.road[..idx] {
                if s.status == StepStatus::Pending {
                    s.status = if s.optional {
                        StepStatus::Skipped
                    } else {
                        StepStatus::Done
                    };
                }
            }
            let step = &mut self.road[idx];
            step.status = StepStatus::Active;
            step.runs += 1;
        }
        self.active = Some(phase);
        self.active_argument = argument;
        self.last_report = None;
    }

    /// Record the agent's report that a phase ended.
    pub fn finish(&mut self, report: PhaseDone) {
        let phase = Phase::from_skill(&report.phase).or(self.active);
        if phase == Some(Phase::Start)
            && let Some(ramp) = report
                .next
                .as_deref()
                .and_then(Phase::from_skill)
                .and_then(OnRamp::from_phase)
        {
            self.choose_on_ramp(ramp);
        }
        if !report.tickets.is_empty() {
            for t in &report.tickets {
                if !self.tickets.iter().any(|x| x.id == t.id) {
                    self.tickets.push(t.clone());
                }
            }
        }
        let finished_ticket = report.ticket_done.clone().or_else(|| {
            (phase == Some(Phase::Implement))
                .then(|| self.active_argument.clone())
                .flatten()
        });
        if let Some(id) = finished_ticket {
            for t in &mut self.tickets {
                if t.id == id {
                    t.done = true;
                }
            }
        }
        if let Some(phase) = phase {
            let open_tickets = self.tickets.iter().any(|t| !t.done);
            if let Some(step) = self.road.iter_mut().find(|s| s.phase == phase) {
                step.summary = Some(report.summary.clone()).filter(|s| !s.is_empty());
                // Implement stays active while tickets remain.
                step.status = if phase == Phase::Implement && open_tickets {
                    StepStatus::Active
                } else {
                    StepStatus::Done
                };
            }
        }
        self.active = None;
        self.active_argument = None;
        self.last_report = Some(report);
    }

    /// Every step of a chosen road is done or skipped.
    pub fn road_finished(&self) -> bool {
        !self.road.is_empty()
            && self.active.is_none()
            && self
                .road
                .iter()
                .all(|s| matches!(s.status, StepStatus::Done | StepStatus::Skipped))
    }

    /// The next unblocked ticket that is not done.
    pub fn next_ticket(&self) -> Option<&Ticket> {
        self.tickets.iter().find(|t| {
            !t.done
                && t.blocked_by.iter().all(|b| {
                    self.tickets.iter().any(|x| &x.id == b && x.done)
                        || !self.tickets.iter().any(|x| &x.id == b)
                })
        })
    }

    /// What to offer after the last report, or at the start of an on-ramp.
    pub fn offer(&self) -> Option<Offer> {
        if self.active.is_some() {
            return None;
        }
        let report = self.last_report.as_ref();
        let step = |phase: Phase, arg: Option<String>| NextStep {
            argument: arg.or_else(|| self.default_argument(phase)),
            phase,
        };

        let mut candidates: Vec<NextStep> = Vec::new();
        if let Some(r) = report {
            if let Some(p) = r.next.as_deref().and_then(Phase::from_skill) {
                candidates.push(step(p, r.next_argument.clone()));
            }
            for alt in r.alternatives.iter().filter_map(|a| Phase::from_skill(a)) {
                candidates.push(step(alt, None));
            }
        }
        // Then the road itself: the next steps not done yet.
        let mut road_next = Vec::new();
        for s in &self.road {
            match s.status {
                StepStatus::Done | StepStatus::Skipped => continue,
                StepStatus::Active if s.phase == Phase::Implement => {
                    road_next.push(step(Phase::Implement, None));
                    break;
                }
                StepStatus::Active => continue,
                StepStatus::Pending => {
                    road_next.push(step(s.phase, None));
                    if !s.optional {
                        break;
                    }
                }
            }
        }
        // All tickets built: Implement is done, so the road moves on.
        if road_next
            .iter()
            .any(|n| n.phase == Phase::Implement && n.argument.is_none())
            && !self.tickets.is_empty()
            && self.tickets.iter().all(|t| t.done)
        {
            road_next.retain(|n| n.phase != Phase::Implement);
        }
        candidates.extend(road_next);
        // De-duplicate, keeping the first of each phase.
        let mut seen = Vec::new();
        candidates.retain(|c| {
            if seen.contains(&c.phase) {
                false
            } else {
                seen.push(c.phase);
                true
            }
        });
        let mut it = candidates.into_iter();
        let recommended = it.next()?;
        Some(Offer {
            start_now: report.is_some_and(|r| r.user_agreed)
                && report
                    .and_then(|r| r.next.as_deref())
                    .and_then(Phase::from_skill)
                    == Some(recommended.phase),
            recommended,
            others: it.take(3).collect(),
        })
    }

    fn default_argument(&self, phase: Phase) -> Option<String> {
        match phase {
            Phase::Implement => self.next_ticket().map(|t| t.id.clone()),
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn done(phase: &str, next: Option<&str>) -> PhaseDone {
        PhaseDone {
            phase: phase.into(),
            summary: format!("{phase} listo"),
            next: next.map(Into::into),
            ..Default::default()
        }
    }

    #[test]
    fn start_picks_the_on_ramp_and_offers_it() {
        let mut f = FlowState::default();
        f.begin(Phase::Start, None);
        assert!(f.offer().is_none(), "no offer while a phase runs");
        f.finish(PhaseDone {
            user_agreed: true,
            ..done("start", Some("grill-with-docs"))
        });
        assert_eq!(f.on_ramp, Some(OnRamp::GrillWithDocs));
        let o = f.offer().unwrap();
        assert_eq!(o.recommended.phase, Phase::GrillWithDocs);
        assert!(o.start_now);
    }

    #[test]
    fn full_grill_road_to_retro() {
        let mut f = FlowState::default();
        f.choose_on_ramp(OnRamp::GrillWithDocs);
        f.begin(Phase::GrillWithDocs, None);
        f.finish(done("grill-with-docs", None));
        // Prototype is optional, so the spec is offered beside it.
        let o = f.offer().unwrap();
        assert_eq!(o.recommended.phase, Phase::Prototype);
        assert_eq!(o.others[0].phase, Phase::ToSpec);

        // The user goes straight to the spec: prototype is skipped.
        f.begin(Phase::ToSpec, None);
        assert_eq!(f.road[1].status, StepStatus::Skipped);
        f.finish(done("to-spec", Some("to-tickets")));
        f.begin(Phase::ToTickets, None);
        f.finish(PhaseDone {
            tickets: vec![
                Ticket {
                    id: "#2".into(),
                    title: "Modelo".into(),
                    blocked_by: vec![],
                    done: false,
                },
                Ticket {
                    id: "#3".into(),
                    title: "Pantalla".into(),
                    blocked_by: vec!["#2".into()],
                    done: false,
                },
            ],
            ..done("to-tickets", Some("implement"))
        });
        let o = f.offer().unwrap();
        assert_eq!(
            o.recommended,
            NextStep {
                phase: Phase::Implement,
                argument: Some("#2".into())
            }
        );

        f.begin(Phase::Implement, Some("#2".into()));
        f.finish(done("implement", None));
        assert!(f.tickets[0].done);
        let o = f.offer().unwrap();
        assert_eq!(
            o.recommended,
            NextStep {
                phase: Phase::Implement,
                argument: Some("#3".into())
            }
        );

        f.begin(Phase::Implement, Some("#3".into()));
        f.finish(done("implement", None));
        let o = f.offer().unwrap();
        assert_eq!(o.recommended.phase, Phase::Retro);
        f.begin(Phase::Retro, None);
        f.finish(done("retro", None));
        assert!(f.offer().is_none());
        assert!(f.road_finished());
        assert!(
            f.road
                .iter()
                .all(|s| matches!(s.status, StepStatus::Done | StepStatus::Skipped))
        );
    }

    #[test]
    fn agent_hint_beats_the_road() {
        let mut f = FlowState::default();
        f.choose_on_ramp(OnRamp::GrillWithDocs);
        f.begin(Phase::GrillWithDocs, None);
        f.finish(PhaseDone {
            next: Some("implement".into()),
            alternatives: vec!["to-spec".into()],
            ..done("grill-with-docs", None)
        });
        let o = f.offer().unwrap();
        assert_eq!(o.recommended.phase, Phase::Implement);
        assert_eq!(o.others[0].phase, Phase::ToSpec);
        assert!(!o.start_now);
    }

    #[test]
    fn saves_and_loads() {
        let dir = tempfile::tempdir().unwrap();
        let mut f = FlowState::default();
        f.choose_on_ramp(OnRamp::Wayfinder);
        f.begin(Phase::Wayfinder, None);
        f.save(dir.path()).unwrap();
        assert_eq!(FlowState::load(dir.path()), f);
    }
}
