// "Second screen theme: Game / Standard" for Might and Magic II (packages/games/shared/panelstyle.ts).
//
// Draws every panel in the game's carved wooden frame over deep royal blue (#222266), with
// silver-white serif letters (#CCCCCC), warm gold headings and active controls (#EECC44), bronze
// dividers (#886644) and muted grey notes (#888888).

import { contrast } from "../../shared/gamestyle.ts";
import { panelStyle } from "../../shared/panelstyle.ts";
import type { PanelStyleText } from "../../shared/panelstyle.ts";
import { MM2_STYLE, isRoyalBlueBack } from "../gamestyle.ts";

export const MM2_PANEL_TEXT: PanelStyleText = {
  bodyMm: 5,
  headMm: 6.2,
  heads: [".mm2 .title", ".mm2 h2", ".mm2 .member b", ".mm2 .card b", ".mm2 .codexhead .ct", ".mm2 .codexdetail h2"],
  small: [".mm2 .small", ".mm2 .more", ".mm2 .pager .pgn", ".mm2 button.codexentry .es"],
  muted: [".mm2 .small", ".mm2 .dim", ".mm2 .more", ".mm2 .line.unseen", ".mm2 .pager .pgn", ".mm2 button.codexentry .es"],
  buttons: [".mm2 button"],
  accept: (look) => isRoyalBlueBack(look.back) && contrast(look.text, look.back) >= 4.5,
  extraCss: (on, surface) => `
  ${surface} .pp-title { font-size: var(--gs-body); color: var(--gs-text); }
  ${surface} .pp-tabs button { font-size: var(--gs-body); }
  /* Touch targets: 12 layout units (98 px, 7 mm on the Duo). */
  ${on} .mm2 button, ${on} .mm2 summary {
    min-height: calc(var(--mm) * 12);
    padding: calc(var(--mm) * 0.8) calc(var(--mm) * 2);
    font-size: var(--gs-body);
    line-height: 1.15;
  }
  /* Map side-column buttons hold long labels ("Cartographer") beside the square map: Size 3 keeps them whole with 7 mm touch height. */
  ${on} .mm2.map:not(.tall) .buttons button { font-size: var(--gs-small); padding: calc(var(--mm) * 0.6) calc(var(--mm) * 1.2); --gs-button-fw: calc(var(--gs-step) * 1.6); }
  ${on} .mm2 .pager button { width: calc(var(--mm) * 12); height: calc(var(--mm) * 12); padding: 0; }
  ${on} .mm2 .pager { width: calc(var(--mm) * 12); }
  ${on} .mm2 .title, ${on} .mm2 h2, ${on} .mm2 .codexhead .ct, ${on} .mm2 .codexdetail h2 { color: var(--gs-gold, #eecc44); }
  ${on} .mm2 .member b, ${on} .mm2 .card b { color: var(--gs-text); }
  ${on} .mm2 .nums, ${on} .mm2 .hp { color: var(--gs-text); }
  ${on} .mm2 .warn, ${on} .mm2 .lack, ${on} .mm2 .hurt, ${on} .mm2 .walkline.stopped { color: var(--gs-gold, #eecc44); }
  ${on} .mm2 .ok, ${on} .mm2 .better, ${on} .mm2 .item.on, ${on} .mm2 .walkline.arrived { color: #7fd08f; }
  ${on} .mm2 .down, ${on} .mm2 .worse { color: #ff8888; }
  ${on} .mm2 button.on { color: var(--gs-gold, #eecc44); }
  ${on} .mm2 button:disabled { opacity: 0.45; }
  ${on} .mm2 .line, ${on} .mm2 .card, ${on} .mm2 .member { border-top-color: var(--gs-wood, #886644); }
  ${on} .mm2 .pins, ${on} .mm2.recap { background: var(--gs-back); border: 2px solid var(--gs-tan, #ccaa88); }
  ${on} .mm2 input.codexsearch { background: var(--gs-back); color: var(--gs-text); border-color: var(--gs-tan, #ccaa88); min-height: calc(var(--mm) * 12); font-size: var(--gs-body); }
  ${on} .mm2 canvas { background: var(--gs-black, #000000); outline: 2px solid var(--gs-wood, #886644); outline-offset: -2px; }
  ${on} .mm2 .codexdetail div, ${on} .mm2 .codexlist > .dim, ${on} .mm2 .walkline { color: var(--gs-text); }
  `,
};

export const MM2_PANEL_STYLE = panelStyle("might-and-magic-2", MM2_STYLE, MM2_PANEL_TEXT);
