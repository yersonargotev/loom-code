// The road's rules: which steps follow which, what is offered, and what is refused.
import assert from "node:assert/strict";
import { it } from "node:test";
import { agreedNext, begin, finish, newRoad, type PhaseId, type Report, type Road } from "../loom/flow.ts";

/** `road` after `phase` ran and ended with `report`. */
function ran(road: Road, phase: PhaseId, report: Omit<Report, "phase" | "summary"> = {}): Road {
	const begun = begin(road, phase);
	assert.ok(begun !== null);
	const done = finish(begun, { phase, summary: `${phase} listo`, ...report });
	assert.ok(done !== null);
	return done;
}

const phases = (road: Road) => road.steps.map((step) => step.phase);
const statusOf = (road: Road, phase: PhaseId) => road.steps.find((step) => step.phase === phase)?.status;

it("offers the front door first, and opens the interview's road from it", () => {
	const road = newRoad("Una lavandería");
	assert.deepEqual(road.offer?.phases, ["start"]);
	const after = ran(road, "start", { next: "grill-with-docs", alternatives: ["wayfinder"] });
	assert.deepEqual(after.offer?.phases, ["grill-with-docs", "wayfinder"]);
	assert.deepEqual(phases(after), [
		"start",
		"grill-with-docs",
		"prototype",
		"to-spec",
		"to-tickets",
		"implement",
		"retro",
	]);
});

it("opens another road when the person picks an alternative on-ramp", () => {
	const after = ran(newRoad("Un bug"), "start", { alternatives: ["diagnosing-bugs", "triage"] });
	assert.deepEqual(phases(begin(after, "diagnosing-bugs")!), ["start", "diagnosing-bugs", "retro"]);
});

it("offers the optional prototype beside the spec, and skips it when passed over", () => {
	const road = ran(ran(newRoad("x"), "start", { next: "grill-with-docs" }), "grill-with-docs");
	assert.deepEqual(road.offer?.phases, ["prototype", "to-spec"]);
	assert.equal(statusOf(begin(road, "to-spec")!, "prototype"), "skipped");
});

it("offers nothing once the last step ended", () => {
	const road = ran(newRoad("x"), "start", { next: "diagnosing-bugs" });
	assert.equal(ran(ran(road, "diagnosing-bugs"), "retro").offer, null);
});

it("refuses a second phase at once, and the end of a phase that is not under way", () => {
	const begun = begin(newRoad("x"), "start")!;
	assert.equal(begin(begun, "grill-with-docs"), null);
	assert.equal(finish(begun, { phase: "to-spec", summary: "no" }), null);
});

it("begins the next phase alone only on a yes, and never one that wants a session of its own", () => {
	const report = { phase: "to-spec", summary: "x" } as const;
	assert.equal(agreedNext({ ...report, next: "to-tickets" }), null);
	assert.equal(agreedNext({ ...report, next: "to-tickets", agreed: true }), "to-tickets");
	assert.equal(agreedNext({ ...report, next: "implement", agreed: true }), null);
});
