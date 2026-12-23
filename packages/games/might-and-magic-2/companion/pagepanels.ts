// Might and Magic II's panels: the page host feeds views.ts (the same logic as the Node host's),
// and the panel surface (the Duo's bottom screen, the column beside the game on Android, or a
// second window on the PC) draws one of these at a time. Drawing is draw.ts, the same as the page
// beside the game on the PC.
//
// Laid out for touch: five tabs (Map, World,
// Fight, Notes, Party), sizes in layout units (`--mm`): body text 5, nothing smaller than 4,
// buttons 10 tall. Notes holds What's here with the skills check, the town board with the
// blacksmith's lists, the journal and the quest log; Party holds the members with their gear, the
// spell book and the hireling roster. The surface follows the game (PagePanels.follow): the map
// while walking, Fight in a fight, the town board at a town's service, Party at a rest
// (followScene); the Last time card lies over whichever panel is shown until Carry on. A panel that
// cannot take key focus cannot use the keyboard, so nothing here is typed:
//   - Map: tap a square for the way there and its number of steps; tap it again, or hold it, for
//     a short list of stock pins ("locked", "come back", "danger", "shop", "quest"). A pin is a
//     note on the square, kept with the automap; notes typed on the PC show the same way.
//   - every setting is a button that steps through its values (they start as the original game, but for the quest log, which starts at Seen);
//     the Automap setting's button gives way to Pin and Clear while a square is picked.
//   - Full layout (layout.ts; Off as the original game): the whole area under the automap, for
//     looking at only.
//   - Tap to walk (walk.ts; its setting is a button on the Map panel, Off as the original game):
//     in a town, "Walk there" for the picked square and "Walk" beside each service found on the
//     town board ask the game page to walk the party there with the game's own presses; one line
//     says where it is going or why it stopped, and Stop (or any button on the pad) ends it.
// A touch acts on release.

import type { PagePanel, PagePanels, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { changed } from "./panels/shared.ts";
import type { PanelAct } from "./panels/shared.ts";
import { drawMap, drawWorldPanel } from "./panels/map.ts";
import { drawFight, showBattle } from "./panels/fight.ts";
import { drawPlace, showTown } from "./panels/place.ts";
import { drawPartyPanel, showMembers } from "./panels/party.ts";
import { drawDashboard } from "./panels/dashboard.ts";
import type { Scene } from "../town.ts";
import { openCompanion } from "../views.ts";
import type { PageViews } from "../views.ts";
import { drawRecap } from "./draw.ts";
import { el } from "../../shared/dom.ts";
import { MM2_PANEL_STYLE } from "./panelstyle.ts";

/** How a panel is drawn: its root, the views, the room it has, and how it asks the game's logic for something. */
type Draw = (root: HTMLElement, views: PageViews, size: PanelSize, act: PanelAct) => void;

/** A fight the Battle tab shows (Foe details on, as the Node host's page asks). */
export const inFight = (v: PageViews): boolean => v.battle.on && v.battle.state !== "none";

/**
 * Following the game on the panel surface (PagePanels.follow). When the scene changes, the panel
 * that suits it is asked for until it has been drawn once: walking, the map; a fight (with Foe
 * details on), Fight; standing at a town's service, Notes on its Town half; a rest, Party. After a
 * fight the panel the player had before comes back, but only if the fight took the surface to Fight
 * and the player is still on it. Between changes nothing is asked, so a tab picked by hand stays
 * (the surface itself also waits a minute after a tab is picked by hand).
 */
export interface SceneFollow {
  scene: Scene;
  /** The panel asked for, until it is drawn. */
  pending: string | null;
  /** The panel shown when a fight took the surface to Fight. */
  back: string | null;
  /** True while a fight that moved the surface is on. */
  moved: boolean;
}
export const SCENE_PANEL: Record<Scene, string | null> = { none: null, walking: "map", town: "place", battle: "fight", rest: "party" };
export function followScene(state: SceneFollow, scene: Scene, fightShown: boolean, shown: string | null): string | null {
  if (scene !== state.scene) {
    const was = state.scene;
    state.scene = scene;
    if (scene === "battle") {
      state.pending = fightShown ? "fight" : null;
      state.moved = fightShown;
      state.back = fightShown && shown !== "fight" ? shown : null;
    } else if (was === "battle") {
      state.pending = state.moved && shown === "fight" ? (state.back ?? SCENE_PANEL[scene]) : null;
      state.moved = false;
      state.back = null;
    } else {
      state.pending = SCENE_PANEL[scene];
    }
  }
  return state.pending;
}
const following: SceneFollow = { scene: "none", pending: null, back: null, moved: false };
/** The panel on show (the one drawn last), for following the game. */
let shownPanel: string | null = null;
/** The Last time card closed on this page (its id), so it does not come back with the next drawing. */
let recapClosed = 0;

const drawnHere = new WeakMap<object, string>();
/** A surface draws every tab into one root: when it now draws another panel there, the player moved on, so the card closes as Carry on does. */
export function recapTabChange(root: object, id: string, v: PageViews): void {
  const before = drawnHere.get(root);
  drawnHere.set(root, id);
  if (before !== undefined && before !== id && v.recap.on) recapClosed = v.recap.id;
}

const panel = (id: string, title: string, draw: Draw): PagePanel<PageViews> => ({
  id,
  title,
  draw: (root, views, size, tools?: PanelTools) => {
    recapTabChange(root, id, views);
    shownPanel = id;
    if (following.pending === id) following.pending = null;
    const act: PanelAct = tools ? (action) => tools.act(action) : () => {};
    draw(root, views, size, act);
    // Every button is a real button and every list can take focus, so keys (and a pad the page maps
    // to keys) reach them as well as a touch: arrows then scroll the list in focus.
    for (const list of root.querySelectorAll<HTMLElement>(".scroll")) if (list.tabIndex < 0) list.tabIndex = 0;
    drawRecapOver(root, views);
  },
});

/** The Last time card over whatever panel is shown, until Carry on. */
function drawRecapOver(root: HTMLElement, v: PageViews): void {
  let over = root.querySelector<HTMLElement>(":scope > .recap");
  if (!v.recap || !v.recap.on || v.recap.id === recapClosed) {
    over?.remove();
    return;
  }
  if (!over) {
    over = el("div", "mm2 recap");
    if (!root.style.position) root.style.position = "relative";
    root.append(over);
  }
  const card = over;
  if (changed(card, v.recap)) {
    drawRecap(card, v.recap, () => {
      recapClosed = v.recap.id;
      card.remove();
    });
  }
}

const STYLE = `
  .mm2 { position: relative; display: flex; gap: calc(var(--mm) * 2); width: 100%; height: 100%; }
  .mm2.tall { flex-direction: column; }
  .mm2 canvas { flex: none; display: block; background: #0b0d12; image-rendering: pixelated; touch-action: none; }
  .mm2 .side { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: calc(var(--mm) * 1); overflow: hidden; }
  .mm2 .title { font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .mm2 .small, .mm2 .dim, .mm2 .more, .mm2 .warn, .mm2 .card div { font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); }
  .mm2 .small, .mm2 .dim, .mm2 .more { color: #9aa3b5; }
  .mm2 .warn, .mm2 .lack, .mm2 .hurt { color: #e0b15a; }
  .mm2 .ok, .mm2 .better { color: #7fd08f; }
  .mm2 .down, .mm2 .worse { color: #d07070; }
  .mm2 .grow { flex: 1; min-height: 0; overflow: hidden; }
  .mm2 .buttons { flex: none; display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 2); }
  .mm2 button { flex: 1; min-width: calc(var(--mm) * 12); min-height: calc(var(--mm) * 10); box-sizing: border-box; border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; font: inherit; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 4.4); padding: 0 calc(var(--mm) * 1); cursor: pointer; }
  .mm2 button.on { border-color: #6af; background: #182a44; color: #fff; }
  .mm2 button:disabled { color: #5d6577; cursor: default; }
  .mm2 [hidden] { display: none !important; }
  .mm2 .pins { position: absolute; inset: 0; display: grid; grid-template-columns: repeat(3, 1fr); grid-template-rows: auto; grid-auto-rows: 1fr; gap: calc(var(--mm) * 2); background: #141821; }
  .mm2 .pins .title { grid-column: 1 / -1; }
  .mm2 .pins button { font-size: calc(var(--mm) * 5); min-width: 0; }
  .mm2.list { flex-direction: column; }
  .mm2.dash { font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); gap: calc(var(--mm) * 0.5); }
  .mm2 .scroll { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; padding-right: calc(var(--mm) * 2); }
  .mm2 .title, .mm2 .buttons, .mm2 h2 { flex: none; }
  .mm2.world .title { white-space: normal; }
  .mm2 .line, .mm2 .card, .mm2 .member { padding: calc(var(--mm) * 1) 0; border-top: 1px solid #262c3a; }
  .mm2 .line.unseen { color: #a9b1c4; }
  .mm2 .member { display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: calc(var(--mm) * 2); }
  .mm2 .member b, .mm2 .card b { font-weight: 650; }
  .mm2 .more { grid-column: 1 / -1; }
  .mm2 .nums, .mm2 .hp { font-variant-numeric: tabular-nums; color: #c5cad6; }
  .mm2 summary { min-height: calc(var(--mm) * 10); display: flex; align-items: center; cursor: pointer; }
  .mm2 .item { display: inline-block; padding: calc(var(--mm) * 1.5) calc(var(--mm) * 1); text-decoration: underline dotted; cursor: pointer; }
  .mm2 .item.on { color: #7fd08f; }
  .mm2 h2 { margin: calc(var(--mm) * 2) 0 0; font-size: inherit; font-weight: 650; }
  .mm2.recap { position: absolute; inset: 0; z-index: 5; display: block; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; background: #141821; padding: calc(var(--mm) * 2); box-sizing: border-box; }
  .mm2.recap h2 { margin-top: 0; }
  .mm2.recap button { margin-top: calc(var(--mm) * 3); width: 100%; flex: none; }
  .mm2 .line .dim { display: block; }
  .mm2 .spells .line, .mm2 .town .line, .mm2 .hirelings .line { font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); }
  .mm2 .spells h2, .mm2 .town h2 { font-size: calc(var(--mm) * 4.5); }
  .mm2 .codexpane { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: calc(var(--mm) * 1); }
  .mm2 .codexpane[hidden] { display: none; }
  .mm2 .codexrow2 { flex-wrap: nowrap; }
  .mm2 .codexpane > button { flex: none; }
  .mm2 button.codexparty { flex: none; min-width: calc(var(--mm) * 18); }
  .mm2 .codexhead { flex: none; display: flex; align-items: center; gap: calc(var(--mm) * 2); }
  .mm2 .codexhead[hidden] { display: none; }
  .mm2 .codexhead button { flex: none; min-width: calc(var(--mm) * 18); }
  .mm2 .codexhead .ct { flex: 1; min-width: 0; font-size: calc(var(--mm) * 5.5); font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .mm2 .codexlist.grid { display: grid; grid-template-columns: 1fr 1fr; column-gap: calc(var(--mm) * 2); align-content: start; }
  .mm2 .codexlist.grid > .dim { grid-column: 1 / -1; }
  .mm2 button.codexsection { flex: none; min-width: calc(var(--mm) * 30); white-space: nowrap; font-size: calc(var(--mm) * 5); }
  .mm2 input.codexsearch { flex: 1; min-width: 0; box-sizing: border-box; min-height: calc(var(--mm) * 10); border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; font: inherit; font-size: calc(var(--mm) * 5); padding: 0 calc(var(--mm) * 2); }
  .mm2 .pagerow { flex: 1; min-height: 0; display: flex; gap: calc(var(--mm) * 1.5); }
  .mm2 .pagerow[hidden] { display: none; }
  .mm2 .pagerow > .scroll { flex: 1; min-width: 0; overflow: hidden; touch-action: none; padding-right: 0; }
  .mm2 .pager { flex: none; display: flex; flex-direction: column; justify-content: space-between; align-items: center; width: calc(var(--mm) * 10); }
  .mm2 .pager[hidden] { display: none; }
  .mm2 .pager button { flex: none; width: calc(var(--mm) * 10); min-width: 0; height: calc(var(--mm) * 10); padding: 0; font-size: calc(var(--mm) * 5); }
  .mm2 .pager button:disabled { opacity: 0.35; }
  .mm2 .pager .pgn { font-size: calc(var(--mm) * 4); color: #9aa3b5; font-variant-numeric: tabular-nums; }
  .mm2 button.codexentry { display: block; flex: none; width: 100%; min-width: 0; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin: 0 0 calc(var(--mm) * 1); font-size: calc(var(--mm) * 5); line-height: calc(var(--mm) * 6); padding: 0 calc(var(--mm) * 2); }
  .mm2 button.codexentry .es { font-size: calc(var(--mm) * 4); color: #9aa3b5; }
  .mm2 .codexdetail h2 { margin: 0 0 calc(var(--mm) * 1); font-size: calc(var(--mm) * 5.5); }
  .mm2 .codexdetail div, .mm2 .codexlist > .dim { font-size: calc(var(--mm) * 5); line-height: calc(var(--mm) * 6.4); padding: calc(var(--mm) * 0.5) 0; color: #dfe4ec; }
  .mm2 .line.haswalk { display: flex; align-items: center; gap: calc(var(--mm) * 2); }
  .mm2 .line.haswalk span { flex: 1; min-width: 0; }
  .mm2 button.walkbtn { flex: none; min-width: calc(var(--mm) * 16); }
  .mm2 .buttons button.wholerow { flex-basis: 100%; }
  .mm2.tall .buttons button.sharedrow { flex-basis: 40%; }
  .mm2 .walkline { flex: none; color: #dfe4ec; }
  .mm2 .walkline.stopped { color: #e0b15a; }
  .mm2 .walkline.arrived { color: #7fd08f; }
  .mm2 .walkrow { flex: none; display: flex; align-items: center; gap: calc(var(--mm) * 2); }
  .mm2 .walkrow .walkline { flex: 1; min-width: 0; }
`;

export const pagePanels: PagePanels<PageViews> = {
  oneScreenTabs: {},
  open: openCompanion,
  style: STYLE + MM2_PANEL_STYLE.css,
  displaySettings: [MM2_PANEL_STYLE.display],
  dress: (p) => MM2_PANEL_STYLE.wrap(p),
  follow(v) {
    const before = following.pending;
    const go = followScene(following, v.scene ?? "none", inFight(v), shownPanel);
    // A change of scene also picks the half of the panel that suits it.
    if (go && go !== before) {
      if (go === "fight") showBattle();
      if (go === "place") showTown();
      if (go === "party") showMembers();
    }
    return go;
  },
  panels: [
    MM2_PANEL_STYLE.wrap(panel("map", "Map", drawMap)),
    MM2_PANEL_STYLE.wrap(panel("world", "World", drawWorldPanel)),
    MM2_PANEL_STYLE.wrap(panel("fight", "Fight", drawFight)),
    MM2_PANEL_STYLE.wrap(panel("place", "Notes", drawPlace)),
    MM2_PANEL_STYLE.wrap(panel("party", "Party", drawPartyPanel)),
  ],
  // The bar left of the picture on one wide screen: figures only, outside the five tabs.
  margin: MM2_PANEL_STYLE.wrap({ id: "dashboard", title: "Dashboard", draw: drawDashboard }),
};
