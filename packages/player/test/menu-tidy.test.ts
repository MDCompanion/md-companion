// Menu tidy: the save state rows, Change game, Quit app (Android & PC program only),
// and the About page (menu and game list).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  APP_LICENCE,
  APP_NAME,
  APP_NO_GAMES,
  CLOSE_GAME_CONFIRM,
  MenuNav,
  PC_VERSION,
  QUIT_APP_CONFIRM,
  aboutHtml,
  aboutInfo,
  quitAction,
  saveStatesPageItems,
} from "../menu.ts";
import type { MenuItem } from "../menu.ts";
import { chooserPage } from "../chooser.ts";
import { controlsListPage, fastForwardHow } from "../controlpages.ts";
import { newKeyMap, newPadMap, titleHint } from "../controls.ts";
import type { PageView } from "../pagekit.ts";
import { pageFor as standalonePageFor } from "../../standalone/library.ts";

test("Save states sub-menu holds Save state, Load state, State slot, All states and Undo rows", () => {
  const items = saveStatesPageItems({
    slot: "3",
    slotWhen: (n) => (String(n) === "3" ? "Today 14:05" : null),
    slotThumb: (n) => (String(n) === "3" ? "/save/thumb3" : "none"),
    slotCount: 10,
    saveKey: "F5",
    loadKey: "F8",
    slotKeys: "F7 and Shift+F7",
    undoRows: [
      { id: "undoload", label: "Undo load state", kind: "action" },
      { id: "undosave", label: "Undo save state", kind: "action" },
    ],
  });
  assert.deepEqual(
    items.map((i) => i.id),
    ["save", "load", "slot", "states", "undoload", "undosave"],
  );
  assert.equal(items[0].label, "Save state");
  assert.equal(items[0].detail, "Slot 3");
  assert.equal(items[1].label, "Load state");
  assert.equal(items[2].kind, "choice");
  assert.equal(items[2].choices?.length, 10);
  assert.equal(items[2].choices?.[3].label, "3 · Today 14:05");
  assert.equal(items[3].kind, "page");
  assert.equal(items[3].label, "All states");

  // Navigating main -> Save states -> All states -> back -> back returns focus to Save states.
  const nav = new MenuNav();
  const main = [
    { id: "quicksave", label: "Quick save", kind: "action" as const },
    { id: "quickload", label: "Quick load", kind: "action" as const },
    { id: "savestates", label: "Save states", kind: "page" as const },
    { id: "display", label: "Display", kind: "page" as const },
  ];
  nav.open("main");
  nav.setFocus("savestates");
  nav.push("savestates");
  assert.equal(nav.page, "savestates");
  nav.setFocus("states");
  nav.push("states", "slot3");
  assert.equal(nav.page, "states");
  assert.equal(nav.back(), true);
  assert.equal(nav.page, "savestates");
  assert.equal(nav.focusIndex(items), 3);
  assert.equal(nav.back(), true);
  assert.equal(nav.page, "main");
  assert.equal(nav.focusIndex(main), 2);
});

test("Change game and Quit app ask with a short note; Quit app exists only on Android and the PC program", () => {
  assert.equal(CLOSE_GAME_CONFIRM.body, "Unsaved progress will be lost.");
  assert.match(CLOSE_GAME_CONFIRM.kept, /Exit state/);
  assert.equal(CLOSE_GAME_CONFIRM.title, "Change game?");
  assert.equal(CLOSE_GAME_CONFIRM.yes, "Change game");
  assert.equal(CLOSE_GAME_CONFIRM.no, "Cancel");
  assert.equal(QUIT_APP_CONFIRM.body, "Unsaved progress will be lost.");
  assert.equal(QUIT_APP_CONFIRM.yes, "Quit app");

  // Browser page: no bridge -> Quit app is left out.
  assert.equal(quitAction({}), null);

  // Android app bridge: calls quitApp().
  let androidQuit = 0;
  const qa = quitAction({ megadriveApp: { quitApp: () => androidQuit++ } });
  assert.ok(qa);
  qa();
  assert.equal(androidQuit, 1);

  // PC program (Electron) bridge: calls desktop.quit().
  let desktopQuit = 0;
  const qd = quitAction({ desktop: { quit: () => desktopQuit++ } });
  assert.ok(qd);
  qd();
  assert.equal(desktopQuit, 1);

  // The Game section (pages.ts) offers Resume and the save state rows (Save state, Load state, State
  // slot, All states: menu.ts); the leaving bar (pages.ts) Change game and Quit app; About is under
  // Help (infopages.ts). The menu's actions (menuactions.ts) ask before Change game.
  const powerSrc = readFileSync(new URL("../poweron.ts", import.meta.url), "utf8");
  const pagesSrc = readFileSync(new URL("../pages.ts", import.meta.url), "utf8");
  const infoSrc = readFileSync(new URL("../infopages.ts", import.meta.url), "utf8");
  const menuSrc = readFileSync(new URL("../menu.ts", import.meta.url), "utf8");
  const recordsSrc = readFileSync(new URL("../records.ts", import.meta.url), "utf8");
  const actionsSrc = readFileSync(new URL("../menuactions.ts", import.meta.url), "utf8");
  assert.match(pagesSrc, /const states = saveStatesPageItems\(/);
  assert.match(menuSrc, /id: "save",\s+label: "Save state"/);
  assert.match(menuSrc, /id: "load",\s+label: "Load state"/);
  assert.match(pagesSrc, /id: "resume", label: "Resume", kind: "action"/);
  assert.match(menuSrc, /SUBPAGES[^=]*= \{\s*states: "game"/);
  assert.match(infoSrc, /id: "about", label: "About", kind: "page"/);
  assert.match(pagesSrc, /id: "closegame",\s+label: "Change game"/);
  assert.match(pagesSrc, /id: "quitapp",\s+label: "Quit app"/);
  assert.match(actionsSrc, /ask\(\s*CLOSE_GAME_CONFIRM\.title/);
  // Leaving the game writes the save and both wide-view records (records.ts); a power cycle keeps the memory it has (poweron.ts).
  assert.match(
    recordsSrc,
    /const flushSaves = async \(\) => \{\s+await writesDone\(\);[^\n]*\s+await saveBattery\(\);\s+await syncViewCartridge\(\);\s+await syncViewRecord\(\);\s+await writesDone\(\);/,
  );
  assert.match(actionsSrc, /void flushSaves\(\)\.finally\(\(\) => quit\(\)\)/);
  assert.match(
    powerSrc,
    /state\.machine && state\.machine\.battery \? state\.machine\.battery\.slice\(\) : await readSave\("\/save\/battery"\)/,
  );
});

test("About shows the app name, Android or PC version, GPL version 3 and no-games note, in the menu and game list", () => {
  const android = aboutInfo({ megadriveApp: { appVersion: () => "0.25" }, desktop: { version: "1.0.0" } });
  assert.equal(android.name, APP_NAME);
  assert.equal(android.version, "0.25", "Android version wins when present");
  assert.match(android.licence, /General Public License.*version 3/i);
  assert.match(android.noGames, /No games are included/i);

  const desktop = aboutInfo({ desktop: { version: "0.4.0" } });
  assert.equal(desktop.version, "0.4.0");

  const fallback = aboutInfo({});
  assert.equal(fallback.version, PC_VERSION);
  assert.equal(fallback.licence, APP_LICENCE);
  assert.equal(fallback.noGames, APP_NO_GAMES);

  const html = aboutHtml(android);
  assert.ok(html.includes(APP_NAME));
  assert.ok(html.includes("0.25"));
  assert.ok(html.includes("GPLv3"));
  assert.ok(html.includes("LICENSE.txt") && html.includes("THIRD_PARTY.md"));
  assert.ok(html.includes("No games are included"));

  // Reachable from both the PC server chooser and the standalone game list (?about=1).
  const chooser = chooserPage([{ id: "a", title: "A", note: "" }]);
  assert.match(chooser, /data-about="1"/);
  assert.match(chooser, /Change game comes back here/);
  assert.deepEqual(standalonePageFor("?about=1", []), { kind: "about" });
});

test("the menu's sections are in the one order, Advanced last", async () => {
  const { SECTIONS } = await import("../menu.ts");
  assert.deepEqual(
    SECTIONS.map((s) => s.label),
    ["Game", "Display", "Controls", "Advanced"],
  );
});

test("a page's long text is a place of its own for the focus: above the rows, entered once per visit", () => {
  const rows = [
    { id: "controls", label: "Controls", kind: "page" },
    { id: "back", label: "Back", kind: "action" },
  ] as MenuItem[];
  const bar = [{ id: "closegame", label: "Change game", kind: "action" }] as MenuItem[];
  const nav = new MenuNav();
  nav.open("info");
  nav.push("help");
  assert.equal(nav.arriving(), true, "the first look at a page");
  assert.equal(nav.arriving(), false, "drawn again: no longer arriving");
  // Down the page: text, first row, last row, bar, and round to the text again.
  nav.zone = "text";
  assert.equal(nav.moveZone(rows, 1, false, bar, true), "rows");
  assert.equal(nav.focusIndex(rows), 0);
  assert.equal(nav.moveZone(rows, 1, false, bar, true), "rows");
  assert.equal(nav.focusIndex(rows), 1);
  assert.equal(nav.moveZone(rows, 1, false, bar, true), "bar");
  assert.equal(nav.moveZone(rows, 1, false, bar, true), "text");
  // Up from the first row is the text, not the bar.
  nav.zone = "rows";
  nav.setFocus("controls");
  assert.equal(nav.moveZone(rows, -1, false, bar, true), "text");
  // Without long text nothing changes: up from the first row is the bar.
  nav.zone = "rows";
  nav.setFocus("controls");
  assert.equal(nav.moveZone(rows, -1, false, bar), "bar");
  // A page gone into and come back from has been seen.
  nav.push("controls");
  nav.back();
  assert.equal(nav.arriving(), false);
});

test("Help and the list of controls describe the fast forward key for the mode chosen, by the key bound now", () => {
  assert.equal(fastForwardHow(false, "Tab"), "hold Tab to run fast, or press Shift+Tab to keep it on until pressed again");
  assert.equal(
    fastForwardHow(true, "F"),
    "each press of F steps the speed up (2x, 4x, 8x, 16x, then normal); a long press, or Shift+F, goes back to normal",
  );
  assert.doesNotMatch(fastForwardHow(true, "Tab"), /keep it on/, "on Steps, Shift goes back to normal: it never latches");
});

test("on a device whose controller is part of it, fast forward is described by its button and never by Shift", () => {
  assert.equal(fastForwardHow(false, "Tab", "the right shoulder"), "hold the right shoulder to run fast");
  assert.equal(
    fastForwardHow(true, "Tab", "the right shoulder"),
    "each press of the right shoulder steps the speed up (2x, 4x, 8x, 16x, then normal); a long press goes back to normal",
  );
  for (const steps of [false, true]) assert.doesNotMatch(fastForwardHow(steps, "Tab", "the right shoulder"), /Shift|Tab/);
});

test("on such a device, a cleared fast forward button sends the player to Shortcuts instead of naming a key", () => {
  for (const steps of [false, true]) {
    const text = fastForwardHow(steps, "Tab", "");
    assert.match(text, /^no button is set; pick one in Controls &gt; Shortcuts$/);
    assert.doesNotMatch(text, /Shift|Tab/);
  }
});

test("All controls never calls fast forward a hold in Steps mode, and hides both panel rows in a game without panels", () => {
  const keyMap = newKeyMap();
  const padMap = newPadMap();
  const was = (globalThis as { document?: unknown }).document;
  try {
    for (const defaults of ["handheld", "desktop"]) {
      (globalThis as { document?: unknown }).document = { documentElement: { dataset: { defaults } } };
      const view = {
        game: {},
        state: { companion: false },
        settings: { fastButton: "steps" },
        keyMap,
        padMap,
        keyOf: () => "Tab",
        padThe: (x: string) => x,
      };
      const html = controlsListPage("controls-list", view as unknown as PageView).body ?? "";
      const row = html.match(/Fast forward<.*?<\/tr>/)?.[0] ?? "";
      assert.ok(row, defaults);
      assert.doesNotMatch(row, /hold/, `${defaults}: ${row}`);
      assert.match(html, /each press of/, defaults);
      assert.doesNotMatch(html, /Panel left, right/, defaults);
    }
  } finally {
    (globalThis as { document?: unknown }).document = was;
  }
});

test("on a handheld, a title screen whose controller button was cleared points to Game buttons, never to a key", () => {
  const padMap = newPadMap();
  padMap.load(JSON.stringify({ Start: [""] }));
  const text = titleHint(["Start"], true, newKeyMap(), padMap, true);
  assert.doesNotMatch(text, /Enter|kbd/);
  assert.match(text, /Assign Start in Controls &gt; Game buttons/);
  assert.match(titleHint(["Start"], true, newKeyMap(), newPadMap(), true), /Press <kbd>Start<\/kbd> to begin/);
});
