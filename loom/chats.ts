// The conversations of a flow, each once: the steps share one, and every ticket has its own. Pure, from what is stored.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { PhaseId, Road } from "./flow.ts";
import type { Work } from "./tickets.ts";

/** A conversation: the steps it ran, in the road's order, and the ticket it is about, if it is one's. */
export type Chat = {
	readonly session: SessionId;
	readonly phases: readonly PhaseId[];
	/** Its title is missing when the tracker no longer lists it. */
	readonly ticket: { readonly id: string; readonly title: string | undefined } | null;
	/** The phase under way runs here. */
	readonly active: boolean;
};

/** The conversations of a flow: the steps' in the road's order, then the tickets' in the order they began. */
export function chatsOf(road: Road, work: Work, latest: SessionId | null): readonly Chat[] {
	const phases = new Map<SessionId, PhaseId[]>();
	for (const { phase, session } of road.steps) {
		if (session !== undefined) phases.set(session, [...(phases.get(session) ?? []), phase]);
	}
	const tickets = new Map(work.runs.map((run) => [run.session, run.ticket]));
	const sessions = new Set([
		...[...phases.keys()].filter((session) => !tickets.has(session)),
		// A flow from before the steps kept their conversation still has its latest one.
		...(latest === null || tickets.has(latest) ? [] : [latest]),
		...tickets.keys(),
	]);
	return [...sessions].map((session) => {
		const ticket = tickets.get(session);
		return {
			session,
			phases: phases.get(session) ?? [],
			ticket:
				ticket === undefined
					? null
					: { id: ticket, title: work.read?.tickets.find(({ id }) => id === ticket)?.title },
			active: road.active !== null && session === latest,
		};
	});
}
