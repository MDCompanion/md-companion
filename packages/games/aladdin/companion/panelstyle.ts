// Aladdin's panels in the game's own look (gamestyle.ts): its gold capitals on black. The game
// draws no boxes, so tabs and buttons are outlined in the ramp's darkest gold.
import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { ALADDIN_STYLE } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".al h3", ".al .lamp"],
  small: [".al .note"],
  muted: [],
  buttons: [],
  accept: ALADDIN_STYLE.accept,
  extraCss: (on, surface) => `
 ${on} .al {color:var(--gs-text);font-family:var(--gs-font),system-ui,sans-serif;line-height:1.35}
 ${on}, ${on} button, ${surface} .pp-nav, ${surface} .pp-nav button, ${surface} .pp-tabs button, ${surface} .pp-list button {text-transform:uppercase}
 ${surface} .pp-nav .pp-name, ${surface} .pp-tabs button, ${surface} .pp-nav button, ${surface} .pp-list button, ${on} .kit button {font-size:var(--gs-body);border:2px solid var(--gs-bronze,var(--gs-text));border-image:none}
 ${surface} .pp-tabs button[aria-selected="true"] {border-color:var(--gs-text)}
 ${on} .al h3 {font-weight:normal;line-height:1.35}
 ${on} .al .lamp {line-height:1.35}
 ${on} .al .lamp i {color:var(--gs-bronze,var(--gs-text));font-size:inherit}
 ${on} .al .rows {row-gap:calc(var(--mm) * 1.2);align-items:baseline}
 ${on} .al .rows span, ${on} .al .note {color:var(--gs-sand,var(--gs-text))}
 ${on} .al .rows b {font-size:var(--gs-large);line-height:1.35;color:var(--gs-text)}
 ${on} .al .rows b.bad {color:#e08a8a}
 `,
};

export const look = panelStyle("aladdin", ALADDIN_STYLE, text);
