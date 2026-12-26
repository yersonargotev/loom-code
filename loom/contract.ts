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
import { Work } from "./tickets.ts";

/** The Loom app: the projects, a project's flows, a flow. */
export const LoomApp = loomPlugin.app("app");

/** A flow's one view: the road beside its session. */
export const FlowView = loomPlugin.view("flow");

/** A flow: its road, the session of its latest phase, its spec with the tickets, and the changes to them. */
export const FlowKind = loomPlugin.thing("flow", {
	version: 1,
	make: { atLeast: editor, for: "people" },
	state: { road: Road, session: union([SessionId, nul()]), work: Work },
	methods: {
		/** Starts a phase: tells the flow's session (made when there is none, or the phase wants its own) to run it. */
		begin: method(obj({ phase: PhaseId, argument: opt(str({ max: 1_000 })) })),
		/** Works on one ticket, by its id, in a session of its own: builds it, or settles it on a map, or sorts it. */
		build: method(obj({ ticket: str({ min: 1, max: 200 }) })),
		/** Follows the spec, map or inbox the person names. */
		follow: method(obj({ spec: str({ min: 1, max: 1_000 }) })),
		/** Reads the spec and its tickets again. */
		refresh: method(),
		/** Closes a ticket in its tracker. */
		close: method(obj({ ticket: str({ min: 1, max: 200 }) })),
		/** The text of the spec, one of its tickets or a note of the project, in Markdown. */
		text: method(obj({ where: str({ min: 1, max: 1_000 }) }), obj({ text: str() })),
		/** Ends the phase under way. */
		finish: method(Report),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["road", "session", "work", "text"], atLeast: viewer },
		report: { label: messages.message("tickReport"), gives: ["read", "finish"], atLeast: participant },
		drive: {
			label: messages.message("tickDrive"),
			for: "people",
			gives: ["report", "begin", "build", "follow", "refresh", "close"],
			atLeast: editor,
		},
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
