// A flow's view: the road on the left with the next step's buttons, the session running it on the right.
import { Button, Heading, Stack, Text } from "@earendil-works/elanor-react";
import { ErrorLine, type ThingViewProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { SessionFrame } from "@earendil-works/pi-roam/v1/web/coding";
import type { FlowKind } from "./contract.ts";
import type { PhaseId, Road, Step, StepStatus } from "./flow.ts";
import styles from "./flow-view.module.css";
import { messages } from "./messages.ts";

export const FLOW_READ = ["road", "session"] as const;

type Props = ThingViewProps<typeof FlowKind, typeof FLOW_READ>;

const MARKS: Readonly<Record<StepStatus, string>> = { pending: "○", active: "●", done: "✓", skipped: "–" };

/** The flow's screen. */
export function FlowScreen({ held }: Props) {
	const { t } = useMessages(messages);
	const { road, session } = held.data;
	return (
		<div className={styles.screen}>
			<nav aria-label={t("road")} className={styles.road}>
				<Heading level={2}>{t("road")}</Heading>
				<Text>{road.idea}</Text>
				<ol className={styles.steps}>
					{road.steps.map((step) => (
						<RoadStep key={step.phase} step={step} />
					))}
				</ol>
				<Next held={held} road={road} />
			</nav>
			<main className={styles.session}>
				{session === null ? (
					<div className={styles.empty}>
						<Text>{t("notBegun")}</Text>
					</div>
				) : (
					<SessionFrame key={session} session={session} />
				)}
			</main>
		</div>
	);
}

/** One step: its mark, its title, and what came out of it or what it does while it runs. */
function RoadStep({ step }: { readonly step: Step }) {
	const { t } = useMessages(messages);
	const line = step.summary !== "" ? step.summary : step.status === "active" ? t("phaseExplain", step.phase) : "";
	return (
		<li className={styles.step} data-loom-step={step.phase} data-status={step.status}>
			<span aria-hidden="true" className={styles.mark}>
				{MARKS[step.status]}
			</span>
			<div>
				<span className={styles.title}>{t("phaseTitle", step.phase)}</span>
				{step.optional && <span className={styles.detail}> · {t("optional")}</span>}
				{line !== "" && <div className={styles.detail}>{line}</div>}
			</div>
		</li>
	);
}

/** What the person can do now: begin an offered step, or end the one under way when the agent did not. */
function Next({ held, road }: { readonly held: Props["held"]; readonly road: Road }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const drive = held.can.drive;
	const { active, offer } = road;
	if (drive === undefined) return null;
	const begin = (phase: PhaseId) => void action.run((ctx) => drive.begin({ phase }, ctx));
	const recommended = offer?.phases[0];
	return (
		<Stack gap="small">
			{active !== null && (
				<Button
					data-loom-finish=""
					hierarchy="tertiary"
					onClick={() => void action.run((ctx) => drive.finish({ phase: active, summary: t("markedDone") }, ctx))}
					pending={action.pending}
				>
					{t("markDone")}
				</Button>
			)}
			{active === null && recommended === undefined && <Text>{t("finished")}</Text>}
			{offer !== null && recommended !== undefined && (
				<div className={styles.offer}>
					<Heading level={3}>{t("nextStep")}</Heading>
					<Text>{t("phaseExplain", recommended)}</Text>
					{offer.phases.map((phase, index) => (
						<Button
							data-loom-begin={phase}
							hierarchy={index === 0 ? "primary" : "secondary"}
							key={phase}
							onClick={() => begin(phase)}
							pending={action.pending}
						>
							{t("begin", phase)}
						</Button>
					))}
				</div>
			)}
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** A phase's first message in the transcript: the step the person began, and what it works on. */
export function BegunMessage({ phase, argument }: { readonly phase: PhaseId; readonly argument: string }) {
	const { t } = useMessages(messages);
	return (
		<div data-loom-begun={phase}>
			<div className={styles.title}>{t("begin", phase)}</div>
			{argument !== "" && <div>{argument}</div>}
		</div>
	);
}
