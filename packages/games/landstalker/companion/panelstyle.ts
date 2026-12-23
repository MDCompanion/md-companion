// "Second screen theme: Game / Standard" for Landstalker (packages/games/shared/panelstyle.ts).
//
// Draws the status and map panels in the game's talk box: its white letters, two tiles tall, on
// the box's deep violet, inside the box's frame with its grey bevel, all read while the game runs.

import { panelStyle } from "../../shared/panelstyle.ts";
import type { PanelStyleText } from "../../shared/panelstyle.ts";
import { LS_STYLE, lsLookFits } from "../gamestyle.ts";

export const LS_PANEL_TEXT: PanelStyleText = {
  bodyMm: 5,
  headMm: 6.2,
  heads: [".ls-room h3"],
  small: [".ls-room .note"],
  muted: [".ls-room .note"],
  buttons: [".ls-room button"],
  accept: lsLookFits,
  extraCss: (on) => `
  ${on} .ls-room { color: var(--gs-text); line-height: 1.25; font-family: var(--gs-font), system-ui, sans-serif; }
  ${on} .ls-room h3, ${on} .ls-room b { color: var(--gs-text); font-weight: normal; }
  /* The bevel's grey under the heading, as the box's frame uses it. */
  ${on} .ls-room h3 { border-bottom: 2px solid var(--gs-grey, #666666); }
  `,
};

export const LS_PANEL_STYLE = panelStyle("landstalker", LS_STYLE, LS_PANEL_TEXT);
