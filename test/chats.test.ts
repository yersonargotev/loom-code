// Which conversations a flow has: each once, whatever ran in it, and still the latest for flows older than the list.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { chatsOf } from "../loom/chats.ts";
import { begin, finish, heldIn, newRoad } from "../loom/flow.ts";
import { NO_WORK, type Work } from "../loom/tickets.ts";

const talk = "talk" as SessionId;
const own = "own" as SessionId;

const walked = () => {
	const started = heldIn(begin(newRoad("x"), "start")!, "start", talk);
	const chosen = finish(started, { phase: "start", summary: "x", next: "to-spec" })!;
	return heldIn(begin(chosen, "to-spec")!, "to-spec", talk);
};

it("lists the conversation several steps share once, under way while a phase is", () => {
	assert.deepEqual(chatsOf(walked(), NO_WORK, talk), [
		{ session: talk, phases: ["start", "to-spec"], ticket: null, active: true },
	]);
});

it("lists a ticket's conversation as the ticket's, after the steps', also when the tracker lost it", () => {
	const ended = finish(walked(), { phase: "to-spec", summary: "x", next: "implement" })!;
	const road = heldIn(begin(ended, "implement")!, "implement", own);
	const work: Work = { ...NO_WORK, runs: [{ ticket: "#3", session: own, built: false }] };
	assert.deepEqual(
		chatsOf(road, work, own).map(({ session, ticket, active }) => ({ session, ticket, active })),
		[
			{ session: talk, ticket: null, active: false },
			{ session: own, ticket: { id: "#3", title: undefined }, active: true },
		],
	);
});

it("keeps the latest conversation of a flow whose steps don't say theirs, and none before the first", () => {
	assert.deepEqual(chatsOf(newRoad("x"), NO_WORK, talk), [{ session: talk, phases: [], ticket: null, active: false }]);
	assert.deepEqual(chatsOf(newRoad("x"), NO_WORK, null), []);
});
