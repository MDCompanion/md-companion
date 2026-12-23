// "Second screen theme: Game / Standard" for Phantasy Star II (packages/games/shared/panelstyle.ts).
// The panels are Phantasy Star IV's (its companion/pagepanels.ts), so the elements are named as
// there; only the font, colours, frame and Sizes are this game's: body text at Size 4 and the party
// cards' names at Size 5.

import { panelStyle } from "../../shared/panelstyle.ts";
import type { PanelStyleText } from "../../shared/panelstyle.ts";
import { PS_PANEL_TEXT } from "../../phantasy-star-4/companion/panelstyle.ts";
import { PS2_STYLE } from "../gamestyle.ts";

export const PS2_PANEL_TEXT: PanelStyleText = {
  ...PS_PANEL_TEXT,
  bodyMm: 5.2,
  headMm: 6.4,
  // Levels and the figures inside the hit point bars at the body Size too (the plain look draws them
  // between Sizes). A card narrower than its three columns need in the game's letters (the column
  // beside the game on a PC) puts its bars under the name and "Next:" under them, their figures at the small Size, and in
  // battle drops the bars' "HP" and "TP": the plain look does that only under 60 units, where its
  // narrower letters still fit.
  extraCss: (on, surface) => `${PS_PANEL_TEXT.extraCss?.(on, surface) ?? ""}
  ${on} :is(.ps4-party .bar em, .ps4-party .who small) { font-size: var(--gs-body); }
  ${on} .ps4-party { container-type: inline-size; font-size: var(--gs-body); }
  @container (max-width: 23em) {
    ${on} .ps4-party:not(.battle) .card { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); row-gap: calc(var(--mm) * 0.8); max-height: none; }
    ${on} .ps4-party:not(.battle) .who { grid-column: 1 / -1; flex-direction: row; align-items: baseline; gap: calc(var(--mm) * 2); }
    ${on} .ps4-party:not(.battle) .card .bar.hp { grid-column: 1; grid-row: 2; }
    ${on} .ps4-party:not(.battle) .card .bar.tp { grid-column: 2; grid-row: 2; }
    ${on} .ps4-party:not(.battle) .card .next { grid-column: 1 / -1; grid-row: 3; }
    ${on} .ps4-party .bar em { font-size: var(--gs-small); padding: 0 calc(var(--mm) * 0.8); }
    ${on} .ps4-party.battle .bar s { display: none; }
  }`,
};
export const PS2_PANEL_STYLE = panelStyle("phantasy-star-2", PS2_STYLE, PS2_PANEL_TEXT);
