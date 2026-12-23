// Gauntlet IV's panels in the game's own look (gamestyle.ts): the status column's white capitals
// on black. The game draws no boxes, so tabs and buttons are outlined in a grey of the same line.
import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { GAUNTLET_STYLE } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".g4s .level"],
  small: [".g4 .key", ".g4 .key *", ".g4 .who", ".g4 .who *", ".g4 .note", ".g4 .snap-party", ".g4 .snap-party *"],
  muted: [".g4s .label", ".g4s .note"],
  buttons: [],
  accept: GAUNTLET_STYLE.accept,
  extraCss: (on, surface) => `
 ${on} .g4, ${on} .g4s {color:var(--gs-text);font-family:var(--gs-font),system-ui,sans-serif}
 ${on} .g4 *, ${on} .g4s * {line-height:1.35}
 ${on}, ${on} button, ${surface} .pp-nav, ${surface} .pp-nav button, ${surface} .pp-tabs button, ${surface} .pp-list button {text-transform:uppercase}
 ${surface} .pp-nav .pp-name, ${surface} .pp-tabs button, ${surface} .pp-nav button, ${surface} .pp-list button, ${on} .kit button {font-size:var(--gs-body);border:2px solid var(--gs-grey,var(--gs-text));border-image:none}
 ${surface} .pp-tabs button[aria-selected="true"] {border-color:var(--gs-text)}
 ${on} .g4 button {min-height:calc(var(--mm) * 12);background:var(--gs-back);color:var(--gs-text);border:2px solid var(--gs-grey,var(--gs-text));border-radius:0}
 ${on} .g4 .key, ${on} .g4 .who, ${on} .g4 .note {color:var(--gs-text)}
 ${on} .g4:not(.tall) .key {grid-template-columns:1fr}
 ${on} .g4s .health {font-size:var(--gs-large);color:var(--gs-text)}
 ${on} .g4s .health .label {font-size:var(--gs-body)}
 `,
};

export const look = panelStyle("gauntlet-4", GAUNTLET_STYLE, text);
