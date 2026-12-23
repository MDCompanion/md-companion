// "Second screen theme: Game / Standard" for Shining in the Darkness (packages/games/shared/panelstyle.ts):
// which of its panels' elements are headings, secondary text or buttons, and the game's colours
// used as the game uses them.

import { panelStyle } from "../../shared/panelstyle.ts";
import type { PanelStyleText } from "../../shared/panelstyle.ts";
import { SITD_STYLE } from "../gamestyle.ts";

// Sizes for the Duo's bottom screen (1280 x 960; the panel page's unit there is 8.13 device pixels):
// body text at Size 4 (a capital 28 pixels, 2.0 mm), the party's names at Size 5, the map's key at
// Size 3. The game writes white capitals in blue windows framed in grey, over a black screen: the
// panels are its black with its white letters and its frame, and the goal line is one of its blue
// windows. The font has capitals only, so every letter is shown as a capital.
export const SITD_PANEL_TEXT: PanelStyleText = {
  bodyMm: 5,
  headMm: 6.2,
  heads: [".sitd .head b"],
  small: [".sitd .legend"],
  muted: [".sitd .sub", ".sitd .note", ".sitd .meta", ".sitd .label"],
  buttons: [".sitd button"],
  backAccent: "screen",
  extraCss: (on, surface) => `
  ${on} .sitd, ${on} .sitd button, ${on} .kit, ${on} .kit button, ${surface} .pp-nav, ${surface} .pp-nav button { text-transform: uppercase; }
  ${on} .sitd { line-height: 1.3; }
  ${on} .sitd .goal { background: var(--gs-window); color: var(--gs-text); padding: calc(var(--mm) * 1.5) calc(var(--mm) * 2); border: none; }
  ${on} .sitd .gold { color: var(--gs-text); }`,
};
export const SITD_PANEL_STYLE = panelStyle("shining-in-the-darkness", SITD_STYLE, SITD_PANEL_TEXT);
