//! The flow engine behind Loom: Matt Pocock's skills flow as data, with no UI
//! and no agent in it, so it can be tested on its own.
//!
//! - [`phase`]: the phases, the on-ramps and the road after each one.
//! - [`ground`]: the five facts the `start` skill checks first.
//! - [`skills`]: finding the skills on disk.
//! - [`state`]: where the work stands, and the next-step offer.
//! - [`prompt`]: what Loom sends Pi to run a phase.

pub mod ground;
pub mod phase;
pub mod prompt;
pub mod skills;
pub mod state;

pub use ground::{Gap, Ground, InFlight, InFlightKind};
pub use phase::{OnRamp, Phase, RoadStep};
pub use state::{FlowState, NextStep, Offer, PhaseDone, StepState, StepStatus, Ticket};
