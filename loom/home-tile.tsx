// Loom's tile on Home, beside Coding: threads crossed on a loom. Pi Roam draws every plugin's tile from 1.12 on; before
// it, only the first one's.
import { homePath, useMe, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { HomeTileProps, PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { useLayoutEffect } from "react";
import { LoomApp } from "./contract.ts";
import { messages } from "./messages.ts";

/** Three warp threads and the two that cross them, over one and under the next. */
const THREADS: PixelGlyph = {
	columns: 5,
	cells: [
		[0, 0, "coral"],
		[0, 2, "coral"],
		[0, 4, "coral"],
		[1, 0, "blue"],
		[1, 1, "blue"],
		[1, 2, "coral"],
		[1, 3, "blue"],
		[1, 4, "blue"],
		[2, 0, "coral"],
		[2, 2, "coral"],
		[2, 4, "coral"],
		[3, 0, "coral"],
		[3, 1, "yellow"],
		[3, 2, "yellow"],
		[3, 3, "yellow"],
		[3, 4, "coral"],
		[4, 0, "coral"],
		[4, 2, "coral"],
		[4, 4, "coral"],
	],
};

export function LoomTile({ onTile }: HomeTileProps) {
	const { t } = useMessages(messages);
	const person = useMe()?.kind === "person";
	const title = t("app");
	useLayoutEffect(() => {
		onTile(person ? { title, glyph: THREADS, path: homePath([], LoomApp) } : null);
	}, [onTile, person, title]);
	return null;
}
