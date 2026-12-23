import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { alienStyle } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".a3 h3", ".a3-head strong", ".a3-row strong"],
  small: [".a3-key", ".a3-key *"],
  muted: [".a3-row span"],
  buttons: [".a3-head button"],
  accept: (look) => look.back === "#000000",
  extraCss: (on, surface) => `
 ${on} .a3 {color:var(--gs-text);font-family:var(--gs-font),system-ui,sans-serif;}
 ${on}, ${on} button, ${surface} .pp-nav, ${surface} .pp-nav button, ${surface} .pp-tabs button, ${surface} .pp-list button {text-transform:uppercase;}
 ${surface} .pp-tabs button, ${surface} .pp-nav button {font-size:var(--gs-body);}
 ${on} .a3-row {background:transparent;border-left-color:var(--gs-text);}
 ${on} .a3-row strong {font-weight:normal;font-size:var(--gs-large);}
 `,
};
export const look = panelStyle("alien-3", alienStyle, text);
