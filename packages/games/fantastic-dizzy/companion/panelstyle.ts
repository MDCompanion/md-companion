// Fantastic Dizzy's panels in the game's own look: its story and inventory lettering (dark brown,
// two tiles tall) and the status bar's figures, on the parchment's light tan, with the inventory
// boxes' orange-brown for the item rows and the bar (gamestyle.ts).
import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { dizzyStyle } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".dizzy .slot", ".dizzy .name"],
  small: [
    ".dizzy .notes",
    ".dizzy .arealist button",
    ".dizzy .badge",
    ".dizzy.narrow .item-name",
    ".dizzy.narrow button",
    ".dizzy .count",
    ".dizzy.narrow .details:not(.library) > div",
  ],
  muted: [".dizzy .note", ".dizzy .help"],
  buttons: [".dizzy button"],
  extraCss: (on) => `
 ${on} .dizzy {color:var(--gs-text);line-height:1.25}
 ${on} .dizzy .row.big *, ${on} .dizzy .big {font-size:var(--gs-large);line-height:1.25}
 ${on} .dizzy .slot, ${on} .dizzy .goal, ${on} .dizzy .where {color:var(--gs-text);font-weight:normal}
 ${on} .dizzy .item {border-left-color:var(--gs-box)}
 ${on} .dizzy .bar {background:transparent;border:2px solid var(--gs-text);border-radius:0}
 ${on} .dizzy .bar > div {background:var(--gs-box)}
 /* No window frame in this game: buttons get a plain line in the item boxes' colour, to show where to touch. */
 ${on} .dizzy button, ${on} .kit button {border:2px solid var(--gs-box);border-image:none;background:transparent}
 ${on} .dizzy button {min-height:calc(var(--mm) * 12)}
 ${on} .dizzy .lives, ${on} .dizzy .stars {font-size:var(--gs-large)}
 ${on} .dizzy.narrow .lives, ${on} .dizzy.narrow .stars {font-size:var(--gs-body)}
 ${on} .dizzy.short .lives, ${on} .dizzy.short .stars, ${on} .dizzy.short .meter > span { font-size:var(--gs-small) }
 ${on} .dizzy .pack .active {border-color:var(--gs-text)}
 ${on} .dizzy .active .badge, ${on} .dizzy button[aria-pressed=true], ${on} .dizzy button.on {background:var(--gs-text);color:var(--gs-back)}
 ${on} .dizzy .danger .bar > div, ${on} .dizzy .danger > span:first-child {background:#832910;color:var(--gs-back)}
 ${on} .dizzy .bar {outline:none}
 `,
};
export const look = panelStyle("fantastic-dizzy", dizzyStyle, text);
