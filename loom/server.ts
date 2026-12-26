// The flow kind on the server: its road, its session and its spec's tickets, each a value per flow, and what beginning a
// phase does. The things layer decides who may call: people with Drive begin, the agents (Report) only end a phase.
import {
	type Ctx,
	callerKeyOf,
	defineFacet,
	forbidden,
	invalid,
	nul,
	type PiRoamPrincipal,
	SessionId,
	sessionOf,
	union,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import {
	callerOfPrincipal,
	makeWorkspace,
	ServerRuntime,
	SessionAccess,
	Things,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { placeReachNow } from "@earendil-works/pi-roam/v1/server/files";
import { AgentKind, type ServerInput, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type FlowId, FlowKind, PhaseBegun } from "./contract.ts";
import { agreedNext, begin, finish, needsFreshSession, newRoad, type PhaseId, Road } from "./flow.ts";
import { messages } from "./messages.ts";
import { loomPlugin } from "./plugin.ts";
import { phasePrompt } from "./prompt.ts";
import { NO_WORK, type SpecRef, specRef, ticketState, Work } from "./tickets.ts";
import { readSpec, TrackerProblem } from "./tracker.ts";

const RoadOf = loomPlugin.thingValue(FlowKind, "road", { version: 1, schema: Road, empty: newRoad("") });
const SessionOf = loomPlugin.thingValue(FlowKind, "session-of", {
	version: 1,
	schema: union([SessionId, nul()]),
	empty: null,
});

const WorkOf = loomPlugin.thingValue(FlowKind, "work", { version: 1, schema: Work, empty: NO_WORK });

type Person = Extract<PiRoamPrincipal, { kind: "person" }>["person"];

/** A phase to begin: on what (left out: what the road says), told by whom, and whose a session made for it is. */
type Begin = {
	readonly phase: PhaseId;
	readonly argument: string | undefined;
	/** The ticket it builds, when it is one of the spec's. */
	readonly ticket?: string;
	readonly author: ServerInput["author"];
	readonly maker: Person | null;
};

/** The longest session name taken from an idea. */
const NAME_MAX = 60;

export default defineFacet((host) => {
	thingServer(host, FlowKind, {
		values: [RoadOf, SessionOf, WorkOf],
		implement: ({ thing, workspace, self }) => {
			const road = RoadOf.at(self, thing);
			const session = SessionOf.at(self, thing);
			const work = WorkOf.at(self, thing);
			const runtime = self.registry(ServerRuntime);
			const things = self.get(Things, {});
			const connections = self.registry(MachineConnections);

			/** Begins `phase`, told to its session by `author`; one made for it is `maker`'s. */
			const run = async (
				{ phase, argument, ticket, author, maker }: Begin,
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<null> => {
				const before = await change(road, (now) => begin(now, phase), ctx);
				const about = argument ?? (phase === "start" ? before.idea : (before.offer?.argument ?? ""));
				const { place } = work.value.value;
				try {
					// As the server, which alone makes sessions and places inputs for others.
					await runtime.value.host.root(async (root) => {
						let target: SessionId | null = needsFreshSession(phase) ? null : session.value.value;
						if (target === null) {
							if (maker === null) throw invalid("args", "loom: this phase needs a person to begin it");
							const name = ticket === undefined ? before.idea : about.split("\n", 1)[0]!;
							target = await newSession({ workspace, phase, name, place, person: maker }, root);
						}
						// Before the agent hears of it, which may end the phase at once.
						const told = target;
						await session.update(() => told, root);
						if (ticket !== undefined) {
							const begun = { ticket, session: told, built: false };
							await changeWork(work, (now) => ({ ...now, runs: [...now.runs, begun] }), root);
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
					if (ticket !== undefined) {
						await changeWork(
							work,
							(now) => ({ ...now, runs: now.runs.filter((one) => one.ticket !== ticket) }),
							ctx,
						);
					}
					throw error;
				}
				return null;
			};

			/** Reads the flow's spec again, for the caller, and keeps it; a failure keeps the last read beside its reason. */
			const refresh = async (ctx: Ctx<PiRoamPrincipal>): Promise<null> => {
				const { spec, place } = work.value.value;
				const ref = spec === null ? null : specRef(spec);
				if (ref === null || place === null) return null;
				const found = await read(ref, place, ctx);
				await changeWork(
					work,
					// Another spec was named meanwhile: that one's read counts.
					(now) => (now.spec === spec ? { ...now, ...found } : now),
					ctx,
				);
				return null;
			};

			/** What a read of `ref` changes: the tickets, or why there are none. */
			const read = async (
				ref: SpecRef,
				place: Location,
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<Partial<Pick<Work, "read" | "problem">>> => {
				try {
					const at = { workspace, machine: place.machine };
					// Reading GitHub runs a program, so the caller needs the machine itself, not only its files.
					const reach = await placeReachNow(things, at, callerOfPrincipal(ctx.principal as PiRoamPrincipal), ctx);
					if (reach.kind !== "use") return { problem: "noAccess" };
					const machine = await reachMachine(things, connections.value, workspace, place.machine, ctx);
					if (machine === undefined) return { problem: "noAccess" };
					return { read: await readSpec(machine, place.folder, ref, ctx), problem: null };
				} catch (error) {
					ctx.abortSignal?.throwIfAborted();
					if (!(error instanceof TrackerProblem)) console.error("loom: reading the tickets failed", error);
					return { problem: error instanceof TrackerProblem ? error.problem : "failed" };
				}
			};

			/** Follows `spec` from now on, from the folder the flow's session works in. */
			const follow = async (spec: string, ctx: Ctx<PiRoamPrincipal>): Promise<void> => {
				const at = session.value.value;
				if (at === null) return;
				const place = await runtime.value.host.root((root) => locationOf(at, root), ctx);
				await changeWork(work, (now) => (now.spec === spec ? { ...now, place } : { ...NO_WORK, spec, place }), ctx);
			};

			return {
				road: () => road.value,
				session: () => session.value,
				work: () => work.value,
				begin: async ({ phase, argument }, ctx) => run({ phase, argument, ...asPerson(ctx) }, ctx),
				build: async ({ ticket }, ctx) => {
					const { read: spec, runs } = work.value.value;
					const found = spec?.tickets.find(({ id }) => id === ticket);
					if (spec === null || found === undefined || ticketState(found, runs) !== "ready") {
						throw invalid("args", `loom: ticket ${ticket} is not ready`, {
							message: messages.message("notReady"),
						});
					}
					const argument = `${found.id} ${found.title}\n${found.where}`;
					return run({ phase: "implement", argument, ticket, ...asPerson(ctx) }, ctx);
				},
				follow: async ({ spec }, ctx) => {
					if (specRef(spec) === null) {
						throw invalid("args", "loom: no spec there", { message: messages.message("badSpec") });
					}
					await follow(spec, ctx);
					return refresh(ctx);
				},
				refresh: async (ctx) => refresh(ctx),
				finish: async (report, ctx) => {
					await change(road, (now) => finish(now, report), ctx);
					if (report.phase === "implement") {
						await changeWork(
							work,
							(now) => ({ ...now, runs: now.runs.map((one) => ({ ...one, built: true })) }),
							ctx,
						);
					}
					const spec = report.spec ?? (SPEC_PHASES.has(report.phase) ? report.argument : undefined);
					if (spec !== undefined && specRef(spec) !== null) await follow(spec, ctx);
					const next = agreedNext(report);
					if (next !== null) {
						const author = { kind: "plugin", plugin: loomPlugin.name, name: "Loom" } as const;
						await run({ phase: next, argument: report.argument, author, maker: null }, ctx);
					}
					return refresh(ctx);
				},
			};
		},
		/** A new flow starts at the front door, with the person's words. */
		making: async ({ thing, input }, ctx) => {
			await RoadOf.start(thing, newRoad(input.idea), ctx);
		},
	});
});

/** The phases that end with a published spec, which they may name as what the next one works on. */
const SPEC_PHASES: ReadonlySet<PhaseId> = new Set(["to-spec", "to-tickets"]);

/** The person calling, as who begins a phase; refused to anyone else. */
function asPerson({ principal }: Ctx<PiRoamPrincipal>): Pick<Begin, "author" | "maker"> {
	if (principal?.kind !== "person") throw forbidden("loom: only a person begins a phase");
	const { person, name } = principal;
	return { author: { kind: "person", person, name }, maker: person };
}

/** A stored value of a flow, as the changes below use it. */
type Stored<T> = { update(fn: (current: T) => T, ctx: Ctx<PiRoamPrincipal>): Promise<null> };

/** The store's own draft lives for the length of an update: the pure changes get a plain copy. */
function plain<T>(draft: T): T {
	return JSON.parse(JSON.stringify(draft)) as T;
}

/** Changes `road` by `fn` in one step and answers what it was; refused when `fn` has no change for it (`null`). */
async function change(road: Stored<Road>, fn: (now: Road) => Road | null, ctx: Ctx<PiRoamPrincipal>): Promise<Road> {
	let before: Road | undefined;
	await road.update((draft) => {
		const now = plain(draft);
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

function changeWork(work: Stored<Work>, fn: (now: Work) => Work, ctx: Ctx<PiRoamPrincipal>): Promise<null> {
	return work.update((draft) => fn(plain(draft)), ctx);
}

/** Where `session`'s agents work, read as the server; none for one that works nowhere. */
async function locationOf(session: SessionId, root: Ctx<PiRoamPrincipal>): Promise<Location | null> {
	const access = await root.get(SessionAccess, { session, callerKey: callerKeyOf({ kind: "server" }) });
	try {
		const answer = await until(access.answer, (value) => value !== undefined, root);
		if (answer === null) return null;
		const agent = await root.get(AgentKind.contract, { workspace: session, thing: answer.agentThing });
		try {
			return await until(agent.location, (value) => value !== undefined, root);
		} finally {
			agent.release();
		}
	} finally {
		access.release();
	}
}

/** Makes a session for `phase` of the flow in `workspace`, for `person`, in `place` where the flow has one. */
async function newSession(
	of: {
		readonly workspace: WorkspaceId;
		readonly phase: PhaseId;
		readonly name: string;
		readonly place: Location | null;
		readonly person: Person;
	},
	root: Ctx<PiRoamPrincipal>,
): Promise<SessionId> {
	const name = of.phase === "start" ? of.name : `${of.phase}: ${of.name}`;
	const { workspace } = await makeWorkspace(
		await root.get(Things, {}),
		SessionWorkspace,
		{
			workspace: of.workspace,
			name: name.replaceAll(/\s+/g, " ").slice(0, NAME_MAX).trim(),
			input: of.place === null ? {} : { location: { kind: "folder", location: of.place } },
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
