// The typing box for the system's on-screen keyboard (typebar.ts), as far as it is
// plain logic: when it is offered, what of the box's text the game can take, and what the bar does
// on a new prompt, Done, Cancel and the prompt going away (the keyboard down and the keys back with
// the game after Done and after Cancel).

import { test } from "node:test";
import assert from "node:assert/strict";
import type { TypingPrompt } from "../../machine/src/game.ts";
import { gameButtons, type ButtonParts } from "../buttons.ts";
import { BarModel, MISSING_READS, barWanted, cleanTyped, droppedMessage } from "../typebar.ts";

const NAME: TypingPrompt = {
  id: "name.starport.160ae",
  kind: "name",
  label: "Ship's name",
  maxLength: 8,
  chars: "ABCDEFGHIJKLMNOPQRSTUVWXYZ ",
  text: "NOVA",
  hint: "Up to 8 letters and spaces",
};
const AMOUNT: TypingPrompt = { id: "amount.buy", kind: "amount", label: "Amount to buy", maxLength: 5, chars: "0123456789.", text: "" };

test("the bar is offered on a touch screen or in the app, with the setting on; never on a keyboard-only PC", () => {
  assert.equal(barWanted({ setting: "on", touch: true, app: false }), true);
  assert.equal(barWanted({ setting: "on", touch: false, app: true }), true);
  assert.equal(barWanted({ setting: "on", touch: false, app: false }), false);
  assert.equal(barWanted({ setting: "off", touch: true, app: true }), false);
});

test("names: lower case is upper case, characters the game lacks and past the length are dropped", () => {
  assert.deepEqual(cleanTyped(NAME, "Nova 7x!"), { text: "NOVA X", dropped: "7!" });
  assert.deepEqual(cleanTyped(NAME, "enterprise"), { text: "ENTERPRI", dropped: "se" });
  assert.deepEqual(cleanTyped(NAME, "Zoë"), { text: "ZO", dropped: "ë" });
  assert.match(droppedMessage("7! "), /: 7 ! space$/);
  assert.equal(droppedMessage(""), "");
});

test("amounts: digits and one point (a comma is the point), at most the length", () => {
  assert.deepEqual(cleanTyped(AMOUNT, "12.5"), { text: "12.5", dropped: "" });
  assert.deepEqual(cleanTyped(AMOUNT, "12,5"), { text: "12.5", dropped: "" });
  assert.deepEqual(cleanTyped(AMOUNT, "1.2.5"), { text: "1.25", dropped: "." });
  assert.deepEqual(cleanTyped(AMOUNT, "12 kg"), { text: "12", dropped: " kg" });
  assert.deepEqual(cleanTyped(AMOUNT, "123456"), { text: "12345", dropped: "6" });
  assert.deepEqual(cleanTyped({ ...AMOUNT, chars: "0123456789", maxLength: 3 }, "12.5"), { text: "125", dropped: "." });
});

test("a new prompt opens the bar; Done gives the text and releases the keyboard; Cancel gives nothing and releases it too", () => {
  const bar = new BarModel();
  assert.equal(bar.state, "hidden");
  assert.equal(bar.update(NAME), true);
  assert.equal(bar.state, "open");
  assert.deepEqual(bar.finish("done", "Nova 7"), { send: "NOVA ", dropped: "7", release: true });
  assert.equal(bar.state, "closed");
  // Folded: Done again does nothing; the "Type" button opens it again.
  assert.deepEqual(bar.finish("done", "X"), { send: null, dropped: "", release: false });
  bar.reopen();
  assert.equal(bar.state, "open");
  assert.deepEqual(bar.finish("cancel", "ANYTHING"), { send: null, dropped: "", release: true });
  assert.equal(bar.state, "closed");
  // The same prompt read again keeps the bar folded; another prompt opens it.
  bar.update(NAME);
  assert.equal(bar.state, "closed");
  bar.update(AMOUNT);
  assert.equal(bar.state, "open");
});

test("the bar goes only after the prompt has been missing from several reads; switched off it goes at once", () => {
  const bar = new BarModel();
  bar.update(AMOUNT);
  bar.finish("done", "5");
  for (let i = 1; i < MISSING_READS; i++) {
    bar.update(null);
    assert.equal(bar.state, "closed", "a read that misses the entry while the game redraws");
  }
  bar.update(AMOUNT);
  assert.equal(bar.state, "closed", "not opened again as if new");
  for (let i = 0; i < MISSING_READS; i++) bar.update(null);
  assert.equal(bar.state, "hidden");
  bar.update(NAME);
  bar.update(NAME, false);
  assert.equal(bar.state, "hidden");
});

test("a game with no direct keyboard handler can offer the name box on desktop", () => {
  const pc = { touch: false, app: false, boxOnly: true };
  assert.equal(barWanted({ ...pc, setting: "on" }), true);
  assert.equal(barWanted({ ...pc, setting: "off" }), false);
  assert.deepEqual(cleanTyped({ ...NAME, chars: "AaZz" }, "Az"), { text: "Az", dropped: "" });
});

test("the typing notice stays while the field has focus and clears on return to the picture", (t) => {
  const page = { activeElement: { tagName: "INPUT" }, hasFocus: () => true };
  Object.assign(globalThis, { document: page });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "document");
  });
  const inputWarnEl = { textContent: "" };
  const infoEl = { hidden: true };
  const buttons = gameButtons({
    input: {},
    settings: {},
    touchMask: () => 0,
    inputWarnEl,
    infoEl,
    statusEl: {},
    inputEl: {},
  } as unknown as ButtonParts);
  buttons.refreshInputLine();
  assert.equal(inputWarnEl.textContent, "Typing in a text box. Click the game to play.");
  assert.equal(infoEl.hidden, false);
  page.activeElement = { tagName: "CANVAS" };
  buttons.refreshInputLine();
  assert.equal(inputWarnEl.textContent, "");
  assert.equal(infoEl.hidden, true);
});
