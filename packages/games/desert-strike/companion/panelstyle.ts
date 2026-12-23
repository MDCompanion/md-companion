// "Second screen theme: Game / Standard" for Desert Strike (packages/games/shared/panelstyle.ts):
// which of the Strike panels' elements are headings, secondary text or buttons. Jungle Strike shares
// the panels and these text rules, with its own font and colours.

import { panelStyle } from "../../shared/panelstyle.ts";
import type { PanelStyleText } from "../../shared/panelstyle.ts";
import { DESERT_STYLE } from "../gamestyle.ts";

// Sizes for the Duo's bottom screen (1280 x 960; the panel page's unit there is 8.13 device pixels):
// body and headings at k = 4 (a capital 28 device pixels, 2.0 mm, as tall as the game's own text on
// the top screen), small print at k = 3 (21 pixels, 1.5 mm). The figures over the map are body
// size, and so are the key (small print in a narrow panel, where it goes under the figures) and
// the map's bar buttons; on Status and missions the figures are one
// step larger (k = 5) and its rows body size.
export const DESERT_PANEL_TEXT: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6,
  heads: [".strike.list .head .title"],
  small: [".strike .note", ".strike .more", ".strike.list .meta", ".strike.list .items .col button *"],
  muted: [".strike .more"],
  buttons: [".strike button"],
  // The font has capitals only. Colours as the game's pause screen uses them: labels and names in
  // white, figures, counts, the standing order and what the Mission page says of a target in its
  // green, a mission not yet done in its orange, the briefing in its yellow, all on the black of
  // its screen; buttons, the key, the frame and the figures over the map stay the grey-green of
  // its boxes (a figure nearly out keeps a black patch: that orange is 2.0 to 1 on the grey-green). A figure running
  // low turns its yellow, and one nearly out its orange, at the amounts the game itself uses.
  extraCss: (on, surface) => `
  ${on} .strike, ${on} .strike button, ${surface} .pp-nav, ${surface} .pp-nav button { text-transform: uppercase; }
  ${on} .strike.list { background: var(--gs-screen); padding: 0 calc(var(--mm) * 1.5); box-sizing: border-box; }
  ${on} .strike.map .strip { color: var(--gs-text); padding: 0 calc(var(--mm) * 1); }
  ${on} .strike.map .strip b.low2 { background: var(--gs-screen); padding: 0 calc(var(--mm) * 0.5); }
  ${on} .strike.map .bar .set, ${on} .strike.map .bar .cat { font-size: var(--gs-body); }
  ${on} .strike.map.under .sheet button, ${on} .strike.map.under .sheet button * { font-size: var(--gs-small); }
  ${on} .strike.list .figs { color: var(--gs-text); }
  ${on} .strike.list .figs, ${on} .strike.list .figs * { font-size: var(--gs-large); line-height: 1.25; }
  ${on} .strike.list .items .col button *, ${on} .strike.list .meta { font-size: var(--gs-body); }
  ${on} .strike.list .figs b, ${on} .strike.map .strip b, ${on} .strike .key b, ${on} .strike.list .note, ${on} .strike.list .meta { color: var(--gs-value); }
  ${on} .strike.list .figs b.low1, ${on} .strike.map .strip b.low1 { color: var(--gs-caution); }
  ${on} .strike.list .figs b.low2, ${on} .strike.map .strip b.low2 { color: var(--gs-alert); }
  ${on} .strike.list .brief { color: var(--gs-story); }
  ${on} .strike.list .items button { background: var(--gs-screen); border: 2px solid var(--gs-back); border-image: none; }
  ${on} .strike.list .items button b { color: var(--gs-value); }
  ${on} .strike.list .items button b.live { color: var(--gs-alert); }
  ${on} .strike.list .head b { color: var(--gs-alert); }
  ${on} .strike.list .head b.done, ${on} .strike.list .items button b.done { color: var(--gs-value); }
  ${on} .strike.map .sheet { background: var(--gs-back); border-left-color: var(--gs-light); }
  ${on} .strike.map .sheet button.off { background: var(--gs-back); color: var(--gs-text); opacity: 0.5; }`,
};
export const DESERT_PANEL_STYLE = panelStyle("desert-strike", DESERT_STYLE, DESERT_PANEL_TEXT);
