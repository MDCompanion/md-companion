import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { localPath } from "../../shared/localdata.ts";
import { partyView } from "../panels.ts";
import { techniqueView } from "../techniques.ts";

const found = findGames().find((g) => g.known.game.id === "phantasy-star-2");
const state = (name: string) => localPath("states/phantasy-star-2/ps2_" + name + ".state");
function menu(name: string) {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = new Genesis(rom, { render: true, sound: true });
  m.restore(decodeState(new Uint8Array(readFileSync(state(name)))) as MachineState);
  const input = (...buttons: string[]) => {
    for (const button of buttons)
      for (let i = 0; i < (button === "wait" ? 210 : 42); i++) {
        m.setButtons(0, i < 4 && button !== "wait" ? buttonMask(button) : 0);
        m.runFrame();
      }
    return techniqueView(m.ram, rom, partyView(m.ram));
  };
  return Object.assign(input, { party: () => partyView(m.ram) });
}
// Field and battle menu routes from the Technique Guide linked in techniques.ts.
test("field techniques follow the caster before confirmation and cap healing at missing HP", {
  skip: !found || !existsSync(state("shure")),
}, () => {
  const input = menu("shure");
  assert.equal(input("C", "Down", "Down", "C"), null);
  const travel = input("C");
  assert.equal(travel?.cost, 8);
  assert.equal(travel?.casts, 3);
  assert.match(travel!.effect, /town/);
  assert.equal(input("B"), null);
  const heal = input("Down", "C");
  assert.equal(heal?.cost, 3);
  assert.equal(heal?.casts, 6);
  assert.equal(heal?.tp, 20);
  assert.deepEqual(
    heal?.targets.map((t) => t.result),
    ["+13 HP", "Full"],
  );
  assert.equal(input("B"), null);
});
test("battle orders show fire before a target is chosen and drop the preview on Back", {
  skip: !found || !existsSync(state("battle")),
}, () => {
  const input = menu("battle");
  assert.equal(input("wait", "Down", "C", "C", "C", "Right"), null);
  const spell = input("C");
  assert.equal(spell?.cost, 2);
  assert.equal(spell?.casts, 7);
  assert.match(spell!.effect, /Fire against one enemy/);
  assert.equal(input("B"), null);
});
test("a page control is not a spell, and low TP and sacrifice stay visible", () => {
  const rom = new Uint8Array(0x14000),
    r = new Uint8Array(65536);
  // Invented labels, table pointer, party and menu. The first row advances pages.
  rom.set([0x47, 0xf9, 0, 1, 0, 0], 0xff22);
  rom.set([11, 12, 13, 0, 0, 5], 0x10000 + 8);
  rom.set([14, 15, 16, 0, 0, 1], 0x10000 + 8 * 45);
  r[0xf600] = 0x14;
  r[0xde55] = 0x66;
  r[0xde57] = 2;
  r[0xde51] = 4;
  r[0xc005] = 12;
  r[0xc003] = 10;
  r[0xc007] = 3;
  r[0xc00b] = 1;
  r[0xc025] = 6;
  r[0xc810] = 1;
  r[0xc815] = 45;
  const read = () => techniqueView(r, rom, partyView(r));
  assert.equal(read(), null);
  r[0xde50] = 1;
  assert.equal(read()?.casts, 0);
  r[0xdeed] = 4;
  r[0xde51] = 2;
  r[0xde50] = 2;
  assert.equal(read()?.danger, true);
  assert.equal(read()?.casts, 1);
  r[0xde50] = 0;
  assert.equal(read(), null);
});

test("the actual field cast matches the capped preview and TP cost", { skip: !found || !existsSync(state("shure")) }, () => {
  const input = menu("shure");
  const heal = input("C", "Down", "Down", "C", "Down", "C")!;
  const before = input.party();
  // Choose the first member and advance both messages before HP is credited.
  input("C", "C", "wait", "C", "wait", "C", "wait");
  const after = input.party();
  assert.equal(after[0].hp, before[0].hp + 13);
  assert.equal(after[1].tp, heal.tp - heal.cost);
});
