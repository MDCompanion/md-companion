// Taz-Mania's panels in the game's own look (gamestyle.ts): the title menu's white capitals on
// black, headings in Taz's orange and labels in his tan. The game draws no boxes, so tabs and
// buttons are outlined in the letters' grey edge.
import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { TAZ_STYLE } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".taz strong"],
  small: [],
  muted: [],
  buttons: [],
  accept: TAZ_STYLE.accept,
  extraCss: (on, surface) => `
 ${on} .taz {color:var(--gs-text);font-family:var(--gs-font),system-ui,sans-serif;line-height:1.35}
 ${on}, ${on} button, ${surface} .pp-nav, ${surface} .pp-nav button, ${surface} .pp-tabs button, ${surface} .pp-list button {text-transform:uppercase}
 ${surface} .pp-nav .pp-name, ${surface} .pp-tabs button, ${surface} .pp-nav button, ${surface} .pp-list button, ${on} .kit button {font-size:var(--gs-body);border:2px solid var(--gs-grey,var(--gs-text));border-image:none}
 ${surface} .pp-tabs button[aria-selected="true"] {border-color:var(--gs-text)}
 ${on} .taz strong {color:var(--gs-orange,var(--gs-text));line-height:1.35}
 ${on} .taz .line {align-items:baseline}
 ${on} .taz .line span {color:var(--gs-tan,var(--gs-text))}
 ${on} .taz .line b {font-size:var(--gs-large);line-height:1.35;color:var(--gs-text)}
 ${on} .taz .track {background:var(--gs-grey,#433135);height:calc(var(--mm) * 2)}
 ${on} .taz .track i {background:var(--gs-orange,#f6aa43)}
 ${on} .taz .track.low i {background:#ff7765}
 `,
};

export const look = panelStyle("taz-mania", TAZ_STYLE, text);
