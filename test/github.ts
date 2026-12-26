// A stand-in for `gh`, first on the PATH: it answers from files, so no test reaches a real repository. Spec #1 has three
// tickets: #2 closed, #3 free to start, #4 waiting for #3.
import { chmod, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const REPO = "repos/{owner}/{repo}/issues";
const API = "https://api.github.com/repos/yerson/lavanderia/issues";

export type FakeGitHub = {
	/** Closes ticket `number`. */
	close(number: number): Promise<void>;
	/** From here on every call fails as when nobody is signed in. */
	signOut(): Promise<void>;
};

export async function fakeGitHub(): Promise<FakeGitHub> {
	const folder = await mkdtemp(join(tmpdir(), "loom-gh-"));
	const answers = join(folder, "answers");
	await mkdir(answers);
	// `gh api --method GET <path>`, the one call Loom makes.
	const script = `#!/bin/sh
[ -e "${answers}/signed-out" ] && { echo "please run: gh auth login" >&2; exit 4; }
file="${answers}/$(printf %s "$4" | tr '/?' '__')"
[ "$1 $2 $3" = "api --method GET" ] && [ -e "$file" ] && exec cat "$file"
echo "gh: Not Found (HTTP 404)" >&2
exit 1
`;
	await writeFile(join(folder, "gh"), script);
	await chmod(join(folder, "gh"), 0o755);
	process.env.PATH = `${folder}${delimiter}${process.env.PATH}`;

	const closed = new Set([2]);
	const issue = (number: number, title: string, waits: readonly number[] = []) => ({
		number,
		title,
		state: closed.has(number) ? "closed" : "open",
		url: `${API}/${number}`,
		html_url: `https://github.com/yerson/lavanderia/issues/${number}`,
		body: "",
		issue_dependencies_summary: { blocked_by: waits.filter((other) => !closed.has(other)).length },
	});
	const answer = (path: string, value: unknown) =>
		writeFile(join(answers, path.replaceAll(/[/?]/g, "_")), JSON.stringify(value));
	const publish = async () => {
		const orders = issue(3, "Crear un pedido con su cliente");
		await answer(`${REPO}/1`, issue(1, "Lavandería: pedidos, estados y entrega"));
		await answer(`${REPO}/1/sub_issues?per_page=100`, [
			issue(2, "Preparar el proyecto y sus pruebas"),
			orders,
			issue(4, "Cambiar el estado de un pedido", [3]),
		]);
		await answer("repos/yerson/lavanderia/issues/4/dependencies/blocked_by?per_page=100", [orders]);
	};
	await publish();
	return {
		close: async (number) => {
			closed.add(number);
			await publish();
		},
		signOut: () => writeFile(join(answers, "signed-out"), ""),
	};
}
