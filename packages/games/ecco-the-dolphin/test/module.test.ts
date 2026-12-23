// Ecco the Dolphin: the block reader follows the measured format on an invented level; the view
// stays off in the opening and on the title; and (with a local game file, skipped without it)
// buttons reach play and the demo, where the wide view grows, the middle of its picture is the
// console's and work RAM stays equal to a plain machine's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { ALL_GAMES, CATALOGUE, GAMES, gameFor, namedByProduct } from "../../index.ts";
import { findGames } from "../../library.ts";
import { ecco } from "../../catalogue/games.ts";
import { game } from "../module.ts";
import { CTX_A, CTX_B, EMPTY_BLOCK, OPENING, contradictions, edgeCell, inPlay, layoutEntry } from "../wideview.ts";
import type { EccoWideView } from "../wideview.ts";
import { FACTS, LIST_ACTIVE, SMALL_PICTURES, framePieces, gameDraws, placeSeen, readObjects } from "../objects.ts";
import { drawWide } from "../../../wideview/render.ts";
import { writePatch } from "../../../machine/src/patch.ts";
import { AIR_STAYS, HEALTH_FULL } from "../houserules.ts";
import { AIR, AIR_FULL, HEALTH, HEALTH_FULL as HEALTH_MAX, LEVEL, levelName, statusOf } from "../status.ts";

function putWord(mem: Uint8Array, at: number, value: number): void {
  mem[at] = (value >> 8) & 0xff;
  mem[at + 1] = value & 0xff;
}

function putLong(mem: Uint8Array, at: number, value: number): void {
  putWord(mem, at, value >>> 16);
  putWord(mem, at + 2, value & 0xffff);
}

test("the module is the catalogue line with a wide view and Tweaks: same id, title and answers", () => {
  assert.equal(game.id, "ecco-the-dolphin");
  assert.equal(game.title, ecco.title);
  assert.deepEqual(
    game.houseRules?.map((r) => r.id),
    ["air", "health"],
  );
  assert.equal(ecco.wideView, undefined);
  assert.equal(typeof game.wideView, "function");
  assert.deepEqual(game.cartridge, ecco.cartridge);
  const found = findGames().find((g) => g.known.game.id === "ecco-the-dolphin");
  if (found)
    assert.deepEqual(game.identify(new Uint8Array(readFileSync(found.path))), ecco.identify(new Uint8Array(readFileSync(found.path))));
});

test("the registry lists it once, as a module, and the chooser uses the product name", () => {
  const at = GAMES.findIndex((g) => g.game === game);
  assert.ok(at >= 0);
  assert.equal(GAMES[at].path, "packages/games/ecco-the-dolphin/module.ts");
  assert.equal(
    CATALOGUE.some((g) => g.game.id === game.id),
    false,
  );
  assert.equal(ALL_GAMES.filter((g) => g.game.id === game.id).length, 1);
  assert.equal(namedByProduct(GAMES[at]), true);
});

/** A context with a map of `width` by `height` block bytes at RAM $8000 and block 0 at RAM $9000. */
function level(ram: Uint8Array, ctx: number, width: number, height: number): void {
  putLong(ram, ctx + 0x18, 0xff8000);
  putWord(ram, ctx + 0x1c, width * height);
  putWord(ram, ctx + 0x1e, width);
  putLong(ram, ctx + 0x24, 0xff9000);
}

test("the block reader: a plain block, both flips, the $FF block, and the wrap", () => {
  const rom = new Uint8Array(0x80000);
  const ram = new Uint8Array(0x10000);
  // Block 0, 16 by 16 words in RAM at $9000. Word (x, y) is 0x0100 + y * 16 + x.
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) putWord(ram, 0x9000 + (y * 16 + x) * 2, 0x0100 + y * 16 + x);
  for (let i = 0; i < 256; i++) putWord(rom, EMPTY_BLOCK + i * 2, 0x8000);
  level(ram, CTX_A, 4, 1);
  ram[0x8000] = 0x00;
  ram[0x8001] = 0x80;
  ram[0x8002] = 0x40;
  ram[0x8003] = 0xff;
  assert.equal(layoutEntry(rom, ram, 0, 0, 0), 0x0100);
  assert.equal(layoutEntry(rom, ram, 0, 3, 2), 0x0123);
  // Bit 7: horizontal flip. Cell (16, 0) reads source (15, 0) with the flip bit xored.
  assert.equal(layoutEntry(rom, ram, 0, 16, 0), 0x010f ^ 0x0800);
  // Bit 6: vertical flip. Cell (32, 0) reads source (0, 15).
  assert.equal(layoutEntry(rom, ram, 0, 32, 0), (0x0100 + 15 * 16) ^ 0x1000);
  // $FF: the fixed block, no flips.
  assert.equal(layoutEntry(rom, ram, 0, 48, 5), 0x8000);
  // Past the left edge, with the picture inside the level, the level is mirrored, flip bit and all.
  assert.equal(layoutEntry(rom, ram, 0, -1, 0), 0x0100 ^ 0x0800);
  assert.equal(layoutEntry(rom, ram, 0, -2, 3), 0x0131 ^ 0x0800);
  // The level is 16 cells tall, less than the picture's 28 rows, so it wraps up and down.
  assert.equal(layoutEntry(rom, ram, 0, 2, 16), layoutEntry(rom, ram, 0, 2, 0));
  // Plane B has its own context; with no map it reads 0.
  assert.equal(layoutEntry(rom, ram, 1, 0, 0), 0);
});

test("past the level's edges the copy holding the picture is mirrored; a picture across two copies wraps", () => {
  // A row 100 cells long, the picture on cells 0 to 39.
  assert.deepEqual(edgeCell(5, 100, 0, 39), [5, false]);
  assert.deepEqual(edgeCell(-1, 100, 0, 39), [0, true]);
  assert.deepEqual(edgeCell(-20, 100, 0, 39), [19, true]);
  assert.deepEqual(edgeCell(100, 100, 60, 99), [99, true]);
  assert.deepEqual(edgeCell(104, 100, 60, 99), [95, true]);
  // The picture in the second copy (positions a level along): mirrored about that copy's edges.
  assert.deepEqual(edgeCell(99, 100, 100, 139), [0, true]);
  assert.deepEqual(edgeCell(150, 100, 100, 139), [50, false]);
  // The picture across a copy's edge: the level wraps in the game, so it wraps here.
  assert.deepEqual(edgeCell(-1, 100, -10, 29), [99, false]);
  assert.deepEqual(edgeCell(100, 100, 80, 119), [0, false]);
});

test("the view is in play only outside the opening and while both planes match", () => {
  const machine = new Genesis(new Uint8Array(0x80000), { render: drawWide });
  const reg = machine.vdp.reg;
  reg[12] = 0x81;
  reg[11] = 0x00;
  reg[16] = 0x01;
  reg[13] = 0x3f;
  reg[2] = 0x30;
  reg[4] = 0x07;
  level(machine.ram, CTX_A, 1, 1);
  level(machine.ram, CTX_B, 1, 1);
  assert.equal(inPlay(machine), true, "an empty picture matches an empty block");
  machine.ram[OPENING] = 1;
  assert.equal(inPlay(machine), false, "the opening and the title");
  machine.ram[OPENING] = 0;
  putWord(machine.ram, CTX_A + 0x1e, 0);
  assert.equal(inPlay(machine), false, "no map yet");
  putWord(machine.ram, CTX_A + 0x1e, 1);
  reg[12] = 0x87;
  assert.equal(inPlay(machine), false, "interlaced");
  reg[12] = 0x81;
  reg[11] = 0x03;
  assert.equal(inPlay(machine), false, "per-line scroll");
  reg[11] = 0x00;
  machine.vdp.vram[0xc000] = 0x00;
  machine.vdp.vram[0xc001] = 0x01;
  assert.ok(contradictions(machine, 0) > 0);
  assert.equal(inPlay(machine), false, "plane A differs from the level");
});

const found = findGames().find((g) => g.known.game.id === "ecco-the-dolphin");

/** Side by side: a plain machine and one with the wide view at 640 by 360. */
function pair(rom: Uint8Array) {
  const plain = new Genesis(rom, { render: drawWide });
  const wide = new Genesis(rom, { render: drawWide });
  plain.renderer!.spriteLimit = false;
  wide.renderer!.spriteLimit = false;
  const rules = game.wideView!(wide);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  return { plain, wide, rules };
}

/** Runs one frame on both; returns whether the view was on, and whether both planes then agreed. */
function step(p: ReturnType<typeof pair>, mask: number): { grown: boolean; agreed: boolean } {
  p.rules.beforeFrame();
  p.plain.setButtons(0, mask);
  p.wide.setButtons(0, mask);
  p.plain.runFrame();
  p.wide.runFrame();
  // Compared as whole buffers and plain loops: these run every frame for thousands of frames, and a
  // per-byte callback or a message built per pixel is very slow.
  const ram = (m: Genesis) => Buffer.from(m.ram.buffer, m.ram.byteOffset, m.ram.byteLength);
  if (!ram(p.plain).equals(ram(p.wide))) assert.fail(`work RAM differs at frame ${p.plain.frame}`);
  const r = p.wide.renderer!;
  const grown = r.outWidth > 320 || r.outHeight > 224;
  if (!grown) return { grown, agreed: false };
  assert.equal(r.outWidth, 640);
  assert.equal(r.outHeight, 360);
  const q = p.plain.renderer!;
  for (let y = 0; y < 224; y += 7) {
    for (let x = 0; x < 320; x += 2) {
      if (r.pixels[(r.top + y) * r.outWidth + r.left + x] !== q.pixels[y * 320 + x])
        assert.fail(`middle differs at frame ${p.plain.frame}, x ${x}, y ${y}`);
    }
  }
  return { grown, agreed: contradictions(p.wide, 0) === 0 && contradictions(p.wide, 1) === 0 };
}

test("idle: off in the opening and on the title, on in the attract demo with both planes agreeing", {
  skip: found ? false : "no Ecco the Dolphin ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  assert.equal(game.identify(rom).support, "supported");
  const p = pair(rom);
  let on = 0;
  let bad = 0;
  let sawOpening = false;
  for (let f = 0; f < 7500; f++) {
    const { grown, agreed } = step(p, 0);
    if (p.wide.ram[OPENING] !== 0) sawOpening = true;
    // The opening and the title card run to frame 2760.
    if (f < 2760) assert.equal(grown, false, `the view is on at frame ${f}, before the demo`);
    if (grown) {
      on++;
      if (!agreed) bad++;
    }
  }
  assert.equal(sawOpening, true);
  assert.ok(on > 3000, `the wide view was on for ${on} frames of the demo`);
  assert.ok(bad < 10, `${bad} demo frames disagreed after the frame`);
});

/** Start in the opening, Start held on the title (a short press is missed), then a long swim. */
function swim(f: number): number {
  if (f >= 700 && f < 708) return buttonMask("Start");
  if (f >= 1000 && f < 1040) return buttonMask("Start");
  if (f < 1600) return 0;
  const t = (f - 1600) % 2400;
  const way =
    t < 600 ? ["Right"] : t < 1000 ? ["Right", "Down"] : t < 1500 ? ["Left", "Down"] : t < 1900 ? ["Left", "Up"] : ["Right", "Up"];
  return buttonMask(f % 90 < 6 ? [...way, "B"] : way);
}

test("buttons reach play; the wide view grows there, keeps the console's middle and work RAM", {
  skip: found ? false : "no Ecco the Dolphin ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const p = pair(rom);
  let grown = 0;
  let settled = 0;
  for (let f = 0; f < 5000; f++) {
    const s = step(p, swim(f));
    if (s.grown) {
      grown++;
      if (s.agreed) settled++;
    }
  }
  assert.ok(grown > 3500, `the wide view was on for ${grown} frames`);
  assert.ok(grown - settled < 5, `${grown - settled} of those frames disagreed after the frame`);
  assert.equal(gameFor(rom).known.game, game);
});

test("a sprite set's frame: pieces, the shared tiles, the skipped piece and the last one", () => {
  const rom = new Uint8Array(0x2000);
  const ram = new Uint8Array(0x10000);
  // The set at $1004: the long before it names the tiles at $1800; one animation of two frames.
  putLong(rom, 0x1000, 0x1800);
  rom[0x1005] = 1;
  putWord(rom, 0x1006, 0x10); // animation 0 at set + $10
  putWord(rom, 0x1014, 2); // two frames
  putWord(rom, 0x1016, 0x20);
  putWord(rom, 0x1018, 0x40);
  // Frame 1 at set + $40: a piece, a skipped one, one with the piece before's tiles, and the last.
  const pieces = [
    [0x2800, 0x0025, 0xf0, 0x08],
    [0x8000, 0x0000, 0, 0],
    [0x0801, 0x0005, 0x10, 0x08],
    [0x0080, 0x004f, 0x00, 0xf8],
  ];
  pieces.forEach(([flags, second, x, y], k) => {
    putWord(rom, 0x1044 + k * 6, flags);
    putWord(rom, 0x1046 + k * 6, second);
    rom[0x1048 + k * 6] = x;
    rom[0x1049 + k * 6] = y;
  });
  assert.deepEqual(framePieces(FACTS, rom, ram, 0x1004, 0, 1), [
    { dx: -16, dy: 8, size: 5, attr: 0x2800, tiles: 0x1800 + 0x40, count: 4 },
    { dx: 16, dy: 8, size: 5, attr: 0x0800, tiles: 0x1800 + 0x40, count: 4 },
    { dx: 0, dy: -8, size: 15, attr: 0, tiles: 0x1800 + 0x80, count: 16 },
  ]);
  assert.deepEqual(framePieces(FACTS, rom, ram, 0x1004, 1, 0), [], "no such animation");
  assert.deepEqual(framePieces(FACTS, rom, ram, 0x1004, 0, 2), [], "no such frame");
});

test("a set of loaded tiles, a small picture, the list reader and the game's own test", () => {
  const rom = new Uint8Array(0x2000);
  const ram = new Uint8Array(0x10000);
  // A set of sort 4 in work RAM at $9004, frame 1 at $9020: two pieces.
  ram[0x9004] = 4;
  putLong(ram, 0x9006 + 4, 0xffff9020);
  putWord(ram, 0x9020, 0xfffb);
  ram[0x9022] = 4;
  putWord(ram, 0x9024, 0x4475);
  putWord(ram, 0x9026, 0xfff5);
  putWord(ram, 0x9028, 3);
  ram[0x902a] = 0;
  putWord(ram, 0x902c, 0xa476);
  putWord(ram, 0x902e, 5);
  putWord(ram, 0x9030, 0x8000);
  assert.deepEqual(framePieces(FACTS, rom, ram, 0xffff9004, 0, 1), [
    { dx: -11, dy: -5, size: 4, attr: 0x4000, tiles: 0x475 * 32, count: 2, vram: true },
    { dx: 5, dy: 3, size: 0, attr: 0xa000, tiles: 0x476 * 32, count: 1, vram: true },
  ]);
  // No set: entry 1 of the level's table of small pictures (two entries), flipped by the frame word.
  putLong(ram, SMALL_PICTURES, 0x1100);
  putWord(rom, 0x1100, 2);
  putWord(rom, 0x1108, 0x2479);
  putWord(rom, 0x110a, 0x434e);
  putWord(rom, 0x110c, 0x0077);
  assert.deepEqual(framePieces(FACTS, rom, ram, 0, 0, 0x0801), [
    { dx: -9, dy: -7, size: 9, attr: 0x4800, tiles: 0x34e * 32, count: 6, vram: true },
  ]);
  assert.deepEqual(framePieces(FACTS, rom, ram, 0, 0, 2), [], "past the table");
  // Two records in the active list: one with a picture at (1000, 500), one without the flag.
  putLong(ram, LIST_ACTIVE, 0xffffc000);
  putLong(ram, 0xc000, 0xffffc080);
  putWord(ram, 0xc004, 0xc001);
  ram[0xc00b] = 0x12;
  putLong(ram, 0xc00e, 1000 << 10);
  putLong(ram, 0xc012, 500 << 10);
  putLong(ram, 0xc030, 8 << 10);
  putLong(ram, 0xc034, 8 << 10);
  putLong(ram, 0xc038, 0xffff9100);
  putLong(ram, 0x9100, 0xffff9004);
  putWord(ram, 0xc03c, 1);
  putWord(ram, 0xc084, 0x8001);
  const objects = readObjects(rom, ram);
  assert.equal(objects.length, 1);
  assert.equal(objects[0].at, 0xc000);
  assert.equal(objects[0].kind, 0x12);
  assert.deepEqual([objects[0].x, objects[0].y, objects[0].halfWidth, objects[0].pieces.length], [1000, 500, 8, 2]);
  // The game draws it while its middle is within half its size of the console's picture.
  assert.equal(gameDraws(objects[0], 1000 - 328, 400), true);
  assert.equal(gameDraws(objects[0], 1000 - 329, 400), false);
  assert.equal(gameDraws(objects[0], 1008, 400), true);
  assert.equal(gameDraws(objects[0], 1009, 400), false);
  // Placed for the margins: relative to the camera, its tiles copied from video memory.
  const vram = new Uint8Array(0x10000);
  vram[0x475 * 32] = 0xab;
  const entry = new Int16Array(16);
  const bank = new Uint8Array(0x10000);
  const seen = objects.map((o) => ({
    at: o.at,
    kind: o.kind,
    x: o.x - 600,
    y: o.y - 400,
    near: false,
    hidden: o.hidden,
    pieces: o.pieces,
  }));
  assert.equal(placeSeen(rom, ram, vram, seen, entry, bank), 2);
  assert.deepEqual(Array.from(entry.subarray(0, 8)), [400 - 11, 100 - 5, 4, 0x4000, 400 + 5, 100 + 3, 0, 0xa000 - 0x10000 + 2]);
  assert.equal(bank[0], 0xab);
});

/**
 * Levels reached by typing their passwords on the game's own password screen (the passwords are
 * the public ones, as listed at almarsguides.com). After passwordScreen's hold of Left (260 frames,
 * then 260 of waiting) the cursor is on the left arrow, one step past Z; the letters are two rows
 * of thirteen.
 */
const LEVELS: [string, string][] = [
  ["The Undercaves", "WEFIDNMP"],
  ["The Lagoon", "NDRBRIKR"],
  ["Ice Zone", "DWFFZBMV"],
  ["The Marble Sea", "XAKUQQLS"],
  ["Jurassic Beach", "PLABUNLT"],
  ["Origin Beach", "QXKIUNLX"],
  ["Welcome to the Machine", "SDDBKMLG"],
];

function hold(machine: Genesis, frames: number, buttons: string | string[] = []): void {
  const mask = buttonMask(buttons as never);
  for (let i = 0; i < frames; i++) {
    machine.setButtons(0, mask);
    machine.runFrame();
  }
}

/** From power-on to the password screen: Start on the title (held), then swim left out of the first bay. */
function passwordScreen(rom: Uint8Array): Genesis {
  const machine = new Genesis(rom, { render: drawWide });
  hold(machine, 700);
  hold(machine, 8, "Start");
  hold(machine, 292);
  hold(machine, 40, "Start");
  hold(machine, 160);
  hold(machine, 260, "Left");
  hold(machine, 260);
  return machine;
}

/** Types a password and goes on until the level is in play (false when it never is). */
function enter(machine: Genesis, password: string): boolean {
  const tap = (button: string, gap = 10) => {
    hold(machine, 6, button);
    hold(machine, gap);
  };
  tap("Left");
  let row = 1;
  let column = 12;
  for (const letter of password) {
    const n = letter.charCodeAt(0) - 65;
    for (; row < Math.floor(n / 13); row++) tap("Down");
    for (; row > Math.floor(n / 13); row--) tap("Up");
    for (; column < n % 13; column++) tap("Right");
    for (; column > n % 13; column--) tap("Left");
    tap("C", 20);
  }
  tap("Start", 200);
  // The level's card stays until a button is held.
  let steady = 0;
  for (let f = 0; f < 3000 && steady < 30; f++) {
    hold(machine, 1, f % 200 >= 100 && f % 200 < 140 && steady === 0 ? "A" : []);
    steady = inPlay(machine) ? steady + 1 : 0;
  }
  return steady >= 30;
}

/** The chip's sprite list after a frame: "x,y,size,flips and palette" to the sprite's first tile. */
function spriteList(machine: Genesis): Map<string, number> {
  const vdp = machine.vdp;
  const table = (vdp.reg[5] & 0x7e) << 9;
  const out = new Map<string, number>();
  let index = 0;
  for (let n = 0; n < 80; n++) {
    const at = table + index * 8;
    const y = (((vdp.vram[at] << 8) | vdp.vram[at + 1]) & 0x3ff) - 128;
    const attr = (vdp.vram[at + 4] << 8) | vdp.vram[at + 5];
    const x = (((vdp.vram[at + 6] << 8) | vdp.vram[at + 7]) & 0x1ff) - 128;
    out.set(`${x},${y},${vdp.vram[at + 2] & 15},${attr & 0xf800}`, attr & 0x7ff);
    index = vdp.vram[at + 3] & 0x7f;
    if (index === 0) break;
  }
  return out;
}

function wander(f: number): number {
  const way = [["Right"], ["Right", "Down"], ["Down"], ["Left"], ["Left", "Up"], ["Up", "Right"]][Math.floor(f / 240) % 6];
  return buttonMask((f % 90 < 6 ? [...way, "B"] : way) as never);
}

test("far objects: in seven levels the game draws each object exactly where the margins had it", {
  skip: found ? false : "no Ecco the Dolphin ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const start = passwordScreen(rom).snapshot();
  const lines: string[] = [];
  for (const [name, password] of LEVELS) {
    const wide = new Genesis(rom, { render: drawWide });
    wide.restore(start);
    wide.renderer!.spriteLimit = false;
    assert.equal(enter(wide, password), true, `${name} was not reached`);
    // A plain machine beside it: the watch only looks, so work RAM stays the same.
    const plain = new Genesis(rom, { render: drawWide });
    plain.restore(wide.snapshot());
    const rules = game.wideView!(wide) as EccoWideView;
    rules.viewWidth = 640;
    rules.viewHeight = 360;
    let pieces = 0;
    let exact = 0;
    let crossings = 0;
    let crossedExact = 0;
    let inMargins = 0;
    let grown = 0;
    let far = new Set<number>();
    for (let f = 0; f < 900; f++) {
      rules.beforeFrame();
      const mask = wander(f);
      wide.setButtons(0, mask);
      plain.setButtons(0, mask);
      wide.runFrame();
      plain.runFrame();
      if (wide.renderer!.outWidth === 320) {
        far = new Set();
        continue;
      }
      grown++;
      if (rules.extraCount > 0) inMargins++;
      const shown = spriteList(wide);
      const nowFar = new Set<number>();
      for (const o of rules.objectsSeen) {
        if (o.hidden) continue;
        if (!o.near) {
          nowFar.add(o.at);
          continue;
        }
        // Drawn by the game this frame: every piece in the chip's list exactly where the same
        // reading puts it (place, size, flips, palette), with the same tiles when they are the ROM's.
        let all = true;
        for (const p of o.pieces) {
          pieces++;
          const tile = shown.get(`${((o.x + p.dx + 128) & 0x1ff) - 128},${o.y + p.dy},${p.size},${p.attr}`);
          let same = tile !== undefined;
          if (same && !p.vram) for (let k = 0; k < p.count * 32 && same; k++) same = wide.vdp.vram[tile! * 32 + k] === rom[p.tiles + k];
          if (same) exact++;
          else all = false;
        }
        // It was in the margins on the frame before: the moment it crosses to the game's own list.
        if (far.has(o.at) && o.pieces.length > 0) {
          crossings++;
          if (all) crossedExact++;
        }
      }
      far = nowFar;
    }
    assert.ok(
      plain.ram.every((v, a) => v === wide.ram[a]),
      `${name}: work RAM differs from a plain machine's`,
    );
    lines.push(
      `${name}: ${exact} of ${pieces} pieces, ${crossedExact} of ${crossings} crossings, objects in the margins on ${inMargins} of ${grown} frames`,
    );
    // Welcome to the Machine scrolls by itself and crushes a wandering Ecco after about 500 frames.
    assert.ok(grown > 250, `${name}: the wide view was on for ${grown} frames`);
    assert.ok(pieces > 50, `${name}: only ${pieces} pieces were drawn by the game`);
    assert.ok(exact >= pieces * 0.95, `${name}: ${exact} of ${pieces} pieces were where the margins had them`);
    assert.ok(crossedExact >= crossings * 0.95, `${name}: ${crossedExact} of ${crossings} crossings were exact`);
  }
  console.log(lines.join("\n"));
});

test("status: air and health as parts of full, the level's name by its number", () => {
  const ram = new Uint8Array(0x10000);
  ram[LEVEL] = 3;
  ram[AIR] = AIR_FULL >> 9;
  ram[AIR + 1] = (AIR_FULL >> 1) & 0xff;
  ram[HEALTH + 1] = HEALTH_MAX + 1;
  assert.deepEqual(statusOf(ram), { level: 3, name: "The Lagoon", air: 0.5, health: 1 });
  assert.equal(levelName(255), "Home Bay");
  assert.equal(levelName(17), "Welcome to the Machine");
  assert.equal(levelName(9), "");
});

test("Tweaks: in The Lagoon air and health fall in the plain game and stay full with both on", {
  skip: found ? false : "no Ecco the Dolphin ROM found",
}, () => {
  const lowest = (on: boolean) => {
    const rom = new Uint8Array(readFileSync(found!.path));
    if (on) for (const p of [AIR_STAYS, HEALTH_FULL]) writePatch(rom, p, true);
    const machine = passwordScreen(rom);
    assert.equal(enter(machine, "NDRBRIKR"), true);
    let air = Infinity;
    let health = Infinity;
    for (let f = 0; f < 4000 && inPlay(machine); f++) {
      const t = f % 800;
      hold(machine, 1, f % 45 < 4 ? "B" : t < 200 ? "Right" : t < 400 ? ["Down", "Left"] : t < 600 ? "Left" : ["Up", "Right"]);
      air = Math.min(air, (machine.ram[AIR] << 8) | machine.ram[AIR + 1]);
      health = Math.min(health, (machine.ram[HEALTH] << 8) | machine.ram[HEALTH + 1]);
    }
    return { air, health };
  };
  const plain = lowest(false);
  assert.ok(plain.air < AIR_FULL / 2 && plain.health < HEALTH_MAX, `plain game: lowest air ${plain.air}, health ${plain.health}`);
  assert.deepEqual(lowest(true), { air: AIR_FULL, health: HEALTH_MAX + 1 });
});
