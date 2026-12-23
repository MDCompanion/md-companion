// "Second screen theme: Game / Standard" for X-Men 2: Clone Wars (packages/games/shared/panelstyle.ts).
//
// Draws the Status and Map panels and the margin in the game's own text: the yellow capitals of
// its credits page on black, read from the console (gamestyle.ts). The screen draws no boxes, so
// tabs and buttons are outlined in the letters' darker yellow edge. The health and power bars keep
// the companion's red and blue, as the game's own bars beside the picture are.

import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { XMEN2_STYLE } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".xm h3"],
  small: [".xm .note"],
  muted: [".xm .rows span", ".xm .note"],
  buttons: [],
  accept: XMEN2_STYLE.accept,
  extraCss: (on, surface) => `
 ${on} .xm, ${on} .xm-map-caption, ${on} .xm-map-stats, ${on} .xm-empty {color:var(--gs-text);font-family:var(--gs-font),system-ui,sans-serif}
 ${on} .xm * {line-height:1.3}
 ${on}, ${on} button, ${surface} .pp-nav, ${surface} .pp-nav button, ${surface} .pp-tabs button, ${surface} .pp-list button {text-transform:uppercase}
 ${surface} .pp-nav .pp-name, ${surface} .pp-tabs button, ${surface} .pp-nav button, ${surface} .pp-list button {font-size:var(--gs-body);border:2px solid var(--gs-gold,var(--gs-text));border-image:none}
 ${surface} .pp-tabs button[aria-selected="true"] {border-color:var(--gs-text)}
 ${on} .xm h3 {font-weight:normal}
 ${on} .xm .who {color:var(--gs-gold,var(--gs-text));font-weight:normal}
 ${on} .xm .rows {row-gap:calc(var(--mm) * 1)}
 ${on} .xm .rows b {font-size:var(--gs-large);font-weight:normal;color:var(--gs-text)}
 ${on} .xm .rows b.bad {color:#ff6b5e}
 ${on} :is(.xm, .xm-map-stats) .bar i {border-radius:0}
 ${on} .xm-map-caption {line-height:calc(var(--mm) * 7)}
 ${on} .xm-map-caption b {font-weight:normal}
 `,
};

export const look = panelStyle("x-men-2", XMEN2_STYLE, text);
