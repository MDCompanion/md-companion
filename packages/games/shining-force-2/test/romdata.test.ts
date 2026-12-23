// The cartridge's tables and pictures, and the walking costs against the game's own. Needs a ROM in
// the library, and for the costs a saved position (game data, never in the repository); without them it is skipped.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState as unpackState } from "../../../machine/src/state.ts";
import { localPath } from "../../shared/localdata.ts";
import { artFits, enemySprite, memberSprite, packPicture, pictureOf, readPicture } from "../art.ts";
import { decodeState } from "../decode.ts";
import { battleExtras, walkCosts } from "../forecast.ts";
import { GRID_SIZE, MAP } from "../memory-map.ts";
import {
  BATTLE_NAMES,
  battleArea,
  battleLeader,
  chests,
  critical,
  itemInfo,
  PLACE_NAMES,
  spellInfo,
  tablesFit,
  titled,
} from "../romdata.ts";
import { scene } from "../scene.ts";
import { romFile } from "../tools/harness.ts";

const file = romFile();
const rom = file ? new Uint8Array(readFileSync(file)) : null;
const skip = rom ? false : "needs the ROM";

test("names in small letters, whatever the words", () => {
  assert.equal(titled("HUGE RAT"), "Huge Rat");
  assert.equal(titled(""), "");
});

test("a cartridge without the tables reads as having none", () => {
  const blank = new Uint8Array(0x400);
  assert.equal(tablesFit(blank), false);
  assert.equal(artFits(blank), false);
  assert.equal(memberSprite(blank, 0, 0), 0);
  for (const name of ["p0", "s1", "t1", "i1"]) assert.equal(pictureOf(blank, name), null, name);
});

test("items, spells and battles read sensibly from the cartridge", { skip }, () => {
  assert.ok(tablesFit(rom!));
  const items = Array.from({ length: 127 }, (_, i) => itemInfo(rom!, i)!);
  assert.ok(items.every((i) => i && i.price >= 0 && i.reach[0] <= i.reach[1] && i.reach[1] <= 3));
  assert.ok(
    items.filter((i) => i.kind === "weapon").every((i) => i.attack > 0),
    "every weapon adds attack",
  );
  const heal = [1, 2, 3, 4].map((l) => spellInfo(rom!, 0, l)!);
  assert.ok(
    heal.every((s, i) => s.kind === "heal" && (i === 0 || s.power >= heal[i - 1].power)),
    "a stronger level heals no less",
  );
  for (let n = 0; n < BATTLE_NAMES.length; n++) {
    const a = battleArea(rom!, n)!;
    assert.ok(a.width > 0 && a.x + a.width <= 64 && a.height > 0 && a.y + a.height <= 64 && a.map < PLACE_NAMES.length, `battle ${n}`);
    assert.ok(battleLeader(rom!, n) === null || battleLeader(rom!, n) === 0x80);
  }
  assert.deepEqual([critical(rom!, 0)!.one > 0, critical(rom!, 8)], [true, null]);
  const all = PLACE_NAMES.flatMap((_, map) => chests(rom!, map));
  assert.ok(all.length > 40 && all.every((c) => c.x < 64 && c.y < 64));
});

test("every portrait, map sprite and icon the panels ask for can be drawn", { skip }, () => {
  for (let k = 0; k < 103; k++) assert.ok(pictureOf(rom!, `s${enemySprite(rom!, k)}`), `enemy ${k}`);
  for (let m = 0; m < 30; m++) for (const c of [0, 5, 12, 20]) assert.ok(pictureOf(rom!, `s${memberSprite(rom!, m, c)}`), `member ${m}`);
  for (let i = 0; i < 127; i++) assert.ok(pictureOf(rom!, `i${i}`), `item ${i}`);
  assert.equal(pictureOf(rom!, "s254")!.width, 48, "the great enemies are twice the size");
  const p = pictureOf(rom!, "p0")!;
  assert.deepEqual(readPicture(packPicture(p)), p);
});

const at = resolve(localPath("states/shining-force-2"), "battle2_start.state");
test("where a unit can walk is the game's own answer, square for square", {
  skip: skip || (existsSync(at) ? false : "needs the saved position"),
}, () => {
  const m = new Genesis(rom!, { battery: true, sound: false });
  m.restore(unpackState(new Uint8Array(readFileSync(at))) as MachineState);
  let settled = 0;
  for (let f = 0; f < 3000 && settled < 20; f++) {
    m.setButtons(0, f % 30 < 3 && !settled ? 0x20 : 0);
    m.runFrame();
    settled = scene(m).detail === "moving" ? settled + 1 : 0;
  }
  assert.equal(settled, 20, "a unit is being moved");
  const b = decodeState(m.ram).battle!;
  const me = b.units.find((u) => u.combatant === b.turn!.combatant)!;
  const costs = walkCosts(m.ram, rom!, me, b.units);
  assert.deepEqual(costs, m.ram.slice(MAP.moveCost.addr, MAP.moveCost.addr + GRID_SIZE * GRID_SIZE));
  const x = battleExtras(m.ram, rom!, b, "moving");
  assert.ok(x.reach!.some(Boolean) && x.danger!.some(Boolean) && Object.keys(x.attacks!).length > 0);
});
