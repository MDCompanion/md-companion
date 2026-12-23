// The menu's sections (packages/player/menu.ts SECTIONS) and the pages one step in (SUBPAGES):
// four sections in one order; every game's own rows land in the page they belong to, once, under
// the game's name; the leaving bar is on every page; the menu always opens on Game with Resume in
// focus; old page ids still land somewhere; and a game's own setting defaults give way to the
// player's choice.

import { test } from "node:test";
import assert from "node:assert/strict";
import { layerSettings } from "../../standalone/overlayer.ts";
import { ALL_GAMES } from "../index.ts";
import {
  isSection,
  MenuNav,
  OVER_PAUSE_KEY,
  OVER_TABS_KEY,
  PANELS_PLACE,
  SECOND_SCREEN_KEY,
  SECTIONS,
  stepSection,
  SUBPAGES,
} from "../../player/menu.ts";
import type { MenuPage } from "../../player/menu.ts";
import { menuControl } from "../../player/menucontrol.ts";
import type { MenuItem } from "../../player/menu.ts";
import { readFileSync } from "node:fs";
import { menuPage } from "../../player/pages.ts";
import type { PageView } from "../../player/pages.ts";
import { playerSettings } from "../../player/settings.ts";
import { tweakRows } from "../../player/tweaks.ts";
import { Keymap } from "../../player/keymap.ts";
import type { GameModule } from "../../machine/src/game.ts";
import type { ExtraSetting } from "../../player/types.ts";
import type { LayoutId } from "../../player/layouts.ts";

// The Display section reads whether the page is in full screen.
(globalThis as { document?: unknown }).document ??= { fullscreenElement: null };

const choice = (key: string, page: ExtraSetting["page"], stored?: string): ExtraSetting => ({
  key,
  page,
  stored,
  label: key,
  choices: [
    { value: "a", label: "A" },
    { value: "b", label: "B" },
  ],
  normal: "a",
  hint: () => "",
  changed: () => {},
});

/** What the pages read, for one game: every door a game's rows come in by is open. */
function viewOf(game: GameModule, extra: ExtraSetting[] = [], wideView: object | null = null, companion = false): PageView {
  return {
    game,
    place: { canChangeGame: true },
    state: { wideView, companion },
    settings: { slot: "0", companion: "hidden" },
    extraSettings: extra,
    viewChoices: [],
    wideAvailable: !!wideView,
    hasWorldMap: () => !!wideView,
    houseRules: game.houseRules ?? [],
    houseRefused: new Map(),
    slowWatch: {},
    menuSession: {},
    quickView: null,
    present: null,
    presentMode: () => "css",
    report: {},
    asking: null,
    atTitle: () => false,
    canOpenWindow: () => true,
    slots: [],
    slotWhen: () => null,
    undo: { latest: () => null, canUndoLoad: false, canUndoSave: false },
    autos: [],
    exitInfo: { savedAt: null },
    autosaveOk: true,
    keyMap: new Keymap({}),
    padMap: new Keymap({}),
    keyOf: () => "F5",
    padThe: (label: string) => label,
    bindRow: () => ({ id: "", label: "", kind: "action" }),
  } as unknown as PageView;
}

const sections = (v: PageView): MenuPage[] =>
  [...SECTIONS, ...Object.keys(SUBPAGES).map((value) => ({ value }))].map((s) => menuPage(s.value, v));
/** The page each row id is in: every id once. */
function placeOf(pages: MenuPage[]): Map<string, string> {
  const at = new Map<string, string>();
  for (const page of pages)
    for (const item of page.items) {
      assert.ok(!at.has(item.id), `${item.id} is in ${at.get(item.id)} and ${page.id}`);
      at.set(item.id, page.id);
    }
  return at;
}

test("four sections in a fixed order, stepped round the ends; Save states and Tweaks under Game, Second screen under Display", () => {
  assert.deepEqual(
    SECTIONS.map((s) => s.label),
    ["Game", "Display", "Controls", "Advanced"],
  );
  assert.equal(stepSection("game", -1), "info");
  assert.equal(stepSection("info", 1), "game");
  assert.equal(stepSection("game", 1), "display");
  assert.ok(isSection("game") && !isSection("house") && !isSection("states") && !isSection(null));
  assert.deepEqual(SUBPAGES, {
    states: "game",
    speed: "game",
    house: "game",
    second: "display",
    single: "display",
    layout: "display",
    folders: "info",
  });
  const v = viewOf({ id: "x", title: "Some Game" } as GameModule, [], null, true);
  const game = menuPage("game", v).items.map((i) => i.id);
  assert.ok(game.includes("states") && game.includes("house"), "All states and Tweaks are rows of Game");
  assert.ok(
    menuPage("display", v).items.some((i) => i.id === "second" && i.kind === "page"),
    "Second screen is a row of Display",
  );
});

/**
 * The Game page's height, summed from packages/player/style.ts (every box is border-box). The CSS
 * lines it reads are asserted below, so a change to them fails here until the sums are redone.
 * Text lines are taken at 1.33 times the font size, more than system fonts need.
 */
function gameFit(items: MenuItem[], width: number, height: number): { rows: number; room: number } {
  const line = 1.33;
  if (height <= 520) {
    // Font 15 px. Rows 2.1em; a choice row's arrows 38 px tall (max(38px, 1.7em)) plus 3 px padding and
    // a 1 px border each side; a picture 2.5em; headings and the list of buttons not shown.
    const font = 15;
    const row = (i: MenuItem) => Math.max(2.1 * font, (i.kind === "choice" ? 38 : i.thumb !== undefined ? 2.5 * font : line * font) + 8);
    const hint = 2 + Math.max(2.6 * 0.85 * font, 2 * line * 0.85 * font + 3);
    // Card padding 4 and border 1 (each side), head 36 (tabs and close 2.1em, padding 2 + 2), bar 3 + 2.1em.
    const room = height - (8 + 2 + 36 + hint + 3 + 2.1 * font);
    return { rows: items.reduce((sum, i) => sum + row(i), 0), room };
  }
  // A 720-line window: font 16 px (clamp(16px, 1.55vmin, 22px)), rows max(40px, 2.5em), headings
  // 0.78em with 0.6em above and 0.2em below.
  const font = Math.min(22, Math.max(16, 0.0155 * Math.min(width, height)));
  const row = (i: MenuItem) =>
    Math.max(
      40,
      2.5 * font,
      (i.kind === "choice" ? Math.max(38, i.thumb !== undefined ? 2.5 * font : 0) : i.thumb !== undefined ? 2.5 * font : line * font) + 8,
    );
  const heading = 0.78 * font * (0.6 + 0.2 + line);
  const hint = 8 + Math.max(2.6 * 0.85 * font, 2 * line * 0.85 * font + 9);
  // The list of buttons: one line of keys, 0.78em, padding 6 + 4, a key 0.86em high plus 3 px of border.
  const legend = 10 + Math.max(line * 0.78 * font, line * 0.86 * 0.78 * font + 3);
  // Overlay padding 12 and card padding 10 and border 1 (each side), head max(48, 40 + 10), bar 8 + 40.
  const room = height - (24 + 20 + 2 + Math.max(48, 40 + 10) + hint + 48 + legend);
  return { rows: items.reduce((sum, i) => sum + row(i) + (i.group ? heading : 0), 0), room };
}

test("the Game page shows Resume to Tweaks without scrolling on the Duo's top screen (833 x 469) and in a 1280 x 720 window", (t) => {
  const css = readFileSync(new URL("../../player/style.ts", import.meta.url), "utf8");
  for (const rule of [
    ".sfp-card { font-size: clamp(16px, 1.55vmin, 22px);",
    ".sfp-item { display: flex; align-items: center; gap: 10px; min-height: max(46px, 2.9em); padding: 3px 12px; border-radius: 9px; border: 1px solid transparent;",
    ".sfp-arrow { width: max(36px, 1.6em); height: max(38px, 1.7em);",
    ".sfp-thumb { width: 4em; height: 2.5em;",
    ".sfp-hintline { min-height: 3.4em; padding: 8px 12px 0; margin-top: 8px; border-top: 1px solid #232838; color: #8f97a8; font-size: 0.85em; }",
    ".sfp-group { display: flex; align-items: flex-end; gap: 10px; padding: 0.9em 12px 0.2em; color: #7f8799; font-size: 0.78em;",
    ".sfp-legend { display: flex; flex-wrap: wrap; gap: 4px 16px; padding: 6px 12px 4px; color: #7f8799; font-size: 0.78em; }",
    ".sfp-head { display: flex; align-items: center; gap: 4px; padding: 2px 4px 8px; min-height: 48px; }",
    ".sfp-leave { flex: none; display: flex; gap: 8px; padding-top: 8px; }",
    ".sfp-overlay { position: fixed; inset: 0; z-index: 1000; background: #05070cc4; display: flex; align-items: center; justify-content: center; padding: 12px; }",
    "@media (max-height: 800px) { .sfp-item, .sfp-tab, .sfp-leavebtn { min-height: max(40px, 2.5em); } .sfp-group { padding-top: 0.6em; } .sfp-hintline { min-height: 2.6em; } }",
    "@media (max-height: 520px) { .sfp-overlay { padding: 0 6px; } .sfp-card { font-size: 15px; padding: 4px; } .sfp-head { min-height: 36px; padding-bottom: 2px; } .sfp-back { width: 2.1em; height: 2.1em; } .sfp-item, .sfp-tab, .sfp-leavebtn { min-height: 2.1em; } .sfp-leave { padding-top: 3px; } .sfp-hintline { min-height: 2.6em; padding-top: 2px; margin-top: 2px; } .sfp-group:not(.sfp-bindgroup), .sfp-legend { display: none; } }",
  ])
    assert.ok(css.includes(rule), `style.ts no longer has: ${rule}`);
  // The most the page holds above the leaving bar in play: an Undo row, a Tweaks row, the game's own row after it.
  const game = {
    id: "x",
    title: "Some Game",
    houseRules: [{ id: "a", label: "A", hint: "" }],
    slowDown: { label: "Slow", hint: "" },
  } as unknown as GameModule;
  const undo = { latest: () => "save", canUndoLoad: true, canUndoSave: true };
  const items = menuPage("game", { ...viewOf(game), undo } as unknown as PageView).items;
  const upToTweaks = items.slice(0, items.findIndex((i) => i.id === "house") + 1);
  assert.deepEqual(
    upToTweaks.map((i) => i.id),
    ["resume", "save", "load", "slot", "states", "undosave", "speed", "volume", "reset", "house"],
  );
  for (const [w, h] of [
    [833, 469],
    [1280, 720],
  ]) {
    const fit = gameFit(upToTweaks, w, h);
    t.diagnostic(`${w} x ${h}: Resume to Tweaks ${fit.rows.toFixed(1)} px of ${fit.room.toFixed(1)}`);
    assert.ok(fit.rows <= fit.room, `${w} x ${h}: Resume to Tweaks needs ${fit.rows.toFixed(1)} px, the list has ${fit.room.toFixed(1)}`);
  }
});

test("old page ids still land where their rows are now", () => {
  const v = viewOf({ id: "x", title: "Some Game" } as GameModule, [choice("x.way", "advanced")]);
  const lands: Record<string, string> = {
    savestates: "game",
    view: "display",
    advanced: "info",
    house: "house",
    second: "second",
    states: "states",
    speed: "speed",
    controls: "controls",
  };
  for (const [id, page] of Object.entries(lands)) assert.equal(menuPage(id, v).id, page, id);
  // A sub-page sits one step into its section.
  for (const sub of ["house", "states", "speed"]) assert.equal(SUBPAGES[sub], "game", sub);
  assert.equal(SUBPAGES.second, "display");
  assert.ok(
    menuPage("advanced", v).items.some((i) => i.id === "x.way"),
    "a row the page around the player puts on its old page is still shown",
  );
});

test("Game: Resume, the save states with one Undo, then Speed and rewind, Volume, Reset game and Tweaks; the console under Advanced", () => {
  const game = { id: "x", title: "Some Game", houseRules: [{ id: "a", label: "A", hint: "" }] } as unknown as GameModule;
  const v = viewOf(game);
  const page = menuPage("game", v);
  const ids = page.items.map((i) => i.id);
  assert.deepEqual(ids, ["resume", "save", "load", "slot", "states", "speed", "volume", "reset", "house"]);
  assert.deepEqual(
    page.items.filter((i) => i.group).map((i) => `${i.id}:${i.group}`),
    ["save:Save states", "speed:Play"],
  );
  // Speed and rewind is a page: the hold buttons' settings, game speed, and skipping the opening where the game can.
  assert.equal(page.items.find((i) => i.id === "speed")?.kind, "page");
  assert.deepEqual(
    menuPage("speed", v).items.map((i) => i.id),
    ["rewind", "gameSpeed", "fastButton", "fastSpeed"],
  );
  assert.deepEqual(
    menuPage("speed", viewOf({ ...game, titleReady: () => true } as GameModule)).items.map((i) => i.id),
    ["rewind", "gameSpeed", "fastButton", "fastSpeed", "skipOpening"],
  );
  // The console's rows head their own group in Advanced, after Help and About.
  assert.deepEqual(
    menuPage("info", v)
      .items.slice(0, 4)
      .map((i) => `${i.id}:${i.group ?? ""}`),
    ["help:", "about:", "console:Console", "cpuSpeed:"],
  );
  // One Undo row after the slot rows, for the last load or save, only while there is something to put back.
  const undo = { latest: () => "load", canUndoLoad: true, canUndoSave: true };
  const withUndo = menuPage("game", { ...v, undo } as unknown as PageView).items.map((i) => i.id);
  assert.deepEqual(withUndo.slice(1, 7), ["save", "load", "slot", "states", "undoload", "speed"]);
  const afterSave = { latest: () => "save", canUndoLoad: true, canUndoSave: true };
  assert.ok(menuPage("game", { ...v, undo: afterSave } as unknown as PageView).items.some((i) => i.id === "undosave"));
  // A game with no Tweaks: the row stays, greyed, and says so.
  const none = menuPage("game", viewOf({ id: "y", title: "Y" } as GameModule)).items.find((i) => i.id === "house")!;
  assert.equal(none.disabled, true);
  assert.equal(none.detail, "None yet");
  // Start with one empty choice. Check every intermediate gallery as the player fills the twelve slots.
  const saved: string[] = [];
  v.slotWhen = (slot) => (v.slots[Number(slot)] ? "Today 10:40" : null);
  for (let slot = 0; slot < 12; slot++) {
    const gallery = menuPage("states", v).items;
    assert.deepEqual(
      gallery.map((i) => i.id),
      [...saved, `slot${slot}`, "exitstate", "autos", "exitsave", "exitload", "savesio"],
    );
    assert.equal(gallery[slot].detail, "Empty");
    v.slots.push({ slot, savedAt: slot + 1, thumb: true });
    saved.push(`slot${slot}`);
  }
  // All states holds the twelve slots, the Exit state, Autosave, the Exit state's settings and export.
  const all = menuPage("states", v).items.map((i) => i.id);
  assert.deepEqual(all.slice(0, 12), saved);
  assert.deepEqual(all.slice(12), ["exitstate", "autos", "exitsave", "exitload", "savesio"]);
});

test("the leaving bar: Change game, and Quit app where the app can close, on every page of the menu but a question", () => {
  const v = viewOf(
    { id: "x", title: "Some Game", houseRules: [{ id: "a", label: "A", hint: "" }] } as unknown as GameModule,
    [],
    null,
    true,
  );
  const pages = [
    ...SECTIONS.map((s) => s.value),
    ...Object.keys(SUBPAGES),
    "autos",
    "slotpage",
    "controls-game",
    "controls-list",
    "help",
    "about",
    "report",
  ];
  for (const id of pages)
    assert.deepEqual(
      menuPage(id, v).leave?.map((b) => b.label),
      ["Change game"],
      id,
    );
  const scope = globalThis as { megadriveApp?: unknown };
  scope.megadriveApp = { quitApp: () => {} };
  try {
    for (const id of pages)
      assert.deepEqual(
        menuPage(id, v).leave?.map((b) => b.id),
        ["closegame", "quitapp"],
        id,
      );
  } finally {
    delete scope.megadriveApp;
  }
  assert.equal(menuPage("welcome", v).leave, undefined, "the welcome has only Start playing");
  // No list of games and no way to close (a page with one game in a browser): no bar.
  assert.deepEqual(menuPage("game", { ...v, place: { canChangeGame: false } } as PageView).leave, []);
  // Leaving is in no section's rows.
  for (const page of sections(v)) assert.ok(!page.items.some((i) => i.id === "closegame" || i.id === "quitapp"), page.id);
});

/** The menu as the page works it, with a card that draws nothing: keys in, where the focus is out. */
function workedMenu(extra: ExtraSetting[] = []) {
  const game = { id: "x", title: "Some Game", houseRules: [{ id: "a", label: "A", hint: "" }] } as unknown as GameModule;
  const v = viewOf(game, extra, null, true);
  for (const e of extra) v.settings[e.key] = e.normal;
  let click: (e: object) => void;
  const el = () =>
    ({
      classList: { toggle: () => {} },
      hidden: true,
      innerHTML: "",
      focus: () => {},
      addEventListener: () => {},
      querySelector: () => null,
      querySelectorAll: () => [],
    }) as unknown as HTMLElement;
  const nav = new MenuNav();
  const ran: string[] = [];
  const control: ReturnType<typeof menuControl> = menuControl({
    game,
    place: v.place,
    state: { superseded: false, rewinding: false } as PageView["state"],
    input: { device: "keys", rebinding: null } as unknown as Parameters<typeof menuControl>[0]["input"],
    settings: v.settings,
    houseRules: v.houseRules,
    keyMap: v.keyMap,
    padMap: v.padMap,
    keepMaps: () => {},
    nav,
    card: Object.assign(el(), {
      addEventListener(type: string, fn: (e: object) => void) {
        if (type === "click") click = fn;
      },
    }),
    overlay: el(),
    pageView: () => v,
    runItem: (id) => {
      ran.push(id);
      // As the player does: these close the menu and go back to the game.
      if (id === "resume" || id === "load" || id === "save") control.closeMenu();
    },
    setSetting: (key, value) => {
      v.settings[key] = value;
    },
    chooseSlot: (slot) => {
      v.settings.slot = slot;
    },
    finishRewind: () => {},
    autosave: () => {},
    atTitle: () => false,
    autos: () => [],
    refreshSlots: async () => {},
    releaseHeld: () => {},
    swallowHeld: () => {},
    showBadge: () => {},
    remember: () => {},
    focusPicture: () => {},
    wake: () => {},
    loadPictures: () => {},
    log: () => {},
  });
  const focused = () => {
    if (nav.zone === "tabs") return `tab:${nav.page}`;
    if (nav.zone === "bar") return `bar:${nav.barFocus}`;
    const items = menuPage(nav.page!, v).items;
    return items[nav.focusIndex(items)]?.id;
  };
  const press = (...actions: Parameters<typeof control.menuInput>[0][]) => {
    for (const a of actions) control.menuInput(a);
  };
  const open = () => {
    control.openMenu("main");
    return `${nav.page}:${nav.depth}:${focused()}`;
  };
  const tap = (index: number) => click({ target: { closest: (s: string) => (s === ".sfp-item" ? { dataset: { index } } : null) } });
  return { nav, ran, press, open, focused, control, tap, settings: v.settings };
}

test("the menu opens on Game at its top with Resume in focus, whatever was open before", () => {
  const m = workedMenu();
  assert.equal(m.open(), "game:1:resume");
  // From a sub-page: Down to All states, into it, then away.
  m.press("down", "down", "down", "down", "choose");
  assert.equal(m.nav.page, "states");
  m.control.closeMenu();
  assert.equal(m.open(), "game:1:resume", "after a sub-page");
  // From another section, part way down it.
  m.press("next", "down", "down");
  assert.equal(m.nav.page, "display");
  m.control.closeMenu();
  assert.equal(m.open(), "game:1:resume", "after another section");
  // After a loaded state: Load state closes the menu and the game goes on from the slot.
  m.press("down", "down", "choose");
  assert.deepEqual(m.ran, ["load"]);
  assert.equal(m.nav.isOpen, false);
  assert.equal(m.open(), "game:1:resume", "after a loaded state");
  // From the tabs and from the leaving bar.
  m.press("up");
  assert.equal(m.focused(), "tab:game");
  m.control.closeMenu();
  assert.equal(m.open(), "game:1:resume", "after the tabs");
  m.press("up", "up");
  assert.equal(m.focused(), "bar:closegame");
  m.control.closeMenu();
  assert.equal(m.open(), "game:1:resume", "after the leaving bar");
});

test("keys and pad: up from Resume to the tabs, round to the leaving bar; B goes up one level and closes from the top", () => {
  const m = workedMenu();
  m.open();
  // The tabs: left and right change the section, down goes into its rows.
  m.press("up", "right");
  assert.equal(m.focused(), "tab:display");
  m.press("right", "right", "right", "left");
  assert.equal(m.focused(), "tab:info");
  m.press("down");
  assert.equal(`${m.nav.page}:${m.focused()}`, "info:help");
  // Up again and round: the leaving bar at the foot.
  m.press("up", "up");
  assert.equal(m.focused(), "bar:closegame");
  m.press("choose");
  assert.deepEqual(m.ran, ["closegame"]);
  // L1 and R1 (PgUp, PgDn) step the sections from the rows, into the new section's first row.
  m.control.closeMenu();
  m.open();
  m.press("prev");
  assert.equal(`${m.nav.page}:${m.focused()}`, "info:help");
  m.press("next", "next");
  assert.equal(`${m.nav.page}:${m.focused()}`, "display:second");
  // B from a section's rows closes the menu.
  m.press("back");
  assert.equal(m.nav.isOpen, false);
  // In a sub-page: down past its last row reaches the bar; B goes back to the row that opened it.
  m.open();
  m.press("down", "down", "down", "down", "choose");
  assert.equal(m.nav.page, "states");
  for (let i = 0; i < 40 && m.nav.zone === "rows"; i++) m.press("down");
  assert.equal(m.focused(), "bar:closegame");
  m.press("back");
  assert.equal(`${m.nav.page}:${m.nav.depth}:${m.focused()}`, "game:1:states");
  m.press("back");
  assert.equal(m.nav.isOpen, false);
});

test("every game's own rows land in one page, under the game's name", () => {
  for (const known of ALL_GAMES) {
    const { game } = known;
    const extra = (known.pagePanels?.displaySettings ?? []).map((s) => ({ ...s, page: "second" as const }));
    const v = viewOf(game, extra, null, !!known.pagePanels);
    const pages = sections(v);
    const at = placeOf(pages);
    const game1 = pages[0];
    assert.equal(game1.items[0].id, "resume", `${game.id}: Resume first`);
    for (const row of tweakRows(game.houseRules ?? [], undefined)) assert.equal(at.get(row.id), "house", `${game.id}: ${row.id}`);
    for (const s of extra) assert.equal(at.get(s.key), "second", `${game.id}: ${s.key}`);
    if (game.slowDown) assert.equal(at.get("slowdown"), "game", game.id);
    // In Game the game's own rows come after the player's last (Tweaks).
    const ownAt = game1.items.findIndex((i) => i.group === game.title);
    if (ownAt >= 0) assert.ok(game1.items.findIndex((i) => i.id === "house") < ownAt, `${game.id}: own rows last in Game`);
    if (game.menuInput) assert.equal(at.get("menuinput"), "controls", game.id);
    assert.equal(at.get("console"), "info", `${game.id}: the console's region under Advanced`);
    assert.equal(at.get("log"), "info", `${game.id}: the diagnostics under Help`);
    // The game's own rows open with its name; the theme row is the section's own.
    for (const page of pages) {
      const own = page.items.filter((i) => i.group === game.title);
      assert.ok(own.length <= 1, `${game.id}: one heading in ${page.id}`);
    }
    const tweaks = pages.find((p) => p.id === "house")!;
    if (!tweaks.items.length) assert.match(tweaks.why ?? "", /no Tweaks/);
    else assert.equal(tweaks.items[0].group, game.title);
    assert.equal(at.get("house"), "game", `${game.id}: Tweaks is a row of Game`);
    assert.equal(at.get("second"), "display", `${game.id}: Second screen is a row of Display`);
  }
});

test("Display: the Second screen row first, then View and Zoom together, the picture, then the wide view's own rows under the game's name", () => {
  const game = { id: "x", title: "Some Game" } as GameModule;
  const flags = { showUnexplored: true, panelAtRight: false, movesPanels: true, onWorldMap: false };
  const view = menuPage("display", viewOf(game, [choice("x.dash", "view")], flags));
  const picture = ["fullscreen", "scaling", "shape", "filter", "sprites"];
  assert.deepEqual(
    view.items.map((i) => i.id),
    ["second", "view", "zoom", ...picture, "unexplored", "panelright", "worldZoom", "worldZoomLevel", "panels", "x.dash"],
  );
  assert.deepEqual(
    view.items.filter((i) => i.group).map((i) => `${i.id}:${i.group}`),
    ["view:How much you see", "fullscreen:Picture", "unexplored:Some Game"],
  );
  assert.deepEqual(
    view.items.filter((i) => i.label === "Status bars").map((i) => i.id),
    ["panelright", "panels"],
    "one name for both",
  );
  // No bigger picture: the picture's rows and Second screen only, and the game's own (a dashboard) under its name.
  assert.deepEqual(
    menuPage("display", viewOf(game)).items.map((i) => i.id),
    ["second", ...picture],
  );
  // No panels and no second screen: the row stays, greyed, and says so.
  const second = menuPage("display", viewOf(game)).items[0];
  assert.equal(second.disabled, true);
  assert.equal(second.detail, "No panels yet");
  const dash = menuPage("display", viewOf(game, [choice("x.dash", "view")])).items.at(-1)!;
  assert.equal(`${dash.id}:${dash.group}`, "x.dash:Some Game");
});

test("every row is in one section only, with every kind of row a game or the app can add", () => {
  const game = { id: "x", title: "Some Game", slowDown: { label: "Slow", hint: "" } } as unknown as GameModule;
  const flags = { showUnexplored: true, panelAtRight: false, movesPanels: true, onWorldMap: false };
  const extra = [
    choice("x.dash", "view"),
    choice("x.panelStyle", "second"),
    choice("x.radar", "second"),
    choice("x.way", "advanced"),
    choice("x.helper", "layout"),
  ];
  const v = viewOf(game, extra, flags, true);
  // A page that docks the panels beside the game has Display > Layout.
  const offered: LayoutId[] = ["alone", "quarter", "third"];
  v.place = {
    ...v.place,
    layout: {
      stored: "k",
      normal: "beside",
      screen: () => ({ width: 1920, height: 1080, offered }),
      tabs: [
        { id: "map", title: "Map" },
        { id: "party", title: "Party" },
      ],
      chosen: () => ({ places: [], side: "right", letters: "small" }),
      set: () => undefined,
      reset: () => undefined,
    },
  };
  v.settings.companion = "beside";
  const at = placeOf(sections(v));
  assert.deepEqual(
    ["console", "x.dash", "zoom", "layout", "layoutChoice", "layout.place1", "x.helper", "x.radar", "touch", "help", "log", "x.way"].map(
      (id) => at.get(id),
    ),
    ["info", "display", "display", "display", "layout", "layout", "layout", "second", "controls", "info", "info", "info"],
  );
});

test("Single screen opens by tap and controller and restores hidden shortcuts independently of touch buttons", () => {
  const rows = layerSettings(
    { oneScreenTabs: {} },
    "on",
    "",
    () => "F9",
    () => null,
  );
  const m = workedMenu(rows);
  m.settings.touch = "off";
  m.open();
  m.press("next", "down", "choose");
  assert.equal(m.nav.page, "single");
  m.press("down", "right", "right");
  assert.equal(m.settings[OVER_TABS_KEY], "hidden");
  m.press("back");
  assert.equal(m.focused(), "single");
  m.tap(1);
  assert.equal(m.nav.page, "single");
  m.tap(1);
  assert.equal(m.settings[OVER_TABS_KEY], "on");
  m.tap(0);
  assert.equal(m.settings[OVER_PAUSE_KEY], "run");
  assert.equal(m.settings.touch, "off");
});

test("Single screen reads saved Layer choices and follows later changes from the Layer panel", (t) => {
  const store = new Map([
    ["psc.over.tabs", "hidden"],
    ["psc.over.pause", "run"],
  ]);
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => store.get(k) ?? null } });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "localStorage");
  });
  const received: unknown[] = [];
  const rows = layerSettings(
    { oneScreenTabs: {} },
    "on",
    "",
    () => "F9",
    () => ({
      setTabs: (tabs) => received.push(tabs),
      setPause: (pause) => received.push(pause),
    }),
  );
  const game = { id: "x", title: "Some Game" } as GameModule;
  const v = viewOf(game, rows);
  v.settings = playerSettings({ game, place: { extraSettings: rows }, query: new URLSearchParams() }).settings;
  assert.deepEqual(received, ["run", "hidden"]);
  store.set("psc.over.tabs", "off");
  store.set("psc.over.pause", "pause");
  assert.deepEqual(
    menuPage("single", v).items.map((i) => i.value),
    ["pause", "off"],
  );
});

test("Second screen keeps placement, theme and game rows while Single screen owns the layer settings", () => {
  const game = { id: "x", title: "Some Game" } as GameModule;
  const extra = [
    choice(SECOND_SCREEN_KEY, "second"),
    choice("x.panelStyle", "second"),
    ...layerSettings(
      { oneScreenTabs: {} },
      "off",
      "",
      () => "F9",
      () => null,
    ),
    choice("x.radar", "second"),
  ];
  const v = viewOf(game, extra, null, true);
  v.settings[SECOND_SCREEN_KEY] = "auto";
  const page = menuPage("second", v);
  assert.deepEqual(
    page.items.map((i) => i.id),
    [PANELS_PLACE, "x.panelStyle", "x.radar"],
  );
  assert.deepEqual(
    page.items[0].choices!.map((c) => c.value),
    ["hidden", "beside", "window", "second"],
  );
  assert.equal(page.items[0].value, "second");
  assert.equal(page.items[2].group, "Some Game");
  assert.deepEqual(
    menuPage("display", v)
      .items.slice(0, 2)
      .map((i) => i.label),
    ["Second screen", "Single screen"],
  );
  const single = menuPage("single", v);
  assert.equal(single.title, "Single screen");
  assert.deepEqual(
    single.items.map((i) => [i.id, i.label]),
    [
      [OVER_PAUSE_KEY, "Pause while panels are open"],
      [OVER_TABS_KEY, "Panel shortcuts"],
    ],
  );
  assert.deepEqual(
    single.items[1].choices!.map((c) => c.label),
    ["Squares", "One button", "Hidden"],
  );
  assert.deepEqual(
    extra.slice(2, 4).map((e) => [e.stored, e.normal]),
    [
      ["psc.over.pause", "pause"],
      ["psc.over.tabs", "off"],
    ],
  );
  const plain = layerSettings(
    {},
    "on",
    "",
    () => "F9",
    () => null,
  );
  assert.deepEqual(
    plain[1].choices.map((c) => c.label),
    ["One button", "Hidden"],
  );
  // Without panels and without a second screen there is nothing to set: greyed, with why.
  const none = menuPage("second", viewOf(game));
  assert.equal(none.items.length, 0);
  assert.match(none.why ?? "", /no panels/);
});

test("a game's own setting defaults give way to the player's choice", () => {
  const game = { id: "x", title: "X", wideView: {}, settingDefaults: { view: "fill", zoom: "4" } } as unknown as GameModule;
  const fresh = playerSettings({ game, place: {}, query: new URLSearchParams() }).settings;
  assert.equal(fresh.view, "fill");
  assert.equal(fresh.zoom, "4");
  const asked = playerSettings({ game, place: {}, query: new URLSearchParams("view=original") }).settings;
  assert.equal(asked.view, "original", "an address that names it still wins");
  const store = new Map([["sfp.zoom", "2"]]);
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: () => {} };
  try {
    const chosen = playerSettings({ game, place: {}, query: new URLSearchParams() }).settings;
    assert.equal(chosen.zoom, "2", "the player's own Zoom wins");
    assert.equal(chosen.view, "fill");
  } finally {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});
test("Zoom is kept per game, and a game with none of its own takes the Zoom once shared by every game", () => {
  const game = { id: "x", title: "X", wideView: {} } as unknown as GameModule;
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
  };
  try {
    const read = (prefix: string) => playerSettings({ game, place: { storagePrefix: prefix }, query: new URLSearchParams() });
    assert.equal(read("a.").settings.zoom, "0", "Auto when nothing is saved");
    store.set("sfp.zoom", "3");
    assert.equal(read("a.").settings.zoom, "3", "the old shared Zoom is not lost");
    read("a.").remember("zoom", "5");
    assert.equal(store.get("sfp.a.zoom"), "5");
    assert.equal(store.get("sfp.zoom"), "3", "the shared Zoom is left as it was");
    assert.equal(read("a.").settings.zoom, "5");
    assert.equal(read("b.").settings.zoom, "3", "another game keeps its own");
    const withDefault = { ...game, settingDefaults: { zoom: "4" } } as unknown as GameModule;
    const fresh = playerSettings({ game: withDefault, place: { storagePrefix: "c." }, query: new URLSearchParams() });
    assert.equal(fresh.settings.zoom, "3", "the old shared Zoom is the player's choice, so it beats the game's default");
  } finally {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});
