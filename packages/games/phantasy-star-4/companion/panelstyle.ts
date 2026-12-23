// "Second screen theme: Game / Standard" for Phantasy Star IV (packages/games/shared/panelstyle.ts):
// which of this game's panel elements are names, secondary text or buttons. Phantasy Star II and III
// share the panels and take these selectors with their own font, colours and Sizes. On the Duo the
// party's body (Size 3 here) is the smallest Size any panel uses, in every game.

import { panelStyle } from "../../shared/panelstyle.ts";
import type { PanelStyleText } from "../../shared/panelstyle.ts";
import { PS4_STYLE } from "../gamestyle.ts";

/** The panels' text as Phantasy Star II, III and IV share it (the two older games change the Sizes). */
export const PS_PANEL_TEXT: PanelStyleText = {
  bodyMm: 4,
  headMm: 5,
  heads: [".ps4-party .who b", ".ps4-where"],
  muted: [".ps4-party .who small", ".ps4-party .next", ".ps4-art-note"],
  buttons: [".ps4-head button"],
  // The map's top row one Size over the body (the party's body is the smallest Size in use), one
  // whole-number scale of the game's font: the goal or place, "Game art", "Unexplored: ..." and
  // "Track" alike, and the line under the map. The bottom row's names at the body size, and
  // the party's next-level line no smaller. Cards are as tall as the bigger letters and bars need.
  extraCss: (on, surface) => `
  ${on} .ps4-head :is(.ps4-where, button, .snap-party), ${on} .ps4-art-note { font-size: var(--gs-large); }
  ${on} .ps4-party .next { font-size: var(--gs-body); line-height: 1.15; }
  ${on} .ps4-where { color: var(--gs-text); }
  ${on} :is(.ps4-where.whole, .ps4-menu) { background: var(--gs-back); }
  ${surface} .pp-tabs button { font-size: var(--gs-body); }
  ${on} .ps4-party .bar { height: calc(var(--mm) * 7); }
  ${on} .ps4-party .bar em { line-height: calc(var(--mm) * 7); }
  ${on} .ps4-party.battle .card { padding: calc(var(--mm) * 0.6) 0; }`,
};
/**
 * Phantasy Star IV's own: the shared text, with the shown panel's name in the row at the bottom and the
 * save slots' words one Size over the body (Size 4 on the Duo, as the buttons), so they can be read
 * at a glance. The current slot's bar keeps its height, so its two lines of words share one line
 * there: the bar is wide and two lines of that Size would not fit it.
 */
export const PS4_PANEL_TEXT: PanelStyleText = {
  ...PS_PANEL_TEXT,
  extraCss: (on, surface) => `${PS_PANEL_TEXT.extraCss?.(on, surface) ?? ""}
  ${surface} .pp-title { font-size: var(--gs-large); }
  ${on} .kit .slot span, ${on} .kit .slot span * { font-size: var(--gs-large); }
  ${on} .kit .slot.current > span { flex-direction: row; gap: var(--gs-large); }
  ${SCREEN(on)}
  ${CHEVRONS(surface)}`,
};
/**
 * The game's own panels (companion/look.ts and the panel files) at whole Sizes of the game's font: the reading
 * size one over the body (Size 4 on the Duo), small print at the body's (3), headings two over (5) and
 * figures to read at a glance three over (6). Here, because the theme's body rule outranks the panels' own.
 */
const SCREEN = (on: string) => `
  ${on} .p4 * { font-size: calc(var(--gs-step) * (var(--gs-kb) + 1)); }
  ${on} .p4 :is(.t3, .t3 *) { font-size: var(--gs-body); }
  ${on} .p4 :is(.t5, .t5 *) { font-size: calc(var(--gs-step) * (var(--gs-kb) + 2)); }
  ${on} .p4 :is(.t6, .t6 *) { font-size: calc(var(--gs-step) * (var(--gs-kb) + 3)); }
  ${on} .p4 .box { border-radius: 0; }`;
/**
 * The bottom row's arrows as the game's own kind of mark, a stepped triangle four by seven of its
 * pixels at the row's Size: the font has no arrow, so it is drawn here.
 */
const CHEVRONS = (surface: string) => `
  ${surface} .pp-nav .pp-chev { font-size: 0; }
  ${surface} .pp-nav .pp-chev::before { content: ""; display: inline-block; vertical-align: middle; background: currentColor;
    width: calc(var(--gs-large) * 0.4); height: calc(var(--gs-large) * 0.7);
    clip-path: polygon(0 0, 25% 0, 25% 14.286%, 50% 14.286%, 50% 28.571%, 75% 28.571%, 75% 42.857%, 100% 42.857%,
      100% 57.143%, 75% 57.143%, 75% 71.429%, 50% 71.429%, 50% 85.714%, 25% 85.714%, 25% 100%, 0 100%); }
  ${surface} .pp-nav .pp-chev[data-step="-1"]::before { transform: scaleX(-1); }`;
export const PS4_PANEL_STYLE = panelStyle("phantasy-star-4", PS4_STYLE, PS4_PANEL_TEXT);
