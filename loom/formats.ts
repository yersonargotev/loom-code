// The files and issues Matt Pocock's skills write, read as text: tickets (`to-tickets`, `wayfinder`, `triage`), maps and
// the notes a project keeps. Pure: `tracker.ts` does the reading.
import type { Doc, Role, Ticket, TicketType } from "./tickets.ts";

/** An issue as GitHub's API answers it: the fields read here. */
export type Issue = {
	readonly number: number;
	readonly title: string;
	readonly state: string;
	readonly url: string;
	readonly html_url: string;
	readonly body?: string | null;
	readonly labels?: readonly (string | { readonly name?: string })[];
	readonly assignees?: readonly unknown[] | null;
	readonly pull_request?: unknown;
	readonly parent_issue_url?: string | null;
	readonly sub_issues_summary?: { readonly total?: number };
	/** GitHub counts the open issues it waits for. */
	readonly issue_dependencies_summary?: { readonly blocked_by?: number };
};

/** What each triage role is called in this project's tracker: `docs/agents/triage-labels.md`. */
export type RoleNames = Readonly<Record<string, Role>>;

const ROLES: readonly Role[] = ["needs-triage", "needs-info", "ready-for-agent", "ready-for-human", "wontfix"];
const DEFAULT_ROLES: RoleNames = Object.fromEntries(ROLES.map((role) => [role, role]));

/** The names in the table of `triage-labels.md`; the skills' own where it has none. */
export function roleNames(table: string | undefined): RoleNames {
	const rows = (table ?? "").split("\n").flatMap((line) => {
		const [skill, ours] = line
			.split("|")
			.slice(1, 3)
			.map((cell) => cell.replaceAll("`", "").trim());
		const role = ROLES.find((name) => name === skill);
		return role === undefined || ours === undefined || ours === "" ? [] : [[ours, role] as const];
	});
	return { ...DEFAULT_ROLES, ...Object.fromEntries(rows) };
}

/** `issue` as a ticket that waits for `blockers`. */
export function issueTicket(issue: Issue, blockers: readonly string[], roles: RoleNames = DEFAULT_ROLES): Ticket {
	const labels = labelsOf(issue);
	const role = labels.map((label) => roles[label]).find((found) => found !== undefined);
	return {
		id: issueId(issue),
		title: issue.title,
		where: issue.html_url,
		closed: issue.state === "closed",
		blockers: [...blockers],
		claimed: (issue.assignees?.length ?? 0) > 0,
		...optional("role", role),
		...optional("type", labels.map((label) => ticketType(label.replace(/^wayfinder:/, ""))).find(Boolean)),
		...optional("criteria", criteria(issue.body ?? "")),
	};
}

export function issueId({ number }: Pick<Issue, "number">): string {
	return `#${number}`;
}

export function labelsOf({ labels }: Issue): readonly string[] {
	return (labels ?? []).map((label) => (typeof label === "string" ? label : (label.name ?? "")));
}

export const MAP_LABEL = "wayfinder:map";

/** What an open issue is: a wayfinder map, a spec (it has tickets, or `to-spec` wrote it), a ticket of one, or loose. */
export function issueKind(issue: Issue): "map" | "spec" | "ticket" | "loose" {
	if (labelsOf(issue).includes(MAP_LABEL)) return "map";
	const body = issue.body ?? "";
	if ((issue.sub_issues_summary?.total ?? 0) > 0 || /^#{1,3}\s+Problem Statement\s*$/im.test(body)) return "spec";
	return (issue.parent_issue_url ?? null) !== null || parentsNamed(body).length > 0 ? "ticket" : "loose";
}

/** Whether `issue` says in its body that it is part of issue `parent`: for repositories without sub-issues. */
export function isPartOf(issue: Issue, parent: number): boolean {
	return issue.pull_request === undefined && parentsNamed(issue.body ?? "").includes(parent);
}

function parentsNamed(body: string): readonly number[] {
	const line = /^\s*Part of:?\s+(.*)$/im.exec(body)?.[1] ?? "";
	return issueNumbers(`${line}\n${section(body, "Parent(?: \\(optional\\))?")}`);
}

/** The issues `body` says block it: a `Blocked by: #2, #3` line, or a section of that name. */
export function bodyBlockers(body: string): readonly number[] {
	return issueNumbers(blockedByText(body));
}

/** A ticket's file as read, before its blockers are looked up among the others. */
export type FileTicket = { readonly ticket: Ticket; readonly blockedBy: string };

/** The ticket in file `name` of a feature's `issues` folder, `text` its content. */
export function fileTicket(name: string, where: string, text: string, roles: RoleNames = DEFAULT_ROLES): FileTicket {
	const status = field(text, "Status");
	const role = roles[status];
	return {
		blockedBy: blockedByText(text),
		ticket: {
			id: /^\d+/.exec(name)?.[0] ?? name.replace(/\.md$/, ""),
			title: heading(text)?.replace(/^\d+\s*[:.–-]\s*/, "") ?? titleOfFile(name),
			where,
			closed: CLOSED.has(status) || role === "wontfix",
			blockers: [],
			claimed: status === "claimed",
			...optional("role", role),
			...optional("type", ticketType(field(text, "Type"))),
			...optional("criteria", criteria(text)),
		},
	};
}

/** What closing a local ticket writes: the word `wayfinder` uses, as `to-tickets` names none. */
const CLOSED_WORD = "resolved";
/** The words a local ticket's status says it is finished with: agents write any of the usual ones. */
const CLOSED: ReadonlySet<string> = new Set([CLOSED_WORD, "done", "closed", "completed", "complete"]);

/** `text`, a ticket's file, with its status closed: its line changed in place, or one added below the title. */
export function closedText(text: string): string {
	const line = /^([ \t*_>-]*Status[*_]*:[ \t*_`]*)([\w-]+).*$/im;
	if (line.test(text)) return text.replace(line, (_all, before: string) => `${before}${CLOSED_WORD}`);
	const status = `**Status:** ${CLOSED_WORD}`;
	const title = /^#\s+.+$/m.exec(text);
	if (title === null) return `${status}\n\n${text}`;
	const end = title.index + title[0].length;
	return `${text.slice(0, end)}\n\n${status}${text.slice(end)}`;
}

/** The tickets of `files`, each waiting for those it names that are still open: by number (`1` is `01`) or by title. */
export function withBlockers(files: readonly FileTicket[]): Ticket[] {
	return files.map(({ ticket, blockedBy }) => {
		const text = blockedBy.toLowerCase();
		// A number counts at the start of an item only: a title may have numbers of its own.
		const numbers = new Set(
			text
				.split(/[,;\n]|\band\b|\by\b/)
				.flatMap((item) => /^[\s*[\-#`]*(\d+)\b/.exec(item)?.[1] ?? [])
				.map(Number),
		);
		const waits = files.filter(
			({ ticket: other }) =>
				other !== ticket &&
				!other.closed &&
				(numbers.has(Number(other.id)) || text.includes(other.title.toLowerCase())),
		);
		return { ...ticket, blockers: waits.map(({ ticket: other }) => other.id) };
	});
}

/** The parts of a wayfinder map a person looks for: where it goes, what is settled, what is not. */
export function mapParts(text: string): { destination: string; decisions: string; fog: string } {
	const part = (title: string) =>
		section(text, title)
			.replaceAll(/<!--[\s\S]*?-->/g, "")
			.trim()
			.slice(0, PART_MAX);
	return {
		destination: part("Destination"),
		decisions: part("Decisions[ -]so[ -]far"),
		fog: part("Not yet specified"),
	};
}
const PART_MAX = 8_000;

/** Which tracker `docs/agents/issue-tracker.md` sets up, by its title; `other` for one described in prose. */
export function trackerOf(text: string): "github" | "gitlab" | "local" | "other" {
	const title = heading(text)?.toLowerCase() ?? "";
	if (title.includes("github")) return "github";
	if (title.includes("gitlab")) return "gitlab";
	return /local|markdown/.test(title) ? "local" : "other";
}

/** The first heading of `text`. */
export function heading(text: string): string | undefined {
	return /^#\s+(.+)$/m.exec(text)?.[1]?.trim();
}

/** `text` without the heading it opens with. */
export function withoutTitle(text: string): string {
	return text.replace(/^\s*#\s+.+\n?/, "");
}

/** A ticket's file as a person reads it: without the title and the fields the panel already shows above it. */
export function readable(text: string): string {
	return withoutTitle(text)
		.replaceAll(/^(\*\*)?(Status|Type|Blocked by|Label|Labels)(:\*\*|\*\*:|:)[^\n]*\n?/gim, "")
		.trim();
}

/** A file's name as a title: `0001-pedidos-por-eventos.md` is "Pedidos por eventos". */
export function titleOfFile(name: string): string {
	const words = name
		.replace(/\.md$/i, "")
		.replace(/^\d+[-_ ]+/, "")
		.replaceAll(/[-_]+/g, " ")
		.trim();
	return words === "" ? name : words[0]!.toUpperCase() + words.slice(1);
}

/** The note at `path` (from the project's folder) as the panel lists it; none for a file the skills don't write. */
export function docAt(path: string): Doc | null {
	const name = path.slice(path.lastIndexOf("/") + 1);
	if (!name.endsWith(".md")) return null;
	const doc = (group: Doc["group"], title = titleOfFile(name)): Doc => ({ group, title, path });
	if (/^(GLOSSARY|CONTEXT)(-MAP)?\.md$/.test(name)) {
		const context = /^src\/([^/]+)\//.exec(path)?.[1];
		return doc("glossary", context === undefined ? name : `${name} · ${context}`);
	}
	if (/(^|\/)docs\/adr\//.test(path)) return doc("decisions");
	if (path.startsWith("docs/agents/")) return doc("setup");
	if (name === "CODING_STANDARDS.md") return doc("setup", name);
	if (path.startsWith(".out-of-scope/")) return doc("rejected");
	return doc("notes");
}

/** What a ticket's checklist says: how many of its criteria are met. */
function criteria(text: string): { done: number; all: number } | undefined {
	const boxes = [...text.matchAll(/^\s*[-*] \[([ xX])\]/gm)];
	return boxes.length === 0 ? undefined : { done: boxes.filter(([, mark]) => mark !== " ").length, all: boxes.length };
}

const TYPES: readonly TicketType[] = ["research", "prototype", "grilling", "task"];
function ticketType(word: string): TicketType | undefined {
	return TYPES.find((type) => type === word);
}

/** What a line may have before its name: a list mark, a quote, bold. */
const LINE = "^[ \\t*_>-]*";

/** The word a file's `<name>:` line has, in lower case. */
function field(text: string, name: string): string {
	return new RegExp(`${LINE}${name}[*_]*:\\W*([\\w-]+)`, "im").exec(text)?.[1]?.toLowerCase() ?? "";
}

function blockedByText(text: string): string {
	const line = new RegExp(`${LINE}Blocked by[*_]*:(.*)$`, "im").exec(text)?.[1]?.replace(/^\*+/, "");
	return line ?? section(text, "Blocked by");
}

/** What `text` has below its heading `title` (a pattern), up to the next one. */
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

/** `{ [name]: value }`, or nothing for none: the stored shapes leave a field out rather than hold `undefined`. */
function optional<K extends string, V>(name: K, value: V | undefined): { [P in K]?: V } {
	return (value === undefined ? {} : { [name]: value }) as { [P in K]?: V };
}

/** `text` on one line of at most `max` characters, cut between words. */
export function shortened(text: string, max: number): string {
	const line = text.replaceAll(/\s+/g, " ").trim();
	if (line.length <= max) return line;
	const cut = line.slice(0, max);
	const space = cut.lastIndexOf(" ");
	// One long word has no better place to cut.
	return `${cut.slice(0, space > max / 2 ? space : max - 1).replace(/[\s,.;:]+$/, "")}…`;
}

/** The end of a path, which tells one file from another: `…/issues/03-door.md`. */
export function pathEnd(path: string): string {
	const parts = path.split("/");
	return parts.length <= 2 ? path : `…/${parts.slice(-2).join("/")}`;
}
