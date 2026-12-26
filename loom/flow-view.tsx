// A flow's view: the road on the left, the session running it in the middle, and the project's tickets and documents on
// the right. In a narrow pane one of the three shows at a time, picked at the top.
import { Button, SegmentedControl, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import {
	DockToRightIcon,
	ErrorLine,
	type ThingViewProps,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { SessionFrame } from "@earendil-works/pi-roam/v1/web/coding";
import { useEffect, useState } from "react";
import { chatsOf } from "./chats.ts";
import type { FlowKind } from "./contract.ts";
import type { PhaseId } from "./flow.ts";
import styles from "./flow-view.module.css";
import { takeJustMade } from "./just-made.ts";
import { messages } from "./messages.ts";
import { ProjectPanel, useFreshWork } from "./project-panel.tsx";
import { Next, RoadPanel } from "./road-panel.tsx";

export const FLOW_READ = ["road", "session", "work"] as const;

export type FlowProps = ThingViewProps<typeof FlowKind, typeof FLOW_READ>;

/** The parts of the screen: which one shows where there is room for one. */
type Pane = "road" | "chat" | "project";

/** The flow's screen. */
export function FlowScreen({ held, thing }: FlowProps) {
	const { t } = useMessages(messages);
	const { road, session: latest, work } = held.data;
	// A ticket's session the person opened, until the flow moves on to another one.
	const [opened, setOpened] = useState({ session: latest, over: latest });
	const session = opened.over === latest ? opened.session : latest;
	const [pane, setPane] = useState<Pane>("chat");
	const [choice, setFolded] = useState<boolean | null>(null);
	useFreshWork(held);
	// Before the project has something to show, the panel would be an empty third of the screen: it waits folded.
	const { survey } = work;
	const hasProject =
		work.spec !== null ||
		work.problem !== null ||
		(survey?.works.length ?? 0) > 0 ||
		(survey?.docs.length ?? 0) > 0 ||
		chatsOf(road, work, latest).length > 1;
	const folded = choice ?? !hasProject;
	const panes: readonly (readonly [Pane, string])[] = [
		["road", t("tabRoad")],
		["chat", t("tabChat")],
		...(session === null ? [] : [["project", t("tabProject")] as const]),
	];
	// What begins goes on in the latest conversation, whichever was being looked at.
	const follow = () => open(latest);
	const open = (to: SessionId | null) => {
		setOpened({ session: to, over: latest });
		setPane("chat");
	};
	return (
		<div className={styles.query}>
			<div className={styles.screen} data-folded={folded || undefined} data-loom-pane={pane}>
				<SegmentedControl.Root
					className={styles.switch}
					onValueChange={([next]) => {
						if (next !== undefined) setPane(next);
					}}
					value={[pane]}
				>
					{panes.map(([id, label]) => (
						<SegmentedControl.Item data-loom-show={id} key={id} value={id}>
							{label}
						</SegmentedControl.Item>
					))}
				</SegmentedControl.Root>
				<RoadPanel className={styles.road} held={held} onBegin={follow} onOpen={open} shown={session} />
				<section aria-label={t("tabChat")} className={styles.chat} data-loom-chat="">
					{session === null ? (
						<FirstStep flow={thing} held={held} />
					) : (
						<SessionFrame key={session} session={session} />
					)}
					<div className={styles.next}>
						<Next brief held={held} onBegin={follow} />
					</div>
				</section>
				{session !== null && (
					<ProjectPanel
						className={styles.project}
						held={held}
						onFold={() => setFolded(true)}
						onOpen={open}
						shown={session}
					/>
				)}
				{session !== null && folded && (
					<button
						className={styles.unfold}
						data-loom-unfold=""
						onClick={() => setFolded(false)}
						title={t("showPanel")}
						type="button"
					>
						<DockToRightIcon />
						<span>{t("panelName")}</span>
					</button>
				)}
			</div>
		</div>
	);
}

/** Where the conversation will be: a flow just made begins by itself, and one that could not, by its button. */
function FirstStep({ held, flow }: { readonly held: FlowProps["held"]; readonly flow: FlowProps["thing"] }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const drive = held.can.drive;
	const fresh = drive !== undefined && held.data.road.begun.length === 0;
	const begin = () => {
		if (drive !== undefined) void action.run((ctx) => drive.begin({ phase: "start" }, ctx));
	};
	// biome-ignore lint/correctness/useExhaustiveDependencies: once, as soon as the person may.
	useEffect(() => {
		if (fresh && takeJustMade(flow)) begin();
	}, [fresh]);
	return (
		<div className={styles.empty}>
			<Text>{action.pending ? t("beginning") : t("notBegun")}</Text>
			{fresh && (
				<Button data-loom-first="" hierarchy="primary" onClick={begin} pending={action.pending}>
					{t("create")}
				</Button>
			)}
			<ErrorLine text={action.error} />
		</div>
	);
}

/** A phase's first message in the transcript: the step the person began, and what it works on. */
export function BegunMessage({ phase, argument }: { readonly phase: PhaseId; readonly argument: string }) {
	const { t } = useMessages(messages);
	return (
		<div data-loom-begun={phase}>
			<div className={styles.begun}>{t("phaseTitle", phase)}</div>
			{argument !== "" && <div className={styles.argument}>{argument}</div>}
		</div>
	);
}
