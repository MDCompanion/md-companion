// The Trade Depot's amount entry read from work RAM and the screen (amounts.ts), the typist that
// sets it by presses (amounttypist.ts), and the keys the menu session takes for it (menuinput.ts,
// MenuSession.typed). With a stand-in for the game's entry: what was typed, which press, and the
// typist's stops. With local game files (skipped without them): the reader against the
// processor's own registers on the running game, and an amount typed, taken and bought.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { cartridgeImage } from "../../romfile.ts";
import { ALL_PLACES, AmountEntries, WHOLE_PLACES, amountGlyphs, showAmount } from "../amounts.ts";
import type { AmountEntry } from "../amounts.ts";
import { AMOUNT_LIMITS, AmountTypist, addTyped, planPress, pressEffect, typedTenths } from "../amounttypist.ts";
import type { AmountState } from "../amounttypist.ts";
import { type MenuSession, menuInput } from "../menuinput.ts";
import { GameMenus, waitingAt } from "../menus.ts";
import { game } from "../module.ts";
import { Pilot } from "../pilot.ts";
import { pilotKnows } from "../pilot-read.ts";
import { ownRomFile } from "./ownfiles.ts";
import { localPath } from "../../shared/localdata.ts";

const UP = 1,
  DOWN = 2,
  LEFT = 4,
  RIGHT = 8,
  C = 32,
  A = 64;

test("a typed text is an amount in tenths; more than the game can show is not added", () => {
  assert.equal(typedTenths("12"), 120);
  assert.equal(typedTenths("12.5"), 125);
  assert.equal(typedTenths(".5"), 5);
  assert.equal(typedTenths("7."), 70);
  assert.equal(typedTenths(""), null);
  assert.equal(typedTenths("."), null);
  assert.equal(addTyped("99", "9"), "999");
  assert.equal(addTyped("999", "9"), null);
  assert.equal(addTyped("1.5", "5"), null);
  assert.equal(addTyped("1.", "."), null);
  assert.equal(addTyped("", "."), ".");
  assert.equal(addTyped("1", "x"), null);
  assert.equal(showAmount(125), "12.5");
  assert.equal(showAmount(0), "0.0");
  // What the game draws: leading zeros blank, the tens always shown, the point, the ones.
  assert.deepEqual(amountGlyphs(125), [0, 2, 3, 0x32, 6]);
  assert.deepEqual(amountGlyphs(5), [0, 0, 1, 0x32, 6]);
});

test("a press moves the place or steps the amount as the game does, and the plan reaches any amount the places allow", () => {
  assert.deepEqual(pressEffect({ amount: 800, place: 0 }, "Right", 800, ALL_PLACES), { amount: 800, place: 1 });
  assert.deepEqual(pressEffect({ amount: 800, place: 2 }, "Right", 800, ALL_PLACES), { amount: 800, place: 4 }); // over the point
  assert.deepEqual(pressEffect({ amount: 800, place: 2 }, "Right", 800, WHOLE_PLACES), { amount: 800, place: 2 });
  assert.deepEqual(pressEffect({ amount: 800, place: 0 }, "Left", 800, ALL_PLACES), { amount: 800, place: 0 });
  assert.deepEqual(pressEffect({ amount: 750, place: 1 }, "Up", 800, ALL_PLACES), { amount: 800, place: 1 }); // clamped to the most
  assert.deepEqual(pressEffect({ amount: 50, place: 1 }, "Down", 800, ALL_PLACES), { amount: 0, place: 1 });
  // Every amount from every start, by the plan alone.
  for (const [max, places] of [
    [800, ALL_PLACES],
    [675, ALL_PLACES],
    [9999, ALL_PLACES],
    [300, WHOLE_PLACES],
  ] as const) {
    for (const goal of [0, 5, 10, 125, 300, 675, 800, 1234, 9999].filter(
      (g) => g <= max && (places === ALL_PLACES || g % 10 === 0 || g === max),
    )) {
      let state: AmountState = { amount: max, place: 0 };
      let presses = 0;
      for (; presses < 80; presses++) {
        const plan = planPress(state, goal, max, places);
        if (plan.button === null) {
          assert.equal(plan.why, "", `${goal} of ${max}`);
          break;
        }
        state = pressEffect(state, plan.button, max, places);
      }
      assert.equal(state.amount, goal, `${goal} of ${max} after ${presses} presses`);
    }
  }
  // Goods counted whole: a tenth cannot be set, and the plan says so.
  const stuck = planPress({ amount: 300, place: 0 }, 125, 300, WHOLE_PLACES);
  assert.equal(stuck.button, null);
  assert.match((stuck as { why: string }).why, /cannot set exactly 12\.5/);
});

/** A stand-in for the game's entry: it reads the controller once a frame and acts on one new press. */
class FakeEntry {
  amount: number;
  place = 0;
  open = true;
  taken = false;
  seen = 0;
  readonly max: number;
  readonly places: readonly number[];
  constructor(max: number, places: readonly number[] = ALL_PLACES) {
    this.max = max;
    this.places = places;
    this.amount = max; // the game starts at the most
  }
  view(): { entry: AmountEntry | null; seen: number } {
    return {
      entry: this.open ? { id: "amount.buy", amount: this.amount, max: this.max, place: this.place, places: this.places } : null,
      seen: this.seen,
    };
  }
  frame(buttons: number): void {
    const fresh = buttons & ~this.seen;
    this.seen = buttons;
    if (!this.open) return;
    const button = fresh & RIGHT ? "Right" : fresh & LEFT ? "Left" : fresh & UP ? "Up" : fresh & DOWN ? "Down" : "";
    if (button) ({ amount: this.amount, place: this.place } = pressEffect(this, button, this.max, this.places));
    else if (fresh & A) {
      this.open = false;
      this.taken = true;
    } else if (fresh & C) this.open = false;
  }
}
function run(typist: AmountTypist, fake: FakeEntry, limit = 2000): number {
  let frames = 0;
  for (; frames < limit; frames++) {
    const state = typist.status().state;
    if (!typist.busy || ((state === "there" || state === "over" || state === "cannot") && fake.seen === 0)) break;
    fake.frame(typist.frame(fake.view()));
  }
  return frames;
}

test("the typist takes the game's amount to what was typed and accepts only when asked and only when it reads exactly that", () => {
  const fake = new FakeEntry(800);
  const typist = new AmountTypist();
  const notes: string[] = [];
  typist.onNote = (text) => notes.push(text);
  for (const ch of "12.5") assert.equal(typist.type(fake.view().entry!, ch), true);
  assert.ok(run(typist, fake) < 2000);
  assert.equal(fake.amount, 125);
  assert.equal(typist.status().state, "there");
  assert.equal(fake.open, true); // nothing accepted yet
  // Backspace: the amount follows what is left.
  typist.backspace(fake.view().entry!);
  typist.backspace(fake.view().entry!);
  run(typist, fake);
  assert.equal(fake.amount, 120);
  assert.equal(typist.accept(fake.view().entry!), true);
  for (let f = 0; f < 60 && typist.busy; f++) fake.frame(typist.frame(fake.view()));
  assert.equal(fake.taken, true);
  assert.equal(typist.busy, false);
  assert.equal(typist.lastStop, "");
  assert.deepEqual(notes, []);
});

test("above the most the game goes to the most and Enter is refused; a tenth on goods counted whole is refused with a line", () => {
  const fake = new FakeEntry(675);
  const typist = new AmountTypist();
  const notes: string[] = [];
  typist.onNote = (text) => notes.push(text);
  for (const ch of "90") typist.type(fake.view().entry!, ch);
  run(typist, fake);
  assert.equal(fake.amount, 675);
  assert.equal(typist.status().state, "over");
  typist.accept(fake.view().entry!);
  run(typist, fake, 60);
  assert.equal(fake.open, true);
  assert.deepEqual(notes, ["The most here is 67.5."]);
  // Goods counted whole.
  const whole = new FakeEntry(300, WHOLE_PLACES);
  const second = new AmountTypist();
  const lines: string[] = [];
  second.onNote = (text) => lines.push(text);
  for (const ch of "12.5") second.type(whole.view().entry!, ch);
  run(second, whole);
  assert.equal(second.status().state, "cannot");
  second.accept(whole.view().entry!);
  run(second, whole, 60);
  assert.equal(whole.open, true);
  assert.match(lines.join(" "), /cannot set exactly 12\.5/);
});

test("the typist stops, pressing nothing more, when the entry goes away or the game does not answer", () => {
  const fake = new FakeEntry(800);
  const typist = new AmountTypist();
  const notes: string[] = [];
  typist.onNote = (text) => notes.push(text);
  typist.type(fake.view().entry!, "5");
  fake.frame(typist.frame(fake.view()));
  fake.open = false; // the game left the entry by itself
  let held = 0;
  for (let f = 0; f < AMOUNT_LIMITS.blind + 5; f++) held |= typist.frame(fake.view());
  assert.equal(held, 0);
  assert.equal(typist.busy, false);
  assert.equal(typist.lastStop, "the amount entry went away");
  // A game that never reads its controller.
  const stuck = new FakeEntry(800);
  const second = new AmountTypist();
  second.type(stuck.view().entry!, "5");
  for (let f = 0; f < 200 && second.busy; f++) second.frame(stuck.view());
  assert.equal(second.busy, false);
  assert.equal(second.lastStop, "the game did not take the press");
});

test("with a ROM the entry was not measured in nothing is recognised", () => {
  assert.equal(new AmountEntries(new Uint8Array(0x80000)).known, false);
  assert.match(menuInput.hint, /Trade Depot/);
  assert.match(menuInput.controls, /<kbd>Enter<\/kbd>/);
});

// ---- the running game (local game files)

const file = ownRomFile();
const rom = file ? cartridgeImage(file) : null;
const position = (name: string) => join(localPath("runtime/dev"), `starflight_${name}.state`);
const have = (name: string) =>
  !rom ? "needs a ROM in the library" : !existsSync(position(name)) ? `needs local/runtime/dev/starflight_${name}.state` : false;
const NONE = { buttons: 0, any: false };
const u16 = (m: Genesis, a: number) => (m.ram[a] << 8) | m.ram[a + 1];
const RECORDS = 0x95d8;

/** From the corridor into the Trade Depot and its Buy list, by buttons only. */
function tradeDepot(): { m: Genesis; menus: GameMenus; session: MenuSession } {
  const m = new Genesis(rom!, { cartridge: readCartridge(rom!, game.cartridge), battery: true });
  m.restore(decodeState(new Uint8Array(readFileSync(position("corridor_ready_to_launch")))) as MachineState);
  const frame = (buttons: number) => {
    m.setButtons(0, buttons);
    m.runFrame();
  };
  const menus = new GameMenus(m.rom);
  const pilot = new Pilot(pilotKnows(m.rom));
  pilot.ask({ on: "pilot", do: "door", id: "trade" });
  for (let f = 0; f < 1500 && (f === 0 || pilot.state === "working"); f++) frame(pilot.pad(m.ram, NONE));
  for (let f = 0; f < 10; f++) frame(0);
  for (let f = 0; f < 6; f++) frame(UP);
  for (let f = 0; f < 600 && !menus.read(m); f++) frame(0);
  const session = menuInput.open(m.rom) as MenuSession;
  assert.equal(menus.read(m)?.id, "starport.buttons");
  assert.equal(session.key(m, 1), true); // Buy
  play(m, session);
  assert.equal(menus.read(m)?.id, "starport.buy");
  return { m, menus, session };
}
/** Runs the session's presses until it has no more, checking the entry read against the processor on every frame. */
function play(m: Genesis, session: MenuSession, limit = 900, settle = 30): number {
  let frames = 0;
  const one = (buttons: number) => {
    m.setButtons(0, buttons);
    m.runFrame();
    const entry = session.amountEntry(m);
    if (!entry) return;
    // Where the processor is: in the frame wait, called from the entry's loop, with the record in a2.
    const pc = m.cpu.pc >>> 0;
    assert.ok(pc >= 0x329c && pc <= 0x32a8, "an entry is read only while the game waits in it");
    assert.equal(waitingAt(m.rom, m.ram)!.slot, m.cpu.r[15] & 0xffff);
    assert.equal(m.cpu.r[10] & 0xffff, RECORDS + 14 * u16(m, 0x9976), "the record the entry is for");
  };
  while (session.busy && frames++ < limit) {
    const state = session.amountTypist.status().state;
    if (!session.driver.busy && (state === "there" || state === "over" || state === "cannot") && frames > 3) break;
    one(session.pad(m, NONE, null));
  }
  for (let i = 0; i < settle; i++) one(session.pad(m, NONE, null));
  return frames;
}

test("on the game: the amount entry is read where the Trade Depot asks how much, and a typed amount is reached, taken and bought", {
  skip: have("corridor_ready_to_launch"),
}, () => {
  const { m, menus, session } = tradeDepot();
  // Not an entry yet: digits there are the list's number keys, and Enter is the player's.
  assert.equal(session.amountEntry(m), null);
  assert.equal(session.typed(m, "0"), false);
  assert.equal(session.typed(m, "Enter"), false);
  assert.equal(session.key(m, 1), true);
  play(m, session);
  const entry = session.amountEntry(m)!;
  assert.ok(entry, "the first row's amount entry");
  assert.equal(entry.id, "amount.buy");
  assert.equal(entry.amount, entry.max); // the game starts at the most
  assert.equal(menus.read(m), null); // and it is no menu
  const most = entry.max;
  assert.ok(most > 125, "room for the test's amount");
  // Enter and Backspace are typing keys only once something is typed.
  assert.equal(session.typed(m, "Enter"), false);
  assert.equal(session.typed(m, "Backspace"), false);
  for (const key of ["1", "2", ".", "5"]) assert.equal(session.typed(m, key), true);
  assert.match(session.takeNotes().join(" "), /Amount 12\.5/);
  play(m, session);
  assert.equal(session.amountEntry(m)!.amount, 125);
  assert.equal(session.amountTypist.status().state, "there");
  assert.equal(session.typed(m, "Enter"), true);
  play(m, session);
  assert.equal(session.busy, false);
  assert.equal(session.amountEntry(m), null);
  assert.equal(menus.read(m)?.id, "starport.buy"); // back in the list
  assert.deepEqual(session.takeNotes(), []);
  // Bought: the same row now allows that much less.
  assert.equal(session.key(m, 1), true);
  play(m, session);
  assert.equal(session.amountEntry(m)!.max, most - 125);
});

test("on the game: above the most nothing is taken, and the player's own press stops the typing with the entry left open", {
  skip: have("corridor_ready_to_launch"),
}, () => {
  const { m, session } = tradeDepot();
  session.key(m, 1);
  play(m, session);
  const most = session.amountEntry(m)!.max;
  for (const key of ["9", "9", "9"]) session.typed(m, key);
  play(m, session);
  assert.equal(session.amountTypist.status().state, "over");
  assert.equal(session.amountEntry(m)!.amount, most);
  session.takeNotes();
  assert.equal(session.typed(m, "Enter"), true);
  play(m, session, 60);
  assert.deepEqual(session.takeNotes(), [`The most here is ${showAmount(most)}.`]);
  assert.ok(session.amountEntry(m), "still open");
  // Backspace to nothing ends the typing; the game's amount stays.
  for (let i = 0; i < 3; i++) session.typed(m, "Backspace");
  assert.equal(session.busy, false);
  // The player's own press.
  session.typed(m, "5");
  assert.equal(session.pad(m, { buttons: LEFT, any: true }, null), 0);
  assert.equal(session.busy, false);
  assert.match(session.takeNotes().join(" "), /you pressed a button/);
  assert.ok(session.amountEntry(m), "still open");
});
