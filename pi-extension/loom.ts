/**
 * Loom's Pi extension. Loom starts Pi with `--mode rpc -e loom.ts`.
 *
 * - `loom_ask`: a question with options. In RPC mode `ctx.ui.select` becomes
 *   an `extension_ui_request`, which Loom shows as a card with buttons.
 * - `loom_phase_done`: the agent reports the end of a phase. Loom reads the
 *   arguments from `tool_execution_start` and offers the next step.
 * - `loom_subagents`: Pi has no sub-agents, and some of Matt's skills
 *   (code-review, implement-spec) want them. This runs each task in a fresh
 *   `pi --print` process, in parallel, and returns the reports.
 */

import { spawn } from "node:child_process";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

const RECOMMENDED = "★ ";
const OTHER = "✎ Otra respuesta";

const Option = Type.Object({
	label: Type.String({ description: "Short answer the user can pick" }),
	description: Type.Optional(Type.String({ description: "One line on what this choice means" })),
});

const Ticket = Type.Object({
	id: Type.String({ description: "Issue reference (#12) or local file path" }),
	title: Type.String(),
	blocked_by: Type.Optional(Type.Array(Type.String(), { description: "Ids of tickets that block this one" })),
});

export default function loom(pi: ExtensionAPI) {
	pi.registerTool({
		name: "loom_ask",
		label: "Pregunta",
		description:
			"Ask the user one question with options, shown in Loom as a card with buttons. Returns the user's answer.",
		promptSnippet: "Ask the user one multiple-choice question as a card",
		promptGuidelines: [
			"Use loom_ask for every question that has likely answers: one question per call, your recommended option marked with `recommended`.",
		],
		executionMode: "sequential",
		parameters: Type.Object({
			question: Type.String({ description: "The question, in the user's language" }),
			options: Type.Array(Option, { description: "2 to 5 options, best first" }),
			recommended: Type.Optional(Type.Number({ description: "0-based index of the recommended option" })),
			allow_other: Type.Optional(Type.Boolean({ description: "Offer a free-text answer too (default true)" })),
		}),
		async execute(_id, params, _signal, _onUpdate, ctx) {
			const labels = params.options.map((o, i) => {
				const text = o.description ? `${o.label} — ${o.description}` : o.label;
				return i === params.recommended ? RECOMMENDED + text : text;
			});
			if (params.allow_other !== false) labels.push(OTHER);

			let answer = await ctx.ui.select(params.question, labels);
			if (answer === OTHER) {
				answer = await ctx.ui.input(params.question, "Tu respuesta");
			}
			if (answer === undefined || answer === null || answer === "") {
				return {
					content: [{ type: "text", text: "The user closed the question without answering. Ask in the chat instead." }],
					details: { question: params.question, answer: null },
				};
			}
			const picked = params.options.find(
				(o, i) => labels[i] === answer || o.label === answer.replace(RECOMMENDED, "").split(" — ")[0],
			);
			const text = picked ? picked.label : answer;
			return {
				content: [{ type: "text", text: `The user answered: ${text}` }],
				details: { question: params.question, answer: text },
			};
		},
	});

	pi.registerTool({
		name: "loom_phase_done",
		label: "Fase terminada",
		description:
			"Report that the skill you are following reached its end. Loom records it and offers the next step on the road. Call it once, then end your turn.",
		promptSnippet: "Report the end of a flow phase so Loom can offer the next step",
		promptGuidelines: [
			"Call loom_phase_done when a skill of the flow reaches its end, instead of starting the next skill yourself.",
		],
		parameters: Type.Object({
			phase: Type.String({ description: "The skill that ended, e.g. grill-with-docs" }),
			summary: Type.String({ description: "One line, in the user's language, on what came out of it" }),
			next: Type.Optional(Type.String({ description: "The skill you recommend next, e.g. to-spec" })),
			alternatives: Type.Optional(Type.Array(Type.String(), { description: "Other skills that also fit" })),
			next_argument: Type.Optional(Type.String({ description: "Argument for the next skill: a ticket, a map, a spec" })),
			tickets: Type.Optional(Type.Array(Ticket, { description: "Tickets to-tickets published" })),
			ticket_done: Type.Optional(Type.String({ description: "The ticket implement finished" })),
			user_agreed: Type.Optional(Type.Boolean({ description: "The user already said yes to `next`" })),
		}),
		async execute(_id, params) {
			return {
				content: [
					{
						type: "text",
						text: "Recorded. End your turn now with one short line; Loom shows the user the next step.",
					},
				],
				details: params,
			};
		},
	});

	pi.registerTool({
		name: "loom_subagents",
		label: "Sub-agentes",
		description:
			"Run tasks as sub-agents: each in its own fresh Pi process with no memory of this conversation, in parallel. Returns each one's final report. Give each prompt everything it needs.",
		promptSnippet: "Run tasks in parallel fresh sub-agents and get their reports",
		promptGuidelines: ["Use loom_subagents wherever a skill asks for sub-agents."],
		parameters: Type.Object({
			tasks: Type.Array(
				Type.Object({
					name: Type.String({ description: "Short name, e.g. standards-review" }),
					prompt: Type.String({ description: "The full, self-contained task" }),
				}),
			),
		}),
		async execute(_id, params, signal, onUpdate, ctx) {
			const bin = process.env.LOOM_PI_BIN || "pi";
			let finished = 0;
			const run = (task: { name: string; prompt: string }) =>
				new Promise<string>((resolve) => {
					const child = spawn(bin, ["--print", "--no-session", task.prompt], {
						cwd: ctx.cwd,
						stdio: ["ignore", "pipe", "pipe"],
						signal,
					});
					let out = "";
					let err = "";
					child.stdout.on("data", (d) => (out += d));
					child.stderr.on("data", (d) => (err += d));
					child.on("error", (e) => resolve(`(${task.name} failed to start: ${e.message})`));
					child.on("close", (code) => {
						finished++;
						onUpdate?.({
							content: [{ type: "text", text: `${finished}/${params.tasks.length} sub-agents done` }],
							details: {},
						});
						resolve(code === 0 ? out.trim() : `(${task.name} exited ${code})\n${err.trim()}\n${out.trim()}`);
					});
				});
			const reports = await Promise.all(params.tasks.map(run));
			const text = params.tasks.map((t, i) => `## ${t.name}\n\n${reports[i]}`).join("\n\n");
			return { content: [{ type: "text", text }], details: { count: params.tasks.length } };
		},
	});
}
