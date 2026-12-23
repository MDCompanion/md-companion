// Rings of Power: the module keeps its EEPROM, the Tweaks leave the ROM's sum of longs as it was,
// the explored record marks, saves and loads cells, and (with a local game file, found by
// library.ts, skipped without it) buttons reach play from power-on, where walking marks cells and
// takes food and water on the plain machine and none with the Tweak, and a new game has the Map and
// the Sextant only with the other Tweak.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { patchFits, patchValid } from "../../../machine/src/patch.ts";
import { ringsOfPower } from "../../catalogue/games.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { FOOD_WATER_KEPT, HOUSE_RULES, START_MAP_SEXTANT, balanced } from "../houserules.ts";
import { FOOD, GOLD, HEALTH, Stood, WATER, X, Y, inPlay, readStatus } from "../panels.ts";

const found = findGames().find((g) => g.known.game.id === "rings-of-power");

/** The game's own check: longs from 0 to $FD07B, leaving out the long at $18C. */
function romSum(rom: Uint8Array): number {
  let s = 0;
  for (let a = 0; a < 0xfd07c; a += 4)
    if (a !== 0x18c) s = (s + ((rom[a] << 24) | (rom[a + 1] << 16) | (rom[a + 2] << 8) | rom[a + 3])) >>> 0;
  return s;
}

test("the module is the catalogue line with two Tweaks, the EEPROM and no wide view", () => {
  assert.equal(game.id, ringsOfPower.id);
  assert.equal(game.title, ringsOfPower.title);
  assert.deepEqual(game.cartridge, ringsOfPower.cartridge);
  assert.deepEqual(
    HOUSE_RULES.map((r) => r.id),
    ["food-water", "map-sextant"],
  );
  assert.equal(game.wideView, undefined);
  for (const r of HOUSE_RULES) assert.ok(patchValid(r.patch, 0x100000), r.id);
});

test("a balanced patch leaves the sum of longs unchanged", () => {
  const rom = new Uint8Array(0x100000);
  rom.set([0x12, 0x34, 0x56], 0x4001);
  const before = romSum(rom);
  const patch = balanced("t", [{ at: 0x4001, expect: [0x12, 0x34, 0x56], put: [0xfe, 0x01, 0x99] }], 0xc8);
  for (const e of patch.edits) rom.set(e.put, e.at);
  assert.equal(romSum(rom), before);
  assert.equal(FOOD_WATER_KEPT.edits.at(-1)!.at, 0xc0);
  assert.equal(START_MAP_SEXTANT.edits.at(-1)!.at, 0xc4);
});

test("the Tweaks fit a ROM in the library and keep its start-up sum", { skip: !found && "no ROM" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  assert.equal(romSum(rom), 0x8f33608c);
  for (const p of [FOOD_WATER_KEPT, START_MAP_SEXTANT]) {
    assert.ok(patchFits(rom, p), p.id);
    for (const e of p.edits) rom.set(e.put, e.at);
  }
  assert.equal(romSum(rom), 0x8f33608c);
});

test("the explored record: gating, marking, the view, saving and loading", () => {
  const ram = new Uint8Array(0x10000);
  const put = (at: number, v: number) => {
    ram[at] = v >> 8;
    ram[at + 1] = v & 0xff;
  };
  const stood = new Stood();
  stood.observe(ram);
  assert.equal(stood.size, 0, "nothing marked before a game");
  assert.equal(stood.view().on, false);
  put(X, 0x6f);
  put(Y, 0x7d);
  put(HEALTH, 20);
  put(GOLD, 1000);
  put(FOOD, 2000);
  put(WATER, 1990);
  assert.equal(inPlay(ram), true);
  stood.observe(ram);
  stood.observe(ram);
  put(Y, 0x7c);
  stood.observe(ram);
  assert.equal(stood.size, 2);
  assert.ok(stood.has(0x6f, 0x7d) && stood.has(0x6f, 0x7c));
  const v = stood.view();
  assert.equal(v.on, true);
  assert.deepEqual(v.party, { x: 0x6f, y: 0x7c });
  assert.deepEqual(v.bounds, { x0: 0x6f, y0: 0x7c, x1: 0x6f, y1: 0x7d });
  assert.deepEqual(v.status, readStatus(ram));
  assert.deepEqual(readStatus(ram), { gold: 1000, health: 20, food: 2000, water: 1990 });
  const again = new Stood();
  again.load(JSON.parse(JSON.stringify(stood.save())));
  assert.equal(again.size, 2);
  assert.ok(again.has(0x6f, 0x7c));
  assert.equal(again.changed, false);
  again.load({ version: 2, cells: "1" });
  again.load("nonsense");
  assert.equal(again.size, 2);
  assert.equal(again.mark(5000, 1), false, "beyond the record");
});

/** Power-on to play (the opening message still up): Start at 2200, Down and Start for a new game. */
function toPlay(m: Genesis): void {
  const run = (frames: number, button = "") => {
    const mask = button ? buttonMask(button) : 0;
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, mask);
      m.runFrame();
    }
  };
  run(2200);
  run(6, "Start");
  run(94);
  run(6, "Down");
  run(30);
  run(6, "Start");
  run(3620 - m.frame);
}

test("buttons reach play from power-on; walking marks cells; the Tweaks keep food and water and give the Map and the Sextant", {
  skip: found ? false : "no Rings of Power ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const cartridge = readCartridge(rom, game.cartridge);
  const plain = new Genesis(rom, { cartridge });
  const tweaked = new Genesis(rom, { cartridge });
  assert.equal(tweaked.applyPatch(FOOD_WATER_KEPT), "done");
  assert.equal(tweaked.applyPatch(START_MAP_SEXTANT), "done");
  const stood = new Stood();
  for (const m of [plain, tweaked]) {
    toPlay(m);
    assert.equal(inPlay(m.ram), true);
    assert.deepEqual(readStatus(m.ram), { gold: 1000, health: 20, food: 2000, water: 2000 });
  }
  assert.equal(plain.ram[0xc340], 0x01);
  assert.equal(tweaked.ram[0xc340], 0xc1);
  for (let i = 0; i < 600; i++) {
    for (const m of [plain, tweaked]) {
      m.setButtons(0, buttonMask(i < 300 ? "Up" : "Left"));
      m.runFrame();
    }
    if (i % 4 === 0) stood.observe(plain.ram);
  }
  assert.ok(stood.size >= 4, `${stood.size} cells marked`);
  assert.ok(readStatus(plain.ram).food < 2000 && readStatus(plain.ram).water < 2000, JSON.stringify(readStatus(plain.ram)));
  assert.equal(readStatus(tweaked.ram).food, 2000);
  assert.equal(readStatus(tweaked.ram).water, 2000);
});
