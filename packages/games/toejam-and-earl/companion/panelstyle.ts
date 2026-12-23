// ToeJam & Earl's panels in the game's own look (gamestyle.ts): the status bar's round yellow
// letters on its dark navy, framed by its purple band. The font has one case only, so every word is
// set in it as the status bar sets its words; labels take the bar's orange, as its own word art does.
import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { TOEJAM_STYLE } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".tje-title", ".tje-who"],
  small: [".tje-stat-k", ".tje-tag", ".tje-note", ".tje-sub"],
  muted: [],
  buttons: [],
  accept: TOEJAM_STYLE.accept,
  extraCss: (on, surface) => `
 ${on} .tje {color:var(--gs-text);font-family:var(--gs-font),system-ui,sans-serif;line-height:1.3}
 ${on}, ${on} button, ${surface} .pp-nav, ${surface} .pp-nav button, ${surface} .pp-tabs button, ${surface} .pp-list button {text-transform:lowercase}
 ${on} .tje * {font-weight:normal}
 ${on} .tje button {background:var(--gs-back);color:var(--gs-text);border:2px solid var(--gs-purple,var(--gs-text));border-radius:0}
 ${on} .tje .snap-party {background:var(--gs-back);color:var(--gs-text);border:2px solid var(--gs-purple,var(--gs-text))}
 ${on} .tje .snap-party input {appearance:none;-webkit-appearance:none;margin:0;flex:none;width:1em;height:1em;display:grid;place-content:center;background:var(--gs-back);border:2px solid var(--gs-purple,var(--gs-text));border-radius:0}
 ${on} .tje .snap-party input:checked::before {content:"";width:0.5em;height:0.5em;background:var(--gs-text)}
 ${on} .tje .snap-party input:focus-visible {outline:2px solid var(--gs-text);outline-offset:2px}
 ${on} .tje-card, ${on} .tje-ship {background:transparent;border:2px solid var(--gs-purple,var(--gs-text));border-radius:0}
 ${on} .tje-stat, ${on} .tje-item {background:transparent;border-radius:0}
 ${on} .tje-item {border-left-color:var(--gs-purple,var(--gs-text))}
 ${on} .tje-item.unk {border-left-color:var(--gs-orange,var(--gs-text))}
 ${on} .tje-stat-k, ${on} .tje-sub, ${on} .tje-note {color:var(--gs-orange,var(--gs-text))}
 ${on} .tje-tag {background:transparent;color:var(--gs-orange,var(--gs-text));padding:0}
 ${on} .tje-stat-v, ${on} .tje-count {font-size:var(--gs-large);color:var(--gs-text)}
 ${on} .tje-who, ${on} .tje-item {color:var(--gs-text)}
 ${on} .tje-stat-v .tje-sub {font-size:var(--gs-small)}
 ${on} .tje-chip {border-color:var(--gs-purple,var(--gs-text));color:var(--gs-text);border-radius:0}
 ${on} .tje-chip.found {background:var(--gs-purple,var(--gs-text));color:var(--gs-back)}
 ${on} .tje-chip.here {border-color:var(--gs-orange,var(--gs-text));color:var(--gs-orange,var(--gs-text))}
 ${on} .tje-badge {background:transparent;color:var(--gs-orange,var(--gs-text));border:2px solid var(--gs-orange,var(--gs-text));border-radius:0}
 ${on} .tje-active {color:var(--gs-text)}
 `,
};

export const look = panelStyle("toejam-and-earl", TOEJAM_STYLE, text);
