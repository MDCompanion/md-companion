// "Second screen theme: Game / Standard" for Ecco the Dolphin (packages/games/shared/panelstyle.ts):
// the game's capitals-and-digits font in crisp white on deep ocean blue, with ocean-blue borders
// and Ecco's own air-meter blue and silver-lavender health bar.

import { panelStyle } from "../../shared/panelstyle.ts";
import type { PanelStyleText } from "../../shared/panelstyle.ts";
import { ECCO_STYLE } from "../gamestyle.ts";

// Sizes for the Duo's bottom screen (1280 x 960): body, tabs and buttons at Size 4 (40 px),
// level heading and air/health percentages at Size 5 (50 px), map note at Size 3 (30 px).
export const ECCO_PANEL_TEXT: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".eccos .level", ".eccos .pc"],
  small: [".eccomap .note"],
  muted: [".eccomap .note", ".eccos .note"],
  buttons: [],
  extraCss: (on, surface) => `
  ${on} .eccos, ${on} .eccomap, ${surface} .pp-nav, ${surface} .pp-nav button, ${on} .kit button { text-transform: uppercase; }
  ${on} .eccos { color: var(--gs-text); line-height: 1.25; gap: calc(var(--mm) * 4); }
  ${on} .eccos .level { font-weight: normal; line-height: 1.25; }
  ${on} .eccos .row { grid-template-columns: 6.5ch minmax(calc(var(--mm) * 6), 1fr) 5.5ch; gap: calc(var(--mm) * 2.5); }
  ${on} .eccos .pc { font-size: var(--gs-head); line-height: 1.2; }
  ${on} .eccos .bar { height: calc(var(--mm) * 7); border: 2px solid var(--gs-border); border-radius: 0; background: var(--gs-deep); }
  ${on} .eccos .air .fill { background: var(--gs-air); }
  ${on} .eccos .health .fill { background: var(--gs-health); }
  ${on} .eccos .low .fill { background: #ff6a5a; }
  ${on} .eccomap .note, ${on} .eccos .note { color: var(--gs-muted); line-height: 1.25; }
  ${on} .swim .track { border-color:var(--gs-border); background:var(--gs-deep); }
  ${on} .swim .air:not(.low) .fill { background:var(--gs-air); }
  ${on} .swim .health:not(.low) .fill { background:var(--gs-health); }
  ${on} .swim .actions button { background:var(--gs-deep); border-color:var(--gs-border); }
  ${on} .swim .actions button[aria-pressed=true] { border-color:var(--gs-text); }
  ${on} .swim .readout span, ${on} .swim .heading span, ${on} .swim .advice { font-size:var(--gs-small); }
  /* No nine-slice frame in the game: use crisp ocean-blue borders on buttons and the tab bar. */
  ${on} .kit button { border: 2px solid var(--gs-border); border-image: none; background: var(--gs-deep); }
  ${surface} .pp-nav { border-top: 2px solid var(--gs-border); border-image: none; background: var(--gs-deep); }
  ${surface} .pp-nav button { border: 2px solid var(--gs-border); border-image: none; background: var(--gs-back); }`,
};

export const ECCO_PANEL_STYLE = panelStyle("ecco-the-dolphin", ECCO_STYLE, ECCO_PANEL_TEXT);
