// The Loom app: at home the projects, in a project its flows and "What do you want to build?", on a flow its own view.
import { Button, ButtonLink, Container, Heading, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import { compareNames, mayMake, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import {
	type AppProps,
	ErrorLine,
	HostedView,
	NotAvailable,
	useAction,
	useLinks,
	useMakeIn,
	useMessages,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useMemo, useState } from "react";
import { FlowKind } from "./contract.ts";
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

const CHILDREN = ["children"] as const;

/** The projects right below Pi, each a link into Loom there. */
function Projects() {
	const { t } = useMessages(messages);
	const links = useLinks();
	const hold = useWorkspace(PI_WORKSPACE, CHILDREN);
	if (hold.kind === "loading") return <Text>{t("loading")}</Text>;
	if (hold.kind === "unavailable") return <NotAvailable />;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	const projects = hold.held.data.children.rows.filter((row) => row.kind === Project.name).sort(compareNames);
	return (
		<Stack gap="medium">
			<Heading level={1}>{t("app")}</Heading>
			<Text>{t(projects.length === 0 ? "noProjects" : "pickProject")}</Text>
			<Stack gap="xSmall">
				{projects.map((row) => (
					<ButtonLink
						data-loom-project={row.workspace}
						hierarchy="secondary"
						href={links.href({ kind: "workspace", workspace: row.workspace })}
						key={row.workspace}
					>
						{row.name}
					</ButtonLink>
				))}
			</Stack>
		</Stack>
	);
}

/** A project's flows, below the form that makes one. */
function ProjectFlows({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const flows = useThings(workspace, { kind: FlowKind });
	const rows = useMemo(() => (flows.kind === "ready" ? [...flows.rows].sort(compareNames) : []), [flows]);
	return (
		<Stack align="stretch" gap="large">
			<NewFlow workspace={workspace} />
			{flows.kind === "loading" && <Text>{t("loading")}</Text>}
			{flows.kind === "unavailable" && <NotAvailable />}
			{flows.kind === "failed" && <ErrorLine text={flows.error} />}
			{rows.length > 0 && (
				<Stack gap="xSmall">
					<Heading level={2}>{t("flows")}</Heading>
					{rows.map((row) => (
						<ButtonLink
							data-loom-flow={row.thing}
							hierarchy="secondary"
							href={links.href({ kind: "thing", workspace, thing: row.thing })}
							key={row.thing}
						>
							{row.name}
						</ButtonLink>
					))}
				</Stack>
			)}
		</Stack>
	);
}

const MAKES = ["makes"] as const;

/** The longest flow name taken from an idea. */
const NAME_MAX = 80;

/** "What do you want to build?": makes a flow of the person's words and opens it. */
function NewFlow({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const makeIn = useMakeIn();
	const action = useAction();
	const [idea, setIdea] = useState("");
	const hold = useWorkspace(workspace, MAKES);
	if (hold.kind !== "ready" || !mayMake(hold.held.data.makes, FlowKind)) return null;
	const words = idea.trim();
	const make = async () => {
		const name = words.replaceAll(/\s+/g, " ").slice(0, NAME_MAX).trim();
		const made = await action.run((ctx) => makeIn(workspace, FlowKind, { name, input: { idea: words } }, ctx));
		if (made.kind === "done") links.open({ kind: "thing", workspace, thing: made.value.thing });
	};
	return (
		<Stack align="stretch" gap="small">
			<Heading level={1}>{t("newFlow")}</Heading>
			<TextArea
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
