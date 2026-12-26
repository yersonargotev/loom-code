// Specs, maps and tickets as text: what names one, how each format the skills write is read, and a ticket's state.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import {
	bodyBlockers,
	closedText,
	docAt,
	fileTicket,
	type Issue,
	isPartOf,
	issueKind,
	issueTicket,
	mapParts,
	pathEnd,
	readable,
	roleNames,
	shortened,
	trackerOf,
	withBlockers,
} from "../loom/formats.ts";
import { NO_WORK, nextTicket, skillFor, specRef, type Ticket, ticketState, unbuilt } from "../loom/tickets.ts";

const session = "s" as SessionId;
const ticket = (id: string, more: Partial<Ticket> = {}): Ticket => ({
	id,
	title: id,
	where: "",
	closed: false,
	blockers: [],
	...more,
});
const issue = (body: string, more: Partial<Issue> = {}): Issue => ({
	number: 5,
	title: "",
	state: "open",
	url: "",
	html_url: "",
	body,
	...more,
});

it("takes an issue, a .scratch feature or the inbox, and nothing else", () => {
	assert.deepEqual(specRef("#1"), { kind: "github", issue: "repos/{owner}/{repo}/issues/1" });
	assert.deepEqual(specRef("https://github.com/ana/tienda/issues/12"), {
		kind: "github",
		issue: "repos/ana/tienda/issues/12",
	});
	for (const [path, within] of [
		[".scratch/pedidos/spec.md", ""],
		[".scratch/pedidos", ""],
		["/home/ana/tienda/.scratch/pedidos/map.md", "tienda"],
		["app/.scratch/pedidos/spec.md", "app"],
	] as const) {
		assert.deepEqual(specRef(path), { kind: "local", feature: "pedidos", within });
	}
	assert.deepEqual(specRef("inbox"), { kind: "inbox" });
	for (const other of ["", "la spec", ".scratch/../..", ".scratch/", "#1; rm -rf ~", "https://example.com/issues/1"]) {
		assert.equal(specRef(other), null, other);
	}
});

it("reads a ticket's spec and blockers from its body", () => {
	assert.equal(isPartOf(issue("Part of #1\n\nHace algo"), 1), true);
	assert.equal(isPartOf(issue("## Parent\n\nhttps://github.com/a/b/issues/1\n\n## What\n\n#7"), 1), true);
	assert.equal(isPartOf(issue("Como en #1"), 1), false);
	assert.equal(isPartOf(issue("Part of #12"), 1), false);
	assert.deepEqual(bodyBlockers("Blocked by: #2, #3\n\nVer #9"), [2, 3]);
	assert.deepEqual(bodyBlockers("**Blocked by:** #2"), [2]);
	assert.deepEqual(bodyBlockers("## Blocked by\n\n- #2\n- #3\n\n## Otra\n\n#9"), [2, 3]);
	assert.deepEqual(bodyBlockers("Blocked by: None"), []);
});

it("tells maps, specs, tickets and loose issues apart", () => {
	assert.equal(issueKind(issue("", { labels: [{ name: "wayfinder:map" }] })), "map");
	assert.equal(issueKind(issue("", { sub_issues_summary: { total: 3 } })), "spec");
	assert.equal(issueKind(issue("## Problem Statement\n\nHay filas")), "spec");
	assert.equal(issueKind(issue("Part of #1")), "ticket");
	assert.equal(issueKind(issue("", { parent_issue_url: "https://api.github.com/x" })), "ticket");
	assert.equal(issueKind(issue("No abre en mi teléfono", { parent_issue_url: null })), "loose");
});

it("reads the labels of triage and wayfinder, by the project's own names", () => {
	const roles = roleNames(
		"| `needs-info` | `falta-info` | Espera |\n| `ready-for-human` | `ready-for-human` | A mano |",
	);
	const read = (label: string) => issueTicket(issue("", { labels: [label] }), [], roles);
	assert.equal(read("falta-info").role, "needs-info");
	assert.equal(read("ready-for-human").role, "ready-for-human");
	assert.equal(read("wayfinder:grilling").type, "grilling");
	assert.equal(issueTicket(issue("", { assignees: [{}] }), []).claimed, true);
});

it("reads the file of a ticket to build", () => {
	const text =
		"# 03: Entregar el pedido\n\n**Blocked by:** 01, 02\n**Status:** ready-for-agent\n\n- [x] Se entrega\n- [ ] Avisa";
	assert.deepEqual(fileTicket("03-entregar.md", "x/03-entregar.md", text), {
		blockedBy: " 01, 02",
		ticket: {
			id: "03",
			title: "Entregar el pedido",
			where: "x/03-entregar.md",
			closed: false,
			blockers: [],
			claimed: false,
			role: "ready-for-agent",
			criteria: { done: 1, all: 2 },
		},
	});
});

it("reads the file of a decision on a map", () => {
	const text = "Type: grilling\nStatus: claimed\nBlocked by: 01\n\n## Question\n\n¿Quién entrega?";
	const { ticket: read } = fileTicket("02-quien-entrega.md", "", text);
	assert.deepEqual([read.title, read.type, read.claimed, read.closed], ["Quien entrega", "grilling", true, false]);
	assert.equal(fileTicket("02-a.md", "", text.replace("claimed", "resolved")).ticket.closed, true);
	// Words in the text are no status.
	assert.equal(fileTicket("02-a.md", "", "# A\n\nEl status done se ve.\n\n- [ ] Status visible").ticket.closed, false);
});

it("finds the blockers a file names, by number or by title", () => {
	const file = (id: string, title: string, blockedBy: string, status = "ready-for-agent") =>
		fileTicket(`${id}-t.md`, "", `# ${id}: ${title}\n\n**Blocked by:** ${blockedBy}\n**Status:** ${status}`);
	const waits = (...files: ReturnType<typeof file>[]) => withBlockers(files).map(({ blockers }) => blockers);
	const first = file("01", "Preparar", "None (can start immediately)");
	const second = file("02", "Crear 3 estados", "1: Preparar");
	assert.deepEqual(waits(first, second, file("03", "Avisar", "Preparar, Crear 3 estados")), [
		[],
		["01"],
		["01", "02"],
	]);
	assert.deepEqual(waits(file("01", "Preparar", "None", "done"), second), [[], []]);
});

it("shows a ticket's file without what the panel already says", () => {
	const text = "# 01: A\n\n**What to build:** B\n\n**Blocked by:** None\n\n**Status:** ready-for-agent\n\n- [ ] C\n";
	assert.equal(readable(text).replaceAll(/\n+/g, "|"), "**What to build:** B|- [ ] C");
	assert.equal(readable("Type: task\nStatus: open\n\n## Question\n\nD"), "## Question\n\nD");
});

it("closes a ticket's file without touching the rest", () => {
	assert.equal(
		closedText("# 01: A\n\n**Status:** ready-for-agent\n\nTexto"),
		"# 01: A\n\n**Status:** resolved\n\nTexto",
	);
	assert.equal(closedText("Type: task\nStatus: claimed\n"), "Type: task\nStatus: resolved\n");
	assert.equal(closedText("# 01: A\n\nTexto"), "# 01: A\n\n**Status:** resolved\n\nTexto");
	for (const text of ["# 01: A\n\nTexto", "Status: claimed"]) {
		assert.equal(fileTicket("01-a.md", "", closedText(text)).ticket.closed, true);
	}
});

it("reads a map, a tracker's setup and the project's notes", () => {
	const map = "# Lavandería\n\n## Destination\n\nUna spec.\n\n## Decisions so far\n\n<!-- index -->\n- [A](x): sí\n";
	assert.deepEqual(mapParts(map), { destination: "Una spec.", decisions: "- [A](x): sí", fog: "" });
	assert.equal(trackerOf("# Issue tracker: Local Markdown"), "local");
	assert.equal(trackerOf("# Issue tracker: GitHub"), "github");
	assert.equal(trackerOf("Usamos Jira"), "other");
	assert.deepEqual(docAt("docs/adr/0001-pedidos-por-eventos.md"), {
		group: "decisions",
		title: "Pedidos por eventos",
		path: "docs/adr/0001-pedidos-por-eventos.md",
	});
	assert.equal(docAt("src/pedidos/GLOSSARY.md")?.title, "GLOSSARY.md · pedidos");
	assert.equal(docAt("GLOSSARY.md")?.group, "glossary");
	assert.equal(docAt("docs/agents/domain.md")?.group, "setup");
	assert.equal(docAt("docs/adr/foto.png"), null);
});

it("puts Loom's own runs over what the tracker says", () => {
	const waits = ticket("#3", { blockers: ["#2"] });
	const run = { ticket: "#2", session };
	assert.equal(ticketState(ticket("#2"), []), "ready");
	assert.equal(ticketState(waits, []), "blocked");
	assert.equal(ticketState(ticket("#2"), [{ ...run, built: false }]), "active");
	assert.equal(ticketState(waits, [{ ...run, built: false }]), "blocked");
	assert.equal(ticketState(ticket("#2"), [{ ...run, built: true }]), "built");
	assert.equal(ticketState(waits, [{ ...run, built: true }]), "ready");
	assert.equal(ticketState(ticket("#2", { closed: true }), [{ ...run, built: false }]), "done");
	const read = { id: "#1", title: "", where: "", closed: false, tickets: [ticket("#2"), waits] };
	const work = { ...NO_WORK, read, runs: [{ ...run, built: true }] };
	assert.deepEqual(unbuilt(work), [waits]);
	assert.equal(nextTicket(work), waits);
});

it("knows which skill goes on with a ticket", () => {
	const skill = (kind: "spec" | "map" | "inbox", more: Partial<Ticket>) => {
		const one = ticket("1", more);
		return skillFor(one, { ...NO_WORK, read: { id: "", title: "", where: "", closed: false, tickets: [one], kind } });
	};
	assert.equal(skill("spec", {}), "implement");
	assert.equal(skill("map", { type: "grilling" }), "wayfinder");
	assert.equal(skill("map", { claimed: true }), null);
	assert.equal(skill("inbox", {}), "triage");
	assert.equal(skill("inbox", { role: "ready-for-agent" }), "implement");
	assert.equal(skill("inbox", { role: "needs-info" }), "triage");
	assert.equal(skill("spec", { role: "ready-for-human" }), null);
	assert.equal(skill("spec", { closed: true }), null);
});

it("shortens a name between words, and a path to its end", () => {
	assert.equal(shortened("Una app\n para la lavandería", 60), "Una app para la lavandería");
	assert.equal(shortened("Creación de la landing de dulces mágicos", 28), "Creación de la landing de…");
	assert.equal(shortened("a".repeat(20), 10), `${"a".repeat(9)}…`);
	assert.equal(pathEnd("dulces/.scratch/landing/issues/03-puerta.md"), "…/issues/03-puerta.md");
	assert.equal(pathEnd("GLOSSARY.md"), "GLOSSARY.md");
});
