// "Second screen theme: Game / Standard" for Shining Force (packages/games/shared/panelstyle.ts).
//
// Draws the roster, the shop and the margin in the game's own windows: white upper- and lower-case
// pixel letters (#EEEEEE) on royal blue (#002288), names in the frame's gold (#EEAA44), lines and
// borders in its bronze, all read from palette line 2 while the game runs.

import { panelStyle } from "../../shared/panelstyle.ts";
import type { PanelStyleText } from "../../shared/panelstyle.ts";
import { SF_STYLE, sfLookFits } from "../gamestyle.ts";

export const SF_PANEL_TEXT: PanelStyleText = {
  bodyMm: 5,
  headMm: 6.2,
  heads: [".sf1 > b", ".sf1 .card b"],
  small: [".sf1 .note"],
  muted: [".sf1 .note", ".sf1 .dear"],
  buttons: [".sf1 button"],
  accept: sfLookFits,
  extraCss: (on) => `
  ${on} .sf1 { color: var(--gs-text); line-height: 1.2; font-family: var(--gs-font), system-ui, sans-serif; }
  ${on} .sf1 > b, ${on} .sf1 .card b { color: var(--gs-gold, #eeaa44); }
  ${on} .sf1 .card b.dear { color: var(--gs-peach, #eeccaa); }
  ${on} .sf1 .card { border-top: 2px solid var(--gs-bronze, #884400); }
  ${on} .sf1 .low { color: #ff8b82; }
  ${on} .sf1 .up { color: #56d364; }
  /* Buttons are thumb targets: 12 units (98 px, 7 mm on the Duo). */
  ${on} .sf1 button { min-height: calc(var(--mm) * 12); padding: 0 calc(var(--mm) * 2); line-height: 1.15; }
  ${on} .sf1 button.on { color: var(--gs-gold, #eeaa44); }
  `,
};

export const SF_PANEL_STYLE = panelStyle("shining-force", SF_STYLE, SF_PANEL_TEXT);
