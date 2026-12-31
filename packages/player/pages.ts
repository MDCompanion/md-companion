// The menu's pages: what each one shows (its rows, values and lines of help), built afresh from
// what the player holds now each time the menu draws. What a row does when chosen is mountPlayer's
// (runItem); what the menu is made of is menu.ts. The menu is four sections (menu.ts, SECTIONS),
// as tabs along its top, with a few pages one step in (SUBPAGES), and the leaving bar at the foot
// of every page; a game's own rows sit at the end of the page they belong to, under the game's
// name. This file picks the page by its id and holds the Game section and the leaving bar; the
// others are in savepages.ts, settingpages.ts, controlpages.ts and infopages.ts, and what they
// share in pagekit.ts.

import { autoToContinue } from "./autosave.ts";
import { OFF_ON, VOLUME } from "./choices.ts";
import { quitAction, savedWhen, saveStatesPageItems } from "./menu.ts";
import type { MenuItem, MenuPage } from "./menu.ts";
import { pageHelpers } from "./pagekit.ts";
import type { PageView } from "./pagekit.ts";
import { allStatesPage, slotPage, autosavesPage } from "./savepages.ts";
import { controlsTable, keyLabel, SLOT_KEY } from "./controls.ts";
import { controllerFirst } from "./touch.ts";
import { SLOT_COUNT } from "./states.ts";
import { displayPage, tweaksPage, speedRow, speedPage, secondPage, tweaksRow } from "./settingpages.ts";
import { layoutPage } from "./layoutpage.ts";
import { controlsPage, bindingsPage, controlsListPage, helpPage, welcomePage } from "./controlpages.ts";
import { infoPage, reportPage, aboutPage, confirmPage } from "./infopages.ts";
import { foldersPage } from "./folders.ts";

export { esc, kbd } from "./pagekit.ts";
export type { PageView } from "./pagekit.ts";

/**
 * The page of the menu with this id, as it stands now, with the leaving bar at its foot (all but
 * a question and the welcome). An id that is no page now (an old section's) gives the page its
 * rows are on; any other gives Game.
 */
export function menuPage(id: string, v: PageView): MenuPage {
  const page = pageById(id, v);
  return page.id === "confirm" || page.id === "welcome" ? page : { ...page, leave: leaveRows(v) };
}

function pageById(id: string, v: PageView): MenuPage {
  if (id === "states") return allStatesPage(id, v);
  if (id === "slotpage") return slotPage(id, v);
  if (id === "speed") return speedPage(id, v);
  if (id === "autos") return autosavesPage(id, v);
  if (id === "display" || id === "view") return displayPage("display", v);
  if (id === "single") return { id, title: "Single screen", items: pageHelpers(v).extraRows("single") };
  if (id === "second") return secondPage(id, v);
  if (id === "layout") return layoutPage(id, v);
  if (id === "house") return tweaksPage(id, v);
  if (id === "controls") return controlsPage(id, v);
  if (id === "controls-game" || id === "controls-player") return bindingsPage(id, v);
  if (id === "controls-list") return controlsListPage(id, v);
  if (id === "help") return helpPage(id, v);
  if (id === "welcome") return welcomePage(id, v);
  if (id === "info" || id === "advanced") return infoPage("info", v);
  if (id === "report") return reportPage(id, v);
  if (id === "about") return aboutPage(id);
  if (id === "folders") return foldersPage(id, v);
  if (id === "confirm" && v.asking) return confirmPage(id, v.asking);
  return gamePage(v);
}

/**
 * The leaving bar: Change game (back to the list of games) where there is a list, and Quit app
 * where the app can close itself. Both ask first.
 */
export function leaveRows(v: PageView): MenuItem[] {
  const rows: MenuItem[] = [];
  if (v.place.canChangeGame)
    rows.push({
      id: "closegame",
      label: "Change game",
      kind: "action",
      warn: true,
      hint: "Back to the game list.",
    });
  if (quitAction())
    rows.push({
      id: "quitapp",
      label: "Quit app",
      kind: "action",
      warn: true,
      hint: "Close the app.",
    });
  return rows;
}

/**
 * The Game section: what a player opens the menu for, in the order of other emulators' quick
 * menus. Resume; the save states (with Undo when there is one); Speed and rewind (a page), Volume,
 * Reset and Tweaks (a page), all without scrolling on a 720-line window and the Duo's top screen
 * (packages/games/test/menu-sections.test.ts sums the heights); the game's own row last.
 */
function gamePage(v: PageView): MenuPage {
  const { game, place, settings, atTitle, slotWhen, autos, keyOf, slowWatch, keyMap, padMap } = v;
  const { choice, underGame, slotThumb, undoRows } = pageHelpers(v);
  const items: MenuItem[] = [{ id: "resume", label: "Resume", kind: "action", hint: "Back to the game." }];
  // On the title screen, with an autosave there, the obvious thing to do is to carry on.
  const last = autoToContinue(autos);
  if (atTitle() && last) {
    items.push({
      id: "continue",
      label: "Continue from autosave",
      kind: "action",
      detail: savedWhen(last.savedAt, new Date()),
      thumb: last.thumb ? `/save/autothumb${last.auto}?t=${last.savedAt}` : "",
      hint: "Load the latest autosave.",
    });
  }
  // A handheld names the controller's way, never a key.
  const padWays = controllerFirst() ? controlsTable(keyMap, padMap).player : null;
  const padWay = (what: string) => padWays?.find((r) => r.what === what)?.pad ?? "";
  const states = saveStatesPageItems({
    slot: settings.slot,
    slotWhen,
    slotThumb,
    slotCount: SLOT_COUNT,
    saveKey: padWays ? padWay("Save state") : keyOf("save"),
    loadKey: padWays ? padWay("Load state") : keyOf("load"),
    slotKeys: padWays ? padWay("State slot") : `${keyLabel(SLOT_KEY)} and Shift+${keyLabel(SLOT_KEY)}`,
    // One Undo row, for the last load or save; using it shows the other's, if there is one.
    undoRows: undoRows(true),
  });
  items.push(
    { ...states[0], group: "Save states" },
    ...states.slice(1),
    { ...speedRow(v), group: "Play" },
    choice(
      "volume",
      "Volume",
      VOLUME,
      quitAction()
        ? "The game's music and effects."
        : "The game's music and effects. Sound starts with your first button press, key press or tap.",
    ),
    {
      id: "reset",
      label: "Reset game",
      kind: "action",
      hint: "Restart and lose unsaved progress. Saves and states stay intact.",
    },
    tweaksRow(v),
    // Only for a game module that can tell when the player is needed.
    ...underGame(game.slowDown && slowWatch ? [choice("slowdown", game.slowDown.label, OFF_ON, game.slowDown.hint)] : []),
  );
  return { id: "game", title: place.title ?? game.title, items };
}
