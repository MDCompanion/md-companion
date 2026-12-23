// "Second screen theme: Game / Standard" for Light Crusader (packages/games/shared/panelstyle.ts).
//
// Draws the Jump and Status panels and the margin in the game's status strip: the menu's white
// capitals on the strip's dark blue, inside its red and gold bevel, with figures in the bevel's
// gold and warnings in its red, all read while the game runs (gamestyle.ts).

import { panelStyle } from "../../shared/panelstyle.ts";
import type { PanelStyleText } from "../../shared/panelstyle.ts";
import { LC_STYLE, lcLookFits } from "../gamestyle.ts";

export const LC_PANEL_TEXT: PanelStyleText = {
  bodyMm: 5,
  headMm: 6.2,
  heads: [".lc.status .place", ".lc.side > b"],
  small: [".lc .stat .k", ".lc .elem .k", ".lc .legend", ".lc .note"],
  muted: [".lc .label", ".lc .note", ".lc .stat .k", ".lc .elem .k", ".lc .legend"],
  buttons: [".lc button"],
  accept: lcLookFits,
  extraCss: (on, surface) => `
  ${on} .lc { color: var(--gs-text); line-height: 1.25; font-family: var(--gs-font), system-ui, sans-serif; }
  ${on}, ${on} button, ${surface} .pp-nav, ${surface} .pp-nav button, ${surface} .pp-tabs button, ${surface} .pp-list button { text-transform: uppercase; }
  ${on} .lc .stat, ${on} .lc .elem { background: transparent; border: 0; border-bottom: 2px solid var(--gs-red, #cc0000); border-radius: 0; }
  ${on} .lc .stat .v, ${on} .lc b, ${on} .lc .elem .v, ${on} .lc.status .place { color: var(--gs-gold, #eeee00); font-weight: normal; }
  ${on} .lc .stat .k, ${on} .lc .elem .k, ${on} .lc .legend, ${on} .lc .note { line-height: 1.3; }
  ${on} .lc .stat .v.air { color: var(--gs-sky, #66ccee); }
  ${on} .lc .stat .v.drop { color: var(--gs-orange, #ee8800); }
  ${on} .lc .stat .v.pit { color: #ff6b5e; }
  ${on} .lc .bar { background: #000000; border: 2px solid var(--gs-gold, #eeee00); border-radius: 0; }
  ${on} .lc .bar > div { background: var(--gs-sky, #66ccee); }
  /* Buttons are thumb targets: 12 units (98 px, 7 mm on the Duo). */
  ${on} .lc button { min-height: calc(var(--mm) * 12); padding: 0 calc(var(--mm) * 2); line-height: 1.15; }
  `,
};

export const LC_PANEL_STYLE = panelStyle("light-crusader", LC_STYLE, LC_PANEL_TEXT);
