// BattleTech's panels in the game's own look (gamestyle.ts): the green capitals of its password
// page on black. The game draws no boxes round its text, so tabs and buttons
// are outlined in the letters' green, and the line's white marks headings and the objective now.
import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { BATTLETECH_STYLE } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".btech .title"],
  small: [".btech .key", ".btech-head .note"],
  muted: [".btech .goal.done", ".btech .goal.done *"],
  buttons: [],
  accept: BATTLETECH_STYLE.accept,
  extraCss: (on, surface) => `
 ${on} .btech {color:var(--gs-text);font-family:var(--gs-font),system-ui,sans-serif}
 ${on} .btech.text, ${on} .btech.text * {line-height:1.35}
 ${on} .btech .note {white-space:normal;line-height:calc(var(--mm) * 5)}
 ${on} .btech .key {flex:none;width:100%;text-align:center}
 ${on}, ${on} button, ${surface} .pp-nav, ${surface} .pp-nav button, ${surface} .pp-tabs button, ${surface} .pp-list button {text-transform:uppercase}
 ${surface} .pp-nav .pp-name, ${surface} .pp-tabs button, ${surface} .pp-nav button, ${surface} .pp-list button, ${on} .kit button {font-size:var(--gs-body);border:2px solid var(--gs-text);border-image:none}
 ${surface} .pp-tabs button[aria-selected="true"] {border-color:var(--gs-white,var(--gs-text))}
 ${on} .btech-head button {background:var(--gs-back);color:var(--gs-text);border:2px solid var(--gs-text);border-radius:0}
 ${on} .btech .note, ${on} .btech .rows b {color:var(--gs-text)}
 ${on} .btech .title, ${on} .btech .goal.now, ${on} .btech .goal.now * {color:var(--gs-white,var(--gs-text))}
 ${on} .btech .rows b {font-size:var(--gs-large)}
 `,
};

export const look = panelStyle("battletech", BATTLETECH_STYLE, text);
