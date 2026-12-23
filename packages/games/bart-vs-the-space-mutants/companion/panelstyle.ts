import { panelStyle } from "../../shared/panelstyle.ts";
import type { PanelStyleText } from "../../shared/panelstyle.ts";
import { BART_STYLE } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5,
  headMm: 6.2,
  heads: [".bart h3", ".bart strong"],
  muted: [],
  buttons: [],
  accept: (look) => look.back === "#000000" && look.text === "#eeeeee",
  extraCss: (on, surface) => `
  ${on} .bart, ${on} .bart strong {color:var(--gs-text);}
  /* The desktop column can be just one game pixel per pixel at the shared scale. */
  ${on} .bart {--gs-body:max(2 * var(--gs-step), var(--gs-kb) * var(--gs-step));--gs-head:max(3 * var(--gs-step),var(--gs-kh) * var(--gs-step));}
  @container (width < 24em) {
    ${on} .bart .stats, ${on} .bart .stat, ${on} .bart span {font-size:min(var(--gs-body), 3 * var(--gs-step));}
    ${on} .bart strong {font-size:min(var(--gs-head), 4 * var(--gs-step));}
  }
  ${on} .bart .stat {border-color:var(--gs-light);}
  ${on}, ${on} button, ${surface} .pp-nav, ${surface} .pp-tabs, ${surface} button {text-transform:uppercase;}
  ${surface} .pp-tabs button, ${surface} .pp-nav button {font-size:var(--gs-body);}`,
};
export const look = panelStyle("bart-vs-the-space-mutants", BART_STYLE, text);
