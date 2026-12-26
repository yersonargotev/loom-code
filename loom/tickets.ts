// A spec and its tickets as plain data: where they are kept, how each tracker writes them, and the state each ticket is
// in. Pure: `tracker.ts` does the reading. Both formats are those Matt Pocock's `to-spec` and `to-tickets` write.

import { arr, bool, nul, obj, oneOf, SessionId, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { Location } from "@earendil-works/pi-roam/v1/harness";

/** A ticket as its tracker says it. */
const Ticket = obj({
	/** `#4` on GitHub, `04` in `.scratch`. */
	id: str(),
	title: str(),
	/** Its address on GitHub, or its path in the project's folder. */
	where: str(),
	closed: bool(),
	/** The tickets it waits for that are not closed. */
	blockers: arr(str()),
});
export type Ticket = Static<typeof Ticket>;

/** What was read of a spec. */
const SpecRead = obj({ id: str(), title: str(), where: str(), closed: bool(), tickets: arr(Ticket) });
export type SpecRead = Static<typeof SpecRead>;

/** Why the last read failed. */
const Problem = oneOf("noGh", "noLogin", "notFound", "noAccess", "failed");
export type Problem = Static<typeof Problem>;

/** A ticket Loom began: the session it runs in, and whether its phase ended. */
const Run = obj({ ticket: str(), session: SessionId, built: bool() });
export type Run = Static<typeof Run>;

/** A flow's spec, as stored: its reference, the folder it was written from, the last read of it, and Loom's own runs. */
export const Work = obj({
	spec: union([str(), nul()]),
	place: union([Location, nul()]),
	read: union([SpecRead, nul()]),
	problem: union([Problem, nul()]),
	runs: arr(Run),
});
export type Work = Static<typeof Work>;

export const NO_WORK: Work = { spec: null, place: null, read: null, problem: null, runs: [] };

/** Where a spec is kept: an issue, by its path in GitHub's API, or a folder below `.scratch`. */
export type SpecRef =
	| { readonly kind: "github"; readonly issue: string }
	| { readonly kind: "local"; readonly feature: string };

/**
 * The spec `text` names: `#1`, `1`, an issue's address, or a path in `.scratch/<feature>`; none when it names neither.
 * An agent writes it, so only these exact shapes reach a command or a path.
 */
export function specRef(text: string): SpecRef | null {
	const local = /(?:^|\/)\.scratch\/([\w-][\w.-]*)(?:\/|$)/.exec(text.trim());
	if (local !== null) return { kind: "local", feature: local[1]! };
	const address = /^https:\/\/github\.com\/([\w-]+)\/([\w-][\w.-]*)\/issues\/(\d+)(?:[?#].*)?$/.exec(text.trim());
	if (address !== null) return { kind: "github", issue: `repos/${address[1]}/${address[2]}/issues/${address[3]}` };
	const number = /^#?(\d+)$/.exec(text.trim());
	// `gh` fills in the repository of the folder it runs in.
	return number === null ? null : { kind: "github", issue: `repos/{owner}/{repo}/issues/${number[1]}` };
}

export type TicketState = "blocked" | "ready" | "active" | "built" | "done";

/**
 * The state of `ticket`. What its tracker calls closed is done; else what Loom knows of its run. A ticket built here no
 * longer blocks others, though it is still open: `/implement` commits its work and does not close it.
 */
export function ticketState(ticket: Ticket, runs: readonly Run[]): TicketState {
	if (ticket.closed) return "done";
	const run = runOf(ticket.id, runs);
	if (run !== undefined) return run.built ? "built" : "active";
	return openBlockers(ticket, runs).length > 0 ? "blocked" : "ready";
}

/** The tickets `ticket` still waits for. */
export function openBlockers(ticket: Ticket, runs: readonly Run[]): readonly string[] {
	return ticket.blockers.filter((id) => runOf(id, runs)?.built !== true);
}

export function runOf(ticket: string, runs: readonly Run[]): Run | undefined {
	return runs.find((run) => run.ticket === ticket);
}

/** The tickets nobody has built yet, in order. */
export function unbuilt({ read, runs }: Work): readonly Ticket[] {
	return (read?.tickets ?? []).filter((ticket) => !["built", "done"].includes(ticketState(ticket, runs)));
}

/** An issue as GitHub's API answers it: the fields read here. */
export type Issue = {
	readonly number: number;
	readonly title: string;
	readonly state: string;
	readonly html_url: string;
	readonly body?: string | null;
	readonly pull_request?: unknown;
};

/** `issue` as a ticket that waits for `blockers`. */
export function issueTicket(issue: Issue, blockers: readonly string[]): Ticket {
	return {
		id: issueId(issue),
		title: issue.title,
		where: issue.html_url,
		closed: issue.state === "closed",
		blockers: [...blockers],
	};
}

export function issueId({ number }: Pick<Issue, "number">): string {
	return `#${number}`;
}

/** Whether `issue` says in its body that it is part of issue `parent`: for repositories without sub-issues. */
export function isPartOf(issue: Issue, parent: number): boolean {
	if (issue.pull_request !== undefined) return false;
	const body = issue.body ?? "";
	const line = /^\s*Part of:?\s+(.*)$/im.exec(body)?.[1] ?? "";
	return issueNumbers(line).includes(parent) || issueNumbers(section(body, "Parent")).includes(parent);
}

/** The issues `body` says block it: a `Blocked by: #2, #3` line, or a section of that name. */
export function bodyBlockers(body: string): readonly number[] {
	return issueNumbers(blockedByText(body));
}

/** The ticket in file `name` of a feature's `issues` folder, `text` its content; its blockers closed or not. */
export function fileTicket(name: string, where: string, text: string): Ticket {
	const id = /^\d+/.exec(name)?.[0] ?? name.replace(/\.md$/, "");
	const status = /^\W*Status:?\W*([\w-]+)/im.exec(text)?.[1]?.toLowerCase() ?? "";
	return {
		id,
		title: heading(text)?.replace(/^\d+\s*[:.–-]\s*/, "") ?? name,
		where,
		closed: DONE.has(status),
		blockers: [...new Set(blockedByText(text).match(/\b\d+\b/g) ?? [])],
	};
}

/** The words a local ticket's status says it is finished with: the skills name none, so the usual ones. */
const DONE: ReadonlySet<string> = new Set(["done", "closed", "resolved", "completed", "complete"]);

/** `tickets` waiting only for those among them still open; their ids matched by number (`1` is `01`). */
export function onlyOpenBlockers(tickets: readonly Ticket[]): Ticket[] {
	return tickets.map((ticket) => ({
		...ticket,
		blockers: ticket.blockers.flatMap((blocker) => {
			const found = tickets.find(({ id }) => Number(id) === Number(blocker));
			return found === undefined || found.closed || found === ticket ? [] : [found.id];
		}),
	}));
}

/** The first heading of `text`. */
export function heading(text: string): string | undefined {
	return /^#\s+(.+)$/m.exec(text)?.[1]?.trim();
}

function blockedByText(text: string): string {
	const line = /^\W*Blocked by\b\W*?:(.*)$/im.exec(text)?.[1];
	return line ?? section(text, "Blocked by");
}

/** What `text` has below its heading `title`, up to the next one. */
function section(text: string, title: string): string {
	const lines = text.split(/\r?\n/);
	const start = lines.findIndex((line) => new RegExp(`^#{1,6}\\s+${title}\\s*$`, "i").test(line));
	if (start === -1) return "";
	const rest = lines.slice(start + 1);
	const end = rest.findIndex((line) => /^#{1,6}\s/.test(line));
	return rest.slice(0, end === -1 ? undefined : end).join("\n");
}

/** The issues `text` names, as `#4` or by address. */
function issueNumbers(text: string): number[] {
	return [...new Set([...text.matchAll(/(?:#|\/issues\/)(\d+)\b/g)].map((match) => Number(match[1])))];
}
