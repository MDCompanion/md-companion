// Herzog Zwei's panels in the game's own look (Display: "Second screen theme"), from the facts in
// ../gamestyle.ts. The order menu is cyan capitals with a blue edge on black, its prices in yellow,
// inside the radar's bevelled box: the panels are that black and cyan, figures and costs in the
// game's yellow. The two sides' colours and the low marks keep theirs (meaning). The font has
// capitals only, so the panels and the tab row are drawn in capitals.
// Sizes: body, figures, buttons and tab names 4, headings 5, the map's key 3.

import { panelStyle } from "../../shared/panelstyle.ts";
import type { PanelStyleText } from "../../shared/panelstyle.ts";
import { HZ_STYLE } from "../gamestyle.ts";

/**
 * The Size the radar's box is drawn at around the names in the tab row (game pixels to device
 * pixels). Its lines lie on the inner side of its tiles, so at the buttons' own Size the top and
 * bottom lines would meet across a row this short and run through the name.
 */
export const HZ_TAB_FRAME = 2;

export const HZ_PANEL_TEXT: PanelStyleText = {
  bodyMm: 5,
  headMm: 6.2,
  heads: [".hz-buy h3", ".hz-status th"],
  small: [".hz .key"],
  muted: [".hz .note", ".hz-buy .note", ".hz-status .note", ".hz-status td:first-child"],
  buttons: [".hz button", ".hz-buy button"],
  extraCss: (on, surface) => `
  ${on} .hz, ${on} .hz button, ${on} .hz-buy, ${on} .hz-buy button, ${on} .hz-status, ${on} .kit, ${on} .kit button, ${surface} .pp-nav, ${surface} .pp-nav button { text-transform: uppercase; }
  ${on} .hz-status td, ${on} .hz-buy button .cost { color: var(--gs-figure); }
  ${on} .hz-buy .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  ${on} .hz-buy button { flex-wrap: wrap; column-gap: calc(var(--mm) * 2); row-gap: 0; }
  ${on} .hz-status td:first-child { color: var(--gs-text); }
  ${on} .hz-status .low { color: #ffb38a; }
  ${on} .hz-status th.you { color: #4fc3ff; }
  ${on} .hz-status th.cpu { color: #ff4040; }
  ${surface} .pp-tabs button, ${surface} .pp-nav button { font-size: var(--gs-body); }
  ${surface} .pp-nav .pp-name, ${surface} .pp-tabs button, ${surface} .pp-list button { border-image-width: calc(var(--gs-step) * ${0.8 * HZ_TAB_FRAME}); }`,
};
export const HZ_PANEL_STYLE = panelStyle("herzog-zwei", HZ_STYLE, HZ_PANEL_TEXT);
