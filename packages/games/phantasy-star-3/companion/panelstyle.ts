// "Second screen theme: Game / Standard" for Phantasy Star III (packages/games/shared/panelstyle.ts).
// The panels are Phantasy Star IV's, as for Phantasy Star II, and take the same elements and Sizes
// (body text at Size 4, the party cards' names at Size 5); only the font, colours and frame are this
// game's.

import { panelStyle } from "../../shared/panelstyle.ts";
import type { PanelStyleText } from "../../shared/panelstyle.ts";
import { PS2_PANEL_TEXT } from "../../phantasy-star-2/companion/panelstyle.ts";
import { PS3_STYLE } from "../gamestyle.ts";

export const PS3_PANEL_TEXT: PanelStyleText = {
  ...PS2_PANEL_TEXT,
  // The plain window edge leaves the three dots looking like part of a truncated goal.
  extraCss: (on, surface) => `${PS2_PANEL_TEXT.extraCss?.(on, surface) ?? ""}
  ${on} .ps4-options { outline: 2px solid var(--gs-text); outline-offset: -2px; }`,
};
export const PS3_PANEL_STYLE = panelStyle("phantasy-star-3", PS3_STYLE, PS3_PANEL_TEXT);
