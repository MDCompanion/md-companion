// Jungle Strike's panels: Desert Strike's level overview and status
// (../../desert-strike/companion/pagepanels.ts), fed by the same observer as this game's Node host
// (host.ts) with Jungle Strike's status words and level facts.

import { strikePagePanels } from "../../desert-strike/companion/pagepanels.ts";
import { JUNGLE_STATUS } from "../panels.ts";
import { JUNGLE_LEVEL } from "../module.ts";
import { JUNGLE_PANEL_STYLE } from "./panelstyle.ts";

export const pagePanels = { ...strikePagePanels(JUNGLE_STATUS, JUNGLE_LEVEL, JUNGLE_PANEL_STYLE), oneScreenTabs: {} };
