// Tiny Toon Adventures' panels in the game's own look (gamestyle.ts): its white capitals on the
// black of their outline, with the headline counter in the sky blue of the opening screen behind the letters.
// The game draws no boxes round its words, so tabs are outlined in the letters' white.
import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { TINY_TOON_STYLE } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".tiny b"],
  small: [],
  muted: [],
  buttons: [],
  accept: TINY_TOON_STYLE.accept,
  extraCss: (on, surface) => `
 ${on} .tiny {color:var(--gs-text);font-family:var(--gs-font),system-ui,sans-serif;line-height:1.4}
 ${on}, ${on} button, ${surface} .pp-nav, ${surface} .pp-nav button, ${surface} .pp-tabs button, ${surface} .pp-list button {text-transform:uppercase}
 ${surface} .pp-nav .pp-name, ${surface} .pp-tabs button, ${surface} .pp-nav button, ${surface} .pp-list button {border:2px solid var(--gs-text);border-image:none}
 ${on} .tiny b {color:var(--gs-sky,var(--gs-text));font-weight:normal;line-height:1.4}
 ${on} .tiny .low {color:#ff9770}
 `,
};

export const look = panelStyle("tiny-toon-busters-hidden-treasure", TINY_TOON_STYLE, text);
