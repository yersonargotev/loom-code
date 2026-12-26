// Specs and tickets as text: what names a spec, how each tracker's format is read, and the state a ticket is in.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import {
	bodyBlockers,
	fileTicket,
	isPartOf,
	NO_WORK,
	specRef,
	type Ticket,
	ticketState,
	unbuilt,
} from "../loom/tickets.ts";

const session = "s" as SessionId;
const ticket = (id: string, more: Partial<Ticket> = {}): Ticket => ({
	id,
	title: id,
	where: "",
	closed: false,
	blockers: [],
	...more,
});
const issue = (body: string) => ({ number: 5, title: "", state: "open", html_url: "", body });

it("takes an issue or a .scratch feature as a spec, and nothing else", () => {
	assert.deepEqual(specRef("#1"), { kind: "github", issue: "repos/{owner}/{repo}/issues/1" });
	assert.deepEqual(specRef("https://github.com/ana/tienda/issues/12"), {
		kind: "github",
		issue: "repos/ana/tienda/issues/12",
	});
	for (const path of [".scratch/pedidos/spec.md", ".scratch/pedidos", "/home/ana/tienda/.scratch/pedidos/spec.md"]) {
		assert.deepEqual(specRef(path), { kind: "local", feature: "pedidos" });
	}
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

it("reads a ticket's file", () => {
	const text = "# 03: Entregar el pedido\n\n**Blocked by:** 01, 02\n**Status:** ready-for-agent\n\n- [ ] Se entrega";
	assert.deepEqual(fileTicket("03-entregar.md", "x/03-entregar.md", text), {
		id: "03",
		title: "Entregar el pedido",
		where: "x/03-entregar.md",
		closed: false,
		blockers: ["01", "02"],
	});
	assert.equal(fileTicket("01-a.md", "", "# 01: A\n\nStatus: done").closed, true);
	assert.deepEqual(fileTicket("01-a.md", "", "# 01: A\n\n**Blocked by:** None, can start").blockers, []);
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
	assert.deepEqual(unbuilt({ ...NO_WORK, read, runs: [{ ...run, built: true }] }), [waits]);
});
