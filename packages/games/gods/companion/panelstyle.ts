import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { facts } from "../gamestyle.ts";
export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".ledger strong"],
  small: [".map-key", ".ledger small"],
  muted: [],
  buttons: [".godsGoalButton"],
  extraCss: (on, surface) => `
 ${on} .ledger,${on} .map-key{font-family:var(--gs-font),system-ui,sans-serif;color:var(--gs-text)}
 ${on},${surface} .pp-tabs button,${surface} .pp-nav button,${surface} .pp-list button{text-transform:uppercase}
 ${surface} .pp-tabs button,${surface} .pp-nav button,${on} .ledger{font-size:var(--gs-body)}
 ${on} .godsGoalButton{text-transform:uppercase}
 ${on} .ledger strong,${on} .ledger b{color:var(--gs-text);font-weight:normal;font-size:var(--gs-large)}
 `,
};
export const look = panelStyle("gods", facts, text);
