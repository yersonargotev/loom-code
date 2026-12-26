// The flow kind (`yerson.loom.flow`): one piece of work on its way through the skills, living in a project. It says where
// the work stands and which session runs it. People begin phases; the agents report their end. Data only: every facet
// imports it.
import {
	agentTool,
	editor,
	type IdOf,
	method,
	nul,
	obj,
	opt,
	participant,
	SessionId,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { PhaseId, Report, Road } from "./flow.ts";
import { messages } from "./messages.ts";
import { loomPlugin } from "./plugin.ts";

/** The Loom app: the projects, a project's flows, a flow. */
export const LoomApp = loomPlugin.app("app");

/** A flow's one view: the road beside its session. */
export const FlowView = loomPlugin.view("flow");

/** A flow: its road, the session of its latest phase, and the changes to both. */
export const FlowKind = loomPlugin.thing("flow", {
	version: 1,
	make: { atLeast: editor, for: "people" },
	state: { road: Road, session: union([SessionId, nul()]) },
	methods: {
		/** Starts a phase: tells the flow's session (made when there is none, or the phase wants its own) to run it. */
		begin: method(obj({ phase: PhaseId, argument: opt(str({ max: 1_000 })) })),
		/** Ends the phase under way. */
		finish: method(Report),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["road", "session"], atLeast: viewer },
		report: { label: messages.message("tickReport"), gives: ["read", "finish"], atLeast: participant },
		drive: { label: messages.message("tickDrive"), for: "people", gives: ["report", "begin"], atLeast: editor },
	},
	input: obj({ idea: str({ min: 1, max: 4_000 }) }),
});

/** A flow's id. */
export type FlowId = IdOf<typeof FlowKind>;
export const FlowId = str<FlowId>();

/** The tool an agent ends a phase with, by its installed name. */
export const FINISH_TOOL = agentTool(FlowKind.name, "finish");

/** The message that begins a phase, as the transcript draws it: its step and what it works on, not the model's text. */
export const PhaseBegun = loomPlugin.entry<{ phase: PhaseId; argument: string }>("phase-begun");
