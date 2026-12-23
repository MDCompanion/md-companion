// Rings of Power's panels in the game's own look (gamestyle.ts): the side menu's black small
// capitals on its dusty rose stone. The menu draws no boxes, so tabs and buttons are outlined in
// the letters' black, and the members' bars take the game's own red (health) and blue (power).
import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { ROP_STYLE } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".rop .head"],
  small: [".rop .note", ".rop .errand", ".rop .rings .stock *", ".rop .members", ".rop .members *"],
  muted: [".rop .note"],
  buttons: [],
  accept: ROP_STYLE.accept,
  extraCss: (on, surface) => `
 ${on} .rop {color:var(--gs-text);font-family:var(--gs-font),system-ui,sans-serif;line-height:1.3;gap:calc(var(--gs-step) * 1.5)}
 ${on} .rop b {color:var(--gs-text)}
 ${on} .rop .stock {border-bottom-color:var(--gs-text)}
 ${on} .rop .meter {background:var(--gs-back);outline:2px solid var(--gs-text)}
 ${on} .rop .fill {background:var(--gs-red,var(--gs-text))}
 ${on} .rop .power .fill {background:var(--gs-blue,var(--gs-text))}
 ${on} .rop button {background:var(--gs-back);color:var(--gs-text);border:2px solid var(--gs-text);border-radius:0}
 ${on} .rop button[aria-pressed=true] {background:var(--gs-text);color:var(--gs-back)}
 ${surface} .pp-nav .pp-name, ${surface} .pp-tabs button, ${surface} .pp-nav button, ${surface} .pp-list button {font-size:var(--gs-body);border:2px solid var(--gs-text);border-image:none}
 `,
};

export const look = panelStyle("rings-of-power", ROP_STYLE, text);
