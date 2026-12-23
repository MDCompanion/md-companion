import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { CENTY_STYLE } from "../gamestyle.ts";
export const text: PanelStyleText = {
  bodyMm: 5,
  headMm: 6.2,
  heads: [".centy h3"],
  buttons: [],
  muted: [],
  extraCss: (on, surface) => `
 ${surface} .pp-tabs button, ${surface} .pp-nav button, ${surface} .pp-title {text-transform:uppercase}
 ${on} .centy {text-transform:uppercase;line-height:1.35}
 ${on} .centy h3{color:var(--gs-vine)}
 ${on} .centy section{border-color:var(--gs-vine)}
 ${on} .centy b{color:var(--gs-text)}
 `,
};
export const look = panelStyle("crusader-of-centy", CENTY_STYLE, text);
