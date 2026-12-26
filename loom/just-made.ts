// The flows this page made, until their view opens: making one is asking for its first step, so the view begins it.
import type { FlowId } from "./contract.ts";

const made = new Set<FlowId>();

/** Tells the flow's view, about to open, that the person just asked for it. */
export function justMade(flow: FlowId): void {
	made.add(flow);
}

/** Whether `flow` was just made here; true once. */
export function takeJustMade(flow: FlowId): boolean {
	return made.delete(flow);
}
