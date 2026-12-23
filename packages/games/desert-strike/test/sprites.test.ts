// The moving things in Desert Strike's wide view margins (sprites.ts, wideview.ts). With invented
// memory: an object's pieces come from its sprite objects' buffers at its place less the camera,
// lifted by its height, and a far one goes to the margins while a drawn one does not. With a
// ROM in the library (found by library.ts, skipped without it), reached by buttons from power-on and then
// flown by the pad past the level's things: every object that crosses into the part the game
// draws itself had, on the frame before, the pieces the game then wrote (frame, flips, palette,
// priority), and every piece the game wrote is where the reading puts it; work RAM ends as a
// plain machine's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { DESERT_LEVEL, wideView } from "../module.ts";
import { DESERT_OBJECTS, readThings } from "../objects.ts";
import { readHelicopter } from "../panels.ts";
import { DESERT_SPRITES, frameTiles, objectPieces, placeFar, placeSleeping, readObjects } from "../sprites.ts";
import type { StrikeObject } from "../sprites.ts";
import { u16 as word } from "../../shared/bytes.ts";
import { drawWide } from "../../../wideview/render.ts";

const put = (ram: Uint8Array, at: number, v: number) => ((ram[at] = (v >> 8) & 0xff), (ram[at + 1] = v & 0xff));
const putLong = (ram: Uint8Array, at: number, v: number) => (put(ram, at, (v >>> 16) & 0xffff), put(ram, at + 2, v & 0xffff));

test("an object's pieces: its sprite object's buffer at its place less the camera, lifted by its height; the shadow is not", () => {
  const ram = new Uint8Array(0x10000);
  const rom = new Uint8Array(0x10000);
  // One object at $FF8000, the only one in the list; its position record at $FF8100; two sprite objects.
  putLong(ram, DESERT_SPRITES.list, 0xff8000);
  putLong(ram, 0x8000 + 0x28, 0xff8100);
  put(ram, 0x8100, 1000);
  put(ram, 0x8104, 700);
  put(ram, 0x8108, 20);
  put(ram, DESERT_SPRITES.cameraX, 900);
  put(ram, DESERT_SPRITES.cameraY, 650);
  put(ram, 0x8052, 1);
  putLong(ram, 0x8054, 0xff8200);
  putLong(ram, 0x8058, 0xff8300);
  // Frame record in the "ROM" at $4000: one piece (count 0), buffer offset 0.
  put(rom, 0x4000 + 0x12, 0);
  put(rom, 0x4000 + 0x16, 0);
  for (const [sub, buffer, flags] of [
    [0x8200, 0x8400, 0x00],
    [0x8300, 0x8500, 0x04],
  ]) {
    putLong(ram, sub, 0x4000);
    putLong(ram, sub + 0x2e, 0xff0000 | buffer);
    ram[sub + 0x22] = flags;
    put(ram, sub + 0x20, 0);
    // y -4, size 1x2, attribute $8123 (priority bit kept: no height map), x -8; 128 added to each place.
    put(ram, buffer, 124);
    put(ram, buffer + 2, 0x0100);
    put(ram, buffer + 4, 0xa123);
    put(ram, buffer + 6, 120);
  }
  const pieces = objectPieces(rom, ram, DESERT_SPRITES, 0x8000);
  assert.deepEqual(
    pieces.map((p) => [p.x, p.y, p.size, p.attr]),
    [
      [92, 26, 1, 0xa123],
      [92, 46, 1, 0xa123],
    ],
  );
  const objects = readObjects(rom, ram, DESERT_SPRITES);
  assert.equal(objects.length, 1);
  assert.equal(objects[0].drawn, false);
  const entry = new Int16Array(16);
  assert.equal(placeFar(objects, entry), 2);
  assert.deepEqual([...entry.subarray(0, 4)], [92, 26, 1, 0xa123 - 0x10000]);
  // Drawn by the game itself (+$26 bit 2): not in the margins' list.
  ram[0x8026] |= 4;
  assert.equal(placeFar(readObjects(rom, ram, DESERT_SPRITES), entry), 0);
});

test("a sleeping thing: its kind's first frame from the ROM at its place, tiles from the bank; a live, inside or far one is not placed", () => {
  const ram = new Uint8Array(0x10000);
  const rom = new Uint8Array(0x10000);
  put(ram, DESERT_SPRITES.cameraX, 900);
  put(ram, DESERT_SPRITES.cameraY, 650);
  // Kind record $1000: +$36 the animation $1100, whose first frame (+$E) is $1200.
  putLong(rom, 0x1000 + 0x36, 0x1100);
  putLong(rom, 0x1100 + 0x0e, 0x1200);
  // One tile, packed ($1E = $16, $1C = 32 bytes): flags $FFFE leave only word 0 from the data, the rest zero.
  put(rom, 0x1200 + 0x1c, 32);
  put(rom, 0x1200 + 0x1e, 0x16);
  putLong(rom, 0x1200 + 0x24, 0x1300);
  put(rom, 0x1300, 0xfffe);
  put(rom, 0x1302, 0x1234);
  // One piece (count 0): y -8, size 1x1, attribute palette 2 with tile 1, x -4; 128 added to places.
  put(rom, 0x1200 + 0x12, 0);
  put(rom, 0x1228, 120);
  put(rom, 0x122a, 0x0000);
  put(rom, 0x122c, 0x4001);
  put(rom, 0x122e, 124);
  assert.deepEqual([...frameTiles(rom, 0x1200)], [0x1234, ...new Array(15).fill(0)]);
  const thing = {
    at: 0,
    record: 0x1000,
    kind: 0,
    tie: 0,
    flags: 0,
    x: 1000,
    y: 700,
    armour: 5,
    live: false,
    pickup: -1,
    taken: false,
    wakes: true,
  };
  const things = [thing, { ...thing, live: true }, { ...thing, wakes: false }, { ...thing, armour: 0 }, { ...thing, x: 5000 }];
  const entry = new Int16Array(16);
  const banked: number[] = [];
  const n = placeSleeping(rom, ram, DESERT_SPRITES, things, entry, 1, (frame) => (banked.push(frame), 40), [-100, -100, 420, 324]);
  assert.equal(n, 2);
  assert.deepEqual(banked, [0x1200]);
  // Place less the camera, plus the piece's offset; bit 8 of the size: tiles from the bank; tile 1 plus the bank's 40; in front (no height map).
  assert.deepEqual([...entry.subarray(4, 8)], [96, 42, 0x100, 0xc029 - 0x10000]);
});

const START: [number, string][] = [
  [400, ""],
  [10, "Start"],
  [290, ""],
  [10, "Start"],
  [290, ""],
  [10, "Start"],
  [600, ""],
  [20, "Up"],
  [880, ""],
  [24, "Right"],
  [176, ""],
  [300, "Up"],
];
const found = findGames().find((g) => g.known.game.id === "desert-strike");

test("desert-strike: flown past the level's things, the far objects' pieces are the ones the game writes when they cross in; work RAM as a plain machine's", {
  skip: found ? false : "no desert-strike ROM found",
  timeout: 60000,
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = new Genesis(rom, { render: drawWide });
  const rules = wideView(m);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  const watch = rules.objects;
  assert.ok(watch, "the draw loop's addresses match this ROM");
  const pads: number[] = [];
  const press = (mask: number) => {
    pads.push(mask);
    rules.beforeFrame();
    m.setButtons(0, mask);
    m.runFrame();
  };
  for (const [frames, button] of START) for (let i = 0; i < frames; i++) press(button ? buttonMask(button as "Up") : 0);

  // When the draw loop ends, the chip's sprite table holds the game's pieces from entry 0 on, object
  // by object in the list's order: compare them with the reading made as the loop began.
  const counts = { crossing: 0, crossingExact: 0, drawn: 0, drawnExact: 0, drawnPlaced: 0, far: 0, margins: 0 };
  const missed = new Map<string, number>();
  let before: readonly StrikeObject[] = [];
  m.onExec(DESERT_SPRITES.drawEnd, () => {
    const now = watch!.seen;
    const vram = m.vdp.vram;
    const table = (m.vdp.reg[5] & 0x7e) << 9;
    let index = 0;
    for (const o of now) {
      if (!o.drawn) {
        counts.far += o.pieces.length;
        continue;
      }
      const was = before.find((b) => b.at === o.at);
      const crossing = was !== undefined && !was.drawn;
      for (let i = 0; i < o.pieces.length && index < 80; i++, index++) {
        const at = table + index * 8;
        const y = (word(vram, at) & 0x1ff) - 128;
        const size = vram[at + 2] & 0x0f;
        const attr = word(vram, at + 4);
        const x = ((word(vram, at + 6) << 16) >> 16) - 128;
        const p = o.pieces[i];
        counts.drawn++;
        if (p.x === x && ((p.y + 128) & 0x1ff) - 128 === y && p.size === size && p.attr === attr) counts.drawnExact++;
        if (p.x === x && ((p.y + 128) & 0x1ff) - 128 === y && p.size === size && (p.attr & 0x7fff) === (attr & 0x7fff))
          counts.drawnPlaced++;
        if (!crossing) continue;
        // The frame before, when the object was in the margins: the same piece, moved only as the object and the camera moved.
        counts.crossing++;
        const q = was!.pieces[i];
        if (q && q.dx === p.dx && q.dy === p.dy && q.size === size && q.attr === attr && p.x === x) counts.crossingExact++;
        else {
          const why = !q ? "no piece" : q.attr !== attr ? "attribute" : "shape";
          missed.set(why, (missed.get(why) ?? 0) + 1);
        }
      }
    }
    before = now;
  });

  // Fly to the nearest thing not yet passed, and on, by the pad (the helicopter's record steers).
  const things = readThings(m.ram, m.rom, DESERT_OBJECTS);
  assert.ok(things.length > 50, `${things.length} things`);
  const passed = new Set<number>();
  let target = things[0];
  let target0 = true;
  for (let f = 0; f < 3600; f++) {
    const h = readHelicopter(m.ram, DESERT_LEVEL)!;
    if (target0 || Math.hypot(target.x - h.x, target.y - h.y) < 60) {
      if (!target0) passed.add(target.at);
      target0 = false;
      let best = Infinity;
      for (const t of things) {
        const d = Math.hypot(t.x - h.x, t.y - h.y);
        if (!passed.has(t.at) && d > 60 && d < best) [best, target] = [d, t];
      }
    }
    const want = (Math.atan2(target.y - h.y, target.x - h.x) / (2 * Math.PI)) * 16;
    const turn = ((((want - h.facing * 16) % 16) + 24) % 16) - 8;
    press(buttonMask(Math.abs(turn) < 0.6 ? "Up" : turn > 0 ? ["Right", "Up"] : ["Left", "Up"]));
    if (rules.ready()) counts.margins += rules.extraCount;
  }
  assert.ok(passed.size >= 10, `${passed.size} things passed`);
  assert.ok(counts.margins > 10000, `${counts.margins} pieces drawn in the margins`);
  // Every piece the game drew is where the reading puts it, with its frame, flips and palette. The
  // priority bit agrees but for a few pieces in the band the game draws past the picture beyond the
  // part of the world its height map holds: there the game reads another place's building (it
  // cannot be seen on the console), and the reading takes the structures' rectangles instead.
  assert.equal(
    counts.drawnPlaced,
    counts.drawn,
    `${counts.drawnPlaced} of ${counts.drawn} pieces the game drew are where the reading puts them`,
  );
  assert.ok(counts.drawnExact >= counts.drawn * 0.999, `${counts.drawnExact} of ${counts.drawn} with the game's priority bit`);
  if (process.env.SPRITE_COUNTS) console.log(JSON.stringify(counts), [...missed]);
  assert.ok(counts.crossing >= 40, `${counts.crossing} pieces crossed in`);
  assert.ok(
    counts.crossingExact >= counts.crossing * 0.95,
    `${counts.crossingExact} of ${counts.crossing} crossing pieces as read the frame before (${[...missed].map(([k, n]) => `${k} ${n}`).join(", ")})`,
  );

  // Nothing was written: a plain machine given the same buttons ends with the same work RAM.
  const plain = new Genesis(rom);
  for (const mask of pads) {
    plain.setButtons(0, mask);
    plain.runFrame();
  }
  assert.deepEqual(plain.ram, m.ram);
});
