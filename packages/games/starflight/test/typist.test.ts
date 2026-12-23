// Typing names with the keyboard (typist.ts). With invented memory: where a prompt is recognised,
// what a press does to the name, the way along the row. With local game files (skipped without
// them): a name typed, a letter taken back and the name finished on all three prompts of the game,
// by buttons only, as the player's input path gives them.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { PICKER_ROW, Typist, chooseEntry, deletePlan, entryFor, planWalk, promptsKnown, readPrompt, typistPad } from "../typist.ts";
import { ownRomFile } from "./ownfiles.ts";
import { localPath } from "../../shared/localdata.ts";

const put16 = (ram: Uint8Array, a: number, v: number) => {
  ram[a] = v >> 8;
  ram[a + 1] = v & 0xff;
};
/** Invented work RAM: the starport's prompt (from Personnel) waiting, cursor on `index`, `name` typed so far. */
function prompt(index: number, name: string): Uint8Array {
  const ram = new Uint8Array(0x10000);
  put16(ram, 0xffe0, 0x0001);
  put16(ram, 0xffe2, 0x462a);
  put16(ram, 0xffe4, 0x0001);
  put16(ram, 0xffe6, 0x451e);
  put16(ram, 0x9984, index);
  put16(ram, 0x9986, Math.min(name.length, 7));
  for (let i = 0; i < 8; i++) ram[0x998a + i] = (name[i] ?? " ").charCodeAt(0);
  return ram;
}

test("a prompt is recognised only by its loop's return address and sane variables", () => {
  assert.deepEqual(readPrompt(prompt(3, "ZO")), { id: "name.starport", row: PICKER_ROW, index: 3, pos: 2, text: "ZO      " });
  const other = prompt(3, "ZO");
  put16(other, 0xffe6, 0x4520); // another caller
  assert.equal(readPrompt(other), null);
  const bad = prompt(29, "");
  assert.equal(readPrompt(bad), null);
  const lower = prompt(0, "zo");
  assert.equal(readPrompt(lower), null);
  const cancelled = prompt(0, "");
  put16(cancelled, 0x93ac, 1);
  assert.equal(readPrompt(cancelled), null);
  assert.equal(promptsKnown(new Uint8Array(0x80000)), false);
});

test("what a press does to the name, the shorter way along the row, and taking a letter back", () => {
  assert.deepEqual(chooseEntry(PICKER_ROW, { pos: 0, text: "        " }, 25), { pos: 1, text: "Z       " });
  assert.deepEqual(chooseEntry(PICKER_ROW, { pos: 7, text: "ABCDEFGH" }, 0), { pos: 7, text: "ABCDEFGA" }); // the last place is replaced
  assert.deepEqual(planWalk(29, 0, 25), ["Left", "Left", "Left", "Left"]); // round the end
  assert.deepEqual(planWalk(29, 0, 2), ["Right", "Right"]);
  assert.equal(entryFor(PICKER_ROW, "q"), 16);
  assert.equal(entryFor(PICKER_ROW, "1"), -1);
  assert.deepEqual(deletePlan({ pos: 2, text: "ZO      " }), [27, 26, 27]);
  assert.equal(deletePlan({ pos: 0, text: "        " }), null);
});

test("the player's own press drops the typing with nothing more pressed", () => {
  const ty = new Typist();
  const ram = prompt(0, "");
  ty.type(readPrompt(ram)!, "C");
  assert.equal(typistPad(ty, ram, { buttons: 0, any: false }), 8); // Right toward C
  assert.equal(typistPad(ty, ram, { buttons: 4, any: true }), 0);
  assert.equal(ty.busy, false);
});

// ---- the running game (local game files)

const file = ownRomFile();
const rom = file ? cartridgeImage(file) : null;
const position = (name: string) => join(localPath("runtime/dev"), `starflight_${name}.state`);
const have = (...names: string[]) =>
  !rom
    ? "needs a ROM in the library"
    : names.find((n) => !existsSync(position(n)))
      ? "needs local/runtime/dev/starflight_name_*.state"
      : false;
function boot(name: string): Genesis {
  const m = new Genesis(rom!, { cartridge: readCartridge(rom!, game.cartridge), battery: true });
  m.restore(decodeState(new Uint8Array(readFileSync(position(name)))) as MachineState);
  for (let i = 0; i < 8; i++) m.runFrame();
  return m;
}
function typeOut(m: Genesis, ty: Typist, limit: number): number {
  let f = 0;
  for (; f < limit && ty.busy; f++) {
    m.setButtons(0, typistPad(ty, m.ram, { buttons: 0, any: false }));
    m.runFrame();
  }
  m.setButtons(0, 0);
  return f;
}
const ascii = (m: Genesis, a: number) => String.fromCharCode(...m.ram.slice(a, a + 8));

test("on the game: the keyboard types a name on the captain's, a crew member's and the ship's prompts", {
  skip: have("name_title", "name_crew", "name_ship"),
}, () => {
  assert.ok(promptsKnown(rom));
  for (const name of ["name_title", "name_crew", "name_ship"]) {
    const m = boot(name);
    const p = readPrompt(m.ram);
    assert.ok(p, name);
    const notes: string[] = [];
    const ty = new Typist();
    ty.onNote = (n) => notes.push(n);
    ty.type(p, "Zoe Ax");
    ty.backspace(p);
    ty.type(p, "q");
    typeOut(m, ty, 3000);
    assert.equal(ty.lastStop, "", name);
    assert.equal(readPrompt(m.ram)!.text, "ZOE AQ  ", name);
    ty.done(readPrompt(m.ram)!);
    typeOut(m, ty, 600);
    for (let f = 0; f < 60; f++) m.runFrame();
    assert.equal(ty.lastStop, "", name);
    assert.equal(readPrompt(m.ram), null, `${name}: the prompt closed`);
    assert.deepEqual(notes, []);
    if (name === "name_title") assert.equal(ascii(m, 0xc498).slice(0, 6), "ZOE AQ");
    if (name === "name_ship") assert.equal(ascii(m, 0x95cf), "ZOE AQ  ");
  }
});
