// QuackShot's panels in the game's own look (gamestyle.ts): its banded capitals, white on the dark
// grey of the place name's box on the plane's map, framed by that box. The place is in the letters'
// gold band.
import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { QUACKSHOT_STYLE } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".qs b"],
  small: [],
  muted: [],
  buttons: [],
  accept: QUACKSHOT_STYLE.accept,
  extraCss: (on, surface) => `
 ${on} .qs {color:var(--gs-text);font-family:var(--gs-font),system-ui,sans-serif;line-height:1.4}
 ${on}, ${on} button, ${surface} .pp-nav, ${surface} .pp-nav button, ${surface} .pp-tabs button, ${surface} .pp-list button {text-transform:uppercase}
 ${on} .qs b {color:var(--gs-gold,var(--gs-text));font-weight:normal;line-height:1.4}
 ${on} .qs .low {color:#ff9770}
 `,
};

export const look = panelStyle("quackshot", QUACKSHOT_STYLE, text);
