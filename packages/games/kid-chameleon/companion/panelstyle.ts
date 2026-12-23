import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { kidStyle } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".kidStats strong", ".kidStats b"],
  muted: [".eccomap .note"],
  buttons: [],
  accept: (look) => look.back === "#000000",
  extraCss: (on, surface) => `
 ${on},${on} button,${surface} .pp-nav,${surface} .pp-nav button,${surface} .pp-tabs button {text-transform:uppercase}
 ${on} .kidStats, ${on} .kidMapControls, ${on} .eccomap .note,${surface} .pp-nav button,${surface} .pp-tabs button {font-size:var(--gs-body);line-height:1.3}
 ${on} .kidStats strong,${on} .kidStats b {color:var(--gs-text);font-weight:normal;font-size:var(--gs-large)}
 `,
};
export const look = panelStyle("kid-chameleon", kidStyle, text);
