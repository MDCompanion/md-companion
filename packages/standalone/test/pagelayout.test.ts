// What Display > Layout keeps: the layout, side and places per game and per shape of screen, the
// letters per shape for every game, each game's own default, and Reset.

import { test } from "node:test";
import assert from "node:assert/strict";
import { choosePlaces, layoutRects, layoutsFor } from "../../player/layouts.ts";
import type { ScreenShape } from "../../player/layouts.ts";
import { layoutKeys, OLD_COMPANION_KEY, pageLayout } from "../pagelayout.ts";
import type { LayoutStore } from "../pagelayout.ts";

const TABS = [
  { id: "map", title: "Map" },
  { id: "party", title: "Party" },
];

function memory(): LayoutStore & { all: Map<string, string> } {
  const all = new Map<string, string>();
  return { all, get: (k) => all.get(k) ?? null, set: (k, v) => void all.set(k, v), forget: (k) => void all.delete(k) };
}

function make(store: LayoutStore, gameId: string, shape: ScreenShape, tabs = TABS, size = [1920, 1080]) {
  const [width, height] = size;
  let arranged = 0;
  const layout = pageLayout({
    gameId,
    shape,
    tabs,
    quick: "map",
    store,
    screen: () => ({ width, height, offered: layoutsFor(shape, width, height) }),
    fills: () =>
      choosePlaces(
        tabs.map((t) => t.id),
        "map",
        layoutRects("quarter", width, height).places,
        layout.chosen().places,
      ),
    showing: () => null,
    arrange: () => void arranged++,
  });
  return { layout, arranged: () => arranged };
}

test("each game starts in Game alone (the wide picture) until a layout is picked", () => {
  const store = memory();
  assert.equal(make(store, "a", "monitor").layout.normal, "hidden");
  assert.equal(make(store, "a", "monitor", [TABS[0]]).layout.normal, "hidden");
  assert.equal(make(store, "a", "ultrawide", TABS, [3440, 1440]).layout.normal, "hidden");
});

test("a handheld starts as it always did: Game alone, or the place chosen before layouts were kept per game", () => {
  const store = memory();
  assert.equal(make(store, "a", "handheld", TABS, [1280, 800]).layout.normal, "hidden");
  store.set(OLD_COMPANION_KEY, "beside");
  assert.equal(make(store, "a", "handheld", TABS, [1280, 960]).layout.normal, "beside");
  // A monitor does not take it: Game alone there.
  assert.equal(make(store, "b", "monitor").layout.normal, "hidden");
});

test("kept per game and per shape of screen; the letters per shape for every game", () => {
  const store = memory();
  const a = make(store, "a", "monitor");
  a.layout.set("layout.place1", "party");
  a.layout.set("layout.side", "left");
  a.layout.set("layout.letters", "large");
  assert.equal(a.arranged(), 3);
  assert.deepEqual(a.layout.chosen(), { places: ["map", "party"], side: "left", letters: "large" });
  // Another game on the same shape: its own places and side, the same letters.
  assert.deepEqual(make(store, "b", "monitor").layout.chosen(), { places: [undefined], side: "right", letters: "large" });
  // The same game on another shape: nothing carried over.
  assert.deepEqual(make(store, "a", "ultrawide").layout.chosen(), { places: [undefined], side: "right", letters: "small" });
  assert.notEqual(layoutKeys("a", "monitor").layout, layoutKeys("a", "handheld").layout);
  assert.equal(a.layout.stored, "psc.layout.a.monitor");
});

test("Reset forgets this game's layout, places and side on this shape, not the letters", () => {
  const store = memory();
  const a = make(store, "a", "monitor");
  store.set(a.layout.stored, "third");
  a.layout.set("layout.place0", "party");
  a.layout.set("layout.side", "left");
  a.layout.set("layout.letters", "normal");
  a.layout.reset();
  assert.deepEqual([...store.all.keys()], ["psc.letters.monitor"]);
  assert.deepEqual(a.layout.chosen(), { places: [undefined], side: "right", letters: "normal" });
});

test("a stored panel the game no longer has is the default", () => {
  const store = memory();
  store.set(layoutKeys("a", "monitor").places, "gone,cycle");
  assert.deepEqual(make(store, "a", "monitor").layout.chosen().places, [undefined, "cycle"]);
});
