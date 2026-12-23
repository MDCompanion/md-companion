// Dune's "Slow down on danger" (danger.ts). The rule on invented memory: an enemy counts within
// 8 squares of the player's unit or building and only on an uncovered square, a sandworm in sight
// is worm sign, and only a danger that is new slows the game. Then, with a ROM in the library and the
// saved state at the start of mission 1 (skipped without them): run as the game plays itself,
// nothing is called a danger at the start (the Ordos soldiers are under the shroud), the Ordos
// soldiers that come into the open near the player's units are, and the watch never writes. On
// Harkonnen mission 2 by password: an enemy harvester the game draws while its record reads not in
// use is counted, and every unit in use on the grid still is.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { localPath } from "../../shared/localdata.ts";
import { DangerWatch, NEAR_SQUARES, SANDWORM, dangers, slowDown, unitsInPlay } from "../danger.ts";
import { enterPassword, run } from "./password.ts";
import { GRID, GRID_SIDE, HAS_BUILDING, HAS_UNIT, PLAYER_HOUSE, SEEN, UNITS, UNIT_BYTES } from "../panels.ts";
import { game } from "../module.ts";
import { DRAWN, OBJECTS } from "../sprites.ts";

const MINE = 1;
const THEIRS = 2;

function blank(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  ram[PLAYER_HOUSE + 1] = MINE;
  return ram;
}
function square(ram: Uint8Array, x: number, y: number, flags: number, number = 0): void {
  const at = GRID + (y * GRID_SIDE + x) * 4;
  ram[at + 2] = flags;
  ram[at + 3] = number;
}
function unit(ram: Uint8Array, n: number, type: number, house: number, x: number, y: number, seen = true): void {
  const at = UNITS + n * UNIT_BYTES;
  ram[at] = n >> 8;
  ram[at + 1] = n & 0xff;
  ram[at + 2] = type;
  // On the game's drawing list: an object pointing at the unit's place, put in front of the list.
  const o = OBJECTS + n * 16;
  const place = 0xff0000 + at + 0xa;
  ram.set([place >>> 24, (place >> 16) & 0xff, (place >> 8) & 0xff, place & 0xff], o);
  ram[o + 0xe] = ram[DRAWN];
  ram[o + 0xf] = ram[DRAWN + 1];
  ram[DRAWN] = o >> 8;
  ram[DRAWN + 1] = o & 0xff;
  ram[at + 8] = house;
  const px = x * 256 + 128,
    py = y * 256 + 128;
  ram[at + 0xa] = py >> 8;
  ram[at + 0xb] = py & 0xff;
  ram[at + 0xc] = px >> 8;
  ram[at + 0xd] = px & 0xff;
  square(ram, x, y, HAS_UNIT | (seen ? SEEN : 0), n + 1);
}

test("an enemy counts within 8 squares of the player's building or unit, in sight only", () => {
  const ram = blank();
  square(ram, 20, 20, SEEN | HAS_BUILDING | MINE, 1); // the player's building
  unit(ram, 5, 4, THEIRS, 20 + NEAR_SQUARES, 20 + 3); // 8 across, 3 down: near
  unit(ram, 6, 4, THEIRS, 20 - NEAR_SQUARES - 1, 20); // 9 across: not near
  unit(ram, 7, 4, THEIRS, 20, 20 + 5, false); // near but under the shroud
  unit(ram, 8, 19, THEIRS, 21, 21); // a rocket in flight is not an enemy coming
  assert.deepEqual([...dangers(ram)], ["enemy 5"]);
  // The player's own unit counts as much as a building; another house's building does not.
  unit(ram, 9, 13, MINE, 40, 40);
  unit(ram, 10, 9, THEIRS, 40, 48);
  square(ram, 30, 30, SEEN | HAS_BUILDING | THEIRS, 2);
  assert.deepEqual([...dangers(ram)].sort(), ["enemy 10", "enemy 5"]);
  // Off the battlefield (no house): nothing.
  ram[PLAYER_HOUSE + 1] = 0xff;
  assert.equal(dangers(ram).size, 0);
});

test("a sandworm in sight is worm sign, wherever it is; under the shroud it is not", () => {
  const ram = blank();
  unit(ram, 40, SANDWORM, 3, 50, 50, false);
  assert.equal(dangers(ram).size, 0);
  square(ram, 50, 50, SEEN | HAS_UNIT, 41);
  assert.deepEqual([...dangers(ram)], ["worm 40"]);
});

test("only a new danger slows the game, and worm sign is named first", () => {
  const ram = blank();
  const w = new DangerWatch();
  square(ram, 20, 20, SEEN | HAS_BUILDING | MINE, 1);
  assert.equal(w.update(ram), null);
  unit(ram, 5, 4, THEIRS, 24, 20);
  assert.equal(w.update(ram), "Enemy near");
  assert.equal(w.update(ram), null, "still there: not again");
  unit(ram, 6, 9, THEIRS, 25, 20);
  unit(ram, 40, SANDWORM, 3, 50, 50);
  assert.equal(w.update(ram), "Worm sign");
  // Gone and back is new again: its object hidden (flags bit 7), then drawn.
  ram[OBJECTS + 5 * 16 + 7] = 0x80;
  assert.equal(w.update(ram), null);
  ram[OBJECTS + 5 * 16 + 7] = 0;
  assert.equal(w.update(ram), "Enemy near");
});

test("Dune steps its speed and offers the option; other cartridges get no watch", () => {
  assert.equal(game.speedSteps, true);
  assert.equal(game.slowDown, slowDown);
  assert.equal(slowDown.label, "Slow down on danger");
  assert.equal(slowDown.open(new Uint8Array(0x80000)), null);
  assert.equal(game.menuInput?.onWithTouch, true);
});

const found = findGames().find((g) => g.known.game.id === "dune");
const STATE = join(process.env.DUNE_STATES ?? localPath("states/dune"), "mission1-start.state");
const skip = found && existsSync(STATE) ? false : "no Dune ROM or no saved state";

test("from the start of mission 1: quiet at first, then the Ordos soldiers coming into the open near the player's units; reads only", {
  skip,
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = new Genesis(rom, { render: false });
  m.restore(decodeState(new Uint8Array(readFileSync(STATE))) as MachineState);
  const w = slowDown.open(rom)!;
  assert.ok(w);
  assert.equal(w.update(m.ram), null, "the soldiers near the base are under the shroud at the start");
  const events: { frame: number; why: string }[] = [];
  for (let f = 0; f < 2400; f++) {
    m.runFrame();
    const before = m.ram.slice();
    const why = w.update(m.ram);
    assert.ok(
      before.every((b, i) => b === m.ram[i]),
      "the watch never writes",
    );
    if (why) events.push({ frame: f, why });
  }
  // Measured: the first soldier comes into the open about 10 s in (frame 581), more after 30 s.
  assert.ok(events.length >= 1, "an enemy came near");
  assert.ok(
    events.every((e) => e.why === "Enemy near"),
    JSON.stringify(events),
  );
  assert.ok(events[0].frame > 300, `not at once: ${events[0].frame}`);
});

test("Harkonnen mission 2 by password: the enemy harvester whose record reads not in use is counted, and no unit in use is lost", {
  skip,
}, () => {
  // The Atreides harvester (record 43, type 16) reads 0 at +4 on many frames while the game draws it, so
  // a test of +4 alone would miss it.
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = new Genesis(rom, { render: false });
  m.restore(decodeState(new Uint8Array(readFileSync(STATE))) as MachineState);
  assert.ok(enterPassword(m, "DEMOLITION"), "the mentat's question");
  assert.equal(m.ram[PLAYER_HOUSE + 1], 0, "Harkonnen");
  let missedBefore = 0;
  run(m, 700, "", () => {
    const counted = new Set(unitsInPlay(m.ram).map((u) => u.n));
    for (let n = 0; n < 111; n++) {
      const at = UNITS + n * UNIT_BYTES;
      const onGrid = m.ram[at + 0xc] < GRID_SIDE && m.ram[at + 0xa] < GRID_SIDE;
      if (m.ram[at + 4] !== 0 && onGrid) assert.ok(counted.has(n), `unit ${n} in use and on the grid`);
      if (m.ram[at + 4] === 0 && counted.has(n)) missedBefore++;
    }
  });
  assert.ok(missedBefore > 0, "a test of +4 alone would miss a unit the game draws");
});
