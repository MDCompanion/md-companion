// The "map" action: one tap or key lays a game's map over the picture (PlayerHandle.setQuickView).
// The shared defaults hold no key for it: the game lends its own (N for Phantasy Star IV), and
// there is no controller button until one is given.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  KEY_DEFAULTS,
  KEY_RESERVED,
  PAD_BACK,
  PAD_GUIDE,
  PAD_START,
  PLAYER_ACTIONS,
  controlsTable,
  newKeyMap,
  newPadMap,
  padActions,
  padButtons,
} from "../controls.ts";
import { quickMm } from "../../companion-kit/src/pagepanels.ts";
import { pagePanels, QUICK_MAP } from "../../games/phantasy-star-4/companion/pagepanels.ts";

const pad = (down: number[]) => ({ buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i) })), axes: [0, 0] });

test("the map is a player action with no key or button of its own until given one", () => {
  assert.ok(PLAYER_ACTIONS.includes("map"));
  const keys = newKeyMap();
  const pads = newPadMap();
  assert.deepEqual(keys.codes("map"), []);
  assert.deepEqual(pads.codes("map"), []);
  // The key Phantasy Star IV lends is free at the defaults, and not kept back.
  assert.equal(QUICK_MAP.key, "KeyN");
  assert.equal(Object.values(KEY_DEFAULTS).flat().includes("KeyN"), false);
  assert.equal(KEY_RESERVED.KeyN, undefined);
  assert.deepEqual(keys.rebind("map", 0, "KeyN"), { ok: true, changed: true, swapped: null });
  assert.equal(keys.action("KeyN"), "map");
  // Given the free Y, the controller opens it too, and Y gives no console button.
  assert.deepEqual(pads.rebind("map", 0, "3"), { ok: true, changed: true, swapped: null });
  assert.ok(![PAD_BACK, PAD_START, PAD_GUIDE].includes(3));
  assert.deepEqual(padActions(pad([3]), pads), ["map"]);
  assert.deepEqual(padButtons(pad([3]), pads), []);
});

test("the controls table names the map's key and button, once it has one", () => {
  assert.equal(
    controlsTable().player.some((r) => r.what === "Map"),
    false,
    "not listed with nothing to press",
  );
  const keys = newKeyMap();
  keys.rebind("map", 0, "KeyN");
  const row = controlsTable(keys, newPadMap()).player.find((r) => r.what === "Map");
  assert.ok(row);
  assert.deepEqual(row.keys, ["N"]);
  assert.equal(row.pad, "none");
  assert.equal(keys.rebind("map", 0, "KeyG").ok, true);
  assert.deepEqual(controlsTable(keys, newPadMap()).player.find((r) => r.what === "Map")!.keys, ["G"]);
});

test("a panel over the picture is sized between 3 and 5 CSS pixels a millimetre", () => {
  assert.equal(quickMm(375, 300), Math.min(375 / 91, 300 / 69));
  assert.equal(quickMm(1920, 1000), 5, "a big monitor does not get huge buttons");
  assert.equal(quickMm(200, 150), 3, "nor a tiny window unreadable ones");
});

test("Phantasy Star IV lays its area map over the game", () => {
  assert.deepEqual(pagePanels.quick, QUICK_MAP);
  assert.equal(QUICK_MAP.label, "Map");
  assert.ok(
    pagePanels.panels.some((p) => p.id === QUICK_MAP.panel),
    "the quick panel is one of its panels",
  );
});
