// Loom on the page: its app (a tile on Home), a flow's view, and the card of the agents' `finish`.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, GroupIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { homePart } from "@earendil-works/pi-roam/v1/web/home";
import { entryRenderer, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { FINISH_TOOL, FlowKind, FlowView, LoomApp, PhaseBegun } from "./contract.ts";
import { BegunMessage, FLOW_READ, FlowScreen } from "./flow-view.tsx";
import { LoomTile } from "./home-tile.tsx";
import { LoomAppView } from "./loom-app.tsx";
import { messages } from "./messages.ts";
import { loomPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	appView(self, { id: LoomApp, title: messages.message("app"), icon: GroupIcon, component: LoomAppView });
	homePart(self, { slot: "tile", part: loomPlugin.id("app"), component: LoomTile });
	thingPage(self, FlowKind, {
		title: messages.message("flow"),
		icon: GroupIcon,
		views: [{ id: FlowView, title: messages.message("road"), area: "page", component: FlowScreen, read: FLOW_READ }],
	});
	toolCard(self, FINISH_TOOL, {
		describe: () => ({ kind: "edit", verb: messages.message("cardFinished") }),
	});
	entryRenderer(self, PhaseBegun, ({ entry }) => <BegunMessage {...entry.data} />);
	self.contribute(Translations, messages.translations);
});
