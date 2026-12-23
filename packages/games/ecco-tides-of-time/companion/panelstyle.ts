// "Second screen theme: Game / Standard" for Ecco: The Tides of Time (packages/games/shared/panelstyle.ts):
// reuses Ecco the Dolphin's panel text rules and Duo sizes with Ecco 2's font and ocean palette.

import { ECCO_PANEL_TEXT } from "../../ecco-the-dolphin/companion/panelstyle.ts";
import { panelStyle } from "../../shared/panelstyle.ts";
import { TIDES_STYLE } from "../gamestyle.ts";

export const TIDES_PANEL_TEXT = ECCO_PANEL_TEXT;
export const TIDES_PANEL_STYLE = panelStyle("ecco-tides-of-time", TIDES_STYLE, TIDES_PANEL_TEXT);
