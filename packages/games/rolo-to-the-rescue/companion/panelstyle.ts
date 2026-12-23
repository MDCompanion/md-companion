// Rolo to the Rescue's panels in the game's own look (gamestyle.ts): its white capitals on black.
// The game draws no boxes, so tabs and buttons are outlined in the title's red; the figures take the
// maker line's green, the notes the letters' grey shadow (the red and blue lines are too dark on
// black for letters).
import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { ROLO_STYLE } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".rolo > b"],
  small: [".rolo small"],
  muted: [],
  buttons: [],
  accept: ROLO_STYLE.accept,
  extraCss: (on, surface) => `
 ${on} .rolo {color:var(--gs-text);font-family:var(--gs-font),system-ui,sans-serif;line-height:1.35}
 ${on}, ${on} button, ${surface} .pp-nav, ${surface} .pp-nav button, ${surface} .pp-tabs button, ${surface} .pp-list button {text-transform:uppercase}
 ${surface} .pp-nav .pp-name, ${surface} .pp-tabs button, ${surface} .pp-nav button, ${surface} .pp-list button, ${on} .kit button {font-size:var(--gs-body);border:2px solid var(--gs-red,var(--gs-text));border-image:none}
 ${surface} .pp-tabs button[aria-selected="true"] {border-color:var(--gs-text)}
 ${on} .rolo > b {display:block;font-weight:normal;line-height:1.35}
 ${on} .rolo div {border-bottom-color:var(--gs-blue,#385451);align-items:baseline}
 ${on} .rolo div b {font-size:var(--gs-large);font-weight:normal;line-height:1.35;color:var(--gs-green,var(--gs-text))}
 ${on} .rolo small {display:block;color:var(--gs-grey,var(--gs-text));line-height:1.35}
 `,
};

export const look = panelStyle("rolo-to-the-rescue", ROLO_STYLE, text);
