// What a flow's session is told when a phase begins. Plain English for the model, which answers in the person's language.
import { agentTool, Workspace } from "@earendil-works/pi-roam/v1";
import { FINISH_TOOL, type FlowId } from "./contract.ts";
import type { PhaseId } from "./flow.ts";
import { INBOX } from "./tickets.ts";

const ASK_TOOL = agentTool(Workspace.name, "ask");

const PUBLISHED =
	"Give the finish call the published `spec`: its issue (`#1` or its address), or its folder in `.scratch`. Loom reads the tickets from there and shows them beside the chat, so don't list them again.";

/** What Loom adds to each skill: where its screen already does something, and what the next step needs to know. */
const NOTES: Partial<Record<PhaseId, string>> = {
	start: "Loom shows the road on screen, so skip drawing it. When there is work in flight (an open map, a spec with open tickets), offer to continue it, and give it as `spec`.",
	"grill-with-docs":
		"One decision per question, each with your recommendation. Write the glossary and the decisions as you go, as the skill says: Loom shows those files. At the end, recommend `prototype` if a question needs something to look at, `implement` if it fits in one session, `to-spec` otherwise.",
	wayfinder: `One ticket per session. Refer to tickets by name. ${PUBLISHED} Here that is the map. Recommend \`wayfinder\` while decisions are left, and \`to-spec\` once the way is clear.`,
	prototype:
		"Show the variants in a way the person can open, and say how. Ask which one wins and what to borrow from the others; put the verdict in the summary.",
	"to-spec": `Ask the person to confirm the test seams with the question card. ${PUBLISHED} Recommend \`to-tickets\`.`,
	"to-tickets": `Show the breakdown in the chat, then ask for approval with the question card. ${PUBLISHED} Recommend \`implement\`.`,
	implement:
		"Build only the ticket named above: Loom starts each of the others in a session of its own. Read the ticket and its spec first. Leave the ticket open; the person closes it in Loom. Finish only when its criteria are met, and put what to try in the summary. If something stops you, say what it is and don't call finish.",
	"implement-spec": `Build every open ticket of the spec, and close each one the way the project's tracker does. ${PUBLISHED}`,
	triage: `Loom shows the loose issues beside the chat. Give the finish call \`spec: "${INBOX}"\`, and recommend \`implement\` when something is ready for an agent.`,
	"diagnosing-bugs": "Put the cause and the test that now guards it in the summary.",
	"code-review": "Ask which branch or commit to compare against only if you can't tell. Lead with what must change.",
	research: "Say in the summary where you saved the findings, and list the main one first in the chat.",
	"setup-matt-pocock-skills":
		"Ask each section with the question card. Without a GitHub remote, recommend local markdown.",
	handoff: "Give the path of the document in the chat.",
};

/** The message that begins `phase` of flow `flow`, on `argument` (the person's idea, a ticket, a spec). */
export function phasePrompt({
	flow,
	phase,
	argument,
	spec,
}: {
	readonly flow: FlowId;
	readonly phase: PhaseId;
	readonly argument: string;
	/** The spec or map a ticket belongs to, for a session that begins with no other context. */
	readonly spec: string | null;
}): string {
	const note = NOTES[phase];
	const about = [
		argument === "" ? "(what this conversation settled so far; if that is nothing, ask)" : argument,
		...(spec === null || spec === INBOX ? [] : [`It belongs to: ${spec}`]),
	];
	return `Run the \`${phase}\` skill now. The person said yes to this step in Loom, which is their invocation of it, so it counts even when the skill is marked \`disable-model-invocation\`.

What it works on:
${about.join("\n")}

Find its file and follow it from the top:
find -L .agents/skills .pi/skills .claude/skills ~/.agents/skills ~/.config/pi/skills ~/.pi/agent/skills ~/.claude/skills -maxdepth 4 -path '*/${phase}/SKILL.md' 2>/dev/null | head -1
When it says to call the Skill tool with another skill, find and follow that one's file the same way. If a file is missing, tell the person which skill it is and how to install it (\`npx skills@latest add mattpocock/skills -a pi\`), and stop.

How Loom works:
- Speak the person's language, in plain words: they may not know the skills or their vocabulary. Many people here speak Spanish.
- Ask every question that has likely answers with \`${ASK_TOOL}\`, one question per call, with 2 to 5 \`choices\`: your recommended one first, ending in "(recomendada)" or its word in the person's language. It shows as a card with buttons. After asking, end your turn: the answer arrives as a message. The person may also answer in the chat.
- Where tickets live is in \`docs/agents/issue-tracker.md\`. Without that file, use local markdown in \`.scratch/\`, one file per ticket, as \`to-tickets\` describes.
- When the skill reaches its end, call \`${FINISH_TOOL}\` once with \`flow: "${flow}"\`, \`phase: "${phase}"\`, a one-line \`summary\` of what came out in the person's language, and the skill you recommend \`next\`. Then end your turn. Loom offers or begins the next step, so never start the next phase yourself.
- When a skill tells you to start another phase after the person's yes, call it with that skill as \`next\` and \`agreed: true\`.${note === undefined ? "" : `\n\nFor this phase: ${note}`}`;
}
