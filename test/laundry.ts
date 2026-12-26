// What the two walks share: a project whose sessions run on a scripted model, and that script (start asks one question,
// ends on the interview; the interview asks another and goes on to the spec, the person having agreed). No real model runs.
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Context, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import {
	callAnswer,
	ids,
	type PagePerson,
	type TestServer,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import type { Report } from "../loom/flow.ts";

export const IDEA = "Una app para mi lavandería: pedidos, estados y entrega";
export const KNOWN = "Sí, sé lo que quiero (recomendada)";
export const START_SUMMARY = "El repo está listo y empezamos por la entrevista.";
export const STAFF = "Solo empleados (recomendada)";
export const INTERVIEW_SUMMARY = "Solo empleados; pedidos con tres estados.";

export const SPEC_SUMMARY = "Spec publicada.";

/** A script asking `question` with `choices`, as the prompt tells the agent to. */
const asks = (question: string, choices: readonly string[]) =>
	callAnswer("codemode", {
		code: `return await tools.pi__things__workspace__ask(${JSON.stringify({ question, choices })});`,
	});

/** A script ending a phase with `report`; it finds the flow by its kind, as the script can't read the prompt. */
const ends = (report: Report) =>
	callAnswer("codemode", {
		code:
			'const [flow] = await tools.pi__things__workspace__things({ kind: "yerson__loom__flow" }); ' +
			`return await tools.yerson__loom__flow__finish({ flow: flow.thing, ...${JSON.stringify(report)} });`,
	});

const SCRIPT = [
	asks("¿Ya sabes más o menos qué quieres construir?", [KNOWN, "Prefiero descubrirlo primero"]),
	"Te dejé una pregunta para saber por dónde empezar.",
	ends({ phase: "start", summary: START_SUMMARY, next: "grill-with-docs", alternatives: ["wayfinder"] }),
	"Listo. Cuando quieras, empieza la entrevista.",
	asks("¿Quién va a usar la app en el mostrador?", [STAFF, "Empleados y clientes"]),
	"Primera pregunta de la entrevista: tú eliges.",
	ends({ phase: "grill-with-docs", summary: INTERVIEW_SUMMARY, next: "to-spec", agreed: true }),
	"Paso a la spec, como acordamos.",
	ends({ phase: "to-spec", summary: SPEC_SUMMARY, spec: "#1", next: "to-tickets", agreed: true }),
	"Paso a los tickets.",
	ends({ phase: "to-tickets", summary: "Tres tickets.", spec: "#1", next: "implement" }),
	"Los tickets están publicados.",
];

/** Makes the project "Lavandería" for `owner` in a new folder, its sessions on the scripted model. */
export async function laundry(
	t: TestServer,
	owner: PagePerson,
	context: Context,
): Promise<{ readonly project: WorkspaceId; readonly folder: string }> {
	const folder = ids.folder(await mkdtemp(join(tmpdir(), "loom-")));
	const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const provider = await testModelProvider(t, { workspace: pi, by: owner, script: SCRIPT }, context);
	return t.host.root(async (ctx) => {
		const { workspace } = await makeWorkspace(
			await ctx.get(Things, {}),
			Project,
			{
				workspace: pi,
				name: "Lavandería",
				input: { folder, model: { provider, model: ids.model("faux-1"), thinking: "off" } },
				by: { kind: "person", person: owner.person },
			},
			ctx,
		);
		return { project: workspace, folder };
	}, context);
}
