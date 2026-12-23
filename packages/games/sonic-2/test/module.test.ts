// Sonic the Hedgehog 2: the cartridge is recognised by its header, the registry offers it after
// Sonic the Hedgehog without changing what the other games return, the layout reader follows the
// documented format on an invented level, the view stays off outside a one-player level, and
// (with a ROM in the library, found by library.ts; skipped without it) buttons reach a level, where the
// wide view grows, the middle of its picture is the console's and work RAM stays equal to a plain
// machine's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeChecksum } from "../../../machine/src/cartridge.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { GAMES, gameFor } from "../../index.ts";
import { findGames } from "../../library.ts";
import { game as sonic1 } from "../../sonic-1/module.ts";
import { FACTS, game, identify } from "../module.ts";
import { BG_X, BG_Y, BLOCKS, GAME_MODE, LAYOUT, TWO_PLAYER, ZONE, backgroundWidth, inAct, layoutCell } from "../wideview.ts";
import type { Sonic2WideView } from "../wideview.ts";
import { word } from "../../shared/chunkedlevel.ts";
import { drawWide } from "../../../wideview/render.ts";

function invented(size: number, good: boolean, serial = "GM 00001051-01"): Uint8Array {
  const rom = new Uint8Array(size);
  const put = (at: number, t: string) => {
    for (let i = 0; i < t.length; i++) rom[at + i] = t.charCodeAt(i);
  };
  put(0x100, "SEGA GENESIS    ");
  put(0x180, serial);
  put(0x1f0, "JUE");
  const sum = computeChecksum(rom) ^ (good ? 0 : 1);
  rom[0x18e] = sum >> 8;
  rom[0x18f] = sum & 0xff;
  return rom;
}

test("the module names the game and recognises its cartridge by header", () => {
  assert.equal(game.id, "sonic-2");
  assert.equal(game.houseRules, undefined);
  assert.equal(Object.keys(FACTS.verified).length, 1);
  assert.equal(identify(invented(FACTS.romSize, true)).support, "known-unverified");
  assert.equal(identify(invented(FACTS.romSize, false)).support, "unsupported");
  assert.equal(identify(invented(FACTS.romSize, true, "GM 00004049-01")).support, "not-this-game");
  assert.equal(identify(new Uint8Array(0x400)).support, "not-this-game");
});

test("the registry offers it after Sonic the Hedgehog, and another game's header still goes to that game", () => {
  const at = GAMES.findIndex((g) => g.game === game);
  assert.ok(at > GAMES.findIndex((g) => g.game === sonic1));
  assert.equal(GAMES[at].path, "packages/games/sonic-2/module.ts");
  assert.equal(gameFor(invented(FACTS.romSize, true)).known.game.id, "sonic-2");
  assert.equal(gameFor(invented(0x80000, true, "GM 00004049-01")).known.game.id, "sonic-1");
});

test("the layout reader: layout byte, chunk, block and flips as documented (an invented level)", () => {
  const ram = new Uint8Array(0x10000);
  const w16 = (at: number, v: number) => {
    ram[at] = v >> 8;
    ram[at + 1] = v & 0xff;
  };
  ram[LAYOUT + 3 * 0x100 + 5] = 7; // foreground, layout row 3, column 5: chunk 7 (stored at 7 * $80)
  ram[LAYOUT + 3 * 0x100 + 0x80 + 5] = 2; // background, same place: chunk 2 (all empty blocks)
  w16(7 * 0x80 + 6 * 0x10 + 4 * 2, 0x0400 | 9); // chunk 7, block row 6, column 4: block 9, mirrored
  w16(7 * 0x80 + 1 * 0x10 + 2 * 2, 0x0800 | 9); // chunk 7, block row 1, column 2: block 9, upside down
  for (let i = 0; i < 4; i++) w16(BLOCKS + 9 * 8 + i * 2, 0x2000 | (0x10 + i));
  const wx = 5 * 128 + 4 * 16; // the block's left edge in pixels
  const wy = 3 * 128 + 6 * 16;
  // Mirrored: the left cell shows the block's right tile, flipped.
  assert.equal(layoutCell(ram, 0, wx >> 3, wy >> 3), 0x2800 | 0x11);
  assert.equal(layoutCell(ram, 0, (wx >> 3) + 1, (wy >> 3) + 1), 0x2800 | 0x12);
  // Upside down: the top cell shows the block's bottom tile, flipped.
  const vx = 5 * 128 + 2 * 16;
  const vy = 3 * 128 + 1 * 16;
  assert.equal(layoutCell(ram, 0, vx >> 3, vy >> 3), 0x3000 | 0x12);
  assert.equal(layoutCell(ram, 1, wx >> 3, wy >> 3), 0); // empty blocks in the background there
  assert.equal(layoutCell(ram, 0, -1, 0), 0);
});

test("the layout reader: a background row carries on left of its first chunk and past its last as the same row again", () => {
  const ram = new Uint8Array(0x10000);
  const w16 = (at: number, v: number) => {
    ram[at] = v >> 8;
    ram[at + 1] = v & 0xff;
  };
  // Background row 1: chunks 4, 0, 5, 6 (chunk 0 inside the row is the row's own); foreground row 1: chunk 4 once.
  [4, 0, 5, 6].forEach((id, x) => {
    ram[LAYOUT + 0x100 + 0x80 + x] = id;
  });
  ram[LAYOUT + 0x100] = 4;
  for (const id of [4, 5, 6]) for (let b = 0; b < 64; b++) w16(id * 0x80 + b * 2, id);
  for (const id of [4, 5, 6]) for (let i = 0; i < 4; i++) w16(BLOCKS + id * 8 + i * 2, 0x100 * id + i);
  assert.equal(backgroundWidth(ram, 1), 4);
  assert.equal(backgroundWidth(ram, 2), 0);
  const y = 16; // a cell row of layout row 1
  for (const x of [0, 5, 16, 20, 33, 63]) {
    const here = layoutCell(ram, 1, x, y);
    assert.equal(layoutCell(ram, 1, x - 64, y), here, `cell ${x}, one width to the left`);
    assert.equal(layoutCell(ram, 1, x + 64, y), here, `cell ${x}, one width to the right`);
    assert.equal(layoutCell(ram, 1, x + 64 * 31, y), here, `cell ${x}, at the layout's far end`);
  }
  assert.equal(layoutCell(ram, 1, 0, y), 0x400);
  assert.equal(layoutCell(ram, 1, 16, y), 0, "chunk 0 inside the row");
  assert.equal(layoutCell(ram, 1, -1, y), 0x601);
  assert.equal(layoutCell(ram, 1, -1, 32), 0, "an empty row stays empty");
  // The foreground does not repeat.
  assert.equal(layoutCell(ram, 0, 0, y), 0x400);
  assert.equal(layoutCell(ram, 0, -1, y), 0);
  assert.equal(layoutCell(ram, 0, 64, y), 0);
});

test("the view counts as in a level only in game mode $0C with the two-player flag clear", () => {
  const machine = new Genesis(invented(FACTS.romSize, true), { render: drawWide });
  const r = machine.vdp.reg;
  r[12] = 0x81;
  r[16] = 0x01;
  r[2] = 0x30;
  r[4] = 0x07;
  r[11] = 0x03;
  r[17] = 0;
  r[18] = 0;
  machine.ram[GAME_MODE] = 0x0c;
  assert.equal(inAct(machine), true);
  machine.ram[TWO_PLAYER + 1] = 1;
  assert.equal(inAct(machine), false, "two-player");
  machine.ram[TWO_PLAYER + 1] = 0;
  r[12] = 0x87;
  assert.equal(inAct(machine), false, "interlaced");
  r[12] = 0x81;
  for (const mode of [0x04, 0x08, 0x10, 0x20, 0x24, 0x28]) {
    machine.ram[GAME_MODE] = mode;
    assert.equal(inAct(machine), false, `mode ${mode}`);
  }
});

const found = findGames().find((g) => g.known.game.id === "sonic-2");

test("buttons reach a level; the wide view grows there, keeps the console's middle and work RAM", {
  skip: found ? false : "no Sonic the Hedgehog 2 ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  assert.equal(identify(rom).support, "supported");
  const plain = new Genesis(rom, { render: drawWide });
  const wide = new Genesis(rom, { render: drawWide });
  plain.renderer!.spriteLimit = false; // a bigger picture draws every sprite: the same on both sides
  wide.renderer!.spriteLimit = false;
  const rules = game.wideView!(wide) as Sonic2WideView;
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  let grown = 0;
  for (let f = 0; f < 1800; f++) {
    let mask = 0;
    if (plain.ram[0xf600] === 4 && f > 700 && f % 40 < 4) mask = buttonMask("Start");
    if (inAct(plain)) mask = buttonMask(f % 90 < 20 ? ["Right", "C"] : ["Right"]);
    rules.beforeFrame();
    plain.setButtons(0, mask);
    wide.setButtons(0, mask);
    plain.runFrame();
    wide.runFrame();
    assert.ok(
      plain.ram.every((v, a) => v === wide.ram[a]),
      `work RAM differs at frame ${f}`,
    );
    const p = plain.renderer!;
    const r = wide.renderer!;
    if (r.outWidth > 320) {
      grown++;
      for (let y = 0; y < 224; y += 7)
        for (let x = 0; x < 320; x++)
          assert.equal(r.pixels[(r.top + y) * r.outWidth + r.left + x], p.pixels[y * 320 + x], `middle differs at frame ${f}`);
    }
  }
  assert.ok(grown > 300, `the wide view was on for ${grown} frames`);
});

test("the first level's far rows beside the picture: every one from the layout, none empty left of the level's start, none changing source", {
  skip: found ? false : "no Sonic the Hedgehog 2 ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const wide = new Genesis(rom, { render: drawWide });
  const rules = game.wideView!(wide) as Sonic2WideView;
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  const map = rules.map;
  const vram = wide.vdp.vram;
  const planeB = (cellX: number, cellY: number) => {
    const at = 0xe000 + (((cellY & 31) * 64 + (cellX & 63)) << 1);
    const e = (vram[at] << 8) | vram[at + 1];
    return e & 0x7ff ? e : 0;
  };
  let lit = 0;
  let changed = 0;
  let wrong = 0;
  let before = new Map<number, number>();
  for (let f = 0; f < 2600; f++) {
    let mask = 0;
    if (wide.ram[0xf600] === 4 && f > 700 && f % 40 < 4) mask = buttonMask("Start");
    if (inAct(wide)) mask = buttonMask(f % 90 < 20 ? ["Right", "C"] : ["Right"]);
    rules.beforeFrame();
    const now = new Map<number, number>();
    if (rules.scene === "act") {
      lit++;
      assert.equal(map.repeated, 0, `a repeated row at frame ${f}`);
      // This level's far plane is 512 pixels of level, never redrawn and scrolled by line: what
      // belongs beside the picture is the plane again. 20 cells each side of where a row's 40 are.
      const table = (wide.vdp.reg[13] & 0x3f) << 10;
      for (let k = 0; k < map.rowsCount; k++) {
        const row = map.rowsFrom + k;
        now.set(row, map.rowShift[k]);
        if (before.has(row) && before.get(row) !== map.rowShift[k]) changed++;
        const line = Math.min(223, row * 8 + 4);
        const first = (-((vram[table + line * 4 + 2] << 8) | vram[table + line * 4 + 3]) & 0x1ff) >> 3;
        for (let c = -20; c < 60; c++) {
          if (c >= 0 && c < 41) continue;
          for (const cellX of [first + c, first + c - 64]) if (map.tile(1, cellX, row) !== planeB(cellX, row)) wrong++;
        }
      }
    }
    before = now;
    wide.setButtons(0, mask);
    wide.runFrame();
  }
  assert.ok(lit > 1000, `the wide view was on for ${lit} frames`);
  assert.equal(changed, 0, "rows whose source changed from one frame to the next");
  assert.equal(wrong, 0, "cells beside the picture that are not the far plane's");
});

test("Chemical Plant act 1 via level select: far rows keep their camera without jumping between bgX[0] and bgX[1]", {
  skip: found ? false : "no Sonic the Hedgehog 2 ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const wide = new Genesis(rom, { render: drawWide });
  const step = (mask: number, n: number) => {
    for (let i = 0; i < n; i++) {
      wide.setButtons(0, mask);
      wide.runFrame();
    }
  };
  const tap = (btn: string | string[]) => {
    step(buttonMask(btn as Parameters<typeof buttonMask>[0]), 3);
    step(0, 6);
  };
  // Level select: Options -> Sound Test 19, 65, 09, 17 -> title -> hold A + Start -> Chemical Plant act 1 (Down twice).
  step(0, 900);
  tap("Down");
  tap("Down");
  tap("Start");
  step(0, 60);
  tap("Down");
  tap("Down");
  let cur = 0;
  for (const target of [0x19, 0x65, 0x09, 0x17]) {
    while (cur < target) {
      tap("Right");
      cur++;
    }
    while (cur > target) {
      tap("Left");
      cur--;
    }
    tap("C");
    step(0, 12);
  }
  tap("Start");
  step(0, 120);
  for (let t = 0; wide.ram[GAME_MODE] !== 4 && t < 800; t++) step(0, 1);
  step(0, 500);
  step(buttonMask("A"), 10);
  step(buttonMask(["A", "Start"]), 5);
  step(buttonMask("A"), 20);
  step(0, 60);
  tap("Down");
  tap("Down");
  tap("Start");
  for (let f = 0; f < 600 && !inAct(wide); f++) step(0, 1);
  assert.equal(wide.ram[ZONE], 0x0d, "entered Chemical Plant");

  const rules = game.wideView!(wide) as Sonic2WideView;
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  const map = rules.map;
  const near = (a: number, b: number, n: number) => ((((a - b) % n) + n + n / 2) % n) - n / 2;
  const REPEAT = 0x7fffffff;
  let lit = 0;
  let jumps = 0;
  let beforeWorld = new Map<number, number>();
  for (let f = 0; f < 2000; f++) {
    const mask = inAct(wide) ? buttonMask(f % 90 < 20 ? ["Right", "C"] : ["Right"]) : 0;
    rules.beforeFrame();
    const nowWorld = new Map<number, number>();
    if (rules.scene === "act") {
      lit++;
      const vdp = wide.vdp;
      const ram = wide.ram;
      const hTable = (vdp.reg[13] & 0x3f) << 10;
      const bgX = word(ram, BG_X[0]);
      const bgY = word(ram, BG_Y);
      const by = bgY + near(vdp.vsram[1] & 0x3ff, bgY, 256);
      for (let k = 0; k < map.rowsCount; k++) {
        const row = map.rowsFrom + k;
        const sh = map.rowShift[k];
        const line = Math.max(0, Math.min(223, row * 8 + 4 - by));
        const hs = ((vdp.vram[(hTable + line * 4 + 2) & 0xffff] << 8) | vdp.vram[(hTable + line * 4 + 3) & 0xffff]) & 0x3ff;
        const world = sh === REPEAT ? REPEAT : bgX + near(-hs, bgX, 512) + sh;
        nowWorld.set(row, world);
        if (beforeWorld.has(row)) {
          const bw = beforeWorld.get(row)!;
          if ((bw === REPEAT) !== (world === REPEAT) || (world !== REPEAT && Math.abs(world - bw) > 32)) jumps++;
        }
      }
    }
    beforeWorld = nowWorld;
    wide.setButtons(0, mask);
    wide.runFrame();
  }
  assert.ok(lit > 1000, `the wide view was on for ${lit} frames`);
  assert.equal(jumps, 0, "far rows jumping between background cameras");
});
