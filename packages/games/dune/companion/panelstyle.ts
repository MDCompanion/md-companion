// Dune's panels in the game's own look (gamestyle.ts): the white capitals of its menus on a deep
// brown of their sandy backdrop. The menus draw no boxes round their words, so tabs and buttons are
// outlined in the backdrop's light sand; the password box's sky blue marks figures and the yellow
// what is lit.
import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { DUNE_STYLE } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".dune-build h3"],
  small: [".dune .key", ".dune .key *", ".dune .note", ".dune-build .note", ".dune-status th", ".dune-status .note"],
  muted: [".dune-build button.menu", ".dune-build button.menu *"],
  buttons: [],
  accept: DUNE_STYLE.accept,
  extraCss: (on, surface) => `
 ${on} .dune, ${on} .dune-build, ${on} .dune-status {color:var(--gs-text);font-family:var(--gs-font),system-ui,sans-serif}
 ${on} .dune-build, ${on} .dune-status, ${on} .dune .key, ${on} .dune .note {line-height:1.35}
 ${on} .dune .key span {white-space:normal}
 ${on}, ${on} button, ${surface} .pp-nav, ${surface} .pp-nav button, ${surface} .pp-tabs button, ${surface} .pp-list button {text-transform:uppercase}
 ${surface} .pp-nav .pp-name, ${surface} .pp-tabs button, ${surface} .pp-nav button, ${surface} .pp-list button {font-size:var(--gs-body);border:2px solid var(--gs-sand,var(--gs-text));border-image:none}
 ${surface} .pp-tabs button[aria-selected="true"] {border-color:var(--gs-yellow,var(--gs-text))}
 ${on} .dune button {min-height:calc(var(--mm) * 12)}
 ${on} .dune button, ${on} .dune-build button {background:var(--gs-back);color:var(--gs-text);border:2px solid var(--gs-sand,var(--gs-text));border-radius:0;font-size:var(--gs-body);line-height:1.2}
 ${on} .dune-build button.lit {border-color:var(--gs-yellow,var(--gs-text))}
 ${on} .dune-build h3 {color:var(--gs-sand,var(--gs-text));font-weight:normal}
 ${on} .dune-build button .cost, ${on} .dune-status td {color:var(--gs-sky,var(--gs-text))}
 ${on} .dune-status td:first-child {color:var(--gs-text)}
 ${on} .dune-status th, ${on} .dune .note, ${on} .dune-build .note, ${on} .dune-status .note, ${on} .dune .key {color:var(--gs-sand,var(--gs-text))}
 ${on} .dune-status tr.mine td {border-color:var(--gs-yellow,var(--gs-text))}
 ${on} .dune-status th {font-weight:normal;white-space:normal;vertical-align:bottom}
 ${on} .dune-status th, ${on} .dune-status td {padding:calc(var(--mm) * 1) calc(var(--mm) * 1)}
 ${on} .dune-status td:first-child {white-space:normal}
 ${on} .dune .note.refused, ${on} .dune-build .note.refused, ${on} .dune-status .short {color:#ffb38a}
 `,
};

export const look = panelStyle("dune", DUNE_STYLE, text);
