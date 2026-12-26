// Tickets kept in `.scratch`, on a real server and a project's real folder: named by a person, read, built, read again.
import assert from "node:assert/strict";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { owner, TEST_MODEL_PROVIDER, testServer } from "@earendil-works/pi-roam/v1/testing";
import { FlowKind } from "../loom/contract.ts";
import { ticketState, type Work } from "../loom/tickets.ts";
import { IDEA, laundry } from "./laundry.ts";
import { writeProject } from "./project.ts";

const ROOT = fileURLToPath(new URL("../loom/", import.meta.url));

const states = ({ read, runs }: Work) => read?.tickets.map((ticket) => `${ticket.id} ${ticketState(ticket, runs)}`);

it("follows the tickets of a project that keeps them in .scratch", async () => {
	const t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	try {
		const ana = await owner(t, context);
		const { project, folder } = await laundry(t, ana, context);
		const issues = join(folder, ".scratch/pedidos/issues");
		await mkdir(issues, { recursive: true });
		await writeFile(join(folder, ".scratch/pedidos/spec.md"), "# Pedidos\n");
		const ticket = (id: string, status: string, waits: string) =>
			writeFile(join(issues, `${id}-t.md`), `# ${id}: T${id}\n\n**Blocked by:** ${waits}\n**Status:** ${status}\n`);
		await ticket("01", "done", "None");
		await ticket("02", "ready-for-agent", "01");
		await ticket("03", "ready-for-agent", "02");

		const { thing } = await t.host.root(
			async (ctx) =>
				makeThing(
					await ctx.get(Things, {}),
					FlowKind,
					{ workspace: project, name: IDEA, input: { idea: IDEA }, by: { kind: "person", person: ana.person } },
					ctx,
				),
			context,
		);
		const client = await t.client(ana, context);
		await client.root(async (ctx) => {
			const held = await ctx.get(FlowKind.contract, { workspace: project, thing });
			const seen = withTicks(held, "read")!;
			const flow = withTicks(held, "drive")!;
			const work = (ready: (now: Work) => boolean) =>
				until(seen.work, (now) => now !== undefined && ready(now), ctx) as Promise<Work>;
			await flow.begin({ phase: "start" }, ctx);
			await flow.finish({ phase: "start", summary: "Listo", next: "to-tickets" }, ctx);
			await assert.rejects(flow.follow({ spec: "../../etc" }, ctx));

			await flow.follow({ spec: ".scratch/pedidos/spec.md" }, ctx);
			const first = await work(({ read }) => read !== null);
			assert.equal(first.read?.title, "Pedidos");
			assert.deepEqual(states(first), ["01 done", "02 ready", "03 blocked"]);
			await assert.rejects(flow.build({ ticket: "03" }, ctx));

			await flow.build({ ticket: "02" }, ctx);
			const active = await work(({ runs }) => runs.length === 1);
			assert.deepEqual(states(active), ["01 done", "02 active", "03 blocked"]);
			// Built where the spec is, in a session of its own.
			assert.equal(active.place?.folder, folder);
			await flow.finish({ phase: "implement", summary: "Listo" }, ctx);
			assert.deepEqual(states(await work(({ runs }) => runs[0]?.built === true)), [
				"01 done",
				"02 built",
				"03 ready",
			]);

			await ticket("02", "done", "01");
			await flow.refresh(ctx);
			const after = await work(({ read }) => read?.tickets[1]?.closed === true);
			assert.deepEqual(states(after), ["01 done", "02 done", "03 ready"]);

			await flow.follow({ spec: ".scratch/otra" }, ctx);
			assert.equal((await work(({ problem }) => problem !== null)).problem, "notFound");
		}, context);
	} finally {
		await t.close(context);
	}
});

it("finds the repository an agent made in a folder of the project, and follows the spec nobody named", async () => {
	const t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	try {
		const ana = await owner(t, context);
		const { project, folder } = await laundry(t, ana, context);
		const { thing } = await t.host.root(
			async (ctx) =>
				makeThing(
					await ctx.get(Things, {}),
					FlowKind,
					{ workspace: project, name: IDEA, input: { idea: IDEA }, by: { kind: "person", person: ana.person } },
					ctx,
				),
			context,
		);
		const client = await t.client(ana, context);
		await client.root(async (ctx) => {
			const held = await ctx.get(FlowKind.contract, { workspace: project, thing });
			const seen = withTicks(held, "read")!;
			const flow = withTicks(held, "drive")!;
			await flow.begin({ phase: "start" }, ctx);
			await flow.finish({ phase: "start", summary: "Listo", next: "to-tickets" }, ctx);
			await flow.begin({ phase: "to-tickets" }, ctx);
			await flow.finish({ phase: "to-tickets", summary: "Cinco tickets" }, ctx);
			assert.equal((await until(seen.work, (now) => now?.survey !== undefined, ctx))?.spec, null);

			await writeProject(join(folder, "tienda"));
			await rm(join(folder, "tienda/.scratch/entregas"), { recursive: true });
			await flow.refresh(ctx);
			const work = await until(seen.work, (now) => (now?.read ?? null) !== null, ctx);
			assert.equal(work?.spec, "tienda/.scratch/pedidos");
			assert.equal(work?.survey?.tracker, "local");
			assert.ok(work?.survey?.docs.some(({ path }) => path === "tienda/GLOSSARY.md"));
			assert.equal(work?.read?.tickets[0]?.where, "tienda/.scratch/pedidos/issues/01-preparar.md");
			assert.match((await seen.text({ where: "tienda/GLOSSARY.md" }, ctx)).text, /Pedido/);
			await flow.close({ ticket: "05" }, ctx);
			const file = join(folder, "tienda/.scratch/pedidos/issues/05-cuenta.md");
			assert.match(await readFile(file, "utf8"), /resolved/);
		}, context);
	} finally {
		await t.close(context);
	}
});
