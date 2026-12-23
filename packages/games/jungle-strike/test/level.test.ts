// Jungle Strike's level, structures and map list, by Desert Strike's code with this game's facts
// (module.ts): with a ROM in the library (found by library.ts, skipped without it), reached by buttons
// from power-on. Campaign 1 from the start; campaign 6 (byte-coded pieces) with the game's own
// password from a public guide (retromaggedon.com, "Jungle Strike (Genesis) Passwords"), typed in
// by buttons while the test reads the letter under the cursor. Over the console's picture the
// terrain read from the ROM is the game's plane B and the structures stamped from the records are
// its plane A, cell for cell.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { JUNGLE_LEVEL, JUNGLE_OBJECTS, wideView } from "../module.ts";
import { JUNGLE_STATUS } from "../panels.ts";
import { LevelCache, setTiles, worldOrigin } from "../../desert-strike/level.ts";
import { readMapList, readStructures, readThings, stamp, tileBase } from "../../desert-strike/objects.ts";
import { strikeViews } from "../../desert-strike/panels.ts";
import { buildLevelArt } from "../../desert-strike/artlevel.ts";
import { legendRows } from "../../desert-strike/companion/draw.ts";
import type { LevelView } from "../../desert-strike/panels.ts";
import { u16 as word, u32 as long } from "../../shared/bytes.ts";
import { drawWide } from "../../../wideview/render.ts";

const found = findGames().find((g) => g.known.game.id === "jungle-strike");

/** Power-on to the main menu. */
const MENU: [number, string][] = [
  [1500, ""],
  [10, "Start"],
  [600, ""],
  [10, "Start"],
  [300, ""],
];
/** The letters of the password being typed: work RAM from $FF1088. */
const TYPED = 0x1088;
/** The helicopter object's pointer: 0 until the flight begins. */
const HELICOPTER = 0x29e8;

function press(m: Genesis, list: [number, string][]): void {
  for (const [frames, held] of list)
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, held ? held.split("+").reduce((a, b) => a | buttonMask(b as Parameters<typeof buttonMask>[0]), 0) : 0);
      m.runFrame();
    }
}

/** From the main menu: A opens the password box; Up steps the letter under the cursor, Right moves on. */
function typePassword(m: Genesis, password: string): void {
  press(m, [
    [6, "A"],
    [120, ""],
  ]);
  for (let i = 0; i < password.length; i++) {
    for (let n = 0; m.ram[TYPED + i] !== password.charCodeAt(i); n++) {
      assert.ok(n < 80, `letter ${i + 1} of the password`);
      press(m, [
        [2, "Up"],
        [6, ""],
      ]);
    }
    press(m, [
      [2, "Right"],
      [8, ""],
    ]);
  }
  press(m, [
    [4, "Start"],
    [60, ""],
  ]);
}

/** Start from the menu, through the briefing, until the helicopter is in the air. */
function fly(m: Genesis): void {
  press(m, [[60, ""]]);
  for (let n = 0; long(m.ram, HELICOPTER) === 0; n++) {
    assert.ok(n < 20, "the flight begins");
    press(m, [
      [10, "Start"],
      [290, ""],
    ]);
  }
  press(m, [[240, ""]]);
}

/** Every cell of the console's picture on every tenth of `frames` frames flying: the terrain and the structures against the game's planes. */
function check(m: Genesis, frames: number): { terrain: number; structures: number; filled: number } {
  const rules = wideView(m);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  const cache = new LevelCache(m.rom, JUNGLE_LEVEL);
  let terrain = 0;
  let structures = 0;
  let filled = 0;
  for (let f = 0; f < frames; f++) {
    rules.beforeFrame();
    press(m, [[1, f < frames / 2 ? "Up" : "Up+Right"]]);
    if (f % 10) continue;
    const level = cache.now(m.ram)!;
    assert.ok(level, `the level on frame ${m.frame}`);
    const cells = new Int32Array(level.width * level.height);
    for (const s of readStructures(m.ram, m.rom, JUNGLE_OBJECTS)) {
      const base = tileBase(m.ram, m.rom, JUNGLE_OBJECTS, s.piece);
      if (base >= 0) stamp(cells, level.width, level.height, m.rom, s, base);
    }
    const o = worldOrigin(m, JUNGLE_LEVEL);
    const planeA = (m.vdp.reg[2] & 0x38) << 10;
    const planeB = (m.vdp.reg[4] & 7) << 13;
    for (let sy = 1; sy < 27; sy++)
      for (let sx = 1; sx < 39; sx++) {
        const wx = (o.x + sx * 8) >> 3;
        const wy = (o.y + sy * 8) >> 3;
        if (wx < 0 || wy < 0 || wx >= level.width || wy >= level.height) continue;
        const at = ((wy & 63) * 64 + (wx & 63)) * 2;
        assert.equal(level.cells[wy * level.width + wx], word(m.vdp.vram, planeB + at), `terrain ${wx},${wy} on frame ${m.frame}`);
        terrain++;
        let e = word(m.vdp.vram, planeA + at);
        if ((e & 0x7ff) === JUNGLE_LEVEL.byteZero) e = 0; // the game's blank
        assert.equal(cells[wy * level.width + wx], e, `structure cell ${wx},${wy} on frame ${m.frame}`);
        structures++;
        if (e) filled++;
      }
  }
  assert.equal(rules.scene, "flight");
  return { terrain, structures, filled };
}

test("without a level in play the records and the map list read as none", () => {
  const ram = new Uint8Array(0x10000);
  const rom = new Uint8Array(0x200000);
  assert.deepEqual(readStructures(ram, rom, JUNGLE_OBJECTS), []);
  assert.deepEqual(readThings(ram, rom, JUNGLE_OBJECTS), []);
  assert.deepEqual(readMapList(rom, JUNGLE_OBJECTS, 0), []);
  assert.equal(new LevelCache(rom, JUNGLE_LEVEL).now(ram), null);
  assert.equal(strikeViews(rom, JUNGLE_STATUS, JUNGLE_LEVEL)(ram).map.legend, undefined);
});

test("campaign 1 in flight: terrain and structures are the game's planes; the map has its colours, marks and missions", {
  skip: found ? false : "no jungle-strike ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = new Genesis(rom, { render: drawWide });
  press(m, MENU);
  fly(m);
  assert.equal(word(m.ram, JUNGLE_LEVEL.campaign), 0);
  // The terrain's tiles unpacked from the ROM are the ones in video memory (the set at its base).
  const piece = long(rom, long(rom, long(rom, JUNGLE_LEVEL.levelList) + 0x5c));
  const set = long(rom, long(m.ram, JUNGLE_OBJECTS.tileSets) + word(rom, piece + 4));
  const tiles = setTiles(rom, long(rom, set + 0x1a));
  const base = tileBase(m.ram, rom, JUNGLE_OBJECTS, piece);
  assert.ok(tiles.length > 16 * 100 && base > 0);
  for (let i = 0; i < tiles.length; i++) assert.equal(tiles[i], word(m.vdp.vram, base * 32 + i * 2), `tile word ${i}`);

  // Some buildings' type records give palette line 1, which the game's stamper adds to every tile
  // (stamped without it, the far ones showed in line 0's sandier colours past the picture).
  const lines = readStructures(m.ram, rom, JUNGLE_OBJECTS).map((s) => s.attribute);
  assert.ok(lines.includes(0x2000) && lines.every((a) => a === 0 || a === 0x2000), "palette line 0 or 1");
  // The Game art map adds it too: without it the picture comes out different.
  const art = (zero: boolean) =>
    buildLevelArt(
      rom,
      JUNGLE_LEVEL,
      0,
      m.ram,
      readStructures(m.ram, rom, JUNGLE_OBJECTS).map((s) => (zero ? { ...s, attribute: 0 } : s)),
    )!.bytes;
  assert.notDeepEqual(art(false), art(true), "map art uses the buildings' palette line");
  const seen = check(m, 120);
  assert.equal(seen.terrain, seen.structures);
  assert.ok(seen.terrain > 10000, `cells checked (${seen.terrain})`);
  assert.ok(seen.filled > 500, `structures were on screen (${seen.filled} cells)`);

  const v = strikeViews(rom, JUNGLE_STATUS, JUNGLE_LEVEL)(m.ram);
  assert.deepEqual(JSON.parse(JSON.stringify(v)), v, "JSON-safe");
  assert.equal(v.map.width * v.map.height, 64 * 64);
  assert.equal(v.map.colours!.length, v.map.squares.length * 3);
  assert.ok(new Set(v.map.colours!.match(/.../g)).size > 3, "grass, roads and more: not one colour");
  const legend = v.map.legend!;
  assert.deepEqual(
    legend.filter((l) => l.mission > 0).map((l) => l.mission),
    [1, 2, 3, 4, 5, 6],
  );
  const by = (type: string) => legend.filter((l) => l.type === type).map((l) => l.total);
  assert.deepEqual(by("fuel"), [10]);
  // Seven of the ten ammo crates (and the seven ammo trucks that carry them) are records past the first run of things.
  assert.deepEqual(by("ammo"), [10]);
  assert.equal(legend.find((l) => l.name === "Ammo truck")!.total, 7);
  // People to rescue: the things the winch counts in the load, seven, all inside buildings.
  assert.deepEqual(by("people"), [7]);
  assert.equal(legend[0].protect, true, "the monuments are to be kept");
  assert.deepEqual(by("landing"), [2]);
  assert.ok(by("structure")[0] > 20, "buildings");
  assert.ok(legend[0].total > 0 && legend[1].total > 0, "the first two missions' targets are named by the records");
  assert.equal(
    v.map.marks!.length,
    legend.reduce((n, l) => n + l.total, 0),
  );
  assert.equal(legendRows(v.map)[0].text.startsWith("1. "), true);
});

test("campaign 6 by its password: byte-coded terrain and structures are the game's planes", {
  skip: found ? false : "no jungle-strike ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = new Genesis(rom, { render: drawWide });
  press(m, MENU);
  typePassword(m, "WS6MHPZJFTZ");
  fly(m);
  assert.equal(word(m.ram, JUNGLE_LEVEL.campaign), 5);
  const level = new LevelCache(rom, JUNGLE_LEVEL).now(m.ram)!;
  assert.equal(
    level.words.every((w) => w === 0),
    true,
    "all byte-coded pieces",
  );
  const seen = check(m, 120);
  assert.ok(seen.terrain > 10000, `cells checked (${seen.terrain})`);
  assert.ok(seen.filled > 500, `structures were on screen (${seen.filled} cells)`);
  assert.equal(readMapList(rom, JUNGLE_OBJECTS, 5).filter((e) => e.mission > 0).length, 8);
});

test("a mission whose targets are to be kept is never called done; people show how many are left", () => {
  const v: LevelView = {
    on: true,
    campaign: 1,
    width: 1,
    height: 1,
    squares: "3",
    at: null,
    legend: [
      { name: "Monuments", type: "goal", mission: 1, total: 5, left: 0, protect: true },
      { name: "Terrorist HQ", type: "goal", mission: 2, total: 3, left: 0 },
      { name: "People to rescue", type: "people", mission: 0, total: 7, left: 6 },
    ],
  };
  assert.deepEqual(
    legendRows(v).map((r) => r.count),
    ["0/5", "done", "6/7"],
  );
});

/** The helicopter's place in the world: words +$5A (x) and +$5E (y) of its object. */
function heli(m: Genesis): [number, number] {
  const at = long(m.ram, HELICOPTER) & 0xffff;
  return [word(m.ram, at + 0x5a), word(m.ram, at + 0x5e)];
}

/** Flies to (x, y) by buttons: Up flies forward, Left and Right turn; steers by the way it is moving. */
function flyTo(m: Genesis, x: number, y: number, near = 40): void {
  let prev = heli(m);
  let held = "Up";
  for (let i = 0; ; i++) {
    assert.ok(i < 3000, `reach ${x},${y} (at ${heli(m)})`);
    press(m, [[1, held]]);
    if (i % 6) continue;
    const [hx, hy] = heli(m);
    const [dx, dy, vx, vy] = [x - hx, y - hy, hx - prev[0], hy - prev[1]];
    prev = [hx, hy];
    if (Math.hypot(dx, dy) < near) break;
    if (Math.hypot(vx, vy) < 1) {
      held = "Up";
      continue;
    }
    const turn = Math.atan2(vx * dy - vy * dx, vx * dx + vy * dy);
    held = Math.abs(turn) < 0.25 ? "Up" : Math.abs(turn) > 1.5 ? (turn > 0 ? "Right" : "Left") : turn > 0 ? "Up+Right" : "Up+Left";
  }
  press(m, [[60, ""]]);
}

test("campaign 1 by buttons: a building destroyed is marked gone", { skip: found ? false : "no jungle-strike ROM found" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = new Genesis(rom);
  press(m, MENU);
  fly(m);
  const views = strikeViews(rom, JUNGLE_STATUS, JUNGLE_LEVEL);
  const count = (type: string) => {
    const l = views(m.ram).map.legend!.filter((e) => e.type === type)[0];
    return [l.left, l.total];
  };
  assert.deepEqual(count("people"), [7, 7]);
  // The game clears a record once its thing is gone: with every person's record cleared, the map
  // still marks the seven, as rescued, until a jump in time (a loaded position) forgets them.
  const rescued = m.ram.slice();
  for (const t of readThings(m.ram, rom, JUNGLE_OBJECTS))
    if (JUNGLE_OBJECTS.peopleTypes!.includes(t.pickup)) rescued.fill(0, t.at, t.at + JUNGLE_OBJECTS.records.thing);
  const replay = strikeViews(rom, JUNGLE_STATUS, JUNGLE_LEVEL);
  replay(m.ram, 1000);
  const people = (v: ReturnType<typeof replay>) => v.map.legend!.filter((e) => e.type === "people").map((l) => [l.left, l.total]);
  assert.deepEqual(people(replay(rescued, 1010)), [[0, 7]]);
  assert.deepEqual(people(replay(rescued, 100)), []);
  const buildings = count("structure");
  // To the building at (1340, 2981) from the north, and Hellfires (A) on it until it falls.
  flyTo(m, 1340, 2700);
  flyTo(m, 1340, 2880);
  for (let i = 0; i < 6; i++)
    press(m, [
      [3, "A"],
      [20, ""],
    ]);
  assert.deepEqual(count("structure"), [buildings[0] - 1, buildings[1]], "the building is gone");
});
