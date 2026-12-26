// Reads what the skills keep, on the machine the flow works on: GitHub's issues through that machine's own `gh`, signed
// in as its user (Loom keeps no token), and the project's files. It writes one thing: a ticket a person closes.
import type { Context } from "@earendil-works/pi-roam/v1";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";
import {
	bodyBlockers,
	closedText,
	docAt,
	fileTicket,
	heading,
	type Issue,
	isPartOf,
	issueId,
	issueKind,
	issueTicket,
	labelsOf,
	MAP_LABEL,
	mapParts,
	type RoleNames,
	roleNames,
	titleOfFile,
	trackerOf,
	withBlockers,
} from "./formats.ts";
import {
	type Doc,
	INBOX,
	issuePath,
	type Problem,
	type SpecRead,
	type SpecRef,
	type Survey,
	type WorkRow,
} from "./tickets.ts";

/** A read that failed for a reason the person is told. */
export class TrackerProblem extends Error {
	readonly problem: Problem;

	constructor(problem: Problem, detail = "") {
		super(`loom: ${problem} ${detail}`.trim());
		this.problem = problem;
	}
}

const REPO_ISSUES = "repos/{owner}/{repo}/issues";
const LABELS = "docs/agents/triage-labels.md";
const TRACKER = "docs/agents/issue-tracker.md";

/** The most folders of a project looked into for a repository of their own. */
const REPOS_MAX = 60;
/** The most names read of one folder, and the most features of `.scratch`: a panel, not a file browser. */
const NAMES_MAX = 200;
const FEATURES_MAX = 50;
/** The most notes opened for their titles; the rest go by their file names. */
const TITLES_MAX = 60;
/** The longest text shown of one file or issue. */
const TEXT_MAX = 200_000;

/** A folder the skills keep things in, by its path from the project's (`""`, or `app/`). */
type Repo = { readonly at: string; readonly git: boolean; readonly skills: boolean };

/** A project's folder on its machine, read for one call. */
export class Tracker {
	readonly #host: MachineHost;
	readonly #folder: string;
	readonly #context: Context;
	#open: Promise<readonly Issue[]> | undefined;
	#found: Promise<readonly Repo[]> | undefined;

	constructor(host: MachineHost, folder: string, context: Context) {
		this.#host = host;
		this.#folder = folder;
		this.#context = context;
	}

	/** The spec, map or inbox `ref` names, and its tickets. */
	async read(ref: SpecRef): Promise<SpecRead> {
		if (ref.kind === "local") return this.#readScratch(ref.feature, ref.within);
		const roles = roleNames(await this.#text((await this.#onGitHub()).at + LABELS));
		return ref.kind === "inbox" ? this.#readInbox(roles) : this.#readIssue(ref.issue, roles);
	}

	/** What the project has: its tracker, the specs and maps in it, and its notes. */
	async survey(): Promise<Survey> {
		const repos = await this.#repos();
		const setups = await Promise.all(repos.map(({ at }) => this.#text(at + TRACKER)));
		const setup = setups.find((text) => text !== undefined);
		const tracker = setup === undefined ? "none" : trackerOf(setup);
		const [local, github, docs] = await Promise.all([
			Promise.all(repos.map(({ at }) => this.#scratchWorks(at))),
			// Not every project is on GitHub: a failure here is no news, as following a spec tells it.
			tracker === "github" || tracker === "none" ? this.#githubWorks().catch(() => []) : [],
			Promise.all(repos.map(({ at }) => this.#docs(at))),
		]);
		return { tracker, works: [...local.flat(), ...github], docs: await this.#titled(docs.flat()) };
	}

	/** The text of a ticket, a spec or a note: an issue with its comments, or a file. */
	async text(where: string): Promise<string> {
		const issue = issuePath(where);
		if (issue === null) return (await this.#mustText(where)).slice(0, TEXT_MAX);
		const [{ body }, comments] = await Promise.all([
			this.#gh<Issue>(issue),
			this.#gh<{ readonly body: string; readonly user: { readonly login: string } | null }[]>(
				`${issue}/comments?per_page=100`,
			),
		]);
		const said = comments.map((comment) => `---\n\n**@${comment.user?.login ?? "?"}**\n\n${comment.body}`);
		return [body ?? "", ...said].join("\n\n").slice(0, TEXT_MAX);
	}

	/** Closes the ticket at `where`, as a person asked. */
	async close(where: string): Promise<void> {
		const issue = issuePath(where);
		if (issue !== null) {
			await this.#gh(issue, ["--method", "PATCH", "-f", "state=closed", "-f", "state_reason=completed"]);
			return;
		}
		const text = closedText(await this.#mustText(where));
		const written = await this.#host.env.writeFile(`${this.#folder}/${where}`, text, this.#context);
		if (!written.ok) throw new TrackerProblem("failed", written.error.message);
	}

	async #readIssue(issue: string, roles: RoleNames): Promise<SpecRead> {
		const [spec, below] = await Promise.all([
			this.#gh<Issue>(issue),
			this.#gh<Issue[]>(`${issue}/sub_issues?per_page=100`).catch((error) => {
				// A server without sub-issues answers 404, as a missing spec does: the spec's own read tells them apart.
				if (error instanceof TrackerProblem && error.problem === "notFound") return [];
				throw error;
			}),
		]);
		const repo = issue.slice(0, issue.lastIndexOf("/"));
		const issues =
			below.length > 0
				? below
				: (await this.#gh<Issue[]>(`${repo}?state=all&per_page=100`))
						.filter((other) => isPartOf(other, spec.number))
						.sort((a, b) => a.number - b.number);
		const map = labelsOf(spec).includes(MAP_LABEL);
		return {
			id: issueId(spec),
			title: spec.title,
			where: spec.html_url,
			closed: spec.state === "closed",
			tickets: await this.#issueTickets(issues, roles),
			kind: map ? "map" : "spec",
			...(map ? { map: mapParts(spec.body ?? "") } : {}),
		};
	}

	/** The open issues of no spec, oldest first, as `triage` goes through them. */
	async #readInbox(roles: RoleNames): Promise<SpecRead> {
		const loose = (await this.#openIssues()).filter((issue) => issueKind(issue) === "loose");
		return {
			id: INBOX,
			title: "",
			where: "",
			closed: false,
			tickets: await this.#issueTickets(loose.toReversed(), roles),
			kind: "inbox",
		};
	}

	#issueTickets(issues: readonly Issue[], roles: RoleNames) {
		return Promise.all(
			issues.map(async (ticket) => {
				if (ticket.state === "closed") return issueTicket(ticket, [], roles);
				if ((ticket.issue_dependencies_summary?.blocked_by ?? 0) > 0) {
					const path = new URL(ticket.url).pathname.slice(1);
					const blockers = await this.#gh<Issue[]>(`${path}/dependencies/blocked_by?per_page=100`);
					return issueTicket(ticket, blockers.filter((blocker) => blocker.state !== "closed").map(issueId), roles);
				}
				const named = new Set(bodyBlockers(ticket.body ?? ""));
				const open = issues.filter((other) => named.has(other.number) && other.state !== "closed");
				return issueTicket(ticket, open.map(issueId), roles);
			}),
		);
	}

	/** The repository's open issues, newest first: the first hundred, asked once. */
	#openIssues(): Promise<readonly Issue[]> {
		this.#open ??= this.#gh<Issue[]>(`${REPO_ISSUES}?state=open&per_page=100`).then((issues) =>
			issues.filter((issue) => issue.pull_request === undefined),
		);
		return this.#open;
	}

	async #githubWorks(): Promise<WorkRow[]> {
		const issues = await this.#openIssues();
		const works = issues.flatMap((issue): WorkRow[] => {
			const kind = issueKind(issue);
			return kind === "map" || kind === "spec" ? [{ spec: issueId(issue), title: issue.title, kind }] : [];
		});
		const loose = issues.some((issue) => issueKind(issue) === "loose");
		return loose ? [...works, { spec: INBOX, title: "", kind: "inbox" }] : works;
	}

	async #readScratch(feature: string, within: string): Promise<SpecRead> {
		const repos = await this.#repos();
		const having = await Promise.all(
			repos.map(async (repo) =>
				(await this.#names(`${repo.at}.scratch`, "directory")).includes(feature) ? repo : null,
			),
		);
		const holders = having.filter((repo) => repo !== null);
		// By the folder that was named; else wherever it is.
		const holder = holders.find(({ at }) => at === `${within}/`) ?? holders[0];
		if (holder === undefined) throw new TrackerProblem("notFound", feature);
		const folder = `${holder.at}.scratch/${feature}`;
		const roles = roleNames(await this.#text(holder.at + LABELS));
		const [spec, map, names] = await Promise.all([
			this.#text(`${folder}/spec.md`),
			this.#text(`${folder}/map.md`),
			this.#names(`${folder}/issues`),
		]);
		const files = names.filter((name) => name.endsWith(".md"));
		if (spec === undefined && map === undefined && files.length === 0) throw new TrackerProblem("notFound", folder);
		const tickets = await Promise.all(
			files.map(async (name) => {
				const path = `${folder}/issues/${name}`;
				return fileTicket(name, path, await this.#mustText(path), roles);
			}),
		);
		return {
			id: feature,
			title: heading(spec ?? map ?? "") ?? titleOfFile(feature),
			where: spec !== undefined ? `${folder}/spec.md` : map !== undefined ? `${folder}/map.md` : "",
			closed: false,
			tickets: withBlockers(tickets),
			// A map that became a spec is built from the spec.
			kind: spec === undefined && map !== undefined ? "map" : "spec",
			...(map === undefined ? {} : { map: mapParts(map) }),
		};
	}

	async #scratchWorks(at: string): Promise<WorkRow[]> {
		const features = (await this.#names(`${at}.scratch`, "directory")).slice(0, FEATURES_MAX);
		const works = await Promise.all(
			features.map(async (feature): Promise<WorkRow | null> => {
				const folder = `${at}.scratch/${feature}`;
				const [spec, map] = await Promise.all([this.#text(`${folder}/spec.md`), this.#text(`${folder}/map.md`)]);
				if (spec === undefined && map === undefined && (await this.#names(`${folder}/issues`)).length === 0)
					return null;
				const title = heading(spec ?? map ?? "") ?? titleOfFile(feature);
				return { spec: folder, title, kind: spec === undefined && map !== undefined ? "map" : "spec" };
			}),
		);
		return works.filter((work) => work !== null);
	}

	/** The notes the skills write and read, by where they keep them. */
	async #docs(at: string): Promise<Doc[]> {
		const below = async (folder: string) => (await this.#names(at + folder)).map((name) => `${folder}/${name}`);
		const [root, features, contexts, ...folders] = await Promise.all([
			this.#names(`${at}.`),
			this.#names(`${at}.scratch`, "directory"),
			this.#names(`${at}src`, "directory"),
			...["docs/adr", "docs/research", "research", ".out-of-scope", "docs/agents"].map(below),
		]);
		const inFeatures = await Promise.all(features.slice(0, FEATURES_MAX).map((name) => below(`.scratch/${name}`)));
		const inContexts = await Promise.all(
			contexts.slice(0, FEATURES_MAX).flatMap((name) => [below(`src/${name}`), below(`src/${name}/docs/adr`)]),
		);
		const paths = [
			...root.filter((name) =>
				/^((GLOSSARY|CONTEXT)(-MAP)?|CODING_STANDARDS|RESEARCH|to-questionnaire-.+)\.md$/.test(name),
			),
			...inContexts.flat().filter((path) => /\/(GLOSSARY|CONTEXT)\.md$|\/docs\/adr\//.test(path)),
			...folders.flat(),
			...inFeatures.flat().filter((path) => !/\/(spec|map)\.md$/.test(path)),
		];
		const docs = paths.map(docAt).filter((doc) => doc !== null);
		return docs.map((doc) => ({ ...doc, path: at + doc.path }));
	}

	#titled(docs: readonly Doc[]): Promise<Doc[]> {
		return Promise.all(docs.map((doc, index) => (index < TITLES_MAX ? this.#named(doc) : doc)));
	}

	/** `doc` by the title its text opens with; a glossary keeps its file's name, which says which one it is. */
	async #named(doc: Doc): Promise<Doc> {
		if (doc.group === "glossary") return doc;
		const text = await this.#text(doc.path).catch(() => undefined);
		return { ...doc, title: heading(text ?? "") ?? doc.title };
	}

	/**
	 * Where the skills keep things: the project's folder, and each folder right below it that is a repository or that the
	 * skills have written in. An agent asked for a new app often makes its repository in a folder of the project.
	 */
	#repos(): Promise<readonly Repo[]> {
		this.#found ??= (async () => {
			const [own, below] = await Promise.all([this.#marks(""), this.#names(".", "directory")]);
			const folders = below.filter((name) => !name.startsWith(".") && name !== "node_modules").slice(0, REPOS_MAX);
			const nested = await Promise.all(folders.map((name) => this.#marks(`${name}/`)));
			return [own, ...nested.filter(({ git, skills }) => git || skills)];
		})();
		return this.#found;
	}

	async #marks(at: string): Promise<Repo> {
		const listed = await this.#host.env.listDir(`${this.#folder}/${at}`, this.#context);
		const names = new Set(listed.ok ? listed.value.map(({ name }) => name) : []);
		const skills = [".scratch", "GLOSSARY.md", "CONTEXT.md"].some((name) => names.has(name));
		return { at, git: names.has(".git"), skills };
	}

	/** The repository whose issues are read: the project's folder, unless only a folder below it is one. */
	async #onGitHub(): Promise<Repo> {
		const repos = await this.#repos();
		return repos.find(({ git }) => git) ?? repos[0]!;
	}

	/** The names in `folder`, sorted; none when it isn't there. */
	async #names(folder: string, kind: "file" | "directory" = "file"): Promise<string[]> {
		const listed = await this.#host.env.listDir(`${this.#folder}/${folder}`, this.#context);
		if (!listed.ok) return [];
		return listed.value
			.filter((entry) => entry.kind === kind)
			.map(({ name }) => name)
			.sort()
			.slice(0, NAMES_MAX);
	}

	/** The text of `path`; none when it isn't there. */
	async #text(path: string): Promise<string | undefined> {
		const text = await this.#host.env.readTextFile(`${this.#folder}/${path}`, this.#context);
		if (text.ok) return text.value;
		if (["not_found", "not_directory"].includes(text.error.code)) return undefined;
		throw new TrackerProblem("failed", text.error.message);
	}

	async #mustText(path: string): Promise<string> {
		const text = await this.#text(path);
		if (text === undefined) throw new TrackerProblem("notFound", path);
		return text;
	}

	/** What GitHub answers at `path`, asked by the machine's `gh` in the project's folder. */
	async #gh<T>(path: string, options: readonly string[] = ["--method", "GET"]): Promise<T> {
		const args = ["api", ...options, path];
		const cwd = `${this.#folder}/${(await this.#onGitHub()).at}`;
		let stdout = "";
		let stderr = "";
		const windows = this.#host.platform === "windows";
		const result = await this.#host.env.exec(
			windows ? ["gh", ...args] : ["sh", "-c", GH_SH, "gh", ...args],
			{
				cwd,
				timeout: GH_TIMEOUT_MS,
				env: { GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", GH_PAGER: "cat", NO_COLOR: "1" },
				onOutput: (text, _context, { stream }) => {
					if (stream === "stdout") stdout += text;
					else stderr += text;
				},
			},
			this.#context,
		);
		if (!result.ok) {
			this.#context.abortSignal?.throwIfAborted();
			throw new TrackerProblem(
				windows && result.error.code === "spawn_error" ? "noGh" : "failed",
				result.error.message,
			);
		}
		const { exitCode } = result.value;
		if (exitCode === 0) return JSON.parse(stdout) as T;
		if (exitCode === NO_PROGRAM) throw new TrackerProblem("noGh");
		if (exitCode === GH_NO_LOGIN || stderr.includes("HTTP 401")) throw new TrackerProblem("noLogin");
		throw new TrackerProblem(NOT_THERE.test(stderr) ? "notFound" : "failed", stderr.trim());
	}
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
