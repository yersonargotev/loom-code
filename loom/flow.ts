// The road of Matt Pocock's skills flow as plain data and pure changes: no Pi Roam object is touched here. The road each
// on-ramp opens mirrors `ROAD.md` of the `start` skill (github.com/yersonargotev/eng).

import { arr, bool, nul, obj, oneOf, opt, SessionId, type Static, str, union } from "@earendil-works/pi-roam/v1";

/** The phases, each named by the skill it runs. */
export const PhaseId = oneOf(
	"start",
	"grill-with-docs",
	"wayfinder",
	"prototype",
	"to-spec",
	"to-tickets",
	"implement",
	"diagnosing-bugs",
	"triage",
	"retro",
	"implement-spec",
	"code-review",
	"improve-codebase-architecture",
	"research",
	"to-questionnaire",
	"domain-modeling",
	"handoff",
	"pr",
	"setup-matt-pocock-skills",
);
export type PhaseId = Static<typeof PhaseId>;

const StepStatus = oneOf("pending", "active", "done", "skipped");
export type StepStatus = Static<typeof StepStatus>;

const Step = obj({
	phase: PhaseId,
	optional: bool(),
	status: StepStatus,
	summary: str(),
	/** The conversation it last ran in; older flows are stored without it. */
	session: opt(SessionId),
});
export type Step = Static<typeof Step>;

/** What the agent reports when a phase reaches its end. */
export const ReportFields = {
	phase: PhaseId,
	summary: str({ min: 1, max: 1_000 }),
	next: opt(PhaseId),
	alternatives: opt(arr(PhaseId, { max: 4 })),
	/** What the next skill works on: a ticket, a spec, a map. */
	argument: opt(str({ max: 1_000 })),
	/** What this flow follows, once published: a spec or map (`#1`, its address, its `.scratch` path), or `inbox`. */
	spec: opt(str({ max: 1_000 })),
	/** The person already said yes to `next` in the chat. */
	agreed: opt(bool()),
};
export const Report = obj(ReportFields);
export type Report = Static<typeof Report>;

/** The next steps on offer: the first is the recommended one. */
const Offer = obj({ phases: arr(PhaseId), argument: str() });
export type Offer = Static<typeof Offer>;

/** A road, as stored: its steps, the phase under way, and what is on offer when none is. */
export const Road = obj({
	idea: str(),
	steps: arr(Step),
	active: union([PhaseId, nul()]),
	offer: union([Offer, nul()]),
	/** Every phase begun, in order: numbers each begin, so its message is placed once. */
	begun: arr(PhaseId),
});
export type Road = Static<typeof Road>;

/** The skills a person can run at any point, off the road, by what they are for. */
export const TOOLBOX = {
	think: ["grill-with-docs", "wayfinder", "research", "prototype", "to-questionnaire", "domain-modeling"],
	build: ["to-spec", "to-tickets", "implement-spec", "diagnosing-bugs"],
	check: ["code-review", "improve-codebase-architecture", "retro"],
	organize: ["triage", "pr", "handoff", "setup-matt-pocock-skills"],
} as const satisfies Record<string, readonly PhaseId[]>;

/** The steps after each on-ramp; `?` marks an optional one. */
const ROADS: Partial<Record<PhaseId, readonly (PhaseId | "prototype?")[]>> = {
	"grill-with-docs": ["grill-with-docs", "prototype?", "to-spec", "to-tickets", "implement", "retro"],
	wayfinder: ["wayfinder", "to-spec", "to-tickets", "implement", "retro"],
	"to-spec": ["to-spec", "to-tickets", "implement", "retro"],
	"diagnosing-bugs": ["diagnosing-bugs", "retro"],
	triage: ["triage", "implement"],
};

const START: Step = { phase: "start", optional: false, status: "pending", summary: "" };

/** A new road: the front door, on offer. */
export function newRoad(idea: string): Road {
	return {
		idea,
		steps: [START],
		active: null,
		offer: { phases: ["start"], argument: "" },
		begun: [],
	};
}

/** Phases that run in a session of their own (`ROAD.md`: start each /implement fresh). */
export function needsFreshSession(phase: PhaseId): boolean {
	return phase === "implement" || phase === "implement-spec";
}

/**
 * The phase to begin at once after `report`, without a click: the one the person already said yes to in the chat. One
 * that wants a session of its own waits for the click.
 */
export function agreedNext({ next, agreed }: Report): PhaseId | null {
	return agreed === true && next !== undefined && !needsFreshSession(next) ? next : null;
}

/** `road` with `phase` under way; `null` while another phase is. Optional steps passed over are skipped. */
export function begin(road: Road, phase: PhaseId): Road | null {
	if (road.active !== null) return null;
	const steps = withPhase(road.steps, phase);
	const at = steps.findIndex((step) => step.phase === phase);
	return {
		...road,
		active: phase,
		offer: null,
		begun: [...road.begun, phase],
		steps: steps.map((step, index) => {
			if (index === at) return { ...step, status: "active" };
			if (index < at && step.status === "pending") return { ...step, status: "skipped" };
			return step;
		}),
	};
}

/** `road` with the conversation `phase` runs in. */
export function heldIn(road: Road, phase: PhaseId, session: SessionId): Road {
	return { ...road, steps: road.steps.map((step) => (step.phase === phase ? { ...step, session } : step)) };
}

/** `road` with its phase under way ended as `report` says; `null` when `report` is about another phase. */
export function finish(road: Road, report: Report): Road | null {
	if (road.active !== report.phase) return null;
	const steps = (report.next === undefined ? road.steps : withPhase(road.steps, report.next)).map((step) =>
		step.phase === report.phase ? { ...step, status: "done" as const, summary: report.summary } : step,
	);
	const phases = offered(steps, report);
	return {
		...road,
		steps,
		active: null,
		offer: phases.length === 0 ? null : { phases, argument: report.argument ?? "" },
	};
}

/** What to offer after `report`: the agent's pick, its alternatives, then the road's own next steps. */
function offered(steps: readonly Step[], report: Report): PhaseId[] {
	const phases = [...(report.next === undefined ? [] : [report.next]), ...(report.alternatives ?? [])];
	const done = steps.findLastIndex((step) => step.status === "done");
	for (const step of steps.slice(done + 1)) {
		if (step.status !== "pending") continue;
		phases.push(step.phase);
		if (!step.optional) break;
	}
	return [...new Set(phases)];
}

/**
 * `steps` with a place for `phase`: an on-ramp opens its road after the front door; another one goes right after what is
 * done, so the steps still to come stay to come.
 */
function withPhase(steps: readonly Step[], phase: PhaseId): readonly Step[] {
	if (steps.some((step) => step.phase === phase)) return steps;
	const road = steps.length === 1 ? ROADS[phase] : undefined;
	const added = (road ?? [phase]).map((name): Step => {
		const optional = name === "prototype?";
		return { phase: optional ? "prototype" : name, optional, status: "pending", summary: "" };
	});
	const at = steps.length === 1 ? 1 : steps.findLastIndex((step) => step.status !== "pending") + 1;
	return [...steps.slice(0, at), ...added, ...steps.slice(at)];
}
