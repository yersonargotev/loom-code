// What the project has, beside the conversation: the spec, map or inbox the flow follows with its tickets, and the notes
// the skills write. Opening one reads it here, in place of the lists.
import { Button, EmptyState, IconButton, Tabs, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import {
	ChevronRightIcon,
	DescriptionIcon,
	DockToRightIcon,
	ErrorLine,
	ForumIcon,
	RefreshIcon,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import { type Chat, chatsOf } from "./chats.ts";
import type { FlowProps } from "./flow-view.tsx";
import { messages } from "./messages.ts";
import styles from "./project-panel.module.css";
import { Reader } from "./reader.tsx";
import type { Doc, Ticket } from "./tickets.ts";
import { WorkTab } from "./work-tab.tsx";

export type Held = FlowProps["held"];

const EVERY_MS = 60_000;

/** Reads the project again when the flow opens and each minute it is looked at, for who may. */
export function useFreshWork(held: Held): void {
	const { session, work } = held.data;
	const { run } = useAction(held);
	const drive = held.can.drive;
	const read = useRef(() => {});
	useEffect(() => {
		read.current = () => {
			if (drive !== undefined && document.visibilityState === "visible") void run((ctx) => drive.refresh(ctx));
		};
	});
	const may = drive !== undefined && (session !== null || work.place !== null);
	useEffect(() => {
		if (!may) return;
		read.current();
		const timer = setInterval(() => read.current(), EVERY_MS);
		return () => clearInterval(timer);
	}, [may]);
}

/** What the reader shows: a ticket by its id, as its state may change while it is open, or a text. */
export type Opened = { readonly ticket: string } | { readonly title: string; readonly where: string };

export function ProjectPanel({
	held,
	className,
	onFold,
	onOpen,
	shown,
}: {
	readonly held: Held;
	readonly className: string | undefined;
	readonly onFold: () => void;
	/** Opens a ticket's session in the middle. */
	readonly onOpen: (session: SessionId) => void;
	readonly shown: SessionId | null;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [reading, setReading] = useState<Opened | null>(null);
	const { road, session, work } = held.data;
	const drive = held.can.drive;
	const chats = chatsOf(road, work, session);
	const ticket =
		reading !== null && "ticket" in reading ? work.read?.tickets.find(({ id }) => id === reading.ticket) : undefined;
	const text = reading !== null && "where" in reading ? reading : undefined;
	const docs = work.survey?.docs ?? [];
	return (
		<aside aria-label={t("tabProject")} className={`${styles.panel} ${className ?? ""}`}>
			{(ticket !== undefined || text !== undefined) && (
				<Reader
					held={held}
					key={ticket?.where ?? text?.where}
					onBack={() => setReading(null)}
					onOpen={onOpen}
					shown={shown}
					ticket={ticket}
					title={ticket?.title ?? text?.title ?? ""}
					where={ticket?.where ?? text?.where ?? ""}
				/>
			)}
			{/* Kept while something is read: coming back finds the same tab, scrolled as it was. */}
			<Tabs.Root
				className={styles.tabs}
				defaultValue={
					work.spec === null && (work.survey?.works.length ?? 0) === 0 && docs.length > 0 ? "docs" : "work"
				}
				hidden={ticket !== undefined || text !== undefined}
			>
				<div className={styles.bar}>
					<Tabs.List>
						<Tabs.Tab data-loom-tab="work" value="work">
							{t("tabTickets")}
						</Tabs.Tab>
						<Tabs.Tab data-loom-tab="docs" value="docs">
							{t("tabDocs")}
							{docs.length > 0 && <span className={styles.count}>{docs.length}</span>}
						</Tabs.Tab>
						<Tabs.Tab data-loom-tab="chats" value="chats">
							{t("tabChats")}
							{chats.length > 0 && <span className={styles.count}>{chats.length}</span>}
						</Tabs.Tab>
						<Tabs.Indicator />
					</Tabs.List>
					<div className={styles.tools}>
						{drive !== undefined && (
							<IconButton
								aria-label={t("refresh")}
								data-loom-refresh=""
								disabled={action.pending}
								onClick={() => void action.run((ctx) => drive.refresh(ctx))}
								title={t("refresh")}
							>
								<RefreshIcon />
							</IconButton>
						)}
						<IconButton
							aria-label={t("hidePanel")}
							className={styles.fold}
							data-loom-fold=""
							onClick={onFold}
							title={t("hidePanel")}
						>
							<DockToRightIcon />
						</IconButton>
					</div>
				</div>
				<ErrorLine text={action.error} />
				<Tabs.Panel className={styles.body} value="work">
					<WorkTab
						held={held}
						onRead={setReading}
						onTicket={(one: Ticket) => setReading({ ticket: one.id })}
						shown={shown}
					/>
				</Tabs.Panel>
				<Tabs.Panel className={styles.body} value="docs">
					<Docs docs={docs} onRead={setReading} />
				</Tabs.Panel>
				<Tabs.Panel className={styles.body} value="chats">
					<Chats chats={chats} onOpen={onOpen} shown={shown} />
				</Tabs.Panel>
			</Tabs.Root>
		</aside>
	);
}

const GROUPS = [
	["glossary", "docsGlossary"],
	["decisions", "docsDecisions"],
	["notes", "docsNotes"],
	["rejected", "docsRejected"],
	["setup", "docsSetup"],
] as const;

/** The notes the skills keep in the project, by what they are. */
function Docs({ docs, onRead }: { readonly docs: readonly Doc[]; readonly onRead: (opened: Opened) => void }) {
	const { t } = useMessages(messages);
	if (docs.length === 0) return <Empty text={t("noDocsExplain")} title={t("noDocs")} />;
	return GROUPS.map(([group, title]) => {
		const rows = docs.filter((doc) => doc.group === group);
		return rows.length === 0 ? null : (
			<section key={group}>
				<h3 className={styles.group}>{t(title)}</h3>
				<ul className={styles.list}>
					{rows.map((doc) => (
						<li key={doc.path}>
							<button
								className={styles.doc}
								data-loom-doc={doc.path}
								onClick={() => onRead({ title: doc.title, where: doc.path })}
								title={doc.path}
								type="button"
							>
								<DescriptionIcon />
								<span>{doc.title}</span>
								<ChevronRightIcon />
							</button>
						</li>
					))}
				</ul>
			</section>
		);
	});
}

/** Every conversation of the flow; a click shows it in the middle. */
function Chats({
	chats,
	onOpen,
	shown,
}: {
	readonly chats: readonly Chat[];
	readonly onOpen: (session: SessionId) => void;
	readonly shown: SessionId | null;
}) {
	const { t } = useMessages(messages);
	return (
		<ul className={styles.list}>
			{chats.map(({ session, phases, ticket, active }) => {
				const steps = phases.map((phase) => t("phaseTitle", phase)).join(", ");
				const title = ticket === null ? steps || t("tabChat") : (ticket.title ?? ticket.id);
				const facts = [...(ticket?.title === undefined ? [] : [ticket.id]), ...(active ? [t("stateActive")] : [])];
				return (
					<li key={session}>
						<button
							aria-current={session === shown || undefined}
							className={styles.doc}
							data-loom-talk={ticket?.id ?? phases[0] ?? ""}
							onClick={() => onOpen(session)}
							type="button"
						>
							<ForumIcon />
							<span className={styles.words}>
								<span>{title}</span>
								{facts.length > 0 && <span className={styles.detail}>{facts.join(" · ")}</span>}
							</span>
							<ChevronRightIcon />
						</button>
					</li>
				);
			})}
		</ul>
	);
}

/** A tab with nothing yet: what will show here, and what to do meanwhile. */
export function Empty({
	title,
	text,
	action,
}: {
	readonly title: string;
	readonly text: string;
	readonly action?: { readonly label: string; readonly run: () => void; readonly pending: boolean } | undefined;
}) {
	return (
		<EmptyState.Root>
			<EmptyState.Body>
				<EmptyState.Copy>
					<EmptyState.Title level={3}>{title}</EmptyState.Title>
					<Text>{text}</Text>
				</EmptyState.Copy>
				{action !== undefined && (
					<Button hierarchy="secondary" onClick={action.run} pending={action.pending}>
						{action.label}
					</Button>
				)}
			</EmptyState.Body>
		</EmptyState.Root>
	);
}
