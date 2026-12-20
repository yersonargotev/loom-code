//! The phases of Matt Pocock's skills flow, and the road each on-ramp opens.
//!
//! The road mirrors `skills/start/ROAD.md`: Loom shows it on the left and
//! offers the next step at each phase boundary.

use serde::{Deserialize, Serialize};

/// One step of the flow. Each phase runs one skill.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Phase {
    /// The front door: survey the ground and pick the on-ramp.
    Start,
    Setup,
    GrillWithDocs,
    Wayfinder,
    Prototype,
    Research,
    ToSpec,
    ToTickets,
    Implement,
    ImplementSpec,
    CodeReview,
    DiagnosingBugs,
    Triage,
    Retro,
}

impl Phase {
    pub const ALL: [Phase; 14] = [
        Phase::Start,
        Phase::Setup,
        Phase::GrillWithDocs,
        Phase::Wayfinder,
        Phase::Prototype,
        Phase::Research,
        Phase::ToSpec,
        Phase::ToTickets,
        Phase::Implement,
        Phase::ImplementSpec,
        Phase::CodeReview,
        Phase::DiagnosingBugs,
        Phase::Triage,
        Phase::Retro,
    ];

    /// The skill's folder and `name:`.
    pub fn skill(self) -> &'static str {
        match self {
            Phase::Start => "start",
            Phase::Setup => "setup-matt-pocock-skills",
            Phase::GrillWithDocs => "grill-with-docs",
            Phase::Wayfinder => "wayfinder",
            Phase::Prototype => "prototype",
            Phase::Research => "research",
            Phase::ToSpec => "to-spec",
            Phase::ToTickets => "to-tickets",
            Phase::Implement => "implement",
            Phase::ImplementSpec => "implement-spec",
            Phase::CodeReview => "code-review",
            Phase::DiagnosingBugs => "diagnosing-bugs",
            Phase::Triage => "triage",
            Phase::Retro => "retro",
        }
    }

    pub fn from_skill(name: &str) -> Option<Phase> {
        let name = name
            .trim()
            .trim_start_matches('/')
            .trim_start_matches("skill:");
        Phase::ALL.into_iter().find(|p| p.skill() == name)
    }

    /// Short Spanish title for the road.
    pub fn title(self) -> &'static str {
        match self {
            Phase::Start => "Puerta de entrada",
            Phase::Setup => "Preparar el repo",
            Phase::GrillWithDocs => "Entrevista",
            Phase::Wayfinder => "Mapa de decisiones",
            Phase::Prototype => "Prototipos",
            Phase::Research => "Investigación",
            Phase::ToSpec => "Spec",
            Phase::ToTickets => "Tickets",
            Phase::Implement => "Implementar",
            Phase::ImplementSpec => "Implementar todo",
            Phase::CodeReview => "Revisión de código",
            Phase::DiagnosingBugs => "Diagnosticar el bug",
            Phase::Triage => "Clasificar issues",
            Phase::Retro => "Retrospectiva",
        }
    }

    /// One plain sentence on what the phase does for the user.
    pub fn explain(self) -> &'static str {
        match self {
            Phase::Start => "Reviso el repo y las skills, y elegimos por dónde empezar.",
            Phase::Setup => {
                "Configuro el repo para las skills: dónde viven los tickets, las etiquetas y los documentos del dominio."
            }
            Phase::GrillWithDocs => {
                "Te entrevisto hasta que estemos de acuerdo en qué construir, y anoto las palabras y decisiones del proyecto."
            }
            Phase::Wayfinder => {
                "Dibujamos un mapa de cada decisión pendiente y las resolvemos una a una, sin código hasta que esté claro."
            }
            Phase::Prototype => {
                "Construyo unas variantes desechables para responder una pregunta de diseño; eliges una y tomas partes de las otras."
            }
            Phase::Research => {
                "Investigo una pregunta en fuentes primarias y dejo las notas en el repo."
            }
            Phase::ToSpec => {
                "Convierto lo que decidimos en una spec publicada en tu gestor de tickets."
            }
            Phase::ToTickets => {
                "Parto la spec en tickets pequeños, cada uno con lo que lo bloquea."
            }
            Phase::Implement => {
                "Construyo un ticket con pruebas primero (TDD) y cierro con una revisión de código."
            }
            Phase::ImplementSpec => {
                "Construyo todos los tickets de la spec, en paralelo donde se pueda."
            }
            Phase::CodeReview => {
                "Reviso los cambios contra los estándares del repo y contra la spec."
            }
            Phase::DiagnosingBugs => {
                "Hago que el bug ocurra a voluntad, lo arreglo y dejo una prueba que lo mantenga arreglado."
            }
            Phase::Triage => {
                "Ordeno los issues entrantes: listos para construir, falta info o no se hará."
            }
            Phase::Retro => "Repasamos la sesión: qué funcionó y qué lo habría hecho más rápido.",
        }
    }

    /// Phases that start in a fresh agent session (ROAD.md: "start each
    /// /implement fresh").
    pub fn fresh_session(self) -> bool {
        matches!(self, Phase::Implement | Phase::ImplementSpec)
    }

    /// Phases that can run several times on one road (one per ticket, one per
    /// wayfinder decision).
    pub fn repeats(self) -> bool {
        matches!(self, Phase::Implement | Phase::Wayfinder | Phase::Prototype)
    }
}

/// How a piece of work enters the flow.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum OnRamp {
    GrillWithDocs,
    Wayfinder,
    ToSpec,
    DiagnosingBugs,
    Triage,
}

impl OnRamp {
    pub const ALL: [OnRamp; 5] = [
        OnRamp::GrillWithDocs,
        OnRamp::Wayfinder,
        OnRamp::ToSpec,
        OnRamp::DiagnosingBugs,
        OnRamp::Triage,
    ];

    pub fn phase(self) -> Phase {
        match self {
            OnRamp::GrillWithDocs => Phase::GrillWithDocs,
            OnRamp::Wayfinder => Phase::Wayfinder,
            OnRamp::ToSpec => Phase::ToSpec,
            OnRamp::DiagnosingBugs => Phase::DiagnosingBugs,
            OnRamp::Triage => Phase::Triage,
        }
    }

    pub fn from_phase(phase: Phase) -> Option<OnRamp> {
        OnRamp::ALL.into_iter().find(|r| r.phase() == phase)
    }

    /// The road after this on-ramp. Optional steps can be skipped.
    pub fn road(self) -> Vec<RoadStep> {
        use Phase::*;
        let req = RoadStep::required;
        let opt = RoadStep::optional;
        match self {
            OnRamp::GrillWithDocs => vec![
                req(GrillWithDocs),
                opt(Prototype),
                req(ToSpec),
                req(ToTickets),
                req(Implement),
                req(Retro),
            ],
            OnRamp::Wayfinder => vec![
                req(Wayfinder),
                req(ToSpec),
                req(ToTickets),
                req(Implement),
                req(Retro),
            ],
            OnRamp::ToSpec => vec![req(ToSpec), req(ToTickets), req(Implement), req(Retro)],
            OnRamp::DiagnosingBugs => vec![req(DiagnosingBugs), req(Retro)],
            OnRamp::Triage => vec![req(Triage), req(Implement)],
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct RoadStep {
    pub phase: Phase,
    pub optional: bool,
}

impl RoadStep {
    pub fn required(phase: Phase) -> Self {
        RoadStep {
            phase,
            optional: false,
        }
    }
    pub fn optional(phase: Phase) -> Self {
        RoadStep {
            phase,
            optional: true,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn skill_names_round_trip() {
        for p in Phase::ALL {
            assert_eq!(Phase::from_skill(p.skill()), Some(p));
            assert_eq!(Phase::from_skill(&format!("/{}", p.skill())), Some(p));
            assert_eq!(Phase::from_skill(&format!("/skill:{}", p.skill())), Some(p));
        }
        assert_eq!(Phase::from_skill("nope"), None);
    }

    #[test]
    fn every_road_starts_with_its_on_ramp() {
        for r in OnRamp::ALL {
            assert_eq!(r.road()[0].phase, r.phase());
        }
    }

    #[test]
    fn only_implement_is_fresh() {
        assert!(Phase::Implement.fresh_session());
        assert!(!Phase::GrillWithDocs.fresh_session());
    }
}
