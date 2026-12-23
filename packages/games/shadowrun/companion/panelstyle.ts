// "Second screen theme: Game / Standard" for Shadowrun (packages/games/shared/panelstyle.ts).
//
// Draws every panel in Shadowrun's character-screen look: green phosphor letters (#22CC22) on
// black inside the metallic bevelled frame, with steel-blue borders, dark terminal-green cards
// and amber highlights for goals, prices and section titles.

import { contrast } from "../../shared/gamestyle.ts";
import { panelStyle } from "../../shared/panelstyle.ts";
import type { PanelStyleText } from "../../shared/panelstyle.ts";
import { SHADOWRUN_STYLE, isGreenText } from "../gamestyle.ts";

export const SHADOWRUN_PANEL_TEXT: PanelStyleText = {
  bodyMm: 5,
  headMm: 6.2,
  heads: [
    ".sr-deck .sr-title",
    ".sr-member b",
    ".sr-navname b",
    ".sr-runner-head b",
    ".sr-book h3",
    ".sr-stock h3",
    ".sr-goal-title",
    ".sr-people li b",
  ],
  small: [
    ".sr-deck .sr-tag",
    ".sr-card .sr-legend",
    ".sr-goals-group",
    ".sr-goal-tag",
    ".sr-goal-acts .sr-goal-note",
    ".sr-runner-badge",
    ".sr-stock li small",
    ".sr-key",
  ],
  muted: [
    ".sr-dim",
    ".sr-where",
    ".sr-rows span:nth-child(odd)",
    ".sr-card.none",
    ".sr-card .sr-legend",
    ".sr-navname small",
    ".sr-sum",
    ".sr-people .where",
    ".sr-runner-ammo",
    ".sr-goal-body",
    ".sr-goal-acts .sr-goal-note",
    ".sr-goals-fold",
    ".sr-stock li small",
  ],
  buttons: [
    ".sr-deck button",
    ".sr-head button",
    ".sr-nav button",
    ".sr-log button",
    ".sr-goals-head button",
    ".sr-goal-acts button",
    ".sr-goals-off button",
  ],
  accept: (look) => look.back === "#000000" && isGreenText(look.text) && contrast(look.text, look.back) >= 4.5,
  extraCss: (on, surface) => `
  ${on} .sr-deck{color:var(--gs-text)}
  ${on} .sr-deck button{border-image-width:calc(var(--gs-step)*.9);color:var(--gs-text)}
  ${on} .sr-deck button[aria-pressed="true"]{color:var(--gs-amber)}
  ${on} .sr-deck .sr-title{color:var(--gs-white)}
  /* A 600-pixel column keeps full-size touch targets and a narrower type scale. */
  ${on} .sr-deck.skinny *, ${on} .sr-head.skinny *, ${on} .sr-goals.skinny *{font-size:var(--gs-small)}
  ${on} .sr-deck.skinny .sr-title, ${on} .sr-goals.skinny .sr-goal-title{font-size:var(--gs-body)}
  ${on} .sr-deck .sr-tag{color:var(--gs-steel)}
  /* Keep metallic button/tab bevels crisp without crowding 7 mm touch targets or tab titles. */
  ${on}, ${surface} { --gs-button-fw: calc(var(--gs-step) * 1.6); }
  ${surface} .pp-nav .pp-name, ${surface} .pp-tabs button, ${surface} .pp-list button, ${surface} .pp-back-game {
    border-image-width: calc(var(--gs-step) * 0.8);
    padding: calc(var(--gs-step) * 0.9) calc(var(--gs-step) * 1.6);
  }
  ${surface} .pp-title { font-size: var(--gs-body); color: var(--gs-text); }
  ${surface} .pp-tabs button { font-size: var(--gs-body); }
  /* Touch targets: 12 layout units (98 px, 7 mm on the Duo). */
  ${on} .sr-head button, ${on} .sr-nav button, ${on} .sr-log button, ${on} .sr-goals-head button, ${on} .sr-goal-acts button, ${on} .sr-goals-off button, ${on} .sr-goal-row, ${on} .sr-goals-fold {
    min-height: calc(var(--mm) * 12);
    height: auto;
    padding: calc(var(--mm) * 0.8) calc(var(--mm) * 2.4);
    font-size: var(--gs-body);
    line-height: 1.15;
  }
  ${on} .sr-goals.skinny button, ${on} .sr-head.skinny button{min-width:calc(var(--mm)*12);font-size:var(--gs-small);padding:calc(var(--mm)*.7) calc(var(--mm)*1.2)}
  ${on} .sr-head { min-height: calc(var(--mm) * 12); flex-wrap: wrap; }
  /* Headings, labels and figures in Shadowrun's terminal accents. */
  ${on} .sr-member b, ${on} .sr-navname b, ${on} .sr-runner-head b, ${on} .sr-people li b, ${on} .sr-goal-title { color: var(--gs-white, #eeeeee); }
  ${on} .sr-book h3, ${on} .sr-stock h3, ${on} .sr-people .role, ${on} .sr-runner-hire, ${on} .sr-goal.current .sr-goal-tag, ${on} .sr-goalbar b { color: var(--gs-amber, #eecc00); }
  ${on} .sr-rows span:nth-child(even), ${on} .sr-stock li b { color: var(--gs-white, #eeeeee); }
  ${on} .sr-bar { height: calc(var(--mm) * 7.2); background: var(--gs-screen, #002200); border: 1px solid var(--gs-steel, #6688aa); }
  ${on} .sr-bar em { line-height: calc(var(--mm) * 7.2); font-size: var(--gs-body); color: var(--gs-white, #eeeeee); }
  ${on} .sr-runner .sr-bar { height: calc(var(--mm) * 6.8); }
  ${on} .sr-runner .sr-bar em { line-height: calc(var(--mm) * 6.8); font-size: var(--gs-body); }
  ${on} .sr-member, ${on} .sr-people > li, ${on} .sr-stock li, ${on} .sr-runs li { border-top-color: var(--gs-steel, #6688aa); }
  ${on} .sr-goal, ${on} .sr-runner, ${on} .sr-goalbar { background: var(--gs-screen, #002200); border-color: var(--gs-steel, #6688aa); }
  ${on} .sr-goal.current { border-color: var(--gs-amber, #eecc00); }
  ${on} .sr-goal-hint { border-left-color: var(--gs-amber, #eecc00); background: var(--gs-back); color: var(--gs-white, #eeeeee); }
  ${on} .sr-goal-row { color: var(--gs-text); }
  ${on} .sr-goalbar { color: var(--gs-text); min-height: calc(var(--mm) * 12); padding: calc(var(--mm) * 1) calc(var(--mm) * 1.5); }
  ${on} .sr-goalbar.fresh { border-color: var(--gs-text); color: var(--gs-white, #eeeeee); }
  ${on} .sr-goalbar.fresh b { color: var(--gs-text); }
  ${on} .sr-runner.danger, ${on} .sr-danger { border-color: var(--gs-red, #cc0000); background: #220000; color: var(--gs-white, #eeeeee); }
  ${on} .sr-runner-badge { background: var(--gs-red, #cc0000); color: var(--gs-white, #eeeeee); }
  ${on} .sr-chart, ${on} .sr-map { background: var(--gs-back); border: 1px solid var(--gs-steel, #6688aa); }
  ${on} .sr-places, ${on} .sr-people ul, ${on} .sr-clues p, ${on} .sr-runner-weapon, ${on} .sr-card, ${on} .sr-stock li { color: var(--gs-text); }
  ${on} .sr-places { columns: 1; }
  ${on} .sr-stock li { gap: calc(var(--mm) * 1.5); line-height: 1.3; padding: calc(var(--mm) * 0.5) 0; }
  ${on} .sr-stock li span { white-space: normal; }
  ${on} .sr-book.small .sr-people .offers, ${on} .sr-book.small .sr-clues p { white-space: normal; }
  ${on} .sr-runs li { white-space: normal; line-height: 1.25; }
  ${on} .sr-key b.n { color: var(--gs-amber, #eecc00); }
  ${on} .sr-runs li .paid { color: var(--gs-text); }
  ${on} .sr-runs li .unpaid { color: var(--gs-red, #cc0000); }
  ${on} .sr-runs li .open { color: var(--gs-amber, #eecc00); }
  `,
};

export const SHADOWRUN_PANEL_STYLE = panelStyle("shadowrun", SHADOWRUN_STYLE, SHADOWRUN_PANEL_TEXT);
