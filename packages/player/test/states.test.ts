// Save states the way other emulators do them: the slot arithmetic, the one level of
// undo for a load and for a save, the words on the picture, and View/Back with a partner on a pad.

import { test } from "node:test";
import assert from "node:assert/strict";
import { menuActions } from "../menuactions.ts";
import type { ActionParts } from "../menuactions.ts";
import { MenuNav } from "../menu.ts";
import type { PageView } from "../pagekit.ts";
import { allStatesPage } from "../savepages.ts";
import { SAVE_FILE, SLOT_COUNT, SLOT_NAME, StateUndo, gallerySlots, newestSlot, stateText, stepSlot } from "../states.ts";
import {
  KEY_DEFAULTS,
  MARK_KEY,
  PAD_DEFAULTS,
  PAD_SLOT_NEXT,
  PAD_SLOT_PREV,
  PAD_STATE_LOAD,
  PAD_STATE_SAVE,
  SLOT_KEY,
  SystemButtons,
  newKeyMap,
} from "../controls.ts";

test("the state slot steps round from 11 to 0 and back, and anything odd starts at 0", () => {
  assert.equal(SLOT_COUNT, 12);
  assert.equal(stepSlot("3", 1), "4");
  assert.equal(stepSlot("9", 1), "10");
  assert.equal(stepSlot("11", 1), "0");
  assert.equal(stepSlot("0", -1), "11");
  assert.equal(stepSlot(5, -11), "6");
  assert.equal(stepSlot("x", 1), "1");
  assert.equal(stepSlot("12", 0), "0");
  // Every slot's name and files pass, and nothing past the last one.
  for (let n = 0; n < SLOT_COUNT; n++) {
    assert.ok(SLOT_NAME.test(String(n)));
    assert.equal(SAVE_FILE.exec(`/save/state${n}`)?.[1], `state${n}`);
    assert.equal(SAVE_FILE.exec(`/save/thumb${n}`)?.[1], `thumb${n}`);
  }
  for (const bad of ["12", "01", "-1", ""]) assert.ok(!SLOT_NAME.test(bad));
  assert.equal(SAVE_FILE.exec("/save/state12"), null);
});

test("the newest slot is the one saved last; none when all are empty", () => {
  assert.equal(
    newestSlot([
      { slot: 0, savedAt: 5 },
      { slot: 1, savedAt: null },
      { slot: 2, savedAt: 9 },
      { slot: 3, savedAt: 1 },
    ]),
    2,
  );
  assert.equal(newestSlot([{ slot: 0, savedAt: null }]), null);
  assert.equal(newestSlot([]), null);
});

test("the words on the picture are the short ones other emulators use", () => {
  assert.equal(stateText.saved(3), "Saved to slot 3");
  assert.equal(stateText.loaded("3"), "Loaded slot 3");
  assert.equal(stateText.empty(3), "Slot 3 is empty");
  assert.equal(stateText.loadUndone, "Load undone");
  assert.equal(stateText.saveUndone, "Save undone");
  assert.equal(stateText.slot(4, null), "State slot 4: Empty");
  assert.equal(stateText.slot(4, "Today 09:05"), "State slot 4: Today 09:05");
});

test("undo load gives back the play before the load, once", () => {
  const undo = new StateUndo();
  assert.equal(undo.canUndoLoad, false);
  assert.equal(undo.takeLoad(), null);
  undo.loading(new Uint8Array([1, 2]));
  undo.loading(new Uint8Array([3, 4])); // a second load: one level, the latest play
  assert.equal(undo.canUndoLoad, true);
  assert.deepEqual([...undo.takeLoad()!], [3, 4]);
  assert.equal(undo.canUndoLoad, false, "used once");
  assert.equal(undo.takeLoad(), null);
});

test("undo save gives back the slot's previous bytes and picture, once; a save into an empty slot has nothing to undo", () => {
  const undo = new StateUndo();
  undo.saved({ slot: "2", state: new Uint8Array([7]), thumb: new Uint8Array([8]) });
  assert.equal(undo.canUndoSave, true);
  const back = undo.takeSave()!;
  assert.equal(back.slot, "2");
  assert.deepEqual([...back.state], [7]);
  assert.deepEqual([...back.thumb!], [8]);
  assert.equal(undo.canUndoSave, false);
  undo.saved({ slot: "1", state: new Uint8Array([1]), thumb: null });
  undo.saved(null); // then a save into an empty slot
  assert.equal(undo.canUndoSave, false, "the newest save replaced nothing");
  undo.loading(new Uint8Array([1]));
  undo.saved({ slot: "1", state: new Uint8Array([1]), thumb: null });
  undo.clear();
  assert.equal(undo.canUndoLoad || undo.canUndoSave, false);
});

test("the slot key and the pad partners stay outside the tables, so the default keys do not change", () => {
  assert.equal(SLOT_KEY, "F7");
  assert.notEqual(SLOT_KEY, MARK_KEY);
  assert.equal(newKeyMap().action(SLOT_KEY), null, "F7 is given to nothing in the table");
  assert.deepEqual(KEY_DEFAULTS.save, ["F5"]);
  assert.deepEqual(KEY_DEFAULTS.load, ["F8"]);
  assert.deepEqual(PAD_DEFAULTS.save, [""]);
  assert.deepEqual([PAD_STATE_SAVE, PAD_STATE_LOAD, PAD_SLOT_PREV, PAD_SLOT_NEXT], [5, 4, 14, 15]);
});

test("View/Back with a shoulder saves or loads, with left or right changes the slot, once per press, and is not a pause", () => {
  const s = new SystemButtons();
  assert.equal(s.update(true, false, false).state, undefined, "View/Back alone: nothing yet");
  let r = s.update(true, false, false, false, { save: true });
  assert.equal(r.state, "save");
  assert.equal(s.update(true, false, false, false, { save: true }).state, undefined, "held: once");
  assert.equal(s.update(true, false, false, false, { load: true }).state, "load");
  assert.equal(s.update(true, false, false, false, { next: true }).state, "next");
  assert.equal(s.update(true, false, false, false, { prev: true }).state, "prev");
  r = s.update(false, false, false);
  assert.equal(r.tap, false, "letting View/Back go after a chord is not a pause");
  // The shoulder alone (fast forward) is no chord; nor is View/Back pressed while it is held.
  assert.equal(s.update(false, false, false, false, { save: true }).state, undefined);
  assert.equal(s.update(true, false, false, false, { save: true }).state, undefined);
  s.update(false, false, false);
  // View/Back alone is still a tap on release.
  s.update(true, false, false);
  assert.equal(s.update(false, false, false).tap, true);
});

test("the menu's one undo row is for what was done last, else the other there is", () => {
  const undo = new StateUndo();
  assert.equal(undo.latest(), null);
  undo.saved({ slot: "1", state: new Uint8Array([1]), thumb: null });
  assert.equal(undo.latest(), "save");
  undo.loading(new Uint8Array([2]));
  assert.equal(undo.latest(), "load");
  undo.takeLoad();
  assert.equal(undo.latest(), "save", "the load undone: the save's undo is still there");
});

test("the gallery grows by one free choice and never renumbers saved slots", () => {
  const saved = (slot: number) => ({ slot, savedAt: slot + 1 });
  assert.deepEqual(gallerySlots([], 0), [0]);
  assert.deepEqual(gallerySlots([saved(0)], 0), [0, 1]);
  assert.deepEqual(gallerySlots([saved(11), saved(0), saved(4)], 11), [0, 4, 11, 1]);
  assert.deepEqual(gallerySlots([saved(11), { slot: 3, savedAt: null }], 3), [11, 3]);
  const all = Array.from({ length: SLOT_COUNT }, (_, i) => saved(i));
  assert.deepEqual(
    gallerySlots(all, 11),
    all.map((s) => s.slot),
  );
  const undo = new StateUndo();
  const old = { slot: "11", state: new Uint8Array([1]), thumb: new Uint8Array([2]) };
  undo.saved(old);
  assert.deepEqual(undo.takeSave(), old);
  assert.deepEqual(gallerySlots([saved(11)], 11), [11, 0]);
});

test("All states offers the same slots and choosing a two-digit slot only opens its actions", () => {
  const slots = [{ slot: 11, savedAt: 23, thumb: true }];
  const settings = { slot: "11" };
  const slotWhen = (slot: string | number) => (Number(slot) === 11 ? "Today 10:40" : null);
  const page = allStatesPage("states", {
    settings,
    slots,
    slotWhen,
    autos: [],
    exitInfo: { savedAt: null },
    place: { canChangeGame: true },
  } as unknown as PageView);
  assert.deepEqual(
    page.items.map((i) => i.id),
    ["slot11", "slot0", "exitstate", "autos", "exitsave", "exitload", "savesio"],
  );
  assert.equal(page.items[0].thumb, "/save/thumb11?t=23");
  assert.equal(page.items[0].tag, "Current · Newest");
  const nav = new MenuNav();
  const actions = menuActions({
    nav,
    slotWhen,
    chooseSlot: (slot: string) => {
      settings.slot = slot;
    },
    renderMenu: () => {},
  } as unknown as ActionParts);
  for (const n of [10, 11]) {
    nav.open("states");
    actions.runItem("slot" + n);
    assert.equal(settings.slot, String(n));
    assert.equal(nav.page, "slotpage");
    assert.equal(
      nav.focusIndex([
        { id: "load", label: "Load", kind: "action" },
        { id: "save", label: "Save", kind: "action" },
      ]),
      n === 11 ? 0 : 1,
    );
  }
});
