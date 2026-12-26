// The flow's spec and its tickets, below the road: how far it is, each ticket's state, and what can be done with it.
import { Button, Heading, Input, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import type { FlowProps } from "./flow-view.tsx";
import { messages } from "./messages.ts";
import styles from "./spec-tickets.module.css";
import { openBlockers, runOf, type Ticket, type TicketState, ticketState } from "./tickets.ts";

type Held = FlowProps["held"];

const EVERY_MS = 60_000;

/** Reads the tickets again when the flow opens and each minute it is looked at, for who may. */
export function useFreshTickets(held: Held): void {
	const spec = held.data.work.spec;
	const { run } = useAction(held);
	const drive = held.can.drive;
	const read = useRef(() => {});
	useEffect(() => {
		read.current = () => {
			if (drive !== undefined && document.visibilityState === "visible") void run((ctx) => drive.refresh(ctx));
		};
	});
	const may = drive !== undefined;
	useEffect(() => {
		if (spec === null || !may) return;
		read.current();
		const timer = setInterval(() => read.current(), EVERY_MS);
		return () => clearInterval(timer);
	}, [spec, may]);
}

type Opens = { readonly onOpen: (session: SessionId) => void; readonly shown: SessionId | null };

/** The spec with its tickets; before one is known, a place to name it once there should be one. */
export function SpecTickets({ held, onOpen, shown }: { readonly held: Held } & Opens) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const { road, work } = held.data;
	const drive = held.can.drive;
	if (work.spec === null) {
		const published = road.steps.some(({ phase, status }) => phase === "to-spec" && status === "done");
		return published && drive !== undefined ? <NameSpec held={held} /> : null;
	}
	const { read, problem, runs } = work;
	const done = read?.tickets.filter(({ closed }) => closed).length ?? 0;
	return (
		<section aria-label={t("spec")} className={styles.spec} data-loom-spec={work.spec}>
			<Heading level={3}>
				{t("spec")} {read === null ? work.spec : <Where text={read.id} where={read.where} />}
			</Heading>
			{read !== null && <Text>{read.title}</Text>}
			{read !== null && (
				<div className={styles.detail} data-loom-progress="">
					{read.tickets.length === 0 ? t("noTickets") : t("progress", done, read.tickets.length)}
				</div>
			)}
			{problem !== null && (
				<div data-loom-problem={problem}>
					<ErrorLine text={t(problem)} />
				</div>
			)}
			<ul className={styles.tickets}>
				{read?.tickets.map((ticket) => (
					<TicketRow
						build={
							drive === undefined || road.active !== null
								? undefined
								: () => void action.run((ctx) => drive.build({ ticket: ticket.id }, ctx))
						}
						key={ticket.id}
						onOpen={onOpen}
						pending={action.pending}
						session={runOf(ticket.id, runs)?.session}
						shown={shown}
						state={ticketState(ticket, runs)}
						ticket={ticket}
						waits={openBlockers(ticket, runs)}
					/>
				))}
			</ul>
			{drive !== undefined && (
				<Button
					data-loom-refresh=""
					hierarchy="tertiary"
					onClick={() => void action.run((ctx) => drive.refresh(ctx))}
					pending={action.pending}
				>
					{t("refresh")}
				</Button>
			)}
			<ErrorLine text={action.error} />
		</section>
	);
}

const MARKS: Readonly<Record<TicketState, string>> = { done: "✓", built: "◐", active: "●", ready: "○", blocked: "⊘" };

/** One ticket: its state, and the button to build it or to open the session that did. */
function TicketRow({
	ticket,
	state,
	waits,
	session,
	build,
	pending,
	onOpen,
	shown,
}: {
	readonly ticket: Ticket;
	readonly state: TicketState;
	readonly waits: readonly string[];
	readonly session: SessionId | undefined;
	/** Left out while a phase runs, and for who may not. */
	readonly build: (() => void) | undefined;
	readonly pending: boolean;
} & Opens) {
	const { t } = useMessages(messages);
	const words: Readonly<Record<TicketState, string>> = {
		done: t("ticketDone"),
		built: t("ticketBuilt"),
		active: t("ticketActive"),
		ready: t("ticketReady"),
		blocked: t("waitsFor", waits.join(", ")),
	};
	return (
		<li className={styles.ticket} data-loom-ticket={ticket.id} data-status={state}>
			<span aria-hidden="true" className={styles.mark}>
				{MARKS[state]}
			</span>
			<div className={styles.words}>
				<Where text={ticket.id} where={ticket.where} />{" "}
				{session === undefined ? (
					ticket.title
				) : (
					<button
						aria-current={session === shown}
						aria-label={`${ticket.title}. ${t("openSession", ticket.id)}`}
						className={styles.open}
						data-loom-open={ticket.id}
						onClick={() => onOpen(session)}
						type="button"
					>
						{ticket.title}
					</button>
				)}
				<div className={styles.detail}>{words[state]}</div>
				{state === "ready" && build !== undefined && (
					<Button
						aria-label={t("buildNext", ticket.id)}
						data-loom-build={ticket.id}
						hierarchy="secondary"
						onClick={build}
						pending={pending}
					>
						{t("build")}
					</Button>
				)}
			</div>
		</li>
	);
}

/** An id that opens its issue; plain for a file, its path on hover. */
function Where({ text, where }: { readonly text: string; readonly where: string }) {
	if (!where.startsWith("https://")) return <span title={where}>{text}</span>;
	return (
		<a className={styles.link} href={where} rel="noreferrer" target="_blank">
			{text}
		</a>
	);
}

/** Asks which spec the flow follows, when the agent ended `to-spec` without saying it. */
function NameSpec({ held }: { readonly held: Held }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [spec, setSpec] = useState("");
	const drive = held.can.drive;
	if (drive === undefined) return null;
	return (
		<form
			className={styles.spec}
			onSubmit={(event) => {
				event.preventDefault();
				if (spec.trim() !== "") void action.run((ctx) => drive.follow({ spec: spec.trim() }, ctx));
			}}
		>
			<Heading level={3}>{t("whichSpec")}</Heading>
			<Input
				aria-label={t("whichSpec")}
				data-loom-name-spec=""
				onChange={(event) => setSpec(event.target.value)}
				placeholder={t("specHint")}
				value={spec}
			/>
			<Button hierarchy="secondary" pending={action.pending} type="submit">
				{t("follow")}
			</Button>
			<ErrorLine text={action.error} />
		</form>
	);
}
