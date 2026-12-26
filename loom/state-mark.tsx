// A ticket's state as a mark: its shape says it as well as its colour, and the words beside it say it to everyone.
import {
	CheckIcon,
	InboxIcon,
	InfoIcon,
	LockIcon,
	PersonIcon,
	PublishedWithChangesIcon,
} from "@earendil-works/pi-roam/v1/web";
import type { ComponentType } from "react";
import styles from "./state-mark.module.css";
import type { TicketState } from "./tickets.ts";

/** What is ready is an empty ring, and what runs a beating one: neither needs an icon. */
const ICONS: Partial<Record<TicketState, ComponentType>> = {
	built: PublishedWithChangesIcon,
	person: PersonIcon,
	taken: PersonIcon,
	info: InfoIcon,
	triage: InboxIcon,
	blocked: LockIcon,
	done: CheckIcon,
};

export function StateMark({ state }: { readonly state: TicketState }) {
	const Icon = ICONS[state];
	return (
		<span aria-hidden="true" className={styles.mark} data-state={state}>
			{Icon !== undefined && <Icon />}
		</span>
	);
}
