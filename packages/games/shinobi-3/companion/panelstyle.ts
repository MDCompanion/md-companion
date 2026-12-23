import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { styleFacts } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".shi strong", ".shi b"],
  muted: [],
  buttons: [],
  extraCss: (on, surface) => `
 ${on} .shi {color:var(--gs-text);font-family:var(--gs-font),system-ui,sans-serif;}
 ${on} .shi strong {color:var(--gs-text);}
 ${on}, ${on} button, ${surface} .pp-nav, ${surface} .pp-nav button, ${surface} .pp-tabs button, ${surface} .pp-list button {text-transform:uppercase;}
 ${surface} .pp-tabs button, ${surface} .pp-nav button {font-size:var(--gs-body);}
 `,
};
export const look = panelStyle("shinobi-iii", styleFacts, text);
