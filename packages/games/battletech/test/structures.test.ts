// BattleTech's structures on the map panel: the table read on invented memory, the targets'
// masks against the ROM's own routine tables, and (with the player's ROM and the saved position
// on Comstar, skipped without them) the two radar sites as targets.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { MAP_OFF, mapStructures } from "../panels.ts";
import type { MissionMapView } from "../panels.ts";
import {
  OBJECTIVE_OF_KIND,
  STRUCTURES,
  STRUCTURE_BYTES,
  STRUCTURE_COUNT,
  TARGET_KINDS,
  isTarget,
  readStructures,
  targetKindsFromRom,
} from "../structures.ts";
import { MISSIONS } from "../status.ts";
import { MISSION_LEGEND, missionCount, structureCount } from "../companion/draw.ts";
import { localPath } from "../../shared/localdata.ts";
import { drawWide } from "../../../wideview/render.ts";

const found = findGames().find((g) => g.known.game.id === "battletech");
const W = (m: Uint8Array, at: number, v: number) => {
  m[at] = (v >> 8) & 255;
  m[at + 1] = v & 255;
};

test("structures: the table's records, standing or down, buildings, targets and other things", () => {
  const ram = new Uint8Array(0x10000);
  W(ram, 0xcb36, 4); // Comstar
  const put = (i: number, block: number, x: number, y: number, hp: number, kind: number) => {
    const at = STRUCTURES + i * STRUCTURE_BYTES;
    W(ram, at, block);
    W(ram, at + 2, x);
    W(ram, at + 4, y);
    W(ram, at + 6, hp);
    W(ram, at + 8, 0xffff);
    W(ram, at + 10, kind);
  };
  put(0, 420, 672, 144, 280, 0x13); // a bunker: no objective on Comstar
  put(1, 2552, 1696, 816, 160, 0x16); // a radar site
  put(2, 430, 976, 152, 160, 0x1f); // a lone tree
  put(3, 0, 1200, 400, 0, 0x13); // destroyed
  assert.deepEqual(readStructures(ram), []); // no count yet
  W(ram, STRUCTURE_COUNT, 4);
  const all = readStructures(ram);
  assert.deepEqual(
    all.map((s) => [s.standing, s.target, s.building]),
    [
      [true, false, true],
      [true, true, true],
      [true, false, false],
      [false, false, true],
    ],
  );
  assert.deepEqual(mapStructures(ram), {
    structures: [
      { x: 21, y: 4, kind: "building" },
      { x: 53, y: 25, kind: "target", objective: 1, now: true },
      { x: 30.5, y: 4.3, kind: "other" },
    ],
    down: 1,
    fallen: [{ x: 37.5, y: 12 }],
  });
  // A building holding a gene canister (+8 4) is a target of Comstar's second objective, not yet the one now.
  W(ram, STRUCTURES + 8, 4);
  assert.deepEqual(readStructures(ram)[0].objective, 2);
  assert.deepEqual(mapStructures(ram).structures[0], { x: 21, y: 4, kind: "target", objective: 2 });
  W(ram, STRUCTURES + 8, 0xffff);
  W(ram, STRUCTURE_COUNT, 500); // not a sane count
  assert.deepEqual(readStructures(ram), []);
  W(ram, STRUCTURE_COUNT, 4);
  // The kinds' masks: the radar sites ($16) are targets on every mission; $17, $1E, $1F never.
  for (let m = 0; m < 5; m++) {
    assert.equal(isTarget(0x16, m), true);
    for (const k of [0x05, 0x17, 0x1e, 0x1f]) assert.equal(isTarget(k, m), false);
  }
  assert.equal(isTarget(0x13, 1), true);
  assert.equal(isTarget(0x13, 4), false);
  // Every kind an objective is given for is a target on that mission, and each objective named is a line of its Missions list.
  OBJECTIVE_OF_KIND.forEach((kinds, m) => {
    for (const [k, line] of Object.entries(kinds)) {
      assert.equal(isTarget(Number(k), m), true, `kind ${k} on ${m}`);
      assert.ok(line >= 1 && line <= MISSIONS[m].steps.length, `kind ${k} on ${m}`);
    }
  });
  // The gate's records (cleared when it opens) are neither drawn as fallen nor counted down.
  W(ram, STRUCTURE_COUNT, 5);
  put(4, 0, 2200, 800, 0, 0x17);
  assert.deepEqual([mapStructures(ram).fallen.length, mapStructures(ram).down], [1, 1]);
  W(ram, STRUCTURE_COUNT, 4);
  const v: MissionMapView = { ...MAP_OFF, on: true, structures: mapStructures(ram).structures, down: 1 };
  assert.equal(structureCount(v), "; 1 building and 1 target standing, 1 down");
  assert.equal(missionCount(v), "0 enemies placed; 1 building and 1 target standing, 1 down");
  assert.equal(structureCount(MAP_OFF), "");
  assert.match(MISSION_LEGEND, /^Orange targets \(number: objective; bright: now\), white buildings/);
});

test("the targets' masks are the ROM's own routine tables", { skip: !found && "no ROM" }, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  assert.deepEqual(
    [0, 1, 2, 3, 4].map((m) => targetKindsFromRom(rom, m)),
    TARGET_KINDS,
  );
});

const comstar = localPath("states/battletech/mission5_far.state");

test("on Comstar (saved position): the two radar sites are the targets, the bunkers and towers buildings", {
  skip: (!found && "no ROM") || (!existsSync(comstar) && "no saved position"),
}, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  const m = new Genesis(rom, { render: drawWide, sound: true, battery: true });
  m.restore(decodeState(new Uint8Array(readFileSync(comstar))) as MachineState);
  for (let i = 0; i < 4; i++) m.runFrame();
  const all = readStructures(m.ram);
  // 65 records (21 bunkers, 10 towers, 2 radar sites, 32 lone trees), none down.
  assert.equal(all.length, 65);
  assert.deepEqual(
    all.filter((s) => s.target).map((s) => s.kind),
    [0x16, 0x16],
  );
  assert.equal(all.filter((s) => s.building && !s.target).length, 31);
  // Each standing building's foot is on the buildings map (plane A) or right beside it.
  for (const s of all.filter((s) => s.building)) {
    const bx = s.x >> 5;
    const by = s.y >> 5;
    const near = [-1, 0].some((dy) => [-1, 0].some((dx) => m.ram[0x5c5c + (by + dy) * 100 + bx + dx] !== 0));
    assert.ok(near, `no building at ${s.x},${s.y}`);
  }
  assert.ok(all.every((s) => s.standing));
});
