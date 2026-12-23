// The moving things in Jungle Strike's wide view margins, by Desert Strike's reader
// (../../desert-strike/sprites.ts) given this game's facts (JUNGLE_SPRITES). With a ROM in the library
// (found by library.ts, skipped without it), reached by buttons from power-on and flown by the pad
// past campaign 1's things: every piece the game drew is where the reading puts it, with its frame,
// flips, palette and priority; an object that crosses from the margins into the picture had, on the
// frame before, the pieces the game then wrote; one the game has not yet drawn since it was made is
// not in the margins (it has no frame or tiles of its own yet); work RAM ends as a plain machine's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { localPath } from "../../shared/localdata.ts";
import { findGames } from "../../library.ts";
import { JUNGLE_LEVEL, JUNGLE_OBJECTS, JUNGLE_SPRITES } from "../module.ts";
import { readThings } from "../../desert-strike/objects.ts";
import { readHelicopter } from "../../desert-strike/panels.ts";
import { frameTiles, placeFar, placeSleeping, SpriteWatch } from "../../desert-strike/sprites.ts";
import type { StrikeObject } from "../../desert-strike/sprites.ts";
import { u16 as word, u32 as long } from "../../shared/bytes.ts";

const found = findGames().find((g) => g.known.game.id === "jungle-strike");
/** The helicopter object's pointer: 0 until the flight begins. */
const HELICOPTER = 0x29e8;

test("jungle-strike: the far objects' facts match only this ROM", () => {
  const rom = new Uint8Array(0x200000);
  const m = { rom, ram: new Uint8Array(0x10000), onExec: () => assert.fail("armed on another ROM") };
  assert.equal(new SpriteWatch(m, JUNGLE_SPRITES).known, false);
});

test("jungle-strike: flown past campaign 1's things, every piece the game draws is the reading's and the far ones cross in as read; work RAM as a plain machine's", {
  skip: found ? false : "no jungle-strike ROM found",
  timeout: 60000,
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = new Genesis(rom);
  const watch = new SpriteWatch(m, JUNGLE_SPRITES);
  assert.ok(watch.known, "the draw loop's addresses match this ROM");
  const pads: number[] = [];
  const press = (mask: number, frames = 1) => {
    for (let i = 0; i < frames; i++) {
      pads.push(mask);
      watch.beforeFrame();
      m.setButtons(0, mask);
      m.runFrame();
    }
  };
  // Power-on to the menu, then Start through the briefing until the helicopter is in the air.
  for (const [frames, button] of [
    [1500, ""],
    [10, "Start"],
    [600, ""],
    [10, "Start"],
    [360, ""],
  ] as [number, string][])
    press(button ? buttonMask(button as "Start") : 0, frames);
  for (let n = 0; long(m.ram, HELICOPTER) === 0; n++) {
    assert.ok(n < 20, "the flight begins");
    press(buttonMask("Start"), 10);
    press(0, 290);
  }
  press(0, 240);
  assert.equal(word(m.ram, JUNGLE_LEVEL.campaign), 0);

  // When the draw loop ends, the chip's sprite table holds the game's pieces from entry 0 on, object
  // by object in the list's order: compare them with the reading made as the loop began. (The test
  // hooks the loop's end: the watch has its start, and the machine keeps one hook an address.)
  const counts = { drawn: 0, placed: 0, exact: 0, crossing: 0, crossingExact: 0, unseen: 0, margins: 0 };
  const missed = new Map<string, number>();
  let before: readonly StrikeObject[] = [];
  m.onExec(JUNGLE_SPRITES.drawEnd, () => {
    const now = watch.seen;
    const vram = m.vdp.vram;
    const table = (m.vdp.reg[5] & 0x7e) << 9;
    let index = 0;
    for (const o of now) {
      if (!o.drawn) continue;
      const was = before.find((b) => b.at === o.at);
      const crossing = was !== undefined && !was.drawn;
      for (let i = 0; i < o.pieces.length && index < 80; i++, index++) {
        const at = table + index * 8;
        const y = (word(vram, at) & 0x1ff) - 128;
        const size = vram[at + 2] & 0x0f;
        const attr = word(vram, at + 4);
        const x = ((word(vram, at + 6) << 16) >> 16) - 128;
        const p = o.pieces[i];
        const placed = p.x === x && ((p.y + 128) & 0x1ff) - 128 === y && p.size === size;
        counts.drawn++;
        if (placed && (p.attr & 0x7fff) === (attr & 0x7fff)) counts.placed++;
        if (placed && p.attr === attr) counts.exact++;
        if (!crossing) continue;
        // Not in the margins the frame before: the game had not drawn it since it was made.
        if (was!.pieces.length === 0) {
          counts.unseen++;
          continue;
        }
        counts.crossing++;
        const q = was!.pieces[i];
        if (q && q.dx === p.dx && q.dy === p.dy && q.size === size && q.attr === attr && p.x === x) counts.crossingExact++;
        else {
          const why = !q ? "no piece" : q.attr !== attr ? "frame or attribute" : "shape";
          missed.set(why, (missed.get(why) ?? 0) + 1);
        }
      }
    }
    before = now;
  });

  // Fly to the nearest thing more than 250 pixels off not yet passed, and on, by the pad.
  const things = readThings(m.ram, m.rom, JUNGLE_OBJECTS);
  assert.ok(things.length > 100, `${things.length} things`);
  const entry = new Int16Array(256 * 4);
  const passed = new Set<number>();
  let target = things[0];
  let first = true;
  for (let f = 0; f < 9000; f++) {
    const h = readHelicopter(m.ram, JUNGLE_LEVEL)!;
    if (first || Math.hypot(target.x - h.x, target.y - h.y) < 60) {
      if (!first) passed.add(target.at);
      first = false;
      let best = Infinity;
      for (const t of things) {
        const d = Math.hypot(t.x - h.x, t.y - h.y);
        if (!passed.has(t.at) && d > 250 && d < best) [best, target] = [d, t];
      }
    }
    const want = (Math.atan2(target.y - h.y, target.x - h.x) / (2 * Math.PI)) * 16;
    const turn = ((((want - h.facing * 16) % 16) + 24) % 16) - 8;
    press(buttonMask(Math.abs(turn) < 0.6 ? "Up" : turn > 0 ? ["Right", "Up"] : ["Left", "Up"]));
    counts.margins += placeFar(watch.seen, entry);
  }
  if (process.env.SPRITE_COUNTS) console.log(JSON.stringify(counts), [...missed]);
  assert.ok(passed.size >= 10, `${passed.size} things passed`);
  assert.ok(counts.margins > 5000, `${counts.margins} pieces for the margins`);
  // Every piece the game drew is where the reading puts it, with its frame, flips and palette. The
  // priority bit agrees but for a few pieces below the picture on frames where neither the camera
  // nor the object moved: the game places (and so tests) an object again only when one of them
  // moved, and keeps the old bit; the reading always tests again, as the game will when it crosses.
  assert.ok(counts.drawn > 50000, `${counts.drawn} pieces drawn`);
  assert.equal(counts.placed, counts.drawn, `${counts.placed} of ${counts.drawn} pieces the game drew are where the reading puts them`);
  assert.ok(counts.exact >= counts.drawn * 0.999, `${counts.exact} of ${counts.drawn} with the game's priority bit`);
  // What crossed in from the margins had the pieces the game then wrote (a far object keeps the
  // frame it was last drawn with: a gun turns to the helicopter only once the game draws it).
  assert.ok(counts.crossing >= 5, `${counts.crossing} pieces crossed in from the margins`);
  assert.ok(
    counts.crossingExact >= counts.crossing * 0.9,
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

/** Power-on to campaign 1 in flight by buttons; `press` runs frames, noting the draw loop as the player does. */
function campaignOne(rom: Uint8Array) {
  const m = new Genesis(rom);
  const watch = new SpriteWatch(m, JUNGLE_SPRITES);
  const press = (mask: number, frames = 1) => {
    for (let i = 0; i < frames; i++) {
      watch.beforeFrame();
      m.setButtons(0, mask);
      m.runFrame();
    }
  };
  for (const [frames, button] of [
    [1500, ""],
    [10, "Start"],
    [600, ""],
    [10, "Start"],
    [360, ""],
  ] as [number, string][])
    press(button ? buttonMask(button as "Start") : 0, frames);
  for (let n = 0; long(m.ram, HELICOPTER) === 0 && n < 20; n++) {
    press(buttonMask("Start"), 10);
    press(0, 290);
  }
  press(0, 240);
  return { m, watch, press };
}

/** A tile bank as the wide view keeps one: each frame (its tiles from the ROM) at a base of its own. */
function frameBank() {
  const frames: number[] = [];
  const base = (frame: number) => {
    if (!frames.includes(frame)) frames.push(frame);
    return frames.indexOf(frame) * 0x40;
  };
  /** The frame and the tile within it of a tile number `base` gave. */
  const of = (tile: number) => ({ frame: frames[tile >> 6], tile: tile & 0x3f });
  return { base, of, reset: () => (frames.length = 0) };
}

test("jungle-strike: campaign 1 by buttons, things not yet made or not yet drawn are in the margins as the game then draws them, changing over cleanly", {
  skip: found ? false : "no jungle-strike ROM found",
  timeout: 120000,
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const { m, watch, press } = campaignOne(rom);
  assert.equal(word(m.ram, JUNGLE_LEVEL.campaign), 0);
  // About 1,200 by 1,000 pixels round the console's picture, as a wide screen shows.
  const view: [number, number, number, number] = [-1200, -900, 1520, 1124];
  const bank = frameBank();
  const entry = new Int16Array(64 * 4);
  type Placed = { x: number; y: number; size: number; attr: number; frame: number };
  let placed = new Map<number, Placed[]>();
  const counts = { first: 0, had: 0, pieces: 0, exact: 0, wakes: 0, wakesSame: 0, duplicates: 0 };

  // When the draw loop ends: an object drawn for the first time had, the frame before, the margins'
  // pieces where the game now writes them, with the same tiles, flips, palette and priority.
  const ever = new Set<string>();
  m.onExec(JUNGLE_SPRITES.drawEnd, () => {
    const vram = m.vdp.vram;
    const table = (m.vdp.reg[5] & 0x7e) << 9;
    let index = 0;
    for (const o of watch.seen) {
      if (!o.drawn) continue;
      const thing = long(m.ram, o.at + 8);
      const key = `${o.at}:${thing}`;
      const firstTime = !ever.has(key) && thing >>> 16 === 0xff && long(m.ram, (thing & 0xffff) + 4) === (0xff0000 | o.at) >>> 0;
      ever.add(key);
      const ours = firstTime ? placed.get(thing & 0xffff) : undefined;
      if (firstTime) counts.first++;
      if (ours) counts.had++;
      for (let i = 0; i < o.pieces.length && index < 80; i++, index++) {
        if (!ours) continue;
        const at = table + index * 8;
        const y = (word(vram, at) & 0x1ff) - 128;
        const size = vram[at + 2] & 0x0f;
        const attr = word(vram, at + 4);
        const x = ((word(vram, at + 6) << 16) >> 16) - 128;
        const q = ours[i];
        counts.pieces++;
        if (!q || q.x !== x || q.y !== y || q.size !== size || (q.attr & 0xf800) !== (attr & 0xf800)) continue;
        const tiles = frameTiles(rom, q.frame);
        const n = (((size >> 2) & 3) + 1) * ((size & 3) + 1) * 16;
        const from = (q.attr & 0x7ff) * 16;
        let same = from + n <= tiles.length;
        for (let k = 0; k < n && same; k++) same = tiles[from + k] === word(vram, (attr & 0x7ff) * 32 + k * 2);
        if (same) counts.exact++;
      }
    }
  });

  const things = readThings(m.ram, m.rom, JUNGLE_OBJECTS);
  const passed = new Set<number>();
  let target = things[0];
  let first = true;
  let world = new Map<number, string>();
  let wasLive = new Set<number>();
  for (let f = 0; f < 5000; f++) {
    const h = readHelicopter(m.ram, JUNGLE_LEVEL)!;
    if (first || Math.hypot(target.x - h.x, target.y - h.y) < 60) {
      if (!first) passed.add(target.at);
      first = false;
      let best = Infinity;
      for (const t of things) {
        const d = Math.hypot(t.x - h.x, t.y - h.y);
        if (!passed.has(t.at) && d > 250 && d < best) [best, target] = [d, t];
      }
    }
    const want = (Math.atan2(target.y - h.y, target.x - h.x) / (2 * Math.PI)) * 16;
    const turn = ((((want - h.facing * 16) % 16) + 24) % 16) - 8;
    press(buttonMask(Math.abs(turn) < 0.6 ? "Up" : turn > 0 ? ["Right", "Up"] : ["Left", "Up"]));

    // What the margins show for each thing now, as the wide view asks after the frame.
    const now = new Map<number, Placed[]>();
    const nowWorld = new Map<number, string>();
    const camX = word(m.ram, JUNGLE_SPRITES.cameraX);
    const camY = word(m.ram, JUNGLE_SPRITES.cameraY);
    const live = new Set<number>();
    for (const t of readThings(m.ram, m.rom, JUNGLE_OBJECTS)) {
      if (t.live) live.add(t.at);
      bank.reset();
      const n = placeSleeping(rom, m.ram, JUNGLE_SPRITES, [t], entry, 0, bank.base, view, watch.covered, watch.seen);
      if (n === 0) continue;
      const pieces: Placed[] = [];
      for (let k = 0; k < n; k++) {
        const { frame, tile } = bank.of(entry[k * 4 + 3] & 0x7ff);
        pieces.push({
          x: entry[k * 4],
          y: entry[k * 4 + 1],
          size: entry[k * 4 + 2] & 0x0f,
          attr: (entry[k * 4 + 3] & 0xf800) | tile,
          frame,
        });
      }
      now.set(t.at, pieces);
      nowWorld.set(t.at, pieces.map((p) => `${p.x + camX},${p.y + camY},${p.size},${p.frame},${p.attr}`).join(" "));
      // Never a second copy of what the game or the margins' live objects already draw.
      const o = watch.seen.find((o) => o.at === t.object);
      if (o && (o.drawn || o.pieces.length)) counts.duplicates++;
      // Woken this frame: the margins show the made object where and as the sleeping thing was.
      const was = world.get(t.at);
      if (t.live && was !== undefined && !wasLive.has(t.at)) {
        counts.wakes++;
        if (was === nowWorld.get(t.at)) counts.wakesSame++;
      }
    }
    placed = now;
    world = nowWorld;
    wasLive = live;
  }
  if (process.env.SPRITE_COUNTS) console.log(JSON.stringify(counts));
  assert.equal(counts.duplicates, 0, "a thing in the margins is never one the game or the live objects draw");
  assert.ok(counts.first >= 10, `${counts.first} things drawn by the game for the first time`);
  assert.ok(counts.had >= counts.first * 0.9, `${counts.had} of ${counts.first} were in the margins the frame before`);
  assert.equal(counts.exact, counts.pieces, `${counts.exact} of ${counts.pieces} pieces as the game then drew them`);
  assert.ok(counts.wakes >= 10, `${counts.wakes} things woken in the margins`);
  assert.ok(counts.wakesSame >= counts.wakes * 0.9, `${counts.wakesSame} of ${counts.wakes} woke where and as they slept`);
});

const POSITIONS = localPath("runtime/dev");
const position = (n: number) => join(POSITIONS, `js_c${n}.state`);

test("jungle-strike: all nine campaigns' positions, the things not yet drawn are placed from the ROM without error", {
  skip: !found ? "no jungle-strike ROM found" : !existsSync(position(1)) ? "no saved positions" : false,
  timeout: 60000,
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const view: [number, number, number, number] = [-1200, -900, 1520, 1124];
  let total = 0;
  for (let n = 1; n <= 9; n++) {
    if (!existsSync(position(n))) continue;
    const m = new Genesis(rom);
    const watch = new SpriteWatch(m, JUNGLE_SPRITES);
    m.restore(decodeState(new Uint8Array(readFileSync(position(n)))) as MachineState);
    for (let f = 0; f < 60; f++) {
      watch.beforeFrame();
      m.runFrame();
    }
    assert.equal(word(m.ram, JUNGLE_LEVEL.campaign), n - 1, `campaign ${n}`);
    const things = readThings(m.ram, rom, JUNGLE_OBJECTS);
    assert.ok(things.length > 20, `campaign ${n}: ${things.length} things`);
    const bank = frameBank();
    const entry = new Int16Array(1024 * 4);
    const count = placeSleeping(rom, m.ram, JUNGLE_SPRITES, things, entry, 0, bank.base, view, watch.covered, watch.seen);
    // Every piece's tiles lie within its frame's tiles from the ROM.
    for (let k = 0; k < count; k++) {
      const size = entry[k * 4 + 2] & 0x0f;
      const { frame, tile } = bank.of(entry[k * 4 + 3] & 0x7ff);
      const need = (tile + (((size >> 2) & 3) + 1) * ((size & 3) + 1)) * 16;
      assert.ok(need <= frameTiles(rom, frame).length, `campaign ${n}: piece ${k} of frame ${frame.toString(16)} past its tiles`);
    }
    total += count;
  }
  // (Campaign 8's start has nothing asleep this near: its next things are about 1,700 pixels off.)
  if (process.env.SPRITE_COUNTS) console.log(total);
  assert.ok(total > 100, `${total} pieces over the nine campaigns`);
});
