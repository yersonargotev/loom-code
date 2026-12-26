// The Loom app: at home the projects, in a project its flows and "What do you want to build?", on a flow its own view.
import { Button, Container, Heading, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import { compareNames, mayMake, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import {
	AddIcon,
	AddThing,
	type AppProps,
	ChevronRightIcon,
	ErrorLine,
	FolderIcon,
	ForumIcon,
	HostedView,
	NotAvailable,
	useAction,
	useLinks,
	useMakeIn,
	useMessages,
	useThing,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { type FlowId, FlowKind } from "./contract.ts";
import { shortened } from "./formats.ts";
import { justMade } from "./just-made.ts";
import styles from "./loom-app.module.css";
import { messages } from "./messages.ts";

/** The app, by what the address names. */
export function LoomAppView({ path, focus, route }: AppProps) {
	if (focus !== null && focus.kind !== "workspace") {
		return (
			<HostedView
				onPiece={(piece, how) => (how === "push" ? route.go(undefined, piece) : route.replace(undefined, piece))}
				piece={route.inner}
				target={focus}
			/>
		);
	}
	const place = path.at(-1)?.workspace ?? PI_WORKSPACE;
	return (
		<Container>
			<div className={styles.page}>
				{place === PI_WORKSPACE ? <Projects /> : <ProjectFlows key={place} workspace={place} />}
			</div>
		</Container>
	);
}

const PROJECTS_READ = ["info", "children", "makes"] as const;

/** Pi Roam's own form, on a new project: its name, its folder and its machine. */
const NEW_PROJECT = { kind: Project.name } as const;

/** The projects right below Pi, each a link into Loom there, and a way to add one. They are Pi Roam's, not Loom's. */
function Projects() {
	const { t } = useMessages(messages);
	const links = useLinks();
	const hold = useWorkspace(PI_WORKSPACE, PROJECTS_READ);
	const [adding, setAdding] = useState(false);
	if (hold.kind === "loading") return <Text>{t("loading")}</Text>;
	if (hold.kind === "unavailable") return <NotAvailable />;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	const mayAdd = mayMake(hold.held.data.makes, Project);
	const projects = hold.held.data.children.rows.filter((row) => row.kind === Project.name).sort(compareNames);
	return (
		<Stack align="stretch" gap="large">
			<Stack gap="xSmall">
				<h1 className={styles.title}>{t("app")}</h1>
				<Text>{t("welcome")}</Text>
			</Stack>
			{projects.length === 0 ? (
				<Text>{t(mayAdd ? "noProjects" : "noProjectsReader")}</Text>
			) : (
				<Rows title={t("pickProject")}>
					{projects.map((row) => (
						<Row
							data-loom-project={row.workspace}
							href={links.href({ kind: "workspace", workspace: row.workspace })}
							icon={<FolderIcon />}
							key={row.workspace}
							name={row.name}
						/>
					))}
				</Rows>
			)}
			{mayAdd && (
				<div>
					<Button
						data-loom-new-project=""
						hierarchy={projects.length === 0 ? "primary" : "secondary"}
						iconStart={<AddIcon />}
						onClick={() => setAdding(true)}
					>
						{t("newProject")}
					</Button>
				</div>
			)}
			{adding && (
				<AddThing
					onAdded={(added) => {
						setAdding(false);
						if (added.kind === "workspace") links.open({ kind: "workspace", workspace: added.workspace });
					}}
					onClose={() => setAdding(false)}
					start={NEW_PROJECT}
					// Its own id: the pickers of the form refuse the `PI_WORKSPACE` stand-in.
					workspace={hold.held.data.info.workspace}
				/>
			)}
		</Stack>
	);
}

function Rows({ title, children }: { readonly title: string; readonly children: ReactNode }) {
	return (
		<section>
			<Heading level={2}>{title}</Heading>
			<ul className={styles.rows}>{children}</ul>
		</section>
	);
}

/** A link to a project or a flow, all of it to press. */
function Row({
	href,
	icon,
	name,
	detail,
	...data
}: {
	readonly href: string;
	readonly icon: ReactNode;
	readonly name: string;
	readonly detail?: string | undefined;
	readonly [data: `data-${string}`]: string;
}) {
	return (
		<li>
			<a className={styles.row} href={href} {...data}>
				{icon}
				<span className={styles.words}>
					<span className={styles.name}>{name}</span>
					{detail !== undefined && <span className={styles.detail}>{detail}</span>}
				</span>
				<ChevronRightIcon />
			</a>
		</li>
	);
}

/** A project's flows, below the form that makes one. */
function ProjectFlows({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const flows = useThings(workspace, { kind: FlowKind });
	const rows = useMemo(() => (flows.kind === "ready" ? [...flows.rows].sort(compareNames) : []), [flows]);
	return (
		<Stack align="stretch" gap="xLarge">
			<NewFlow workspace={workspace} />
			{flows.kind === "loading" && <Text>{t("loading")}</Text>}
			{flows.kind === "unavailable" && <NotAvailable />}
			{flows.kind === "failed" && <ErrorLine text={flows.error} />}
			{rows.length > 0 && (
				<Rows title={t("flows")}>
					{rows.map((row) => (
						<FlowRow flow={row.thing as FlowId} key={row.thing} name={row.name} workspace={workspace} />
					))}
				</Rows>
			)}
		</Stack>
	);
}

const ROW_READ = ["road", "work"] as const;

/** A flow, and where it stands. */
function FlowRow({
	workspace,
	flow,
	name,
}: {
	readonly workspace: WorkspaceId;
	readonly flow: FlowId;
	readonly name: string;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const hold = useThing(FlowKind, workspace, flow, ROW_READ);
	const status = (): string | undefined => {
		if (hold.kind !== "ready") return undefined;
		const { road, work } = hold.held.data;
		const next = road.offer?.phases[0];
		const tickets = work.read?.kind === "inbox" ? [] : (work.read?.tickets ?? []);
		const done = tickets.filter(({ closed }) => closed).length;
		const where =
			road.active !== null
				? t("statusActive", road.active)
				: road.begun.length === 0
					? t("statusNew")
					: next === undefined
						? t("statusDone")
						: t("statusNext", next);
		return tickets.length === 0 ? where : `${where} · ${t("progress", done, tickets.length)}`;
	};
	return (
		<Row
			data-loom-flow={flow}
			detail={status()}
			href={links.href({ kind: "thing", workspace, thing: flow })}
			icon={<ForumIcon />}
			name={name}
		/>
	);
}

const MAKES = ["makes"] as const;

/** Ways to begin, each with the words it puts in the form: the on-ramps of the `start` skill, as a person says them. */
const STARTERS = [
	["homeIdea", "homeIdeaText"],
	["homeBug", "homeBugText"],
	["homeIssues", "homeIssuesText"],
	["homeResume", "homeResumeText"],
] as const;

/** The longest flow name taken from an idea. */
const NAME_MAX = 80;

/** "What do you want to build?": makes a flow of the person's words and opens it. */
function NewFlow({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const makeIn = useMakeIn();
	const action = useAction();
	const [idea, setIdea] = useState("");
	const area = useRef<HTMLTextAreaElement>(null);
	const hold = useWorkspace(workspace, MAKES);
	if (hold.kind !== "ready" || !mayMake(hold.held.data.makes, FlowKind)) return null;
	const words = idea.trim();
	const make = async () => {
		const name = shortened(words, NAME_MAX);
		const made = await action.run((ctx) => makeIn(workspace, FlowKind, { name, input: { idea: words } }, ctx));
		if (made.kind !== "done") return;
		justMade(made.value.thing as FlowId);
		links.open({ kind: "thing", workspace, thing: made.value.thing });
	};
	const begin = (text: string) => {
		setIdea(text);
		area.current?.focus();
	};
	return (
		<Stack align="stretch" gap="medium">
			<h1 className={styles.title}>{t("newFlow")}</h1>
			<div className={styles.starters}>
				{STARTERS.map(([label, text]) => (
					<Button data-loom-starter={label} hierarchy="secondary" key={label} onClick={() => begin(t(text))}>
						{t(label)}
					</Button>
				))}
			</div>
			<TextArea
				ref={area}
				aria-label={t("newFlow")}
				data-loom-idea=""
				maxLength={4_000}
				onValueChange={(value: string) => setIdea(value)}
				placeholder={t("ideaHint")}
				value={idea}
			/>
			<Button
				data-loom-create=""
				disabled={words === ""}
				hierarchy="primary"
				onClick={() => void make()}
				pending={action.pending}
			>
				{t("create")}
			</Button>
			<ErrorLine text={action.error} />
		</Stack>
	);
}
