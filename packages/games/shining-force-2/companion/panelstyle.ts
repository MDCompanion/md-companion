// "Second screen theme: Game / Standard" for Shining Force II (packages/games/shared/panelstyle.ts).
//
// Draws every panel in Shining Force II's golden-rimmed royal sapphire windows (#002288), crisp
// white upper- and lower-case pixel lettering (#EEEEEE), warm gold headings and money (#EECC44),
// bronze borders (#884400) and orange enemy accents (#EE8844).

import { contrast, isBlueBack } from "../../shared/gamestyle.ts";
import { panelStyle } from "../../shared/panelstyle.ts";
import type { PanelStyleText } from "../../shared/panelstyle.ts";
import { SF2_STYLE } from "../gamestyle.ts";

export const SF2_PANEL_TEXT: PanelStyleText = {
  bodyMm: 5,
  headMm: 6.2,
  heads: [".sf2-pp .sf2-where b", ".sf2-pp .sf2-recap h2", ".sf .t5"],
  small: [".sf .t3"],
  muted: [],
  buttons: [".sf2-pp .fr", ".sf2-pp .rclose"],
  accept: (look) => isBlueBack(look.back) && contrast(look.text, look.back) >= 4.5,
  extraCss: (on, surface) => `
  /* Remap the panel suite's own CSS variables onto Shining Force II's palette line 2. */
  ${on} .sf2-pp {
    --bg: var(--gs-black, #000000);
    --panel: var(--gs-back);
    --raised: var(--gs-back);
    --line: var(--gs-bronze, #884400);
    --text: var(--gs-text);
    --dim: var(--gs-peach, #eeccaa);
    --accent: var(--gs-sky, #66aaee);
    --warn: var(--gs-gold, #eecc44);
    --bad: #ff8b82;
    --ok: #56d364;
    --enemy: var(--gs-orange, #ee8844);
    --ally: #88ddff;
    font-family: var(--gs-font), system-ui, sans-serif;
  }
  ${surface} .pp-title { font-size: var(--gs-body); color: var(--gs-text); }
  ${surface} .pp-tabs button { font-size: var(--gs-body); }
  /* Button bevels two steps of the letters wide. */
  ${on}, ${surface} { --gs-button-fw: calc(var(--gs-step) * 1.6); }
  ${on} .sf2-pp .sf2-where b { color: var(--gs-gold, #eecc44); }
  /* What is inside small print or a heading is of its size. */
  ${on} .sf .t3 * { font-size: var(--gs-small); }
  ${on} .sf .t5 * { font-size: var(--gs-head); }
  /* Figures to read at a glance: two Sizes over the body's. */
  ${on} .sf .t7 { font-size: calc(var(--gs-step) * (var(--gs-kb) + 2)); }
  ${on} .sf2-pp button { border-radius: 0; }
  ${on} .sf .card { border-radius: 0; border-width: 2px; }
  ${on} .sf .fr { padding: 0 calc(var(--mm) * 2); }
  ${on} .sf button.fr[aria-pressed="true"] { color: var(--gs-gold, #eecc44); }
  ${on} .sf select, ${on} .sf input { background-color: var(--gs-back); }
  ${on} .sf2-pp .sf2-recap { background: var(--gs-back); border-color: var(--gs-gold, #eecc44); font-size: var(--gs-body); }
  ${on} .sf2-pp .sf2-recap h2 { color: var(--gs-gold, #eecc44); }
  `,
};

export const SF2_PANEL_STYLE = panelStyle("shining-force-2", SF2_STYLE, SF2_PANEL_TEXT);
