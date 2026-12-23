// "Second screen theme: Game / Standard" for Strider (packages/games/shared/panelstyle.ts).
//
// Draws the Status and Map panels and the margin in the game's own text: the orange capitals of
// the status bar above play on its dark grey, read from the console (gamestyle.ts). The bar draws
// no boxes, so tabs are outlined in the letters' orange, the chosen one filled with their shadow's
// dark red. The health bar keeps the companion's green and red.

import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { STRIDER_STYLE } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".st-info h3"],
  small: [],
  muted: [],
  buttons: [],
  accept: STRIDER_STYLE.accept,
  extraCss: (on, surface) => `
 ${on} .st-info, ${on} .st-empty {color:var(--gs-text);font-family:var(--gs-font),system-ui,sans-serif}
 ${on} .st-info * {line-height:1.3}
 ${on}, ${on} button, ${surface} .pp-nav, ${surface} .pp-nav button, ${surface} .pp-tabs button, ${surface} .pp-list button {text-transform:uppercase}
 ${surface} .pp-nav .pp-name, ${surface} .pp-tabs button, ${surface} .pp-nav button, ${surface} .pp-list button {font-size:var(--gs-body);border:2px solid var(--gs-text);border-image:none}
 ${surface} .pp-tabs button[aria-selected="true"] {background:var(--gs-shadow,var(--gs-back))}
 ${on} .st-info h3 {font-weight:normal;color:var(--gs-text)}
 ${on} .st-info .values {row-gap:calc(var(--mm) * 1.2);align-items:baseline}
 ${on} .st-info b {font-size:var(--gs-large);font-weight:normal;color:var(--gs-text)}
 ${on} .st-info i {border-radius:0}
 `,
};

export const look = panelStyle("strider", STRIDER_STYLE, text);
