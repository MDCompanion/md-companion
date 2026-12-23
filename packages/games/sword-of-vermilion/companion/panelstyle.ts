import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { SOV_STYLE } from "../gamestyle.ts";

// Sizes 4 and 5 on the Duo. Reserve the menu blue for the hint, keeping the game's black backdrop under
// the figures and map.
export const SOV_TEXT: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".sov .title"],
  small: [".sov.map .sub"],
  muted: [".sov .rows span"],
  buttons: [".sov button"],
  backAccent: "screen",
  accept: (look) => look.accents?.includes("screen=#000000") === true && look.text === "#eeeeee" && look.back === "#000066",
  extraCss: (on, surface) => `
  ${on} .sov, ${on} .sov .list, ${on} .sov .sub, ${on} .sov h4, ${on} .sov .title { color: var(--gs-text); line-height: 1.15; }
  ${on} .sov.party .sub { background: var(--gs-window); padding: 0.2em 0.4em; }
  ${on} .sov h4 { color: var(--gs-light); }
  ${on} .sov .bar button, ${surface} .pp-nav .pp-name, ${surface} .pp-tabs button { font-size: var(--gs-body); }
  ${on} .sov button { border-radius: 0; }
  @container (max-width: 19em) {
    ${on} .sov.party .columns *, ${on} .sov.party .sub { font-size: var(--gs-small); }
  }
  `,
};
export const SOV_LOOK = panelStyle("sword-of-vermilion", SOV_STYLE, SOV_TEXT);
