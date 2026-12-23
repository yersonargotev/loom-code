// The flow kind on the server: its road and its session, each a value per flow, and what beginning a phase does. The
// things layer decides who may call: people with Drive begin, the agents (Report) only end a phase.
import {
	type Ctx,
	defineFacet,
	forbidden,
	invalid,
	nul,
	type PiRoamPrincipal,
	SessionId,
	sessionOf,
	union,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, ServerRuntime, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { type ServerInput, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type FlowId, FlowKind, PhaseBegun } from "./contract.ts";
import { agreedNext, begin, finish, needsFreshSession, newRoad, type PhaseId, Road } from "./flow.ts";
import { messages } from "./messages.ts";
import { loomPlugin } from "./plugin.ts";
import { phasePrompt } from "./prompt.ts";

const RoadOf = loomPlugin.thingValue(FlowKind, "road", { version: 1, schema: Road, empty: newRoad("") });
const SessionOf = loomPlugin.thingValue(FlowKind, "session-of", {
	version: 1,
	schema: union([SessionId, nul()]),
	empty: null,
});

type Person = Extract<PiRoamPrincipal, { kind: "person" }>["person"];

/** A phase to begin: on what (left out: what the road says), told by whom, and whose a session made for it is. */
type Begin = {
	readonly phase: PhaseId;
	readonly argument: string | undefined;
	readonly author: ServerInput["author"];
	readonly maker: Person | null;
};

/** The longest session name taken from an idea. */
const NAME_MAX = 60;

export default defineFacet((host) => {
	thingServer(host, FlowKind, {
		values: [RoadOf, SessionOf],
		implement: ({ thing, workspace, self }) => {
			const road = RoadOf.at(self, thing);
			const session = SessionOf.at(self, thing);
			const runtime = self.registry(ServerRuntime);

			/** Begins `phase`, told to its session by `author`; one made for it is `maker`'s. */
			const run = async ({ phase, argument, author, maker }: Begin, ctx: Ctx<PiRoamPrincipal>): Promise<null> => {
				const before = await change(road, (now) => begin(now, phase), ctx);
				const about = argument ?? (phase === "start" ? before.idea : (before.offer?.argument ?? ""));
				try {
					// As the server, which alone makes sessions and places inputs for others.
					await runtime.value.host.root(async (root) => {
						let target: SessionId | null = needsFreshSession(phase) ? null : session.value.value;
						if (target === null) {
							if (maker === null) throw invalid("args", "loom: this phase needs a person to begin it");
							const made = await newSession({ workspace, phase, idea: before.idea, person: maker }, root);
							await session.update(() => made, root);
							target = made;
						}
						const control = await root.get(SessionControl, { session: target });
						await control.send(
							{
								text: phasePrompt({ flow: thing, phase, argument: about }),
								author,
								entry: { kind: PhaseBegun.kind, data: { phase, argument: about } },
								requestId: requestId(thing, before.begun.length),
								whenBusy: "followUp",
							},
							root,
						);
					}, ctx);
				} catch (error) {
					// Nothing runs: the step goes back on offer.
					await road.update(() => before, ctx);
					throw error;
				}
				return null;
			};

			return {
				road: () => road.value,
				session: () => session.value,
				begin: async ({ phase, argument }, ctx) => {
					const caller = ctx.principal;
					if (caller?.kind !== "person") throw forbidden("loom: only a person begins a phase");
					const { person, name } = caller;
					return run({ phase, argument, author: { kind: "person", person, name }, maker: person }, ctx);
				},
				finish: async (report, ctx) => {
					await change(road, (now) => finish(now, report), ctx);
					const next = agreedNext(report);
					if (next === null) return null;
					const author = { kind: "plugin", plugin: loomPlugin.name, name: "Loom" } as const;
					return run({ phase: next, argument: report.argument, author, maker: null }, ctx);
				},
			};
		},
		/** A new flow starts at the front door, with the person's words. */
		making: async ({ thing, input }, ctx) => {
			await RoadOf.start(thing, newRoad(input.idea), ctx);
		},
	});
});

/** Changes `road` by `fn` in one step and answers what it was; refused when `fn` has no change for it (`null`). */
async function change(
	road: { update(fn: (current: Road) => Road, ctx: Ctx<PiRoamPrincipal>): Promise<null> },
	fn: (now: Road) => Road | null,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Road> {
	let before: Road | undefined;
	await road.update((draft) => {
		// The draft is the store's own, for the length of this call: the pure changes get a plain copy.
		const now = JSON.parse(JSON.stringify(draft)) as Road;
		const next = fn(now);
		if (next === null)
			throw invalid("args", `loom: the phase under way is ${now.active ?? "none"}`, {
				message: messages.message("otherPhase"),
			});
		before = now;
		return next;
	}, ctx);
	return before!;
}

/** Makes a session for `phase` of the flow in `workspace`, for `person`. */
async function newSession(
	of: {
		readonly workspace: WorkspaceId;
		readonly phase: PhaseId;
		readonly idea: string;
		readonly person: Person;
	},
	root: Ctx<PiRoamPrincipal>,
): Promise<SessionId> {
	const name = of.phase === "start" ? of.idea : `${of.phase}: ${of.idea}`;
	const { workspace } = await makeWorkspace(
		await root.get(Things, {}),
		SessionWorkspace,
		{
			workspace: of.workspace,
			name: name.replaceAll(/\s+/g, " ").slice(0, NAME_MAX).trim(),
			input: {},
			by: { kind: "person", person: of.person },
		},
		root,
	);
	return sessionOf(workspace);
}

/** One id per begin of a flow: a retried send is placed once. */
function requestId(flow: FlowId, run: number): string {
	return `${flow}:${run}`;
}
