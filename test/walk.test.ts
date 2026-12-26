// The walk in a real browser on a real server, its model scripted: Loom's app, a new flow, `start` with a question as a
// card, the button into the interview, on to the spec and its tickets, and one ticket built. `gh` is a stand-in: no
// repository is touched. Needs `CHROMIUM_BIN`; `LOOM_SHOTS` keeps screenshots.
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type OpenedPage, openPage, owner, TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing";
import { fakeGitHub } from "./github.ts";
import { IDEA, KNOWN, laundry, STAFF, START_SUMMARY } from "./laundry.ts";

const ROOT = fileURLToPath(new URL("../loom/", import.meta.url));
const SHOTS = process.env.LOOM_SHOTS;

let page: OpenedPage | undefined;
afterEach(() => page?.close(context));

const step = (phase: string, status: string) =>
	`document.querySelector('[data-loom-step="${phase}"][data-status="${status}"]')`;
const ticket = (id: string, status: string) =>
	`document.querySelector('[data-loom-ticket="${id}"][data-status="${status}"]')`;
const labelled = (tag: string, words: string) =>
	`[...document.querySelectorAll("${tag}")].find((e) => e.textContent.includes(${JSON.stringify(words)}))`;

it(
	"goes from the idea through the interview and the spec to a ticket built",
	{ skip: process.env.CHROMIUM_BIN === undefined },
	async () => {
		const github = await fakeGitHub();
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
		const { project } = await laundry(page.server, page.as, context);
		// From Home, as a person comes in.
		await page.open("/");
		await browser.wait(labelled("button[data-app-tile]", "Loom"));
		await shot("0-home");
		await browser.evaluate(`${labelled("button[data-app-tile]", "Loom")}.click()`);
		await browser.click(`[data-loom-project="${project}"]`);
		await browser.type("[data-loom-idea]", IDEA);
		await shot("1-idea");
		await browser.click("[data-loom-create]");
		// The words are enough: the flow begins by itself.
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
		await browser.wait(step("to-spec", "done"));
		await browser.wait(step("prototype", "skipped"));
		await browser.wait(`document.querySelector('[data-loom-begun="to-spec"]')`);

		// The spec's tickets, as GitHub has them, and Loom's own knowledge of the one it builds.
		await browser.wait(step("to-tickets", "done"));
		await browser.wait(ticket("#2", "done"));
		await browser.wait(ticket("#3", "ready"));
		await browser.wait(ticket("#4", "blocked"));
		await browser.wait(`document.querySelector("[data-loom-progress]").textContent === "1 de 3 hechos"`);
		await shot("5-tickets");
		await browser.click('[data-loom-build="#3"]');
		await browser.wait(ticket("#3", "active"));
		await browser.wait(`document.querySelector('[data-loom-begun="implement"]')?.textContent.includes("#3")`);
		await shot("6-en-curso");
		// The script begins again in each session, so here a person ends the phase.
		await browser.click("[data-loom-finish]");
		await browser.wait(ticket("#3", "built"));
		// Built here, so the one that waited for it can go on.
		await browser.wait(ticket("#4", "ready"));
		await browser.wait(`document.querySelector('[data-loom-build-next="#4"]')`);
		await browser.wait(`document.querySelector('[data-loom-ticket="#3"][data-current]')`);
		await shot("7-construido");

		// Back to the interview's conversation from its step, and to the ticket's from where it stands.
		await browser.click('[data-loom-step="grill-with-docs"] summary');
		await browser.click('[data-loom-revisit="grill-with-docs"]');
		await browser.wait(`document.querySelector('[data-loom-begun="to-spec"]')`);
		await browser.wait(`document.querySelector('[data-loom-ticket="#3"][data-current]') === null`);
		await browser.click('[data-loom-revisit="implement"]');
		await browser.wait(`document.querySelector('[data-loom-ticket="#3"][data-current]')`);

		// Every conversation is in one place too: the one the steps share, and the ticket's.
		await browser.click('[data-loom-tab="chats"]');
		await browser.wait(`document.querySelector('[data-loom-talk="#3"][aria-current="true"]')`);
		assert.equal(await browser.evaluate(`document.querySelectorAll("[data-loom-talk]").length`), 2);
		await browser.click('[data-loom-talk="start"]');
		await browser.wait(`document.querySelector('[data-loom-begun="to-spec"]')`);
		await browser.wait(`document.querySelector('[data-loom-talk="start"][aria-current="true"]')`);
		await shot("7b-chats");
		await browser.click('[data-loom-talk="#3"]');
		await browser.wait(`document.querySelector('[data-loom-talk="#3"][aria-current="true"]')`);
		await browser.click('[data-loom-tab="work"]');

		// Read and closed from the panel, then GitHub out of reach: the last read stays, beside the reason.
		await browser.click('[data-loom-open="#3"]');
		await browser.wait(`document.querySelector("[data-loom-text]")?.textContent.includes("sus prendas")`);
		await shot("8-ticket");
		await browser.click('[data-loom-close="#3"]');
		await browser.wait(`document.querySelector('[data-loom-close="#3"]') === null`);
		await browser.click("[data-loom-back]");
		await browser.wait(`document.querySelector("[data-loom-progress]").textContent === "2 de 3 hechos"`);
		await github.signOut();
		await browser.click("[data-loom-refresh]");
		await browser.wait(`document.querySelector('[data-loom-problem="noLogin"]')`);
		await browser.wait(`document.querySelector('[data-loom-ticket="#3"][data-status="done"]')`);
		await shot("9-sin-sesion");
		assert.deepEqual(browser.errors, []);
	},
);
