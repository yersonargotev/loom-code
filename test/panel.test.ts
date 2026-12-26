// The project panel in a real browser, on a project that keeps everything in files: what to follow is found, a spec and a
// map show their tickets by state, notes are read in place, a ticket is closed, and a narrow page shows one pane at a time.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type OpenedPage, openPage, owner, TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing";
import { LoomApp } from "../loom/contract.ts";
import { laundry } from "./laundry.ts";
import { writeProject } from "./project.ts";

const ROOT = fileURLToPath(new URL("../loom/", import.meta.url));
const SHOTS = process.env.LOOM_SHOTS;

let page: OpenedPage | undefined;
afterEach(() => page?.close(context));

const ticket = (id: string, status: string) =>
	`document.querySelector('[data-loom-ticket="${id}"][data-status="${status}"]')`;

it(
	"shows what a project has, reads it, and closes a ticket",
	{ skip: process.env.CHROMIUM_BIN === undefined },
	async () => {
		page = await openPage(
			{
				plugins: [ROOT, TEST_MODEL_PROVIDER],
				as: owner,
				viewport: { width: 1440, height: 900, phone: false },
				allowWarnings: "the built-in pages' own",
			},
			context,
		);
		const { browser } = page;
		const shot = async (name: string) => {
			if (SHOTS !== undefined) await browser.screenshot(join(SHOTS, `${name}.png`));
		};
		await browser.call("Network.setUserAgentOverride", { userAgent: "loom-test", acceptLanguage: "es" });
		const { project, folder } = await laundry(page.server, page.as, context);
		await writeProject(folder);
		await page.open(`/?app=${LoomApp}`);
		await browser.wait(`document.querySelector('[data-loom-project="${project}"]')`);
		await shot("p0-inicio");
		await browser.click(`[data-loom-project="${project}"]`);
		await browser.click('[data-loom-starter="homeResume"]');
		await shot("p1-proyecto");
		await browser.click("[data-loom-create]");

		// Found by itself: a spec and a map, and the notes.
		await browser.wait(`document.querySelector('[data-loom-follow=".scratch/pedidos"]')`);
		await browser.wait(`document.querySelector('[data-loom-follow=".scratch/entregas"]')`);
		await shot("p2-elegir");
		await browser.click('[data-loom-follow=".scratch/pedidos"]');
		await browser.wait(ticket("01", "done"));
		await browser.wait(ticket("02", "ready"));
		await browser.wait(ticket("03", "blocked"));
		await browser.wait(ticket("05", "person"));
		await browser.wait(`document.querySelector("[data-loom-finish]:not([disabled], [aria-disabled=true])")`);
		await browser.click("[data-loom-finish]");
		await browser.wait(`document.querySelector('[data-loom-build-next="02"]')`);
		await shot("p3-spec");

		// What only a person can do is closed by hand, in its file.
		await browser.click('[data-loom-open="05"]');
		await browser.wait(`document.querySelector("[data-loom-text]")?.textContent.includes("teléfono del local")`);
		await shot("p4-ticket");
		await browser.click('[data-loom-close="05"]');
		await browser.wait(`document.querySelector('[data-loom-close="05"]') === null`);
		assert.match(
			await readFile(join(folder, ".scratch/pedidos/issues/05-cuenta.md"), "utf8"),
			/\*\*Status:\*\* resolved/,
		);
		await browser.click("[data-loom-back]");
		await browser.wait(ticket("05", "done"));

		await browser.click('[data-loom-tab="docs"]');
		await browser.wait(`document.querySelector('[data-loom-doc="docs/adr/0001-pedidos-sin-borrar.md"]')`);
		await shot("p5-documentos");
		await browser.click('[data-loom-doc="GLOSSARY.md"]');
		await browser.wait(`document.querySelector("[data-loom-text]")?.textContent.includes("Pedido")`);
		await shot("p6-glosario");
		await browser.click("[data-loom-back]");

		// Narrow, the next step stands below the conversation.
		await browser.call("Emulation.setDeviceMetricsOverride", {
			width: 390,
			height: 844,
			deviceScaleFactor: 1,
			mobile: false,
		});
		await browser.wait(`document.querySelector('[data-loom-chat] [data-loom-build-next="02"]').checkVisibility()`);
		await shot("p6b-telefono-chat");
		await browser.call("Emulation.setDeviceMetricsOverride", {
			width: 1440,
			height: 900,
			deviceScaleFactor: 1,
			mobile: false,
		});
		await browser.click('[data-loom-tab="work"]');
		await browser.click("[data-loom-change]");
		await browser.click('[data-loom-follow=".scratch/entregas"]');
		await browser.wait(ticket("02", "taken"));
		await browser.wait(ticket("03", "ready"));
		await browser.wait(`document.querySelector('[data-loom-map="destination"]')`);
		await shot("p7-mapa");
		await browser.click("[data-loom-toolbox]");
		await browser.wait(`document.querySelector('[data-loom-skill="code-review"]')`);
		await browser.evaluate(
			"Promise.allSettled(document.getAnimations().map((one) => one.finished)).then(() => true)",
		);
		await shot("p8-skills");
		await browser.click('[data-loom-skill="code-review"]');
		await browser.wait(`document.querySelector('[data-loom-step="code-review"][data-status="active"]')`);

		await browser.click("[data-loom-fold]");
		await browser.wait(`document.querySelector("[data-loom-unfold]")`);
		await shot("p9-plegado");
		await browser.call("Emulation.setDeviceMetricsOverride", {
			width: 820,
			height: 900,
			deviceScaleFactor: 1,
			mobile: false,
		});
		await browser.click('[data-loom-show="project"]');
		await browser.wait(`document.querySelector('[data-loom-ticket="03"]').checkVisibility()`);
		await shot("p10-estrecho");
		await browser.call("Emulation.setDeviceMetricsOverride", {
			width: 390,
			height: 844,
			deviceScaleFactor: 1,
			mobile: false,
		});
		await shot("p12-telefono");
		await browser.click('[data-loom-show="road"]');
		await shot("p11-estrecho-camino");
		await browser.call("Emulation.setDeviceMetricsOverride", {
			width: 1440,
			height: 900,
			deviceScaleFactor: 1,
			mobile: false,
		});
		await browser.call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
		await browser.click("[data-loom-unfold]");
		await browser.wait(ticket("03", "ready"));
		await shot("p13-oscuro");
		await browser.click('[data-loom-open="02"]');
		await browser.wait(`document.querySelector("[data-loom-text]")`);
		await shot("p14-oscuro-ticket");
		await browser.click("[data-loom-back]");
		await browser.call("Emulation.setEmulatedMedia", {
			features: [{ name: "prefers-color-scheme", value: "light" }],
		});
		await browser.call("Emulation.setDeviceMetricsOverride", {
			width: 1100,
			height: 800,
			deviceScaleFactor: 1,
			mobile: false,
		});
		await shot("p15-mediano");
		await page.open(`/?app=${LoomApp}`);
		await browser.click(`[data-loom-project="${project}"]`);
		await browser.wait('document.querySelector("[data-loom-flow]")?.textContent.includes("·")');
		await shot("p16-flujos");
		assert.deepEqual(browser.errors, []);
	},
);
