// The flow kind on a session's worker: `finish`, the one tool the agents get. Questions to the person go through Pi
// Roam's own `ask`, so none is needed here.
import { defineFacet, obj } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, getThingWith, thingTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { FlowId, FlowKind } from "./contract.ts";
import { ReportFields } from "./flow.ts";

const DONE = {};

export default defineFacet((_host, self) => {
	thingTools(self, FlowKind, {
		description: "Loom flows: report the end of a skill's phase, so the person is offered the next step.",
		tools: () => [
			defineTool({
				name: "finish",
				description:
					"Reports that the phase under way of a Loom flow ended (`flow` and `phase` are in the message that began " +
					"it). `summary`: one line on what came out, in the person's language. `next`: the skill you recommend; " +
					"`alternatives`: others that fit; `argument`: what the next one works on (a ticket, a spec). `spec`: the " +
					"published spec or map (`#1`, its address, or its `.scratch` path), after to-spec, to-tickets and wayfinder. `agreed`: the " +
					"person already said yes to `next`. Then end your turn.",
				parameters: obj({ flow: FlowId, ...ReportFields }),
				structuredOutputSchema: obj({}),
				execute: async ({ flow, ...report }, _api, context) => {
					await chord(
						async (ctx) => (await getThingWith(FlowKind, flow, "report", ctx)).finish(report, ctx),
						context,
					);
					return answered(DONE);
				},
			}),
		],
	});
});
