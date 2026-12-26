// Reads a spec and its tickets on the machine the flow works on: GitHub's through that machine's own `gh`, signed in as
// its user (Loom keeps no token), or the files in `.scratch`. It only reads.
import type { Context } from "@earendil-works/pi-roam/v1";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";
import {
	bodyBlockers,
	fileTicket,
	heading,
	type Issue,
	isPartOf,
	issueId,
	issueTicket,
	onlyOpenBlockers,
	type Problem,
	type SpecRead,
	type SpecRef,
} from "./tickets.ts";

/** A read that failed for a reason the person is told. */
export class TrackerProblem extends Error {
	readonly problem: Problem;

	constructor(problem: Problem, detail = "") {
		super(`loom: ${problem} ${detail}`.trim());
		this.problem = problem;
	}
}

/** The spec `ref` names and its tickets, read on `host` from the project's `folder`. */
export function readSpec(host: MachineHost, folder: string, ref: SpecRef, context: Context): Promise<SpecRead> {
	return ref.kind === "github"
		? readGitHub(host, folder, ref.issue, context)
		: readScratch(host, folder, ref.feature, context);
}

/** An issue listed below another: GitHub counts the open ones it waits for. */
type SubIssue = Issue & {
	readonly url: string;
	readonly issue_dependencies_summary?: { readonly blocked_by?: number };
};

async function readGitHub(host: MachineHost, folder: string, issue: string, context: Context): Promise<SpecRead> {
	const get = <T>(path: string) => ghApi<T>(host, folder, path, context);
	const [spec, below] = await Promise.all([
		get<SubIssue>(issue),
		get<SubIssue[]>(`${issue}/sub_issues?per_page=100`).catch((error) => {
			// A server without sub-issues answers 404, as a missing spec does: the spec's own read tells them apart.
			if (error instanceof TrackerProblem && error.problem === "notFound") return [];
			throw error;
		}),
	]);
	const repo = issue.slice(0, issue.lastIndexOf("/"));
	const issues =
		below.length > 0
			? below
			: (await get<SubIssue[]>(`${repo}?state=all&per_page=100`))
					.filter((other) => isPartOf(other, spec.number))
					.sort((a, b) => a.number - b.number);
	const tickets = await Promise.all(
		issues.map(async (ticket) => {
			if (ticket.state === "closed") return issueTicket(ticket, []);
			if ((ticket.issue_dependencies_summary?.blocked_by ?? 0) > 0) {
				const path = new URL(ticket.url).pathname.slice(1);
				const blockers = await get<Issue[]>(`${path}/dependencies/blocked_by?per_page=100`);
				return issueTicket(ticket, blockers.filter((blocker) => blocker.state !== "closed").map(issueId));
			}
			const named = new Set(bodyBlockers(ticket.body ?? ""));
			const open = issues.filter((other) => named.has(other.number) && other.state !== "closed");
			return issueTicket(ticket, open.map(issueId));
		}),
	);
	return { id: issueId(spec), title: spec.title, where: spec.html_url, closed: spec.state === "closed", tickets };
}

const GH_TIMEOUT_MS = 15_000;

/** The exit code `gh` ends with when nobody is signed in, and a shell's when it finds no program. */
const GH_NO_LOGIN = 4;
const NO_PROGRAM = 127;

/** What `gh` says of an issue this account can't see, and of a folder that has no repository on GitHub. */
const NOT_THERE = /HTTP 40[34]|HTTP 410|unable to expand placeholder|not a git repository|no git remotes/;

/** Where `gh` is often installed and a server started from the desktop does not look. */
const GH_SH =
	'PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:/home/linuxbrew/.linuxbrew/bin:$HOME/.local/bin" exec gh "$@"';

/** What GitHub answers a GET of `path`, asked by the machine's `gh` in `folder`. */
async function ghApi<T>(host: MachineHost, folder: string, path: string, context: Context): Promise<T> {
	const args = ["api", "--method", "GET", path];
	let stdout = "";
	let stderr = "";
	const result = await host.env.exec(
		host.platform === "windows" ? ["gh", ...args] : ["sh", "-c", GH_SH, "gh", ...args],
		{
			cwd: folder,
			timeout: GH_TIMEOUT_MS,
			env: { GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", GH_PAGER: "cat", NO_COLOR: "1" },
			onOutput: (text, _context, { stream }) => {
				if (stream === "stdout") stdout += text;
				else stderr += text;
			},
		},
		context,
	);
	if (!result.ok) {
		context.abortSignal?.throwIfAborted();
		throw new TrackerProblem(
			host.platform === "windows" && result.error.code === "spawn_error" ? "noGh" : "failed",
			result.error.message,
		);
	}
	const { exitCode } = result.value;
	if (exitCode === 0) return JSON.parse(stdout) as T;
	if (exitCode === NO_PROGRAM) throw new TrackerProblem("noGh");
	if (exitCode === GH_NO_LOGIN || stderr.includes("HTTP 401")) throw new TrackerProblem("noLogin");
	throw new TrackerProblem(NOT_THERE.test(stderr) ? "notFound" : "failed", stderr.trim());
}

async function readScratch(host: MachineHost, folder: string, feature: string, context: Context): Promise<SpecRead> {
	const { env } = host;
	const where = `.scratch/${feature}`;
	const read = async (path: string): Promise<string> => {
		const text = await env.readTextFile(`${folder}/${path}`, context);
		if (text.ok) return text.value;
		throw new TrackerProblem(text.error.code === "not_found" ? "notFound" : "failed", text.error.message);
	};
	const spec = await read(`${where}/spec.md`);
	const listed = await env.listDir(`${folder}/${where}/issues`, context);
	if (!listed.ok && listed.error.code !== "not_found") throw new TrackerProblem("failed", listed.error.message);
	const names = (listed.ok ? listed.value : [])
		.filter(({ name, kind }) => kind === "file" && name.endsWith(".md"))
		.map(({ name }) => name)
		.sort();
	const tickets = await Promise.all(
		names.map(async (name) => {
			const path = `${where}/issues/${name}`;
			return fileTicket(name, path, await read(path));
		}),
	);
	return {
		id: feature,
		title: heading(spec) ?? feature,
		where: `${where}/spec.md`,
		closed: false,
		tickets: onlyOpenBlockers(tickets),
	};
}
