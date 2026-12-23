// Sonic 3 & Knuckles' panels in the game's own look (gamestyle.ts): the sound test's capitals, white
// with their grey edge, on that menu's blue; labels in the line's gold. The game draws no boxes, so
// tabs and the counters are outlined in a lighter blue of the same line.
import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { SONIC_3K_STYLE } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".s3status h2"],
  small: [".s3status .key"],
  muted: [],
  buttons: [],
  accept: SONIC_3K_STYLE.accept,
  extraCss: (on, surface) => `
 ${on} .s3status {color:var(--gs-gold,var(--gs-text));font-family:var(--gs-font),system-ui,sans-serif;line-height:1.4}
 ${on}, ${on} button, ${surface} .pp-nav, ${surface} .pp-nav button, ${surface} .pp-tabs button, ${surface} .pp-list button {text-transform:uppercase}
 ${surface} .pp-nav .pp-name, ${surface} .pp-tabs button, ${surface} .pp-nav button, ${surface} .pp-list button, ${on} .kit button {font-size:var(--gs-body);border:2px solid var(--gs-sky,var(--gs-text));border-image:none}
 ${surface} .pp-tabs button[aria-selected="true"] {border-color:var(--gs-gold,var(--gs-text))}
 ${on} .s3status h2 {color:var(--gs-text);font-weight:normal;line-height:1.4;margin:.3em 0}
 ${on} .s3status .numbers div {background:none;border:2px solid var(--gs-sky,#478dea)}
 ${on} .s3status b {font-size:var(--gs-large);line-height:1.4;font-weight:normal;color:var(--gs-text)}
 ${on} .s3status .empty b {color:var(--gs-orange,#ff867c)}
 ${on} .s3status .key {color:var(--gs-text);line-height:1.4}
 `,
};

export const look = panelStyle("sonic-3-and-knuckles", SONIC_3K_STYLE, text);
