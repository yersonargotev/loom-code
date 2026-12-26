// A project added from Loom, in a real browser: Pi Roam's own form opens there, and the project made opens in Loom.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type OpenedPage, openPage, owner, TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing";
import { LoomApp } from "../loom/contract.ts";
import { laundry } from "./laundry.ts";

const ROOT = fileURLToPath(new URL("../loom/", import.meta.url));
const SHOTS = process.env.LOOM_SHOTS;

let page: OpenedPage | undefined;
afterEach(() => page?.close(context));

it("adds a project from Loom and opens it there", { skip: process.env.CHROMIUM_BIN === undefined }, async () => {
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
	await laundry(page.server, page.as, context);
	await page.open(`/?app=${LoomApp}`);
	await browser.wait(`document.querySelector("[data-loom-project]")`);
	await shot("n0-lista");
	await browser.click("[data-loom-new-project]");
	await browser.wait(`document.querySelector("[data-coding-project-make]")`);
	await shot("n1-form");
	await browser.click("[data-coding-folder] button");
	// Its folder, typed as a path in Pi Roam's own picker.
	const folder = join(await realpath(await mkdtemp(join(tmpdir(), "loom-"))), "tienda");
	await mkdir(folder);
	await browser.type('input[role="combobox"][placeholder]', folder);
	const use = `[...document.querySelectorAll("[role=option]")].find((e) => e.textContent.includes("tienda"))`;
	await browser.wait(use);
	await shot("n2-carpeta");
	await browser.evaluate(`${use}.click()`);
	await browser.wait(`document.querySelector("[data-coding-folder]")?.textContent.includes("tienda")`);
	const go = `document.querySelector("[data-things-make-go]:not(:disabled, [aria-disabled=true])")`;
	await browser.wait(go);
	await shot("n3-listo");
	await browser.evaluate(`${go}.click()`);

	// Made, it opens in Loom, ready for an idea; and it is in the list.
	await browser.wait(`document.querySelector("[data-loom-idea]")`);
	await shot("n4-abierto");
	await page.open(`/?app=${LoomApp}`);
	await browser.wait(`document.querySelectorAll("[data-loom-project]").length === 2`);
	await shot("n5-lista");
	assert.deepEqual(browser.errors, []);
});
