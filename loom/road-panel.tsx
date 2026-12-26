// The road: the idea, each step with what came out of it, and, always in sight at the foot, what to do next.
import { Button, Heading, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import {
	AppsIcon,
	CheckIcon,
	ErrorLine,
	ExpandMoreIcon,
	Menu,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { type PhaseId, type Step, TOOLBOX } from "./flow.ts";
import type { FlowProps } from "./flow-view.tsx";
import { messages } from "./messages.ts";
import styles from "./road-panel.module.css";
import { nextTicket, skillFor, unbuilt } from "./tickets.ts";

type Held = FlowProps["held"];

export function RoadPanel({
	held,
	className,
	onBegin,
	onOpen,
	shown,
}: {
	readonly held: Held;
	readonly className: string | undefined;
	/** Opens a step's conversation in the middle, where `shown` is the one there now. */
	readonly onOpen: (session: SessionId) => void;
	readonly shown: SessionId | null;
	/** Called as something starts: the conversation is where it goes on. */
	readonly onBegin: () => void;
}) {
	const { t } = useMessages(messages);
	const { road, work } = held.data;
	const left = unbuilt(work).length;
	// The step the tickets belong to is not done while some are left.
	const last = road.steps.findLast((step) => step.status === "done")?.phase;
	const ongoing = work.read?.kind === "map" ? "wayfinder" : "implement";
	return (
		<nav aria-label={t("road")} className={`${styles.panel} ${className ?? ""}`}>
			<div className={styles.scroll}>
				<h2 className={styles.idea} title={road.idea}>
					{road.idea}
				</h2>
				<ol className={styles.steps}>
					{road.steps.map((step) => (
						<RoadStep
							key={step.phase}
							left={step.phase === ongoing ? left : 0}
							onOpen={onOpen}
							recent={road.active === null && step.phase === last}
							shown={shown}
							step={step}
						/>
					))}
				</ol>
			</div>
			<Next held={held} onBegin={onBegin} />
		</nav>
	);
}

/**
 * One step: its mark, its title, and what it does while it runs; not done with tickets `left`. What came out of one that
 * ended is folded, with the way back to its conversation, so the whole road fits; the `recent` one starts open.
 */
function RoadStep({
	step,
	left,
	recent,
	onOpen,
	shown,
}: {
	readonly step: Step;
	readonly left: number;
	readonly recent: boolean;
	readonly onOpen: (session: SessionId) => void;
	readonly shown: SessionId | null;
}) {
	const { t } = useMessages(messages);
	const status = step.status === "done" && left > 0 ? "partial" : step.status;
	const line = status === "active" ? t("phaseExplain", step.phase) : left > 0 ? t("ticketsLeft", left) : "";
	const { session } = step;
	const title = t("phaseTitle", step.phase);
	const revisit = session !== undefined && session !== shown && (
		<button className={styles.revisit} data-loom-revisit={step.phase} onClick={() => onOpen(session)} type="button">
			{t("openSession")}
		</button>
	);
	return (
		<li
			aria-current={status === "active" ? "step" : undefined}
			className={styles.step}
			data-loom-step={step.phase}
			data-status={status}
		>
			<span aria-hidden="true" className={styles.mark}>
				{status === "done" && <CheckIcon />}
			</span>
			<div className={styles.words}>
				{step.status === "done" ? (
					<details className={styles.result} open={recent}>
						<summary className={styles.title}>
							{title}
							<ExpandMoreIcon />
						</summary>
						<div className={styles.line}>{step.summary}</div>
						{revisit}
					</details>
				) : (
					<div className={styles.title}>
						{title}
						{step.optional && status === "pending" && <span className={styles.optional}> · {t("optional")}</span>}
					</div>
				)}
				{line !== "" && <div className={styles.line}>{line}</div>}
				{step.status !== "done" && revisit}
			</div>
		</li>
	);
}

/** What the person can do now: begin an offered step or the next ticket, or end the one under way for the agent. */
export function Next({
	held,
	onBegin,
	brief = false,
}: {
	readonly held: Held;
	readonly onBegin: () => void;
	/** Only the step itself, for where the conversation needs the room; nothing while one runs. */
	readonly brief?: boolean;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const drive = held.can.drive;
	if (drive === undefined) return null;
	const { road, work } = held.data;
	const { active, offer } = road;
	const start = async (run: Parameters<typeof action.run<null>>[0]) => {
		if ((await action.run(run)).kind === "done") onBegin();
	};
	const begin = (phase: PhaseId) => void start((ctx) => drive.begin({ phase }, ctx));
	if (active !== null) {
		if (brief) return null;
		return (
			<div className={styles.next}>
				<Button
					data-loom-finish=""
					hierarchy="tertiary"
					onClick={() => void action.run((ctx) => drive.finish({ phase: active, summary: t("markedDone") }, ctx))}
					pending={action.pending}
					title={t("markDoneExplain")}
				>
					{t("markDone")}
				</Button>
				<ErrorLine text={action.error} />
			</div>
		);
	}
	// While a spec has tickets left, building the next one is the step, and what comes after stays at hand below it.
	const left = work.read?.kind === "inbox" ? [] : unbuilt(work);
	const ticket = left.length > 0 ? nextTicket(work) : undefined;
	const skill = ticket === undefined ? null : skillFor(ticket, work);
	const phases = (offer?.phases ?? []).filter((phase) => left.length === 0 || phase !== "implement");
	const recommended = phases[0];
	if (brief && (road.begun.length === 0 || (ticket === undefined && recommended === undefined))) return null;
	return (
		<div className={styles.next} data-loom-next="">
			<Heading level={3}>
				{ticket === undefined && recommended === undefined ? t("finished") : t("nextStep")}
			</Heading>
			{ticket !== undefined && skill !== null && (
				<>
					<Text>{ticket.title}</Text>
					<Button
						data-loom-build-next={ticket.id}
						hierarchy="primary"
						onClick={() => void start((ctx) => drive.build({ ticket: ticket.id }, ctx))}
						pending={action.pending}
					>
						{t(skill === "wayfinder" ? "resolve" : "build")} {ticket.id}
					</Button>
				</>
			)}
			{ticket === undefined && left.length > 0 && <Text>{t("allBlocked")}</Text>}
			{ticket === undefined && recommended !== undefined && <Text>{t("phaseExplain", recommended)}</Text>}
			{(brief ? phases.slice(0, ticket === undefined ? 1 : 0) : phases).map((phase, index) => (
				<Button
					data-loom-begin={phase}
					hierarchy={index === 0 && ticket === undefined ? "primary" : "secondary"}
					key={phase}
					onClick={() => begin(phase)}
					pending={action.pending}
				>
					{t("phaseTitle", phase)}
				</Button>
			))}
			{!brief && road.begun.length > 0 && <Toolbox onPick={begin} pending={action.pending} />}
			<ErrorLine text={action.error} />
		</div>
	);
}

const GROUPS = [
	["toolboxThink", TOOLBOX.think],
	["toolboxBuild", TOOLBOX.build],
	["toolboxCheck", TOOLBOX.check],
	["toolboxOrganize", TOOLBOX.organize],
] as const;

/** Every other skill, for a person who knows what they want next. */
function Toolbox({ onPick, pending }: { readonly onPick: (phase: PhaseId) => void; readonly pending: boolean }) {
	const { t } = useMessages(messages);
	return (
		<Menu.Root>
			<Menu.Trigger data-loom-toolbox="" disabled={pending} render={<Button hierarchy="tertiary" />}>
				<AppsIcon /> {t("toolbox")}
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner side="top" sideOffset={4}>
					<Menu.Popup className={styles.toolbox}>
						{GROUPS.map(([title, phases]) => (
							<Menu.Group key={title}>
								<Menu.GroupLabel>{t(title)}</Menu.GroupLabel>
								{phases.map((phase) => (
									<Menu.Item data-loom-skill={phase} key={phase} onClick={() => onPick(phase)}>
										<span className={styles.skill}>
											{t("phaseTitle", phase)}
											<span className={styles.explain}>{t("phaseExplain", phase)}</span>
										</span>
									</Menu.Item>
								))}
							</Menu.Group>
						))}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}
