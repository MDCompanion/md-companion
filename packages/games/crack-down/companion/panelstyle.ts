import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { CRACK_STYLE } from "../gamestyle.ts";
export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".cdboard h2", ".cdboard b"],
  small: [".cdboard .key", ".cdboard .key span"],
  muted: [],
  buttons: [],
  accept: (look) => look.text === "#cccccc" && look.back === "#000000",
  extraCss: (on, surface) => `
  ${on} .cdboard{background:var(--gs-back);color:var(--gs-text);font-family:var(--gs-font),system-ui,sans-serif;font-size:var(--gs-body);font-weight:normal}
  ${on} .cdboard h2,${on} .cdboard b,${on} .cdboard .key{color:inherit}
  ${on} .cdboard .totals div{background:var(--gs-back);border-color:var(--gs-light)}
  ${surface} .pp-tabs button{font-size:var(--gs-body)}
  `,
};
export const look = panelStyle("crack-down", CRACK_STYLE, text);
