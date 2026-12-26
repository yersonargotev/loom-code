// What Loom knows of a flow's work, as plain data: the spec or map it follows with its tickets, the others the project
// has, its notes, and the state each ticket is in. Pure; `formats.ts` reads the texts.
import { arr, bool, int, nul, obj, oneOf, opt, SessionId, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { Location } from "@earendil-works/pi-roam/v1/harness";

/** What a `wayfinder` ticket asks for. */
const TicketType = oneOf("research", "prototype", "grilling", "task");
export type TicketType = Static<typeof TicketType>;

/** Where `triage` left a ticket. */
const Role = oneOf("needs-triage", "needs-info", "ready-for-agent", "ready-for-human", "wontfix");
export type Role = Static<typeof Role>;

/** A ticket as its tracker says it. What came after the first version is optional: older flows are stored without it. */
const Ticket = obj({
	/** `#4` on GitHub, `04` in `.scratch`. */
	id: str(),
	title: str(),
	/** Its address on GitHub, or its path in the project's folder. */
	where: str(),
	closed: bool(),
	/** The tickets it waits for that are not closed. */
	blockers: arr(str()),
	/** Somebody took it: assigned, or its file says `claimed`. */
	claimed: opt(bool()),
	type: opt(TicketType),
	role: opt(Role),
	/** Its checklist. */
	criteria: opt(obj({ done: int(), all: int() })),
});
export type Ticket = Static<typeof Ticket>;

/** What tickets hang from: a spec to build, a map of decisions, or nothing (what `triage` sorts). */
const WorkKind = oneOf("spec", "map", "inbox");
export type WorkKind = Static<typeof WorkKind>;

/** What was read of a spec or map. */
const SpecRead = obj({
	id: str(),
	title: str(),
	where: str(),
	closed: bool(),
	tickets: arr(Ticket),
	kind: opt(WorkKind),
	/** A map's own parts, in Markdown. */
	map: opt(obj({ destination: str(), decisions: str(), fog: str() })),
});
export type SpecRead = Static<typeof SpecRead>;

/** Why the last read failed. */
const Problem = oneOf("noGh", "noLogin", "notFound", "noAccess", "failed");
export type Problem = Static<typeof Problem>;

/** A ticket Loom began: the session it runs in, and whether its phase ended. */
const Run = obj({ ticket: str(), session: SessionId, built: bool() });
export type Run = Static<typeof Run>;

/** A spec, a map or an inbox the project has: what `follow` takes, and what to call it. */
const WorkRow = obj({ spec: str(), title: str(), kind: WorkKind });
export type WorkRow = Static<typeof WorkRow>;

/** A note the skills keep in the project. */
const Doc = obj({
	group: oneOf("glossary", "decisions", "notes", "rejected", "setup"),
	title: str(),
	/** From the project's folder. */
	path: str(),
});
export type Doc = Static<typeof Doc>;

/** What the project has, whichever spec the flow follows. */
export const Survey = obj({
	/** What `setup-matt-pocock-skills` configured; `none` before it ran. */
	tracker: oneOf("github", "gitlab", "local", "other", "none"),
	works: arr(WorkRow),
	docs: arr(Doc),
});
export type Survey = Static<typeof Survey>;

/** A flow's work, as stored: what it follows, the folder it is in, the last read of it, and Loom's own runs. */
export const Work = obj({
	spec: union([str(), nul()]),
	place: union([Location, nul()]),
	read: union([SpecRead, nul()]),
	problem: union([Problem, nul()]),
	runs: arr(Run),
	survey: opt(Survey),
});
export type Work = Static<typeof Work>;

export const NO_WORK: Work = { spec: null, place: null, read: null, problem: null, runs: [] };

/** Where work is kept: an issue, by its path in GitHub's API, a folder below `.scratch`, or the issues of no spec. */
export type SpecRef =
	| { readonly kind: "github"; readonly issue: string }
	| { readonly kind: "local"; readonly feature: string; readonly within: string }
	| { readonly kind: "inbox" };

/** What `follow` takes for the issues that belong to no spec. */
export const INBOX = "inbox";

/**
 * The spec or map `text` names: `#1`, `1`, an issue's address, or a path in `.scratch/<feature>`; none when it names
 * neither. An agent writes it, so only these exact shapes reach a command or a path.
 */
export function specRef(text: string): SpecRef | null {
	const words = text.trim();
	if (words === INBOX) return { kind: "inbox" };
	// The folder that holds `.scratch`, when the text says it: a project may keep its repository in a folder of its own.
	const local = /(?:^|(?:^|\/)([^/]*)\/)\.scratch\/([\w-][\w.-]*)(?:\/|$)/.exec(words);
	if (local !== null) return { kind: "local", feature: local[2]!, within: local[1] ?? "" };
	const issue = issuePath(words);
	if (issue !== null) return { kind: "github", issue };
	const number = /^#?(\d+)$/.exec(words);
	// `gh` fills in the repository of the folder it runs in.
	return number === null ? null : { kind: "github", issue: `repos/{owner}/{repo}/issues/${number[1]}` };
}

/** The path in GitHub's API of the issue at `address`. */
export function issuePath(address: string): string | null {
	const parts = /^https:\/\/github\.com\/([\w-]+)\/([\w-][\w.-]*)\/issues\/(\d+)(?:[?#].*)?$/.exec(address);
	return parts === null ? null : `repos/${parts[1]}/${parts[2]}/issues/${parts[3]}`;
}

/**
 * A ticket's state. `blocked` waits for another; `ready` can start; `active` and `built` are Loom's own runs; `taken` is
 * somebody else's; `person`, `info` and `triage` wait for a person, by their triage role.
 */
export type TicketState = "active" | "built" | "ready" | "triage" | "info" | "person" | "taken" | "blocked" | "done";

/**
 * The state of `ticket`. What its tracker calls closed is done; else what Loom knows of its run. A ticket built here no
 * longer blocks others, though it is still open: `/implement` commits its work and does not close it.
 */
export function ticketState(ticket: Ticket, runs: readonly Run[]): TicketState {
	if (ticket.closed) return "done";
	const run = runOf(ticket.id, runs);
	if (run !== undefined) return run.built ? "built" : "active";
	if (ticket.role === "needs-triage") return "triage";
	if (ticket.role === "needs-info") return "info";
	if (openBlockers(ticket, runs).length > 0) return "blocked";
	if (ticket.role === "ready-for-human") return "person";
	return ticket.claimed === true ? "taken" : "ready";
}

/** The tickets `ticket` still waits for. */
export function openBlockers(ticket: Ticket, runs: readonly Run[]): readonly string[] {
	return ticket.blockers.filter((id) => runOf(id, runs)?.built !== true);
}

export function runOf(ticket: string, runs: readonly Run[]): Run | undefined {
	return runs.findLast((run) => run.ticket === ticket);
}

/** The tickets nobody has built yet, in order. */
export function unbuilt({ read, runs }: Work): readonly Ticket[] {
	return (read?.tickets ?? []).filter((ticket) => !["built", "done"].includes(ticketState(ticket, runs)));
}

/** The skill that works on `ticket`, in its state; none when it can't start now. */
export function skillFor(ticket: Ticket, { read, runs }: Work): "implement" | "wayfinder" | "triage" | null {
	const state = ticketState(ticket, runs);
	if (state === "triage" || state === "info") return "triage";
	// Assigned on GitHub says who is on it, not that it is closed to others: a person may still start it.
	if (state !== "ready" && state !== "taken") return null;
	if (read?.kind === "map") return state === "ready" ? "wayfinder" : null;
	// An issue nobody has sorted yet goes to triage first.
	return read?.kind === "inbox" && ticket.role === undefined ? "triage" : "implement";
}

/** The next ticket to work on: the first one ready, in the tracker's order. */
export function nextTicket(work: Work): Ticket | undefined {
	return work.read?.tickets.find((ticket) => ticketState(ticket, work.runs) === "ready");
}
