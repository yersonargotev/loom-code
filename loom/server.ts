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
import { agreedNext, begin, finish, heldIn, needsFreshSession, newRoad, type PhaseId, Road } from "./flow.ts";
import { shortened } from "./formats.ts";
import { messages } from "./messages.ts";
import { loomPlugin } from "./plugin.ts";
import { phasePrompt } from "./prompt.ts";
import { NO_WORK, type Problem, skillFor, specRef, ticketState, Work } from "./tickets.ts";
import { Tracker, TrackerProblem } from "./tracker.ts";

/*
 * A changed schema needs a new version, also one that only takes more: Pi Roam refuses the plugin over data an older one
 * stored (`test/upgrade.test.ts`). Every version so far added skills and optional fields, so what was stored still fits.
 */
const RoadOf = loomPlugin.thingValue(FlowKind, "road", {
	version: 3,
	schema: Road,
	empty: newRoad(""),
	migrate: (old) => old as Road,
});
const SessionOf = loomPlugin.thingValue(FlowKind, "session-of", {
	version: 1,
	schema: union([SessionId, nul()]),
	empty: null,
});

const WorkOf = loomPlugin.thingValue(FlowKind, "work", {
	version: 2,
	schema: Work,
	empty: NO_WORK,
	migrate: (old) => old as Work,
});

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
				const { place, spec } = work.value.value;
				try {
					// As the server, which alone makes sessions and places inputs for others.
					await runtime.value.host.root(async (root) => {
						let target: SessionId | null =
							needsFreshSession(phase) || ticket !== undefined ? null : session.value.value;
						if (target === null) {
							if (maker === null) throw invalid("args", "loom: this phase needs a person to begin it");
							// What it builds, when the words say it; a bare number or path does not.
							const what = about.split("\n", 1)[0]!.trim();
							const bare = what === "" || (needsFreshSession(phase) && !what.includes(" "));
							const name = bare ? before.idea : what;
							target = await newSession({ workspace, name, place, person: maker }, root);
						}
						// Before the agent hears of it, which may end the phase at once.
						const told = target;
						await session.update(() => told, root);
						await road.update((now) => heldIn(plain(now), phase, told), root);
						if (ticket !== undefined) {
							const begun = { ticket, session: told, built: false };
							await changeWork(work, (now) => ({ ...now, runs: [...now.runs, begun] }), root);
						}
						const control = await root.get(SessionControl, { session: target });
						await control.send(
							{
								text: phasePrompt({
									flow: thing,
									phase,
									argument: about,
									spec: ticket === undefined ? null : spec,
								}),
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

			/** The project's folder as the caller of `ctx` reaches it; refused with why. */
			const tracker = async (place: Location, ctx: Ctx<PiRoamPrincipal>): Promise<Tracker> => {
				const at = { workspace, machine: place.machine };
				// Reading GitHub runs a program, so the caller needs the machine itself, not only its files.
				const reach = await placeReachNow(things, at, callerOfPrincipal(ctx.principal as PiRoamPrincipal), ctx);
				if (reach.kind !== "use") throw new TrackerProblem("noAccess");
				const machine = await reachMachine(things, connections.value, workspace, place.machine, ctx);
				if (machine === undefined) throw new TrackerProblem("noAccess");
				return new Tracker(machine, place.folder, ctx);
			};

			/** Reads the project and the flow's spec again, for the caller; a failure keeps the last read, and says why. */
			const refresh = async (ctx: Ctx<PiRoamPrincipal>): Promise<null> => {
				const { spec } = work.value.value;
				const place = work.value.value.place ?? (await here(ctx));
				if (place === null) return null;
				const ref = spec === null ? null : specRef(spec);
				const found = await (async (): Promise<Partial<Work>> => {
					try {
						const project = await tracker(place, ctx);
						const [survey, read] = await Promise.all([
							project.survey(),
							// The spec may fail alone: GitHub out of reach leaves the project's notes.
							ref === null ? null : project.read(ref).catch((error) => problemOf(error, ctx)),
						]);
						if (typeof read === "string") return { survey, problem: read };
						return { survey, problem: null, ...(read === null ? {} : { read }) };
					} catch (error) {
						return { problem: problemOf(error, ctx) };
					}
				})();
				// A spec was published here and nobody said which: the only one there is.
				const only = found.survey?.works.filter(({ kind }) => kind !== "inbox") ?? [];
				const published = road.value.value.steps.some(
					({ phase, status }) => status === "done" && PUBLISHES.has(phase),
				);
				if (spec === null && published && only.length === 1) {
					await changeWork(work, (now) => ({ ...now, place, ...found, spec: only[0]!.spec }), ctx);
					return refresh(ctx);
				}
				await changeWork(
					work,
					// Another spec was named meanwhile: that one's read counts.
					(now) => (now.spec === spec ? { ...now, place, ...found } : now),
					ctx,
				);
				return null;
			};

			/** Where the flow's session works; none before it has one. */
			const here = async (ctx: Ctx<PiRoamPrincipal>): Promise<Location | null> => {
				const at = session.value.value;
				return at === null ? null : runtime.value.host.root((root) => locationOf(at, root), ctx);
			};

			/** Runs `fn` on the project for the caller; what goes wrong is told in the person's words. */
			const onProject = async <T>(fn: (project: Tracker) => Promise<T>, ctx: Ctx<PiRoamPrincipal>): Promise<T> => {
				const place = work.value.value.place ?? (await here(ctx));
				try {
					if (place === null) throw new TrackerProblem("notFound");
					return await fn(await tracker(place, ctx));
				} catch (error) {
					const problem = problemOf(error, ctx);
					throw invalid("args", `loom: ${problem}`, { message: messages.message(problem) });
				}
			};

			/** Follows `spec` from now on, from the folder the flow's session works in. */
			const follow = async (spec: string, ctx: Ctx<PiRoamPrincipal>): Promise<void> => {
				const place = await here(ctx);
				if (place === null) return;
				await changeWork(
					work,
					({ survey, ...now }) => ({
						...(now.spec === spec ? now : { ...NO_WORK, spec }),
						place,
						...(survey === undefined ? {} : { survey }),
					}),
					ctx,
				);
			};

			return {
				road: () => road.value,
				session: () => session.value,
				work: () => work.value,
				begin: async ({ phase, argument }, ctx) => run({ phase, argument, ...asPerson(ctx) }, ctx),
				build: async ({ ticket }, ctx) => {
					const now = work.value.value;
					const found = now.read?.tickets.find(({ id }) => id === ticket);
					const phase = found === undefined ? null : skillFor(found, now);
					if (found === undefined || phase === null) {
						throw invalid("args", `loom: ticket ${ticket} is not ready`, {
							message: messages.message("notReady"),
						});
					}
					const argument = `${found.id} ${found.title}\n${found.where}`;
					return run({ phase, argument, ticket, ...asPerson(ctx) }, ctx);
				},
				close: async ({ ticket }, ctx) => {
					const { read, runs } = work.value.value;
					const found = read?.tickets.find(({ id }) => id === ticket);
					if (found === undefined || ticketState(found, runs) === "done") {
						throw invalid("args", `loom: no open ticket ${ticket}`, { message: messages.message("notReady") });
					}
					await onProject((project) => project.close(found.where), ctx);
					return refresh(ctx);
				},
				text: async ({ where }, ctx) => {
					// Only what the panel lists, never any path a caller names.
					const { read, survey } = work.value.value;
					const listed =
						(where !== "" && read?.where === where) ||
						read?.tickets.some((ticket) => ticket.where === where) === true ||
						survey?.docs.some((doc) => doc.path === where) === true;
					if (!listed) throw invalid("args", "loom: not in this flow", { message: messages.message("notFound") });
					return { text: await onProject((project) => project.text(where), ctx) };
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
					const known = work.value.value.survey?.works.map(({ spec }) => spec) ?? [];
					if (work.value.value.runs.some(({ built }) => !built)) {
						await changeWork(
							work,
							(now) => ({ ...now, runs: now.runs.map((one) => ({ ...one, built: true })) }),
							ctx,
						);
					}
					const spec = report.spec ?? (PUBLISHES.has(report.phase) ? report.argument : undefined);
					if (spec !== undefined && specRef(spec) !== null) await follow(spec, ctx);
					const next = agreedNext(report);
					if (next !== null) {
						const author = { kind: "plugin", plugin: loomPlugin.name, name: "Loom" } as const;
						await run({ phase: next, argument: report.argument, author, maker: null }, ctx);
					}
					await refresh(ctx);
					// The agent published a spec and did not say which: the one that was not there before.
					const { spec: followed, survey } = work.value.value;
					const added = survey?.works.filter((one) => !known.includes(one.spec)) ?? [];
					if (followed === null && added.length === 1 && PUBLISHES.has(report.phase)) {
						await follow(added[0]!.spec, ctx);
						await refresh(ctx);
					}
					return null;
				},
			};
		},
		/** A new flow starts at the front door, with the person's words. */
		making: async ({ thing, input }, ctx) => {
			await RoadOf.start(thing, newRoad(input.idea), ctx);
		},
	});
});

/** The phases that end with a published spec or map, which they may name as what the next one works on. */
const PUBLISHES: ReadonlySet<PhaseId> = new Set(["to-spec", "to-tickets", "wayfinder"]);

/** What to tell the person about `error`; what Loom did not foresee goes to the server's log. */
function problemOf(error: unknown, ctx: Ctx): Problem {
	ctx.abortSignal?.throwIfAborted();
	if (error instanceof TrackerProblem) return error.problem;
	console.error("loom: reading the project failed", error);
	return "failed";
}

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

/** Makes a session for a phase of the flow in `workspace`, for `person`, in `place` where the flow has one. */
async function newSession(
	of: {
		readonly workspace: WorkspaceId;
		readonly name: string;
		readonly place: Location | null;
		readonly person: Person;
	},
	root: Ctx<PiRoamPrincipal>,
): Promise<SessionId> {
	const { workspace } = await makeWorkspace(
		await root.get(Things, {}),
		SessionWorkspace,
		{
			workspace: of.workspace,
			name: shortened(of.name, NAME_MAX),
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
