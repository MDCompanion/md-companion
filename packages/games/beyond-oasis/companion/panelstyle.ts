// "Second screen theme: Game / Standard" for Beyond Oasis (packages/games/shared/panelstyle.ts):
// which of its panels' elements are headings, secondary text or buttons, and the game's colours
// used as the game uses them.

import { panelStyle } from "../../shared/panelstyle.ts";
import type { PanelStyleText } from "../../shared/panelstyle.ts";
import { OASIS_STYLE } from "../gamestyle.ts";

// Sizes for the Duo's bottom screen (1280 x 960; the panel page's unit there is 8.13 device pixels):
// every line of text at Size 4 (one game pixel is 4 device pixels: a capital 28 pixels, 2.0 mm),
// headings and the bars' figures at Size 5. Nothing is smaller than Size 4, so there is no small
// print: notes are body size in a dimmer colour.
export const OASIS_PANEL_TEXT: PanelStyleText = {
  bodyMm: 5,
  headMm: 6.2,
  heads: [".oasis h3"],
  muted: [".oasis .note", ".oasis .label"],
  buttons: [],
  // The game writes white letters with a black outline straight over its picture: the panels are
  // its black with its white. The bars are the game's: health in its red, spirit points in its
  // blue, their figures and the things held in the gold of the bars' frames.
  extraCss: (on, surface) => `
  ${on} .oasis { gap: calc(var(--mm) * 2); line-height: 1.3; }
  ${on} .oasis .bars { gap: calc(var(--mm) * 2) calc(var(--mm) * 3); }
  ${on} .oasis .bar { height: calc(var(--mm) * 6); border-radius: 0; background: var(--gs-back); box-shadow: 0 0 0 calc(var(--mm) * 0.5) var(--gs-gold); }
  ${on} .oasis .hp > div { background: var(--gs-health); }
  ${on} .oasis .sp > div { background: var(--gs-spirit); }
  ${on} .oasis .hpn, ${on} .oasis .spn { font-size: var(--gs-large); color: var(--gs-gold); }
  ${on} .oasis b { color: var(--gs-gold); font-weight: normal; }
  ${on} .oasis .cols { gap: calc(var(--mm) * 1) calc(var(--mm) * 3); }
  ${surface} .pp-tabs button, ${surface} .pp-nav button { font-size: var(--gs-body); }`,
};
export const OASIS_PANEL_STYLE = panelStyle("beyond-oasis", OASIS_STYLE, OASIS_PANEL_TEXT);
