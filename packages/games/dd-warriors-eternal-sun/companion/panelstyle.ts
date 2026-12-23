// Warriors of the Eternal Sun's panels in the game's own look (gamestyle.ts): the menus' white
// capitals in their wooden frame, every word in capitals. The menus' grey-blue holds white letters at under 3 to 1 once
// their black edge is left out, so the panels stand on the same line's darker slate, with the
// frame's light wood for names and headings and the hit-point gauges' green for the bars.
import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { DD_STYLE } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".wotes b"],
  small: [".wotes small"],
  muted: [".wotes small"],
  buttons: [],
  backAccent: "slate",
  accept: DD_STYLE.accept,
  // The font is capitals only, so every word is drawn in capitals, the tab row's too.
  extraCss: (on, surface) => `
 ${on}, ${on} button, ${surface} .pp-nav, ${surface} .pp-nav button, ${surface} .pp-tabs button, ${surface} .pp-list button {text-transform:uppercase}
 ${on} .wotes {color:var(--gs-text);font-family:var(--gs-font),system-ui,sans-serif;line-height:1.3}
 ${on} .wotes b {color:var(--gs-wood,var(--gs-text))}
 ${on} .wotes section {border-bottom:2px solid var(--gs-wood,var(--gs-text))}
 ${on} .wotes i {background:var(--gs-green,var(--gs-text))}
 ${on} .wotes i.low {background:#fc886a}
 `,
};

export const look = panelStyle("dd-warriors-eternal-sun", DD_STYLE, text);
