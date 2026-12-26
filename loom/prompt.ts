// What a flow's session is told when a phase begins. Plain English for the model, which answers in the person's language.
import { agentTool, Workspace } from "@earendil-works/pi-roam/v1";
import { FINISH_TOOL, type FlowId } from "./contract.ts";
import type { PhaseId } from "./flow.ts";

const ASK_TOOL = agentTool(Workspace.name, "ask");

/** The message that begins `phase` of flow `flow`, on `argument` (the person's idea, a ticket, a spec). */
export function phasePrompt({
	flow,
	phase,
	argument,
}: {
	readonly flow: FlowId;
	readonly phase: PhaseId;
	readonly argument: string;
}): string {
	return `Run the \`${phase}\` skill now. The person said yes to this step in Loom, which is their invocation of it, so it counts even when the skill is marked \`disable-model-invocation\`.

What it works on:
${argument === "" ? "(what this conversation settled so far)" : argument}

Find its file and follow it from the top:
find .agents .pi .claude ~/.agents ~/.config/pi ~/.pi ~/.claude -path '*/${phase}/SKILL.md' 2>/dev/null | head -1
If there is none, tell the person which skill is missing and how to install it, and stop.

How Loom works, for this phase:
- Speak the person's language. Many people here speak Spanish.
- Ask every question that has likely answers with \`${ASK_TOOL}\`, one question per call, with 2 to 5 \`choices\`: your recommended one first, ending in "(recomendada)" or its word in the person's language. It shows as a card with buttons. After asking, end your turn: the answer arrives as a message. The person may also answer in the chat.
- When the skill reaches its end, call \`${FINISH_TOOL}\` once with \`flow: "${flow}"\`, \`phase: "${phase}"\`, a one-line \`summary\` in the person's language, and the skill you recommend \`next\`. Then end your turn. Loom offers or begins the next step, so never start another skill yourself.
- At the end of \`to-spec\` and \`to-tickets\`, give that call the published \`spec\` too: its issue (\`#1\` or its address), or its path in \`.scratch\`. Loom reads its tickets from there and shows them to the person.
- \`implement\` builds the one ticket named above. Leave the others: Loom starts each in a session of its own.
- When a skill tells you to start another one after the person's yes, call it with that skill as \`next\` and \`agreed: true\`.`;
}
