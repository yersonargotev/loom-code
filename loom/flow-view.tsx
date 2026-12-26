// A flow's view: the road on the left with the next step's buttons, the session running it on the right.
import { Button, Heading, Stack, Text } from "@earendil-works/elanor-react";
import { ErrorLine, type ThingViewProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { SessionFrame } from "@earendil-works/pi-roam/v1/web/coding";
import { useState } from "react";
import type { FlowKind } from "./contract.ts";
import type { PhaseId, Road, Step, StepStatus } from "./flow.ts";
import styles from "./flow-view.module.css";
import { messages } from "./messages.ts";
import { SpecTickets, useFreshTickets } from "./spec-tickets.tsx";
import { ticketState, unbuilt, type Work } from "./tickets.ts";

export const FLOW_READ = ["road", "session", "work"] as const;

export type FlowProps = ThingViewProps<typeof FlowKind, typeof FLOW_READ>;

const MARKS: Readonly<Record<StepStatus, string>> = { pending: "○", active: "●", done: "✓", skipped: "–" };

/** The flow's screen. */
export function FlowScreen({ held }: FlowProps) {
	const { t } = useMessages(messages);
	const { road, session: latest, work } = held.data;
	// A ticket's session the person opened, until the flow moves on to another one.
	const [opened, setOpened] = useState({ session: latest, over: latest });
	const session = opened.over === latest ? opened.session : latest;
	useFreshTickets(held);
	return (
		<div className={styles.screen}>
			<nav aria-label={t("road")} className={styles.road}>
				<Heading level={2}>{t("road")}</Heading>
				<Text>{road.idea}</Text>
				<ol className={styles.steps}>
					{road.steps.map((step) => (
						<RoadStep key={step.phase} left={step.phase === "implement" ? unbuilt(work).length : 0} step={step} />
					))}
				</ol>
				<Next held={held} road={road} work={work} />
				<SpecTickets held={held} onOpen={(to) => setOpened({ session: to, over: latest })} shown={session} />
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

/** One step: its mark, its title, and what came out of it or what it does while it runs; not done with tickets `left`. */
function RoadStep({ step, left }: { readonly step: Step; readonly left: number }) {
	const { t } = useMessages(messages);
	const status = step.status === "done" && left > 0 ? "pending" : step.status;
	const line = status === "active" ? t("phaseExplain", step.phase) : left > 0 ? t("ticketsLeft", left) : step.summary;
	return (
		<li className={styles.step} data-loom-step={step.phase} data-status={status}>
			<span aria-hidden="true" className={styles.mark}>
				{MARKS[status]}
			</span>
			<div>
				<span className={styles.title}>{t("phaseTitle", step.phase)}</span>
				{step.optional && <span className={styles.detail}> · {t("optional")}</span>}
				{line !== "" && <div className={styles.detail}>{line}</div>}
			</div>
		</li>
	);
}

/** What the person can do now: begin an offered step or the next ticket, or end the one under way for the agent. */
function Next({ held, road, work }: { readonly held: FlowProps["held"]; readonly road: Road; readonly work: Work }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const drive = held.can.drive;
	const { active, offer } = road;
	if (drive === undefined) return null;
	const left = unbuilt(work);
	const ready = left.find((ticket) => ticketState(ticket, work.runs) === "ready");
	// While tickets are left, building the next one is the step, and what comes after stays at hand below it.
	const building =
		left.length > 0 && road.steps.some(({ phase, status }) => phase === "to-tickets" && status === "done");
	const phases = (offer?.phases ?? []).filter((phase) => !building || phase !== "implement");
	const recommended = building ? "implement" : phases[0];
	return (
		<Stack align="stretch" gap="small">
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
			{active === null && recommended !== undefined && (
				<div className={styles.offer}>
					<Heading level={3}>{t("nextStep")}</Heading>
					{!building && <Text>{t("phaseExplain", recommended)}</Text>}
					{building && ready === undefined && <Text>{t("allBlocked")}</Text>}
					{building && ready !== undefined && (
						<Button
							data-loom-build-next={ready.id}
							hierarchy="primary"
							onClick={() => void action.run((ctx) => drive.build({ ticket: ready.id }, ctx))}
							pending={action.pending}
						>
							{t("buildNext", ready.id)}
						</Button>
					)}
					{phases.map((phase, index) => (
						<Button
							data-loom-begin={phase}
							hierarchy={index === 0 && !building ? "primary" : "secondary"}
							key={phase}
							onClick={() => void action.run((ctx) => drive.begin({ phase }, ctx))}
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
			{argument !== "" && <div className={styles.argument}>{argument}</div>}
		</div>
	);
}
