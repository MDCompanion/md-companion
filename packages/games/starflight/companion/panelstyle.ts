// "Second screen theme: Game / Standard" for Starflight (packages/games/shared/panelstyle.ts): the
// game's capitals, white on the black of the screen around its boxes (a whole screen of the boxes'
// blue is hard on the eyes), in the boxes' grey bevelled frame.
//
// Starflight's panel look (style.ts) sizes everything from its own variables (--r, --fs-s, --fs-b,
// --fs-h) and colours from --bg, --text and the rest; with the theme on they are set to the game's
// sizes and colours, so the layout follows whole-number letter sizes. It also names its own font on
// `.sf`, so the game's is named there too. Colours that carry meaning (--warn, --bad, --ok, --accent)
// keep their own: on the game's black they measure 12.3, 9.3, 10.9 and 8.4 to 1 (contrast() in
// gamestyle.ts), the letters (#CCCCCC) 13.1.

import { accentOf, panelStyle } from "../../shared/panelstyle.ts";
import type { PanelStyleText } from "../../shared/panelstyle.ts";
import { STARFLIGHT_STYLE } from "../gamestyle.ts";
import { themeCss } from "./screen/look.ts";

// Sizes on the Duo's bottom screen (1280 x 960, the page's unit 8.13 device pixels): text at Size 3
// (a capital 21 device pixels), headings at Size 4 and figures at Size 5 (screen/look.ts). Display >
// Panel text puts every Size here one (Medium) or two (Large) whole Sizes over these.
export const STARFLIGHT_PANEL_TEXT: PanelStyleText = {
  backAccent: "screen",
  // Every flight screen's boxes (space, orbit, surface, comms, fights) stand on black; a look read on the
  // crew and ship naming screens (blue) or by a planet's object (purple) is not the boxes' look.
  accept: (look) => accentOf(look, "screen") === "#000000",
  bodyMm: 3.9,
  headMm: 5.0,
  heads: [".sf .shiphead .name"],
  small: [".sf .notes", ".sf .smeta", ".sf .range"],
  muted: [".sf .dim"],
  buttons: [".sf button"],
  extraCss: (on, surface) => `
  ${themeCss(on)}
  ${on} .sf, ${on} .sf button, ${on} .sf input, ${on} .kit, ${on} .kit button, ${surface} .pp-nav, ${surface} .pp-nav button { text-transform: uppercase; }
  ${on} .sf { font-family: var(--gs-font), system-ui, sans-serif; }
  ${on} .kit-saves .slot span, ${on} .kit-saves .slot span * { font-size: var(--gs-head); }
  ${on} .sf .map, ${on} .sf .map.surfart, ${on} .sf.touch .map .cv, ${on} .sf .seg, ${on} .sf .pick, ${on} .sf .range, ${on} .sf .map.surfart .range,
    ${on} .sf .mapbtns button, ${on} .sf.touch .map.surfart .mapbtns button, ${on} .sf .pintip, ${on} .sf .route { background: var(--gs-back); }
  ${on} .sf .map.surfart .range, ${on} .sf .pos { color: var(--gs-text); }
  ${on} .sf .recap, ${surface} .pp-nav { border-color: var(--gs-light); }
  ${on} .sf.touch .sfstatus { flex-wrap: wrap; row-gap: 0; }
  ${on} .sf.touch .ttotals, ${on} .sf .map.surfart .range { white-space: normal; }
  ${on} .sf.touch .p-ship { container-type: inline-size; }
  @container (max-width: 20em) { ${on} .sf.touch .p-ship .stats { grid-template-columns: 1fr; } }
  ${on} .sf.touch { --r: var(--gs-body); --fs-b: var(--gs-body); --fs-s: var(--gs-small); --fs-h: var(--gs-head);
    --bg: var(--gs-back); --panel: var(--gs-back); --raised: var(--gs-back); --line: var(--gs-light); --text: var(--gs-text); --dim: var(--gs-text); }
  ${on} .sf .p-ship .stat .k, ${on} .sf .p-ship .stat .v, ${on} .sf .p-ship .crew th, ${on} .sf .p-ship .crew td, ${on} .sf .p-ship .hold th, ${on} .sf .p-ship .hold td,
    ${on} .sf .shiphead .dim, ${on} .sf .sfstatus .date, ${on} .sf .sfstatus .where, ${on} .sf .sfstatus .pos { font-size: var(--gs-large); }
  ${surface} .pp-nav .pp-name { font-size: var(--gs-body); }
  ${on} .sf .shiphead .name { font-size: var(--gs-head); }
  ${on} .sf .stats.main .stat .v, ${on} .sf .p-ship .stats.main .stat .v { font-size: var(--sf-xl); }
  ${on} .sf .seg button, ${on} .sf .bridge :is(button, .bline, .bhead), ${on} .sf.touch .bridge :is(.bstations, .bcmds), ${on} .sf .pbody td { font-size: var(--gs-body); }
  ${on} .sf .bridge button { white-space: normal; }
  ${on} .sf.touch { --sf-up: 0; --gs-small: calc(var(--gs-step) * (var(--gs-ks) + var(--sf-up))); --gs-body: calc(var(--gs-step) * (var(--gs-kb) + var(--sf-up)));
    --gs-large: calc(var(--gs-step) * (var(--gs-kb) + 1 + var(--sf-up))); --sf-xl: calc(var(--gs-step) * (var(--gs-kb) + 2 + var(--sf-up))); --gs-head: calc(var(--gs-step) * (var(--gs-kh) + var(--sf-up))); }
  ${on} .sf.touch.ts-medium { --sf-up: 1; }
  ${on} .sf.touch.ts-large { --sf-up: 2; }`,
};
export const STARFLIGHT_PANEL_STYLE = panelStyle("starflight", STARFLIGHT_STYLE, STARFLIGHT_PANEL_TEXT);
