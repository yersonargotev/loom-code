// One text of the project, read in the panel: a ticket with what can be done with it, the spec, or a note.
import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, IconButton, SkeletonText, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { ArrowBackIcon, ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { pathEnd, readable, withoutTitle } from "./formats.ts";
import { messages } from "./messages.ts";
import styles from "./project-panel.module.css";
import type { Held } from "./project-panel.tsx";
import { StateMark } from "./state-mark.tsx";
import { openBlockers, runOf, skillFor, type Ticket, ticketState } from "./tickets.ts";
import { Id } from "./work-tab.tsx";

export function Reader({
	held,
	title,
	where,
	ticket,
	onBack,
	onOpen,
	shown,
}: {
	readonly held: Held;
	readonly title: string;
	readonly where: string;
	/** Left out for a spec or a note. */
	readonly ticket: Ticket | undefined;
	readonly onBack: () => void;
	readonly onOpen: (session: SessionId) => void;
	readonly shown: SessionId | null;
}) {
	const { t } = useMessages(messages);
	const { run, error } = useAction(held);
	const read = held.can.read;
	const [text, setText] = useState<string>();
	// biome-ignore lint/correctness/useExhaustiveDependencies: once per text; the panel makes a new reader for another.
	useEffect(() => {
		if (read === undefined) return;
		void run((ctx) => read.text({ where }, ctx)).then((answer) => {
			if (answer.kind === "done") setText(answer.value.text);
		});
	}, [where]);
	return (
		<div className={styles.reader} data-loom-reader={where}>
			<div className={styles.bar}>
				<IconButton aria-label={t("back")} data-loom-back="" onClick={onBack} title={t("back")}>
					<ArrowBackIcon />
				</IconButton>
				<span className={styles.path} title={where}>
					{where.startsWith("https://") ? <Id id={issue(where)} where={where} /> : pathEnd(where)}
				</span>
			</div>
			<div className={styles.body}>
				<h2 className={styles.title}>{title}</h2>
				{ticket !== undefined && <TicketActions held={held} onOpen={onOpen} shown={shown} ticket={ticket} />}
				<ErrorLine text={error} />
				{text === undefined && error === undefined && <SkeletonText lines={6} />}
				{text !== undefined && (
					<div className={styles.prose} data-loom-text="">
						<Markdown text={ticket === undefined ? withoutTitle(text) : readable(text)} />
					</div>
				)}
			</div>
		</div>
	);
}

const issue = (address: string) => `#${address.slice(address.lastIndexOf("/") + 1)}`;

const STATES = {
	active: "stateActive",
	built: "stateBuilt",
	ready: "stateReady",
	person: "statePerson",
	info: "stateInfo",
	triage: "stateTriage",
	taken: "stateTaken",
	blocked: "stateBlocked",
	done: "stateDone",
} as const;

/** The ticket's state, and what a person can do from it. */
function TicketActions({
	held,
	ticket,
	onOpen,
	shown,
}: {
	readonly held: Held;
	readonly ticket: Ticket;
	readonly onOpen: (session: SessionId) => void;
	readonly shown: SessionId | null;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const { road, work } = held.data;
	const drive = held.can.drive;
	const state = ticketState(ticket, work.runs);
	const waits = state === "blocked" ? openBlockers(ticket, work.runs) : [];
	const session = runOf(ticket.id, work.runs)?.session;
	const skill = drive === undefined || road.active !== null ? null : skillFor(ticket, work);
	return (
		<div className={styles.actions}>
			<div className={styles.row}>
				<StateMark state={state} />
				<span className={styles.detail}>
					{t(STATES[state])}
					{waits.length > 0 && ` · ${t("waitsFor", waits.join(", "))}`}
				</span>
			</div>
			{state === "built" && <Text>{t("closeExplain")}</Text>}
			{state === "person" && <Text>{t("personExplain")}</Text>}
			<div className={styles.buttons}>
				{drive !== undefined && skill !== null && (
					<Button
						data-loom-build={ticket.id}
						hierarchy="primary"
						onClick={() => void action.run((ctx) => drive.build({ ticket: ticket.id }, ctx))}
						pending={action.pending}
					>
						{t(skill === "implement" ? "build" : skill === "wayfinder" ? "resolve" : "sort")}
					</Button>
				)}
				{drive !== undefined && (state === "built" || state === "person") && (
					<Button
						data-loom-close={ticket.id}
						hierarchy="primary"
						onClick={() => void action.run((ctx) => drive.close({ ticket: ticket.id }, ctx))}
						pending={action.pending}
					>
						{t("close")}
					</Button>
				)}
				{session !== undefined && session !== shown && (
					<Button data-loom-session={ticket.id} hierarchy="secondary" onClick={() => onOpen(session)}>
						{t("openSession")}
					</Button>
				)}
			</div>
			<ErrorLine text={action.error} />
		</div>
	);
}
