// Theme Park's panels in the game's own look (gamestyle.ts): the white capitals the game writes over
// its park and menu pictures, on the black of their drop shadow. The game draws no boxes round its
// words, so tabs and buttons are outlined in the letters' white; the map keeps its own colours.
// On the Duo's bottom screen (1280 x 960): body Size 4, headings Size 5, notes, the map's key and
// the bar beside the picture Size 3.
import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { TP_STYLE } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".tp-board h3"],
  small: [".tp-board p", ".tp-key", ".tp-key *", ".tp-board.tp-small", ".tp-board.tp-small *"],
  muted: [".tp-row span", ".tp-board p"],
  buttons: [],
  accept: TP_STYLE.accept,
  extraCss: (on, surface) => `
 ${on} .tp-board {color:var(--gs-text);font-family:var(--gs-font),system-ui,sans-serif;line-height:1.25}
 ${on}, ${on} button, ${surface} .pp-nav, ${surface} .pp-nav button, ${surface} .pp-tabs button, ${surface} .pp-list button {text-transform:uppercase}
 ${surface} .pp-nav .pp-name, ${surface} .pp-tabs button, ${surface} .pp-nav button, ${surface} .pp-list button {font-size:var(--gs-body);border:2px solid var(--gs-text);border-image:none}
 ${on} .tp-board h3, ${on} .tp-row b, ${on} .tp-key strong {color:var(--gs-text);font-weight:normal}
 ${on} .tp-row {border-color:#ffffff40;padding:.12em .1em}
 ${on} .tp-board button {background:var(--gs-back);color:var(--gs-text);border:2px solid var(--gs-text);border-radius:0;min-height:calc(var(--mm) * 12)}
 ${on} .tp-plot {background:var(--gs-back)}
 `,
};

export const look = panelStyle("theme-park", TP_STYLE, text);
