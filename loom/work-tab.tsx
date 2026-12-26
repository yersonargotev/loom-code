// The spec, map or inbox the flow follows: how far it is, and its tickets by what can be done with them.
import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, Input, Link, Meter, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import {
	ChevronRightIcon,
	ErrorLine,
	ExpandMoreIcon,
	Menu,
	OpenInNewIcon,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";
import styles from "./project-panel.module.css";
import { Empty, type Held, type Opened } from "./project-panel.tsx";
import { StateMark } from "./state-mark.tsx";
import {
	openBlockers,
	type Problem,
	runOf,
	type SpecRead,
	skillFor,
	type Ticket,
	type TicketState,
	ticketState,
	type WorkKind,
	type WorkRow,
} from "./tickets.ts";

/** The states in the order a person cares about them. */
const ORDER = [
	["active", "stateActive"],
	["built", "stateBuilt"],
	["ready", "stateReady"],
	["person", "statePerson"],
	["info", "stateInfo"],
	["triage", "stateTriage"],
	["taken", "stateTaken"],
	["blocked", "stateBlocked"],
	["done", "stateDone"],
] as const satisfies readonly (readonly [TicketState, string])[];

const KINDS = { spec: "kindSpec", map: "kindMap", inbox: "kindInbox" } as const satisfies Record<WorkKind, string>;
const TYPES = {
	research: "typeResearch",
	prototype: "typePrototype",
	grilling: "typeGrilling",
	task: "typeTask",
} as const;

type Props = {
	readonly held: Held;
	readonly onRead: (opened: Opened) => void;
	readonly onTicket: (ticket: Ticket) => void;
	readonly shown: SessionId | null;
};

export function WorkTab({ held, onRead, onTicket, shown }: Props) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const { road, work } = held.data;
	const { spec, read, problem, runs, survey } = work;
	const drive = held.can.drive;
	const works = survey?.works ?? [];
	const follow =
		drive === undefined ? undefined : (to: string) => void action.run((ctx) => drive.follow({ spec: to }, ctx));
	if (spec === null) {
		return (
			<div className={styles.stack}>
				{problem !== null && <Trouble problem={problem} />}
				{survey?.tracker === "gitlab" && <Text>{t("gitlab")}</Text>}
				{works.length > 0 ? (
					<>
						<div>
							<h3 className={styles.group}>{t("chooseWork")}</h3>
							<Text>{t("chooseWorkExplain")}</Text>
						</div>
						<ul className={styles.list}>
							{works.map((one) => (
								<li key={one.spec}>
									<button
										className={styles.card}
										data-loom-follow={one.spec}
										disabled={follow === undefined || action.pending}
										onClick={() => follow?.(one.spec)}
										type="button"
									>
										<span className={styles.words}>
											<span className={styles.kind}>{t(KINDS[one.kind])}</span>
											<span>{one.kind === "inbox" ? t("inboxExplain") : one.title}</span>
										</span>
										<ChevronRightIcon />
									</button>
								</li>
							))}
						</ul>
					</>
				) : (
					<Empty
						action={
							survey?.tracker !== "none" ||
							drive === undefined ||
							road.active !== null ||
							road.begun.length === 0
								? undefined
								: {
										label: t("phaseTitle", "setup-matt-pocock-skills"),
										run: () =>
											void action.run((ctx) => drive.begin({ phase: "setup-matt-pocock-skills" }, ctx)),
										pending: action.pending,
									}
						}
						text={t("noWorkExplain")}
						title={t("noWork")}
					/>
				)}
				{follow !== undefined && <NameSpec onFollow={follow} pending={action.pending} />}
				<ErrorLine text={action.error} />
			</div>
		);
	}
	const tickets = read?.tickets ?? [];
	const groups = ORDER.map(([state, title]) => ({
		state,
		title,
		rows: tickets.filter((ticket) => ticketState(ticket, runs) === state),
	})).filter(({ rows }) => rows.length > 0);
	return (
		<div className={styles.stack} data-loom-spec={spec}>
			<div className={styles.head}>
				<div className={styles.row}>
					<span className={styles.kind}>{t(KINDS[read?.kind ?? "spec"])}</span>
					{follow !== undefined && (
						<Change current={read?.where || spec} onFollow={follow} pending={action.pending} works={works} />
					)}
				</div>
				{read === null ? <h2 className={styles.title}>{spec}</h2> : <Title onRead={onRead} read={read} />}
				{read !== null && read.kind !== "inbox" && <Progress tickets={tickets} />}
			</div>
			{problem !== null && <Trouble problem={problem} />}
			{read?.map !== undefined && read.kind === "map" && <MapParts map={read.map} />}
			{groups.map(({ state, title, rows }) => (
				<details className={styles.section} key={state} open={state !== "done" || rows.length === tickets.length}>
					<summary className={styles.group}>
						{t(title)}
						<span className={styles.count}>{rows.length}</span>
						<ExpandMoreIcon />
					</summary>
					<ul className={styles.list}>
						{rows.map((ticket) => {
							const skill = drive === undefined || road.active !== null ? null : skillFor(ticket, work);
							return (
								<TicketRow
									action={
										skill === null || drive === undefined
											? // What is built waits for a person to try it: the ticket says how, and closes there.
												state === "built" && drive !== undefined
												? { label: t("review"), run: () => onTicket(ticket) }
												: undefined
											: {
													label: t(
														skill === "implement" ? "build" : skill === "wayfinder" ? "resolve" : "sort",
													),
													run: () => void action.run((ctx) => drive.build({ ticket: ticket.id }, ctx)),
												}
									}
									current={shown !== null && runOf(ticket.id, runs)?.session === shown}
									key={ticket.id}
									onOpen={() => onTicket(ticket)}
									pending={action.pending}
									state={state}
									ticket={ticket}
									waits={state === "blocked" ? openBlockers(ticket, runs) : []}
								/>
							);
						})}
					</ul>
				</details>
			))}
			{drive !== undefined &&
				road.active === null &&
				read?.kind !== "map" &&
				read?.kind !== "inbox" &&
				tickets.filter((ticket) => ["ready", "blocked"].includes(ticketState(ticket, runs))).length > 1 && (
					<Button
						data-loom-build-all=""
						hierarchy="tertiary"
						onClick={() =>
							void action.run((ctx) =>
								drive.begin(
									{ phase: "implement-spec", argument: `${read?.title ?? ""}\n${read?.where || spec}`.trim() },
									ctx,
								),
							)
						}
						pending={action.pending}
						title={t("phaseExplain", "implement-spec")}
					>
						{t("buildAll")}
					</Button>
				)}
			<ErrorLine text={action.error} />
		</div>
	);
}

/** Why the tickets may be out of date. */
function Trouble({ problem }: { readonly problem: Problem }) {
	const { t } = useMessages(messages);
	return (
		<output className={styles.trouble} data-loom-problem={problem}>
			{t(problem)}
		</output>
	);
}

/** The spec's title, which opens its text, and its place on GitHub. */
function Title({ read, onRead }: { readonly read: SpecRead; readonly onRead: Props["onRead"] }) {
	const { t } = useMessages(messages);
	if (read.kind === "inbox") return <Text>{t("inboxExplain")}</Text>;
	return (
		<h2 className={styles.title}>
			{read.where === "" ? (
				read.title
			) : (
				<button
					className={styles.plain}
					data-loom-read-spec=""
					onClick={() => onRead({ title: read.title, where: read.where })}
					type="button"
				>
					{read.title}
				</button>
			)}{" "}
			<Id id={read.id} where={read.where} />
		</h2>
	);
}

/** An issue's number, a link to it on GitHub; nothing for a folder, whose name the title already says. */
export function Id({ id, where }: { readonly id: string; readonly where: string }) {
	const { t } = useMessages(messages);
	if (!where.startsWith("https://")) return null;
	return (
		<Link aria-label={`${id}. ${t("openOnGitHub")}`} href={where} rel="noreferrer" target="_blank" variant="inherit">
			{id}
			<OpenInNewIcon className={styles.small} />
		</Link>
	);
}

function Progress({ tickets }: { readonly tickets: readonly Ticket[] }) {
	const { t } = useMessages(messages);
	const done = tickets.filter(({ closed }) => closed).length;
	if (tickets.length === 0) return <Text>{t("noTickets")}</Text>;
	return (
		<Meter.Root aria-label={t("progress", done, tickets.length)} max={tickets.length} value={done}>
			<div className={styles.detail} data-loom-progress="">
				{t("progress", done, tickets.length)}
			</div>
			<Meter.Track>
				<Meter.Indicator />
			</Meter.Track>
		</Meter.Root>
	);
}

/** A map's destination, always in sight, and what is settled and what is not, folded. */
function MapParts({ map }: { readonly map: NonNullable<SpecRead["map"]> }) {
	const { t } = useMessages(messages);
	const parts = [
		["destination", map.destination, true],
		["decisions", map.decisions, false],
		["fog", map.fog, false],
	] as const;
	return parts.map(([name, text, open]) =>
		text === "" ? null : (
			<details className={styles.section} data-loom-map={name} key={name} open={open}>
				<summary className={styles.group}>
					{t(name)}
					<ExpandMoreIcon />
				</summary>
				<div className={styles.prose}>
					<Markdown text={text} />
				</div>
			</details>
		),
	);
}

/** One ticket: its state, its name, which opens it, and the button to go on with it. */
function TicketRow({
	ticket,
	state,
	waits,
	action,
	pending,
	onOpen,
	current,
}: {
	readonly ticket: Ticket;
	readonly state: TicketState;
	readonly waits: readonly string[];
	/** Left out while a phase runs, and for who may not. */
	readonly action: { readonly label: string; readonly run: () => void } | undefined;
	readonly pending: boolean;
	readonly onOpen: () => void;
	/** Its session is the one in the middle. */
	readonly current: boolean;
}) {
	const { t } = useMessages(messages);
	const facts = [
		ticket.id,
		...(ticket.type === undefined ? [] : [t(TYPES[ticket.type])]),
		...(waits.length === 0 ? [] : [t("waitsFor", waits.join(", "))]),
		...(ticket.criteria === undefined || state === "done"
			? []
			: [t("criteria", ticket.criteria.done, ticket.criteria.all)]),
	];
	return (
		<li
			className={styles.ticket}
			data-current={current || undefined}
			data-loom-ticket={ticket.id}
			data-status={state}
		>
			<button className={styles.open} data-loom-open={ticket.id} onClick={onOpen} type="button">
				<StateMark state={state} />
				<span className={styles.words}>
					<span className={styles.name}>{ticket.title}</span>
					<span className={styles.detail}>{facts.join(" · ")}</span>
				</span>
			</button>
			{action !== undefined && (
				<Button
					aria-label={`${action.label} ${ticket.id}`}
					data-loom-build={state === "built" ? undefined : ticket.id}
					hierarchy="secondary"
					onClick={action.run}
					pending={pending}
				>
					{action.label}
				</Button>
			)}
		</li>
	);
}

/** Follows another of the project's specs and maps. */
function Change({
	works,
	current,
	onFollow,
	pending,
}: {
	readonly works: readonly WorkRow[];
	readonly current: string;
	readonly onFollow: (spec: string) => void;
	readonly pending: boolean;
}) {
	const { t } = useMessages(messages);
	const others = works.filter(({ spec }) => spec !== current && !current.startsWith(`${spec}/`));
	if (others.length === 0) return null;
	return (
		<Menu.Root>
			<Menu.Trigger className={styles.change} data-loom-change="" disabled={pending}>
				{t("changeWork")} <ExpandMoreIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup className={styles.menu}>
						{others.map((one) => (
							<Menu.Item data-loom-follow={one.spec} key={one.spec} onClick={() => onFollow(one.spec)}>
								<span className={styles.words}>
									<span>{one.kind === "inbox" ? t("kindInbox") : one.title}</span>
									{one.kind !== "inbox" && <span className={styles.detail}>{t(KINDS[one.kind])}</span>}
								</span>
							</Menu.Item>
						))}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/** Follows a spec Loom did not find by itself. */
function NameSpec({ onFollow, pending }: { readonly onFollow: (spec: string) => void; readonly pending: boolean }) {
	const { t } = useMessages(messages);
	const [spec, setSpec] = useState("");
	return (
		<details className={styles.section}>
			<summary className={styles.group}>
				{t("otherSpec")}
				<ExpandMoreIcon />
			</summary>
			<form
				className={styles.form}
				onSubmit={(event) => {
					event.preventDefault();
					if (spec.trim() !== "") onFollow(spec.trim());
				}}
			>
				<Input
					aria-label={t("otherSpec")}
					data-loom-name-spec=""
					onChange={(event) => setSpec(event.target.value)}
					placeholder={t("specHint")}
					value={spec}
				/>
				<Button hierarchy="secondary" pending={pending} type="submit">
					{t("follow")}
				</Button>
			</form>
		</details>
	);
}
