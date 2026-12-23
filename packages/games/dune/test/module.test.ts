// Dune: The Battle for Arrakis: the Tweak leaves the ROM's sum of words as it was, the map reader
// follows the measured format on an invented grid, and (with a local game file, found by
// library.ts, skipped without it) buttons reach play with the Tweak on from power-on, where the
// panel shows mission 1 with the player's units and yard, and a slab costs credits on the plain
// machine and none with the Tweak. The wide view: pictures from the ROM table by the grid on an
// invented grid, and (with a ROM in the library and the saved state at the start of mission 1,
// skipped without them) in play it grows, agrees with both planes, leaves work RAM and the
// console's picture unchanged, and what it drew past an edge is what the console shows there once
// the view has scrolled over it; it stays off from power-on until the mission and while a
// building's menu is open.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { patchFits, patchValid } from "../../../machine/src/patch.ts";
import { dune } from "../../catalogue/games.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { CREDITS_KEPT, HOUSE_RULES, balanced } from "../houserules.ts";
import {
  CAMERA_X,
  CAMERA_Y,
  GRID,
  GRID_SIDE,
  HAS_BUILDING,
  HAS_UNIT,
  KIND,
  PLAYER_HOUSE,
  SEEN,
  UNITS,
  UNIT_BYTES,
  UNIT_HOUSE,
  kindOfGround,
  readMap,
} from "../panels.ts";
import { DRAWN, OBJECTS, copiedSources, placeUnits, unitSprites } from "../sprites.ts";
import {
  COPY_CHOSEN,
  GRACE,
  PICTURES,
  PICTURES_USE,
  SHROUD_BLACK,
  cellEntry,
  picturesKnown,
  screenOrigin,
  squareWord,
  wideView,
} from "../wideview.ts";
import type { DuneWideView } from "../wideview.ts";
import { localPath } from "../../shared/localdata.ts";
import { drawWide } from "../../../wideview/render.ts";

const found = findGames().find((g) => g.known.game.id === "dune");
const STATE = join(process.env.DUNE_STATES ?? localPath("states/dune"), "mission1-start.state");

test("the module is the catalogue line with one Tweak and a wide view", () => {
  assert.equal(game.id, dune.id);
  assert.equal(game.title, dune.title);
  assert.deepEqual(
    HOUSE_RULES.map((r) => r.id),
    ["credits"],
  );
  assert.equal(game.wideView, wideView);
  for (const r of HOUSE_RULES) assert.ok(patchValid(r.patch, 0x100000), r.id);
});

test("a balanced patch leaves the sum of words unchanged", () => {
  const rom = new Uint8Array(0x100000).fill(0xff);
  rom.set([0x12, 0x34, 0x56], 0x4001);
  const sum = (r: Uint8Array) => {
    let s = 0;
    for (let i = 0x200; i < r.length; i += 2) s = (s + ((r[i] << 8) | r[i + 1])) & 0xffff;
    return s;
  };
  const before = sum(rom);
  const patch = balanced("t", [{ at: 0x4001, expect: [0x12, 0x34, 0x56], put: [0xfe, 0x01, 0x99] }], 0xffffc);
  for (const e of patch.edits) rom.set(e.put, e.at);
  assert.equal(sum(rom), before);
  assert.equal(CREDITS_KEPT.edits.length, 8);
  assert.equal(CREDITS_KEPT.edits.at(-1)!.at, 0xffffe);
});

test("the Tweak fits a ROM in the library and keeps its header sum", { skip: !found && "no ROM" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  assert.ok(patchFits(rom, CREDITS_KEPT));
  for (const e of CREDITS_KEPT.edits) rom.set(e.put, e.at);
  let s = 0;
  for (let i = 0x200; i < rom.length; i += 2) s = (s + ((rom[i] << 8) | rom[i + 1])) & 0xffff;
  assert.equal(s, (rom[0x18e] << 8) | rom[0x18f]);
});

test("the map reader: bounds, kinds, variants by their neighbours, the shroud, marks and the view", () => {
  assert.equal(readMap(new Uint8Array(0x10000)).on, false);
  assert.equal(kindOfGround(0x7f), KIND.sand);
  assert.equal(kindOfGround(0x8f), KIND.rock);
  assert.equal(kindOfGround(0x9f), KIND.dunes);
  assert.equal(kindOfGround(0xa0), KIND.mountain);
  assert.equal(kindOfGround(0xbf), KIND.spice);
  assert.equal(kindOfGround(0xc0), KIND.thickSpice);
  assert.equal(kindOfGround(0xf3), KIND.built);
  assert.equal(kindOfGround(0x3c), -1);
  const ram = new Uint8Array(0x10000);
  const put = (x: number, y: number, ground: number, flags = 0, number = 0) => {
    const at = GRID + (y * GRID_SIDE + x) * 4;
    ram[at] = (0x7b << 1) | (ground >> 8);
    ram[at + 1] = ground & 0xff;
    ram[at + 2] = flags;
    ram[at + 3] = number;
  };
  // A 12 by 10 mission from square 20,30: sand, with rock in its right half.
  for (let y = 0; y < 10; y++) for (let x = 0; x < 12; x++) put(20 + x, 30 + y, x < 6 ? 0x7f : 0x8f);
  put(29, 34, 0x3c); // a variant inside the rock
  put(21, 31, 0xb4, SEEN); // spice, uncovered
  put(22, 31, 0x7f, SEEN | HAS_UNIT, 4); // unit 3: the player's
  put(23, 31, 0x7f, SEEN | HAS_UNIT, 5); // unit 4: another house's
  put(24, 31, 0x7f, HAS_UNIT, 5); // under the shroud: not marked
  put(27, 32, 0xf3, SEEN | HAS_BUILDING | 1, 1); // the player's building
  put(28, 32, 0xf3, SEEN | HAS_BUILDING | 2, 2); // another house's
  ram[PLAYER_HOUSE + 1] = 1;
  ram[UNITS + 3 * UNIT_BYTES + UNIT_HOUSE] = 1;
  ram[UNITS + 4 * UNIT_BYTES + UNIT_HOUSE] = 2;
  ram[CAMERA_X] = (21 * 32 + 16) >> 8;
  ram[CAMERA_X + 1] = (21 * 32 + 16) & 0xff;
  ram[CAMERA_Y] = (31 * 32) >> 8;
  ram[CAMERA_Y + 1] = (31 * 32) & 0xff;
  const v = readMap(ram);
  assert.equal(v.on, true);
  assert.deepEqual([v.left, v.top, v.width, v.height], [20, 30, 12, 10]);
  const at = (x: number, y: number) => (y - 30) * 12 + (x - 20);
  assert.equal(v.squares[at(20, 30)], String(KIND.sand));
  assert.equal(v.squares[at(31, 39)], String(KIND.rock));
  assert.equal(v.squares[at(29, 34)], String(KIND.rock), "a variant takes its neighbours' kind");
  assert.equal(v.squares[at(21, 31)], String(KIND.spice));
  assert.equal(v.squares[at(27, 32)], String(KIND.built));
  assert.equal(v.seen[at(21, 31)], "1");
  assert.equal(v.seen[at(20, 30)], "0");
  assert.equal(v.marks[at(22, 31)], "1");
  assert.equal(v.marks[at(23, 31)], "2");
  assert.equal(v.marks[at(24, 31)], "0");
  assert.equal(v.marks[at(27, 32)], "3");
  assert.equal(v.marks[at(28, 32)], "4");
  assert.deepEqual(v.view, { x: 1.5, y: 1, width: 10, height: 7 });
});

/** Start at frame 400, then A every 188 frames from 1008, sixteen times: Atreides mission 1. */
function toPlay(m: Genesis, step?: (frames: number, button?: string) => void): void {
  const run =
    step ??
    ((frames: number, button = "") => {
      const mask = button ? buttonMask(button) : 0;
      for (let i = 0; i < frames; i++) {
        m.setButtons(0, mask);
        m.runFrame();
      }
    });
  run(400);
  run(8, "Start");
  run(600);
  for (let k = 0; k < 16; k++) {
    run(8, "A");
    run(180);
  }
  run(420);
}

test("buttons reach play with the Tweak on from power-on; the panel shows mission 1; a slab costs credits only without the Tweak", {
  skip: found ? false : "no Dune ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const plain = new Genesis(rom, {});
  const kept = new Genesis(rom, {});
  assert.equal(kept.applyPatch(CREDITS_KEPT), "done");
  toPlay(plain);
  toPlay(kept);
  const credits = (m: Genesis) => ((m.ram[0x4d68] << 24) | (m.ram[0x4d69] << 16) | (m.ram[0x4d6a] << 8) | m.ram[0x4d6b]) >>> 0;
  for (const m of [plain, kept]) {
    const v = readMap(m.ram);
    assert.equal(v.on, true);
    assert.deepEqual([v.left, v.top, v.width, v.height], [16, 16, 32, 32]);
    assert.ok(v.view && v.view.x > 0 && v.view.y > 0, JSON.stringify(v.view));
    const count = (s: string, c: string) => s.split(c).length - 1;
    assert.equal(count(v.marks, "3"), 4, "the yard covers four squares");
    assert.equal(count(v.marks, "1"), 5, "five units of the player's in sight");
    assert.equal(count(v.marks, "4"), 0);
    assert.ok(count(v.seen, "1") > 30 && count(v.seen, "1") < 200);
    for (const k of [KIND.sand, KIND.rock, KIND.dunes, KIND.mountain, KIND.spice, KIND.thickSpice])
      assert.ok(v.squares.includes(String(k)), `kind ${k}`);
    assert.ok(!v.squares.includes("0"));
  }
  const before = [credits(plain), credits(kept)];
  assert.ok(before[0] >= 980 && before[0] <= 1000, `plain starts with ${before[0]}`);
  // B starts the yard's first item (a slab); 300 frames of it are paid for.
  for (const m of [plain, kept]) {
    for (let i = 0; i < 306; i++) {
      m.setButtons(0, i < 6 ? buttonMask("B") : 0);
      m.runFrame();
    }
  }
  assert.ok(credits(plain) < before[0], `the plain machine paid: ${before[0]} to ${credits(plain)}`);
  assert.ok(credits(kept) >= before[1], `with the Tweak nothing was paid: ${before[1]} to ${credits(kept)}`);
});

test("the wide view's pictures: plane B from a square's low 9 bits, plane A from its high 7, 4 by 4 cells from the ROM table", () => {
  const rom = new Uint8Array(0x100000);
  const ram = new Uint8Array(0x10000);
  const put = (mem: Uint8Array, at: number, value: number) => {
    mem[at] = value >> 8;
    mem[at + 1] = value & 0xff;
  };
  assert.equal(picturesKnown(rom), false);
  rom.set([0x47, 0xf9, 0x00, 0x04, 0xad, 0xf0, 0x49, 0xf9, 0x00, 0xff, 0x7d, 0x9c], PICTURES_USE);
  assert.equal(picturesKnown(rom), true);
  // Picture $17F (ground) and $6D (an edge of the shroud): each cell its own word.
  for (let i = 0; i < 16; i++) {
    put(rom, PICTURES + 0x17f * 32 + i * 2, 0x200 + i);
    put(rom, PICTURES + 0x6d * 32 + i * 2, 0x8000 | i);
  }
  put(ram, GRID + (5 * GRID_SIDE + 3) * 4, (0x6d << 9) | 0x17f);
  assert.equal(squareWord(ram, 3, 5), (0x6d << 9) | 0x17f);
  assert.equal(cellEntry(rom, ram, 1, 12, 20), 0x200);
  assert.equal(cellEntry(rom, ram, 1, 15, 20), 0x203);
  assert.equal(cellEntry(rom, ram, 1, 13, 23), 0x20d);
  assert.equal(cellEntry(rom, ram, 0, 14, 22), 0x800a);
  // Picture 0 draws nothing; outside the grid is nothing.
  put(ram, GRID + (5 * GRID_SIDE + 4) * 4, 0x17f);
  assert.equal(cellEntry(rom, ram, 0, 16, 20), 0);
  assert.equal(cellEntry(rom, ram, 1, 16, 20), 0x200);
  assert.equal(cellEntry(rom, ram, 1, -1, 20), 0);
  assert.equal(cellEntry(rom, ram, 1, 12, GRID_SIDE * 4), 0);
  // The screen's top-left: the scroll's place in the 512 by 256 plane, nearest the camera.
  assert.deepEqual(screenOrigin(377, 7, 647, 1031), { x: 647, y: 1031 });
  assert.deepEqual(screenOrigin(377, 8, 647, 1033), { x: 647, y: 1032 });
  assert.deepEqual(screenOrigin(-1200 & 0x3ff, 0, 1203, 0), { x: 1200, y: 0 });
});

function fromState(rom: Uint8Array): Genesis {
  const m = new Genesis(rom, { render: drawWide });
  m.restore(decodeState(new Uint8Array(readFileSync(STATE))) as MachineState);
  return m;
}

test("the wide view in play: it grows, agrees with both planes, changes nothing, and its margins are what the console shows after a scroll", {
  skip: found && existsSync(STATE) ? false : "no Dune ROM or no saved state",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  assert.equal(picturesKnown(rom), true);
  assert.equal(rom[PICTURES + SHROUD_BLACK * 32], 0x80, "the black shroud is in front");
  const plain = fromState(rom);
  const wide = fromState(rom);
  const view = game.wideView!(wide) as DuneWideView;
  view.viewWidth = 640;
  view.viewHeight = 360;
  let on = 0,
    compared = 0,
    lit = 0,
    differ = 0;
  let last: { pixels: Uint32Array; x: number; y: number; sprites: { x: number; y: number; w: number; h: number }[] } | null = null;
  const script: [string, number][] = [
    ["", 70],
    ["Down", 120],
    ["Left", 150],
    ["Up", 60],
    ["Right", 30],
  ];
  for (const [button, frames] of script) {
    for (let i = 0; i < frames; i++) {
      view.beforeFrame();
      const mask = button ? buttonMask(button) : 0;
      plain.setButtons(0, mask);
      wide.setButtons(0, mask);
      plain.runFrame();
      wide.runFrame();
      const r = wide.renderer!;
      const p = plain.renderer!;
      for (let y = 0; y < 224; y++)
        for (let x = 0; x < 320; x++) assert.equal(r.pixels[(y + r.top) * r.outWidth + x + r.left], p.pixels[y * 320 + x]);
      assert.deepEqual(wide.ram, plain.ram);
      if (view.scene !== "battlefield") continue;
      on++;
      assert.equal(view.mismatches, 0);
      assert.equal(r.outWidth, 640);
      // Where the console's picture now is, in the world (the scroll may have moved since beforeFrame).
      const t = (wide.vdp.reg[13] & 0x3f) << 10;
      const h = ((wide.vdp.vram[t] << 8) | wide.vdp.vram[t + 1]) & 0x3ff;
      const ox = view.originX[1] + (((view.scrollX[1] - h + 256) & 511) - 256);
      const oy = view.originY[1] + (((wide.vdp.vsram[1] & 0x3ff) - view.scrollY[1] + 128) & 255) - 128;
      if (last && (last.x !== ox || last.y !== oy)) {
        for (let y = 0; y < 224; y++)
          for (let x = 0; x < 320; x++) {
            const px = ox + x - last.x + 160,
              py = oy + y - last.y + 68;
            if (px < 0 || py < 0 || px >= 640 || py >= 360 || (px >= 160 && px < 480 && py >= 68 && py < 292)) continue;
            // A unit drawn in the margin moves with the game, so its pixels are not the ground the
            // scroll check is proving. Skip a pixel covered by one of those sprites.
            if (last.sprites.some((s) => px >= s.x && py >= s.y && px < s.x + s.w && py < s.y + s.h)) continue;
            const was = last.pixels[py * 640 + px];
            compared++;
            if ((was & 0xffffff) !== 0) lit++;
            if (was !== r.pixels[(y + r.top) * r.outWidth + x + r.left]) differ++;
          }
      }
      const sprites = [];
      for (let e = 0; e < view.extraCount; e++) {
        const sz = view.extraEntry[e * 4 + 2] ?? 0;
        sprites.push({
          x: (view.extraEntry[e * 4] ?? 0) + 160,
          y: (view.extraEntry[e * 4 + 1] ?? 0) + 68,
          w: (((sz >> 2) & 3) + 1) * 8,
          h: ((sz & 3) + 1) * 8,
        });
      }
      last = { pixels: r.pixels.slice(), x: ox, y: oy, sprites };
    }
  }
  assert.ok(on > 350, `on for ${on} frames`);
  assert.ok(compared > 100000 && lit > 10000, `${compared} pixels compared, ${lit} not black`);
  assert.equal(differ, 0, "the margins scrolled into the console's picture unchanged");
});

test("a unit outside the console picture is drawn in the margin from its own pieces", {
  skip: found && existsSync(STATE) ? false : "no Dune ROM or no saved state",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = fromState(rom);
  const view = game.wideView!(m) as DuneWideView;
  view.viewWidth = 640;
  view.viewHeight = 360;
  for (let i = 0; i < 200; i++) {
    view.beforeFrame();
    m.setButtons(0, i > 80 ? buttonMask("Down") : 0);
    m.runFrame();
  }
  assert.equal(view.scene, "battlefield");
  const units = unitSprites(rom, m.ram);
  const outside = units.filter((s) =>
    s.pieces.some(
      (p) => p.x - view.originX[1] < 0 || p.y - view.originY[1] < 0 || p.x - view.originX[1] >= 320 || p.y - view.originY[1] >= 224,
    ),
  );
  assert.ok(outside.length > 0, "a unit stands outside the console picture");
  assert.ok(view.extraCount > 0, "the margins were given pieces");
  const placed = new Set<string>();
  for (let i = 0; i < view.extraCount; i++) placed.add(`${view.extraEntry[i * 4]},${view.extraEntry[i * 4 + 1]}`);
  let matched = 0;
  for (const s of outside) {
    for (const p of s.pieces) {
      const x = p.x - view.originX[1];
      const y = p.y - view.originY[1];
      if (x >= 0 && y >= 0 && x + p.cellsW * 8 <= 320 && y + p.cellsH * 8 <= 224) continue;
      if (placed.has(`${x},${y}`)) matched++;
    }
  }
  assert.ok(matched > 0, "an outside piece is in the margin list at its place");
});

test("the wide view stays off from power-on until the mission, grows on a black frame, and is off in a building's menu", {
  skip: found ? false : "no Dune ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = new Genesis(rom, { render: drawWide });
  const view = game.wideView!(m) as DuneWideView;
  view.viewWidth = 640;
  view.viewHeight = 360;
  const changes: { frame: number; width: number; black: boolean }[] = [];
  let width = m.renderer!.outWidth;
  let black = true;
  const run = (frames: number, button = "") => {
    for (let i = 0; i < frames; i++) {
      view.beforeFrame();
      m.setButtons(0, button ? buttonMask(button) : 0);
      m.runFrame();
      const r = m.renderer!;
      if (r.outWidth !== width) changes.push({ frame: m.frame, width: r.outWidth, black });
      width = r.outWidth;
      black = r.pixels.every((q) => (q & 0xffffff) === 0);
    }
  };
  toPlay(m, run);
  assert.equal(view.scene, "battlefield");
  // A opens the yard's menu, A again on its first item (Exit) closes it.
  run(8, "A");
  run(200);
  assert.equal(view.scene, "console");
  run(8, "A");
  run(300);
  assert.equal(view.scene, "battlefield");
  const grown = changes.filter((c) => c.width === 640);
  // Once as the mission fades in and once back from the menu. The strip of the map the game redraws
  // while the screen is still black, before the fade-in, is within GRACE: the view stays on there.
  assert.equal(grown.length, 2, JSON.stringify(changes));
  for (const c of changes.filter((c) => c.width >= 320))
    assert.ok(c.black, `a change of size at frame ${c.frame} was not after a black picture`);
});

test("a unit whose picture the game copies into a shared place is drawn in the margin from the view's own bank", () => {
  // An invented frame of one 2 by 2 piece, and the player's unit 3 with one sprite object showing it.
  const rom = new Uint8Array(0x1000);
  const ram = new Uint8Array(0x10000);
  const frame = 0x800;
  rom[frame + 2 + 6] = 0x05; // 2 by 2 cells
  rom[frame + 2 + 8] = 0x06; // tile $6F9, the shared place
  rom[frame + 2 + 9] = 0xf9;
  const at = UNITS + 3 * UNIT_BYTES;
  ram[at + 1] = 3;
  ram[at + 4] = 1;
  ram[at + UNIT_HOUSE] = ram[PLAYER_HOUSE + 1];
  const put16 = (a: number, v: number) => ((ram[a] = v >> 8), (ram[a + 1] = v & 0xff));
  put16(at + 0xc, 40 * 8); // x 40, y 50: left of a console picture whose top-left is (100, 0)
  put16(at + 0xa, 50 * 8);
  put16(at + 0x10, OBJECTS);
  const place = 0xff0000 + at + 0xa;
  put16(OBJECTS, place >>> 16);
  put16(OBJECTS + 2, place & 0xffff);
  put16(OBJECTS + 6, 0x2000); // palette 1
  put16(OBJECTS + 10, frame);
  put16(DRAWN, OBJECTS); // the drawing list holds just it
  const entry = new Int16Array(16);
  const view = [-160, -68, 480, 292] as const;
  const copied = new Set([frame]);
  assert.equal(placeUnits(rom, ram, 100, 0, view, entry, copied), 0, "without a bank the unit is left out");
  assert.equal(
    placeUnits(rom, ram, 100, 0, view, entry, copied, () => -1),
    0,
    "a copy not yet seen is left out",
  );
  assert.equal(
    placeUnits(rom, ram, 100, 0, view, entry, copied, (o) => (o === OBJECTS ? 0x21 : -1)),
    1,
  );
  assert.deepEqual([...entry.slice(0, 4)], [-60, 50, 0x105, 0x2021], "its place, the bank's bit, the bank's tile, its palette");
  assert.equal(placeUnits(rom, ram, 100, 0, view, entry, new Set()), 1, "a picture that stays in video memory");
  assert.deepEqual([...entry.slice(0, 4)], [-60, 50, 0x05, 0x26f9]);
});

test("the copied pictures in the ROM: 27 entries for 6 frames, and the instruction that runs for a copy", {
  skip: found ? false : "no Dune ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const sources = copiedSources(rom);
  assert.equal(sources.size, 6);
  assert.equal(
    [...sources.values()].reduce((n, s) => n + s.size, 0),
    27,
  );
  const m = new Genesis(rom, {});
  const view = wideView(m);
  // Every copy's tiles are in the bank exactly as the ROM holds them (the game sends them by DMA).
  const src = [...sources.get(0x62a10)!][0];
  const bank = view.mapTiles.findIndex(
    (_, i) => i % 32 === 0 && rom.subarray(src, src + 9 * 32).every((b, k) => view.mapTiles[i + k] === b),
  );
  assert.ok(bank >= 0, "the Death Hand's first copy (3 by 3 cells) is in the bank");
  assert.equal(rom[COPY_CHOSEN], 0x20);
});

const REFINERY = join(process.env.DUNE_STATES ?? localPath("states/dune"), "refinery-place.state");

test("the margins stay while a refinery is put down and the carryall brings its harvester", {
  skip: found && existsSync(REFINERY) ? false : "no Dune ROM or no saved state at a refinery",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = new Genesis(rom, { render: drawWide });
  m.restore(decodeState(new Uint8Array(readFileSync(REFINERY))) as MachineState);
  const view = game.wideView!(m) as DuneWideView;
  view.viewWidth = 640;
  view.viewHeight = 360;
  let most = 0;
  for (let i = 0; i < 700; i++) {
    view.beforeFrame();
    if (i > 70) assert.equal(view.scene, "battlefield", `frame ${i}: ${view.mismatches} cells differ`);
    most = Math.max(most, view.mismatches);
    m.setButtons(0, i >= 100 && i < 104 ? buttonMask("A") : 0);
    m.runFrame();
  }
  // The shroud round the new building is redrawn a square at a time after the grid has it.
  assert.ok(most > 8 && most <= GRACE, `at most ${most} cells differed`);
  const harvester = (n: number) =>
    m.ram[UNITS + n * UNIT_BYTES + 1] === n && m.ram[UNITS + n * UNIT_BYTES + 4] !== 0 && m.ram[UNITS + n * UNIT_BYTES + 2] === 16;
  assert.ok(Array.from({ length: 111 }, (_, n) => n).some(harvester), "the harvester has been set down");
});
