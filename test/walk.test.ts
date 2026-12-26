// The walk in a real browser on a real server, its model scripted: Loom's app, a new flow, `start` with a question as a
// card, the button into the interview, and on to the spec. Needs `CHROMIUM_BIN`; `LOOM_SHOTS` keeps screenshots.
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type OpenedPage, openPage, owner, TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing";
import { LoomApp } from "../loom/contract.ts";
import { IDEA, KNOWN, laundry, STAFF, START_SUMMARY } from "./laundry.ts";

const ROOT = fileURLToPath(new URL("../loom/", import.meta.url));
const SHOTS = process.env.LOOM_SHOTS;

let page: OpenedPage | undefined;
afterEach(() => page?.close(context));

const step = (phase: string, status: string) =>
	`document.querySelector('[data-loom-step="${phase}"][data-status="${status}"]')`;
const labelled = (tag: string, words: string) =>
	`[...document.querySelectorAll("${tag}")].find((e) => e.textContent.includes(${JSON.stringify(words)}))`;

it(
	"goes from the idea through start into the interview",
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
		/** Picks `choice` on the open question's card and sends it. */
		const answer = async (choice: string) => {
			await browser.evaluate(`${labelled("label", choice)}.click()`);
			const send = labelled("button:not(:disabled)", "Enviar");
			await browser.wait(send);
			await browser.evaluate(`${send}.click()`);
		};
		const project = await laundry(page.server, page.as, context);
		await page.open(`/?app=${LoomApp}`);
		await browser.click(`[data-loom-project="${project}"]`);
		await browser.type("[data-loom-idea]", IDEA);
		await shot("1-idea");
		await browser.click("[data-loom-create]");
		await browser.click('[data-loom-begin="start"]');
		await browser.wait(step("start", "active"));

		await browser.wait(labelled("label", KNOWN));
		await shot("2-pregunta");
		await browser.evaluate(`${labelled("label", KNOWN)}.click()`);
		const send = labelled("button:not(:disabled)", "Enviar");
		await browser.wait(send);
		await browser.evaluate(`${send}.click()`);

		await browser.wait(step("start", "done"));
		await browser.wait(`document.body.textContent.includes(${JSON.stringify(START_SUMMARY)})`);
		await shot("3-siguiente-paso");
		await browser.click('[data-loom-begin="grill-with-docs"]');
		await browser.wait(step("grill-with-docs", "active"));
		await browser.wait(labelled("label", STAFF));
		await shot("4-entrevista");
		// Agreed in the chat: the spec begins without a click, and the prototype is passed over.
		await answer(STAFF);
		await browser.wait(step("to-spec", "active"));
		await browser.wait(step("prototype", "skipped"));
		await browser.wait(`document.querySelector('[data-loom-begun="to-spec"]')`);
		await shot("5-spec");
		assert.deepEqual(browser.errors, []);
	},
);
