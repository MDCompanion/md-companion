// Aerobiz Supersonic's panels in the game's own look (Display: "Second screen theme"), from the
// facts in ../gamestyle.ts: the message window's light grey letters on black inside its grey-blue
// bevel. Your airline's blue, first place's green and a loss's red keep their own colours (meaning).
// Sizes: body 4, headings 5, the tables and notes one step under (3), tab names 4.

import { panelStyle } from "../../shared/panelstyle.ts";
import type { PanelStyleText } from "../../shared/panelstyle.ts";
import { AERO_STYLE } from "../gamestyle.ts";

export const AERO_PANEL_TEXT: PanelStyleText = {
  bodyMm: 5,
  headMm: 6.2,
  heads: [".aero .route b", ".aero > b"],
  small: [".aero table", ".aero .note", ".aero .figs"],
  muted: [".aero .note", ".aero .figs", ".aero td:first-child"],
  buttons: [".aero button"],
  extraCss: (on, surface) => `
  ${on} .aero th { color: var(--gs-text); }
  ${on} .aero tr + tr td, ${on} .aero .route { border-color: #333; }
  ${surface} .pp-tabs button, ${surface} .pp-nav button { font-size: var(--gs-body); }`,
};
export const AERO_PANEL_STYLE = panelStyle("aerobiz-supersonic", AERO_STYLE, AERO_PANEL_TEXT);
