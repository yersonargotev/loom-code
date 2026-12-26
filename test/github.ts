// A stand-in for `gh`, first on the PATH: it answers from a file, so no test reaches a real repository. Spec #1 has three
// tickets: #2 closed, #3 free to start, #4 waiting for #3; #5 and #6 are loose issues, the second one waiting for words.
import { chmod, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const HERE = "repos/{owner}/{repo}/issues";
const NAMED = "repos/yerson/lavanderia/issues";

export type FakeGitHub = {
	/** From here on every call fails as when nobody is signed in. */
	signOut(): Promise<void>;
};

const SPEC = `## Problem Statement

En el mostrador se pierden pedidos: hoy se anotan en papel.

## Solution

Una pantalla donde los empleados crean pedidos y cambian su estado.
`;
const ORDER = `## What to build

Un empleado crea un pedido con el cliente y sus prendas, y lo ve en la lista.

## Acceptance criteria

- [ ] Pide nombre y teléfono
- [ ] El pedido nace en "Recibido"
`;

const issue = (number: number, title: string, more: object = {}) => ({
	number,
	title,
	state: "open",
	url: `https://api.github.com/${NAMED}/${number}`,
	html_url: `https://github.com/yerson/lavanderia/issues/${number}`,
	body: "",
	labels: [],
	assignees: [],
	...more,
});
const ISSUES = [
	issue(1, "Lavandería: pedidos, estados y entrega", { body: SPEC, sub_issues_summary: { total: 3 } }),
	issue(2, "Preparar el proyecto y sus pruebas", { state: "closed", parent: 1 }),
	issue(3, "Crear un pedido con su cliente", { body: ORDER, parent: 1 }),
	issue(4, "Cambiar el estado de un pedido", { parent: 1, waits: 3 }),
	issue(5, "La lista no carga en mi teléfono"),
	issue(6, "Imprimir el recibo", { labels: [{ name: "needs-info" }] }),
];

/** The one program Loom runs, in the calls it makes: `gh api --method GET <path>`, and a PATCH that closes an issue. */
const program = (state: string) => `#!${process.execPath}
const fs = require("node:fs");
const { signedIn, issues } = JSON.parse(fs.readFileSync(${JSON.stringify(state)}, "utf8"));
const fail = (code, words) => { console.error(words); process.exit(code); };
if (!signedIn) fail(4, "please run: gh auth login");
const args = process.argv.slice(2);
const path = args.at(-1).replace("${NAMED}", "${HERE}").replace("${HERE}", "");
const shown = (one) => ({
	...one,
	parent_issue_url: one.parent === undefined ? null : "https://api.github.com/${NAMED}/" + one.parent,
	issue_dependencies_summary: { blocked_by: issues.filter((other) => other.number === one.waits && other.state === "open").length },
});
const say = (value) => console.log(JSON.stringify(value));
const [, number, rest = ""] = /^\\/(\\d+)(.*)$/.exec(path) ?? [];
const found = issues.find((one) => one.number === Number(number));
if (path.startsWith("?")) say(issues.filter((one) => one.state === "open").map(shown).reverse());
else if (found === undefined) fail(1, "gh: Not Found (HTTP 404)");
else if (args[2] === "PATCH") {
	found.state = "closed";
	fs.writeFileSync(${JSON.stringify(state)}, JSON.stringify({ signedIn, issues }));
	say(shown(found));
} else if (rest.startsWith("/sub_issues")) say(issues.filter((one) => one.parent === found.number).map(shown));
else if (rest.startsWith("/dependencies/blocked_by")) say(issues.filter((one) => one.number === found.waits).map(shown));
else if (rest.startsWith("/comments")) say([]);
else say(shown(found));
`;

export async function fakeGitHub(): Promise<FakeGitHub> {
	const folder = await mkdtemp(join(tmpdir(), "loom-gh-"));
	const state = join(folder, "state.json");
	const put = (signedIn: boolean) => writeFile(state, JSON.stringify({ signedIn, issues: ISSUES }));
	await put(true);
	await writeFile(join(folder, "gh"), program(state));
	await chmod(join(folder, "gh"), 0o755);
	process.env.PATH = `${folder}${delimiter}${process.env.PATH}`;
	return { signOut: () => put(false) };
}
