// "Second screen theme: Game / Standard" for Jungle Strike (packages/games/shared/panelstyle.ts):
// reuses Desert Strike's Strike panel text rules and Duo sizes with Jungle Strike's pause screen
// font, dark teal boxes, and green/yellow/orange accents.

import { DESERT_PANEL_TEXT } from "../../desert-strike/companion/panelstyle.ts";
import { panelStyle } from "../../shared/panelstyle.ts";
import { JUNGLE_STYLE } from "../gamestyle.ts";

export const JUNGLE_PANEL_TEXT = DESERT_PANEL_TEXT;
export const JUNGLE_PANEL_STYLE = panelStyle("jungle-strike", JUNGLE_STYLE, JUNGLE_PANEL_TEXT);
