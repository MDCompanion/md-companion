// Display > Layout: the layouts each screen lists (a phone or the Duo, the Deck's 1280 x 800, a PC
// monitor), the rows of a docked layout, the drawing in proportion, and the Layout row putting the
// layout on screen at once (the companion's place) behind the menu.

import { test } from "node:test";
import assert from "node:assert/strict";
import { choosePlaces, CYCLE, fillPlaces, layoutRects, layoutsFor, pickPlace, screenShape } from "../layouts.ts";
import type { Side } from "../layouts.ts";
import { drawLayouts, LAYOUT_RESET, LAYOUT_ROW, layoutPage } from "../layoutpage.ts";
import { menuActions } from "../menuactions.ts";
import type { ActionParts } from "../menuactions.ts";
import type { PageView } from "../pagekit.ts";
import type { PageLayout } from "../types.ts";

const TABS = [
  { id: "map", title: "Map" },
  { id: "party", title: "Party" },
  { id: "shop", title: "Shop" },
];

function fakeLayout(
  width: number,
  height: number,
  handheld: boolean,
  places: (string | undefined)[] = [],
  side: Side = "right",
): PageLayout {
  const offered = layoutsFor(screenShape(width, height, handheld), width, height);
  return {
    stored: "test.layout",
    normal: "hidden",
    screen: () => ({ width, height, offered }),
    tabs: TABS,
    quick: "map",
    chosen: () => ({ places, side, letters: "small" }),
    set: () => undefined,
    reset: () => undefined,
  };
}

function view(layout: PageLayout, companion: string): PageView {
  return {
    place: { layout },
    state: { companion: true },
    settings: { companion },
    extraSettings: [],
  } as unknown as PageView;
}

const values = (page: ReturnType<typeof layoutPage>, id: string) => page.items.find((r) => r.id === id)?.choices?.map((c) => c.value);

test("a phone or the Duo lists only Game alone, never a window, and no place rows", () => {
  for (const [w, h] of [
    [1280, 960],
    [2400, 1080],
  ]) {
    const page = layoutPage("layout", view(fakeLayout(w, h, true), "hidden"));
    assert.deepEqual(values(page, LAYOUT_ROW), ["hidden"]);
    assert.deepEqual(
      page.items.map((r) => r.id),
      [LAYOUT_ROW, LAYOUT_RESET],
    );
  }
});

test("the Deck's 1280 x 800 window lists Game alone and nothing docked", () => {
  const page = layoutPage("layout", view(fakeLayout(1280, 800, true), "hidden"));
  assert.deepEqual(values(page, LAYOUT_ROW), ["hidden"]);
  assert.equal((drawLayouts(fakeLayout(1280, 800, true), "alone").match(/data-pick=/g) ?? []).length, 1);
});

test("a handheld that chose the one column on the Second screen page sees it named, not replaced", () => {
  const page = layoutPage("layout", view(fakeLayout(1280, 960, true), "beside"));
  assert.deepEqual(values(page, LAYOUT_ROW), ["hidden", "beside"]);
  assert.equal(page.items[0].value, "beside");
});

test("a 1920 x 1080 monitor lists Game alone, Quarter and Third column, never a window", () => {
  const page = layoutPage("layout", view(fakeLayout(1920, 1080, false), "beside"));
  assert.deepEqual(values(page, LAYOUT_ROW), ["hidden", "beside", "third"]);
  assert.deepEqual(
    page.items.map((r) => r.id),
    [LAYOUT_ROW, "layout.place0", "layout.place1", "layout.side", "layout.letters", LAYOUT_RESET],
  );
  // The map pinned at the top, the bottom place cycling; every tab and Cycling to choose from.
  assert.equal(page.items[1].value, "map");
  assert.equal(page.items[2].value, CYCLE);
  assert.deepEqual(values(page, "layout.place0"), ["map", "party", "shop", CYCLE]);
});

test("the drawing is in proportion: 1920 x 1080 Quarter column, the game 360 x 270 at 4x beside two places", () => {
  const html = drawLayouts(fakeLayout(1920, 1080, false), "quarter");
  assert.equal((html.match(/data-pick=/g) ?? []).length, 3);
  assert.match(html, /class="sfp-lay sfp-lay-on" data-pick="beside"/);
  // 168 px across: the screen 94.5 high, the game 1440 of 1920 wide (126 px), the top place square (42 px).
  assert.match(html, /height:94\.5px/);
  assert.match(html, /left:0\.0px;top:0\.0px;width:126\.0px;height:94\.5px">Game<br>360 x 270<br>4x/);
  assert.match(html, /left:126\.0px;top:0\.0px;width:42\.0px;height:42\.0px">Map<br>pinned/);
  assert.match(html, /Party \/ Shop<br>cycles/);
  // Third column: the game at its own 3x, 426 x 360.
  assert.match(html, /Game<br>426 x 360<br>3x/);
});

test("the column at the left side draws the game at the right", () => {
  const html = drawLayouts(fakeLayout(1920, 1080, false, [], "left"), "quarter");
  assert.match(html, /left:42\.0px;top:0\.0px;width:126\.0px;height:94\.5px">Game<br>360 x 270/);
});

test("places: the player's pins and one cycling place at most", () => {
  const places = layoutRects("quarter", 1920, 1080).places;
  const ids = TABS.map((t) => t.id);
  // No choices: the defaults of fillPlaces.
  assert.deepEqual(choosePlaces(ids, "map", places, []), fillPlaces(ids, "map", places));
  // The party pinned at the top: the bottom place cycles through the map and the shop.
  assert.deepEqual(choosePlaces(ids, "map", places, ["party"]), [{ pinned: "party" }, { tabs: ["map", "shop"] }]);
  // Both pinned: nothing cycles.
  assert.deepEqual(choosePlaces(ids, "map", places, ["map", "shop"]), [{ pinned: "map" }, { pinned: "shop" }]);
  // Both asking to cycle: the first does, the second is pinned to the first panel no place holds.
  assert.deepEqual(choosePlaces(ids, "map", places, [CYCLE, CYCLE]), [{ tabs: ["party", "shop"] }, { pinned: "map" }]);
  // A panel this game does not have is the default.
  assert.deepEqual(choosePlaces(ids, "map", places, ["gone", "gone"]), fillPlaces(ids, "map", places));
});

test("making the top place cycle pins the old cycling place to the panel it shows", () => {
  const places = layoutRects("quarter", 1920, 1080).places;
  const fills = choosePlaces(["map", "party", "shop"], "map", places, []);
  assert.deepEqual(
    pickPlace(fills, 0, CYCLE, () => "shop"),
    [CYCLE, "shop"],
  );
  assert.deepEqual(
    pickPlace(fills, 1, "party", () => null),
    ["map", "party"],
  );
});

/** The menu's actions with every part it does not need here doing nothing. */
function actions(given: Partial<ActionParts>) {
  const parts = new Proxy(given, { get: (t, k: string) => (k in t ? (t as Record<string, unknown>)[k] : () => undefined) });
  return menuActions(parts as ActionParts);
}

test("stepping the Layout row puts that layout on screen at once, behind the menu", () => {
  const applied: [string, boolean][] = [];
  const { setSetting, runItem } = actions({
    state: { companion: true } as ActionParts["state"],
    settings: { companion: "hidden" },
    extraSettings: [],
    report: { event: () => undefined } as unknown as ActionParts["report"],
    layout: { ...fakeLayout(1920, 1080, false), normal: "beside" },
    applyCompanion: (mode, fromUser) => applied.push([mode, fromUser]),
  });
  setSetting(LAYOUT_ROW, "third");
  setSetting(LAYOUT_ROW, "hidden");
  runItem(LAYOUT_RESET);
  assert.deepEqual(applied, [
    ["third", true],
    ["hidden", true],
    ["beside", false],
  ]);
});

test("a place, the side and the letters go to the page's layout", () => {
  const set: [string, string][] = [];
  const { setSetting } = actions({
    state: { companion: true } as ActionParts["state"],
    settings: {},
    extraSettings: [],
    report: { event: () => undefined } as unknown as ActionParts["report"],
    layout: { ...fakeLayout(1920, 1080, false), set: (id, value) => set.push([id, value]) },
  });
  setSetting("layout.place1", "shop");
  setSetting("layout.side", "left");
  setSetting("layout.letters", "normal");
  assert.deepEqual(set, [
    ["layout.place1", "shop"],
    ["layout.side", "left"],
    ["layout.letters", "normal"],
  ]);
});
