// A Pi that already runs an older Loom takes this one as `pi-roam apply` does: the flows made before keep their road and
// their tickets. A new server can't show this: a changed schema is only refused over data an older one stored.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { owner, TEST_MODEL_PROVIDER, testServer } from "@earendil-works/pi-roam/v1/testing";
import { FlowKind } from "../loom/contract.ts";
import { IDEA, laundry } from "./laundry.ts";
import { writeProject } from "./project.ts";

const REPO = fileURLToPath(new URL("..", import.meta.url));

/** The last commit of `main` whose Loom stored each version of the data: every one a person may still run. */
const OLDER = ["c9c30c6", "4e73bc1"];

const TICKETS = ["01", "02", "03", "04", "05"];

for (const commit of OLDER) {
	it(`takes the flows Loom stored at ${commit}`, async () => {
		// In the repository, so the older code finds its packages.
		const home = await mkdtemp(join(REPO, ".upgrade-"));
		const plugin = join(home, "loom");
		execFileSync("tar", ["-x", "-C", home], {
			input: execFileSync("git", ["archive", commit, "loom"], { cwd: REPO }),
		});
		const older = ((await import(join(plugin, "contract.ts"))) as { FlowKind: typeof FlowKind }).FlowKind;
		const t = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
		try {
			const ana = await owner(t, context);
			const { project, folder } = await laundry(t, ana, context);
			await writeProject(folder);
			const { thing } = await t.host.root(
				async (ctx) =>
					makeThing(
						await ctx.get(Things, {}),
						older,
						{ workspace: project, name: IDEA, input: { idea: IDEA }, by: { kind: "person", person: ana.person } },
						ctx,
					),
				context,
			);
			const before = await t.client(ana, context);
			await before.root(async (ctx) => {
				const held = await ctx.get(older.contract, { workspace: project, thing });
				const flow = withTicks(held, "drive")!;
				await flow.begin({ phase: "start" }, ctx);
				await flow.finish({ phase: "start", summary: "Listo", next: "to-tickets" }, ctx);
				await flow.follow({ spec: ".scratch/pedidos" }, ctx);
				await until(withTicks(held, "read")!.work, (work) => work?.read?.tickets.length === TICKETS.length, ctx);
			}, context);

			await rm(plugin, { recursive: true });
			await cp(join(REPO, "loom"), plugin, { recursive: true });
			await until(t.plugins, ({ dirty }) => dirty.length > 0, context);
			const { record } = await t.apply(context);
			assert.deepEqual(
				record.steps.flatMap(({ hosts }) =>
					hosts.filter((host) => host.kind !== "reloaded" || host.failed.length > 0),
				),
				[],
			);
			assert.deepEqual(t.errors, []);

			const now = await t.client(ana, context);
			await now.root(async (ctx) => {
				const held = await ctx.get(FlowKind.contract, { workspace: project, thing });
				const seen = withTicks(held, "read")!;
				const flow = withTicks(held, "drive")!;
				const road = await until(seen.road, (road) => road !== undefined, ctx);
				assert.equal(road?.steps[0]?.summary, "Listo");
				const kept = await until(seen.work, (work) => work !== undefined, ctx);
				assert.deepEqual(
					kept?.read?.tickets.map(({ id }) => id),
					TICKETS,
				);
				// And they go on with what is new.
				await flow.refresh(ctx);
				await until(seen.work, (work) => (work?.survey?.docs.length ?? 0) > 0, ctx);
				await flow.begin({ phase: "code-review" }, ctx);
				await until(seen.road, (road) => road?.active === "code-review", ctx);
			}, context);
		} finally {
			await t.close(context);
			await rm(home, { recursive: true, force: true });
		}
	});
}
