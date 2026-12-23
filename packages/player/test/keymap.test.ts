// Changing keys and controller buttons: the game-neutral mapping (keymap.ts) and this player's
// defaults and reserved keys built on it (controls.ts).

import { test } from "node:test";
import assert from "node:assert/strict";
import { Keymap, keyLabel, padButtonLabel } from "../keymap.ts";
import {
  CONSOLE_BUTTONS,
  KEY_DEFAULTS,
  PAD_BACK,
  PAD_DEFAULTS,
  PLAYER_ACTIONS,
  SIX_BUTTON_EXTRAS,
  THREE_BUTTONS,
  controlsTable,
  keysFor,
  newKeyMap,
  newPadMap,
  padActions,
  padButtons,
  padCapture,
  padNav,
  titleHint,
} from "../controls.ts";
import type { PadLike } from "../controls.ts";
import { PanelTriggers } from "../pad.ts";
import { NAV_BACK, NAV_CHOOSE, NAV_CLEAR } from "../controls.ts";

/**
 * The default keys, written out by hand so that a changed default is noticed. Never generate this
 * from the code under test.
 */
const DEFAULT_KEYS: Record<string, string> = {
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  KeyZ: "A",
  KeyX: "B",
  KeyC: "C",
  KeyA: "A",
  KeyS: "B",
  KeyD: "C",
  Space: "A",
  Enter: "Start",
  Tab: "fast",
  Backspace: "rewind",
  KeyP: "pause",
  KeyM: "companion",
  F5: "save",
  F8: "load",
};
/** The default controller buttons, by hand as well: standard-mapping button number to what it does. */
const DEFAULT_PAD: Record<string, string> = {
  "12": "Up",
  "13": "Down",
  "14": "Left",
  "15": "Right",
  "2": "A",
  "0": "B",
  "1": "C",
  "9": "Start",
  "5": "fast",
  "4": "rewind",
  // The lower shoulders step the second screen's panel.
  "6": "panelPrev",
  "7": "panelNext",
};

function pad(buttons: number[], x = 0, y = 0): PadLike {
  return { buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: buttons.includes(i) })), axes: [x, y, 0, 0] };
}

test("the defaults are exactly these keys and buttons", () => {
  const keys = newKeyMap();
  for (const [code, action] of Object.entries(DEFAULT_KEYS)) assert.equal(keys.action(code), action, code);
  // Nothing else is bound: every bound code is in the table above.
  for (const action of keys.actions()) for (const code of keys.codes(action)) assert.equal(DEFAULT_KEYS[code], action, code);
  // The order of the keys of one button matters: hints name the first.
  assert.deepEqual(keysFor("A", keys), ["Z", "A", "Space"]);
  assert.deepEqual(keysFor("C", keys), ["C", "D"]);
  // Esc and F11 stay the player's own and are never in the table.
  assert.equal(keys.action("Escape"), null);
  assert.equal(keys.action("F11"), null);
  const pads = newPadMap();
  for (const [code, action] of Object.entries(DEFAULT_PAD)) assert.equal(pads.action(code), action, code);
  // Button 8, View/Back (Select), is the menu's button (Controls: Menu).
  for (const action of pads.actions())
    for (const code of pads.codes(action)) assert.equal(DEFAULT_PAD[code] ?? (code === "8" ? "menu" : undefined), action, code);
  assert.deepEqual(pads.codes("save"), [], "quick save has no button unless given one");
  assert.equal(keys.save(), null, "nothing to store at the defaults");
  assert.equal(pads.save(), null);
  assert.deepEqual(padButtons(pad([2, 0, 1, 9]), pads), ["A", "B", "C", "Start"]);
  assert.deepEqual(padActions(pad([5, 4]), pads), ["fast", "rewind"]);
  assert.deepEqual(padActions(pad([6]), pads), ["panelPrev"], "L2 steps the panel left");
  assert.deepEqual(padActions(pad([7]), pads), ["panelNext"], "R2 steps the panel right");
  assert.deepEqual(padButtons(pad([6, 7]), pads), [], "neither reaches the game");
  assert.deepEqual(keys.codes("panelPrev"), [], "no key by default");
});

test("L2 or R2 alone steps one panel when let go; the two together, however far apart, step none", () => {
  const frames = (...held: string[][]) => {
    const triggers = new PanelTriggers();
    return held.map((h) => triggers.update(new Set(h)));
  };
  assert.deepEqual(frames(["panelNext"], ["panelNext"], []), [[], [], [1]], "one step, on release");
  assert.deepEqual(frames(["panelPrev"], []), [[], [-1]]);
  // R2 goes down several frames after L2 and both are let go in either order: the layer's chord, no step.
  const chord = ["panelPrev"],
    both = ["panelPrev", "panelNext"];
  assert.deepEqual(frames(chord, chord, chord, both, ["panelNext"], []).flat(), []);
  assert.deepEqual(frames(both, []).flat(), []);
  // After the chord is over, a lone press steps again.
  assert.deepEqual(frames(both, [], ["panelPrev"], []).flat(), [-1]);
  assert.deepEqual(new PanelTriggers().update(new Set(["panelNext"]), false), [], "nothing while the pad is swallowed");
});

test("the title hint at the defaults", () => {
  // No game module names other title buttons here, so the hint is for Start alone.
  assert.equal(titleHint(["Start"], false), "Press <kbd>Enter</kbd> to begin");
  assert.equal(titleHint(["Start"], true), "Press <kbd>Enter</kbd> to begin · on the controller, <kbd>Start</kbd>");
});

test("rebinding puts the key in place; the hints and the table follow it", () => {
  const keys = newKeyMap();
  const pads = newPadMap();
  const r = keys.rebind("C", 0, "KeyV");
  assert.deepEqual(r, { ok: true, changed: true, swapped: null });
  assert.equal(keys.action("KeyV"), "C");
  assert.equal(keys.action("KeyC"), null, "the old key does nothing now");
  assert.deepEqual(keysFor("C", keys), ["V", "D"]);
  pads.rebind("Start", 0, "3");
  keys.rebind("Start", 0, "KeyQ");
  assert.equal(titleHint(["Start"], true, keys, pads), "Press <kbd>Q</kbd> to begin · on the controller, <kbd>Y</kbd>");
  assert.deepEqual(padButtons(pad([3]), pads), ["Start"]);
  assert.deepEqual(padButtons(pad([9]), pads), [], "the old Start button gives nothing now");
  keys.rebind("fast", 0, "KeyF");
  const table = controlsTable(keys, pads);
  assert.deepEqual(table.player.find((row) => row.what === "Fast forward")!.keys, ["F"]);
  assert.equal(table.game.find((row) => row.what === "Start")!.pad, "Y");
});

test("a key already in use changes places with the old one", () => {
  const keys = newKeyMap();
  // Z is A's first key; give it to fast forward: A gets Tab in Z's place.
  const r = keys.rebind("fast", 0, "KeyZ");
  assert.deepEqual(r, { ok: true, changed: true, swapped: { action: "A", slot: 0, code: "Tab" } });
  assert.equal(keys.action("KeyZ"), "fast");
  assert.equal(keys.action("Tab"), "A");
  assert.deepEqual(keys.get("A"), ["Tab", "KeyA", "Space"]);
  // Within one action: the two places change round.
  keys.rebind("A", 0, "Space");
  assert.deepEqual(keys.get("A"), ["Space", "KeyA", "Tab"]);
  // The same key in the same place: nothing changes.
  assert.deepEqual(keys.rebind("A", 0, "Space"), { ok: true, changed: false, swapped: null });
  // A controller button too, also with an empty place (quick save has no button).
  const pads = newPadMap();
  assert.deepEqual(pads.rebind("save", 0, "2"), { ok: true, changed: true, swapped: { action: "A", slot: 0, code: "" } });
  assert.deepEqual(pads.codes("A"), [], "A has no button now: nothing was lost silently, it was said");
  assert.equal(pads.action("2"), "save");
});

test("reserved and impossible keys and buttons are refused, with the reason", () => {
  const keys = newKeyMap();
  for (const code of ["Escape", "F11", "F9", "F12", "ControlLeft", "AltRight", "MetaLeft", "CapsLock"]) {
    const r = keys.rebind("A", 0, code);
    assert.equal(r.ok, false, code);
    assert.ok(!r.ok && r.why.length > 5, code);
  }
  assert.equal(keys.rebind("A", 0, "").ok, false);
  assert.equal(keys.rebind("A", 0, "Unidentified").ok, false);
  assert.equal(keys.rebind("nothing", 0, "KeyQ").ok, false, "unknown action");
  assert.equal(keys.rebind("A", 3, "KeyQ").ok, false, "A has three places");
  assert.deepEqual(keys.get("A"), KEY_DEFAULTS.A, "a refusal changes nothing");
  const pads = newPadMap();
  for (const code of ["8", "16", "99", "x", "-1"]) assert.equal(pads.rebind("A", 0, code).ok, false, code);
  assert.ok(keys.refusal("Escape")!.includes("menu"));
  assert.equal(keys.refusal("KeyQ"), null);
});

test("only the differences are stored, and a reload gives the same mapping", () => {
  const keys = newKeyMap();
  keys.rebind("pause", 0, "KeyQ");
  keys.rebind("fast", 0, "KeyZ"); // a swap: A changes too
  const stored = keys.save()!;
  assert.deepEqual(JSON.parse(stored), { A: ["Tab", "KeyA", "Space"], fast: ["KeyZ"], pause: ["KeyQ"] });
  const again = newKeyMap();
  again.load(stored);
  for (const action of keys.actions()) assert.deepEqual(again.get(action), keys.get(action), action);
  // Put back by hand to the default: no longer stored.
  again.rebind("pause", 0, "KeyP");
  assert.deepEqual(Object.keys(JSON.parse(again.save()!)).sort(), ["A", "fast"]);
  again.reset();
  assert.equal(again.save(), null);
  assert.ok(again.isDefault());
});

test("a later change of defaults reaches actions the player never changed", () => {
  const before = new Keymap({ jump: ["KeyJ"], run: ["KeyR"], look: ["KeyL"] });
  before.rebind("jump", 0, "KeyK");
  const stored = before.save();
  // Next version: run's default moves to KeyK, look's to KeyO.
  const after = new Keymap({ jump: ["KeyJ"], run: ["KeyK"], look: ["KeyO"] });
  after.load(stored);
  assert.deepEqual(after.get("jump"), ["KeyK"], "the player's choice is kept");
  assert.deepEqual(after.get("look"), ["KeyO"], "an untouched action follows the new default");
  assert.deepEqual(after.get("run"), [""], "a new default that collides with the player's choice gives way");
  assert.equal(after.action("KeyK"), "jump");
});

test("stored values that make no sense are ignored", () => {
  const keys = newKeyMap();
  for (const junk of [null, "", "not json", "[1,2]", "42", '"text"', "null"]) {
    keys.load(junk);
    assert.ok(keys.isDefault(), String(junk));
  }
  keys.load(JSON.stringify({ nonsense: ["KeyQ"], A: "KeyQ", B: [7, "KeyQ", "Escape"], C: ["F11", "KeyV", "KeyW"], pause: ["Escape"] }));
  assert.deepEqual(keys.get("A"), KEY_DEFAULTS.A, "not an array");
  assert.deepEqual(keys.get("B"), ["KeyX", "KeyQ"], "a number keeps its default; places beyond the defaults are dropped");
  assert.deepEqual(keys.get("C"), ["KeyC", "KeyV"], "a reserved key keeps the default");
  assert.deepEqual(keys.get("pause"), ["KeyP"]);
  assert.equal(keys.action("KeyQ"), "B");
  // The same code twice in storage: the first keeps it.
  keys.load(JSON.stringify({ A: ["KeyQ", "KeyA", "Space"], B: ["KeyQ", "KeyS"] }));
  assert.equal(keys.action("KeyQ"), "A");
  assert.deepEqual(keys.get("B"), ["", "KeyS"]);
  const pads = newPadMap();
  pads.load(JSON.stringify({ A: ["8"], B: ["40"], C: [3], save: ["7"] }));
  assert.deepEqual(pads.get("A"), PAD_DEFAULTS.A);
  assert.deepEqual(pads.get("B"), PAD_DEFAULTS.B);
  assert.deepEqual(pads.get("C"), PAD_DEFAULTS.C);
  assert.deepEqual(pads.get("save"), ["7"]);
});

test("labels for keys and controller buttons", () => {
  const cases: [string, string][] = [
    ["KeyZ", "Z"],
    ["Digit7", "7"],
    ["ArrowUp", "↑"],
    ["ArrowRight", "→"],
    ["Escape", "Esc"],
    ["Space", "Space"],
    ["Enter", "Enter"],
    ["Tab", "Tab"],
    ["Backspace", "Backspace"],
    ["F5", "F5"],
    ["Numpad4", "Num 4"],
    ["NumpadAdd", "Num +"],
    ["ShiftLeft", "Left Shift"],
    ["BracketLeft", "["],
    ["Semicolon", ";"],
    ["PageDown", "Page Down"],
    ["Insert", "Insert"],
    ["", ""],
  ];
  for (const [code, label] of cases) assert.equal(keyLabel(code), label, code);
  const pads: [string | number, string][] = [
    [0, "A"],
    ["1", "B"],
    [2, "X"],
    [3, "Y"],
    [4, "Left shoulder"],
    [5, "Right shoulder"],
    [6, "Left trigger"],
    [9, "Start"],
    [10, "Left stick press"],
    [13, "D-pad down"],
    [16, "Guide"],
    [20, "Button 20"],
    ["", ""],
  ];
  for (const [code, label] of pads) assert.equal(padButtonLabel(code), label, String(code));
});

test("the menu works the same physical buttons whatever the game was given", () => {
  const pads = newPadMap();
  pads.rebind("B", 0, "3");
  pads.rebind("A", 0, "0");
  // The game's mapping changed, the menu's did not: A (0) chooses, B (1) goes back.
  assert.equal(padNav(pad([0])), NAV_CHOOSE);
  assert.equal(padNav(pad([1])), NAV_BACK);
  assert.deepEqual(padButtons(pad([0]), pads), ["A"]);
});

test("every action of the player has a keyboard place, and the console's buttons a controller place", () => {
  const keys = newKeyMap();
  const pads = newPadMap();
  for (const action of [...CONSOLE_BUTTONS, ...PLAYER_ACTIONS]) assert.ok(keys.get(action).length >= 1, action);
  for (const action of CONSOLE_BUTTONS) assert.equal(pads.get(action).length, 1, action);
  // The mapping module names nothing of this game: it was given every action name it knows.
  assert.deepEqual(new Keymap({}).actions(), []);
});

test("the six-button pad's X, Y, Z and Mode can be given a key and a button, and have none at first", () => {
  assert.deepEqual(CONSOLE_BUTTONS, [...THREE_BUTTONS, ...SIX_BUTTON_EXTRAS]);
  assert.deepEqual(SIX_BUTTON_EXTRAS, ["X", "Y", "Z", "Mode"]);
  const keys = newKeyMap();
  const pads = newPadMap();
  for (const b of SIX_BUTTON_EXTRAS) {
    assert.deepEqual(keys.codes(b), [], b);
    assert.deepEqual(pads.codes(b), [], b);
  }
  assert.deepEqual(
    controlsTable(keys, pads).game.map((row) => row.what),
    ["D-pad", "A", "B", "C", "Start"],
    "listed only once given something",
  );
  assert.deepEqual(keys.rebind("Mode", 0, "KeyQ"), { ok: true, changed: true, swapped: null });
  assert.deepEqual(pads.rebind("Y", 0, "3"), { ok: true, changed: true, swapped: null });
  assert.deepEqual(padButtons(pad([3]), pads), ["Y"]);
  assert.equal(keys.action("KeyQ"), "Mode");
  const table = controlsTable(keys, pads);
  assert.deepEqual(
    table.game.map((row) => row.what),
    ["D-pad", "A", "B", "C", "Start", "Y", "Mode"],
  );
  assert.equal(table.game.find((row) => row.what === "Y")!.pad, "Y");
});

test("a binding can be cleared, and is stored as cleared", () => {
  const keys = newKeyMap();
  assert.deepEqual(keys.rebind("pause", 0, "").ok, false, "clearing is not a rebind");
  // The page clears a place by giving it nothing; the keymap keeps that as a difference.
  const stored = JSON.stringify({ pause: [""] });
  keys.load(stored);
  assert.deepEqual(keys.codes("pause"), []);
  assert.equal(keys.action("KeyP"), null);
  assert.equal(keys.save(), stored);
  // Delete is the clearing key on that page: it can never be bound.
  assert.ok(keys.refusal("Delete"));
});

test("waiting for a new controller button: only a fresh press counts, Select cancels", () => {
  const before = new Set(["0"]); // A chose the row and is still held
  assert.deepEqual(padCapture(["0"], before), { kind: "none" }, "the button that chose the row is not the answer");
  assert.deepEqual(padCapture(["0", "5"], before), { kind: "press", code: "5" });
  assert.deepEqual(padCapture([String(PAD_BACK)], new Set()), { kind: "cancel" });
  assert.deepEqual(padCapture([], new Set(["0"])), { kind: "none" });
  assert.deepEqual(padCapture(["0"], new Set()), { kind: "press", code: "0" }, "let go and pressed again: it counts");
});

test("on the Controls page the controller's Y clears, whatever the game was given", () => {
  const pads = newPadMap();
  pads.rebind("A", 0, "3");
  assert.equal(padNav(pad([3])), NAV_CLEAR);
});

test("a six-button game's keys: the home row is X, Y and Z; a three-button game keeps it as A, B and C", () => {
  const three = newKeyMap();
  assert.deepEqual([three.action("KeyA"), three.action("KeyS"), three.action("KeyD")], ["A", "B", "C"]);
  assert.deepEqual(three.codes("X"), [], "a three-button game gives X no key");
  const six = newKeyMap(true);
  assert.deepEqual([six.action("KeyA"), six.action("KeyS"), six.action("KeyD")], ["X", "Y", "Z"]);
  assert.deepEqual([six.action("KeyZ"), six.action("KeyX"), six.action("KeyC"), six.action("Space")], ["A", "B", "C", "A"]);
  assert.equal(six.save(), null, "the game's own defaults store nothing");
  // All controls and the welcome page list X, Y and Z with their keys in a six-button game only.
  assert.deepEqual(
    controlsTable(six)
      .game.filter((r) => ["X", "Y", "Z"].includes(r.what))
      .map((r) => [r.what, r.keys]),
    [
      ["X", ["A"]],
      ["Y", ["S"]],
      ["Z", ["D"]],
    ],
  );
  assert.deepEqual(controlsTable(three).game.find((r) => r.what === "A")?.keys, ["Z", "A", "Space"]);
  // A stored mapping is kept as it was: B's stored places win over Y's default S.
  three.rebind("B", 0, "KeyQ");
  const stored = three.save();
  six.load(stored);
  assert.deepEqual(six.get("B"), ["KeyQ", "KeyS"]);
  assert.deepEqual(six.codes("Y"), [], "S stays with B, as stored");
  assert.deepEqual(six.codes("X"), ["KeyA"]);
  // Reset to defaults gives the game's own.
  six.reset();
  assert.equal(six.action("KeyS"), "Y");
});
