// Sonic 3 & Knuckles (the locked-on file): the module keeps the save memory; the layout reader
// follows the documented format on an invented level; the view stays off outside a one-player
// level; and (with a local game file, skipped without it) buttons reach the first act, where the
// wide view grows, the middle of its picture is the console's and work RAM stays equal to a plain
// machine's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { computeChecksum, readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { ALL_GAMES, CATALOGUE, GAMES, gameFor, namedByProduct } from "../../index.ts";
import { findGames } from "../../library.ts";
import { sonic3AndKnuckles } from "../../catalogue/games.ts";
import { game } from "../module.ts";
import { BG_X, BG_Y, BLOCKS, GAME_MODE, LAYOUT, backgroundWidth, inAct, layoutCell } from "../wideview.ts";
import type { Sonic3kWideView } from "../wideview.ts";
import { blank, word } from "../../shared/chunkedlevel.ts";
import { MAIN } from "../../shared/localdata.ts";
import { drawWide } from "../../../wideview/render.ts";

const STEAM = join(MAIN, "genesis-roms/steam/Sonic_Knuckles_wSonic3.bin");
const romPath = findGames().find((g) => g.known.game.id === "sonic-3-and-knuckles")?.path ?? (existsSync(STEAM) ? STEAM : undefined);

function invented(good: boolean, serial = "GM MK-1563 -00", size = 0x400000): Uint8Array {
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

test("the module is the catalogue line with a wide view: same id, title, save memory and answers", () => {
  assert.equal(game.id, "sonic-3-and-knuckles", "saves and settings stay where the catalogue line kept them");
  assert.equal(game.title, sonic3AndKnuckles.title);
  assert.equal(game.houseRules, undefined);
  assert.equal(sonic3AndKnuckles.wideView, undefined);
  assert.equal(typeof game.wideView, "function");
  // 8 KB on the odd bytes at $200001, battery-backed, behind the $A130F1 switch: as the line gives it.
  assert.deepEqual(game.cartridge, sonic3AndKnuckles.cartridge);
  assert.deepEqual(game.cartridge, { save: { start: 0x200001, end: 0x203fff, lane: "odd", battery: true } });
  const rom = invented(true);
  assert.deepEqual(readCartridge(rom, game.cartridge).save, readCartridge(rom, sonic3AndKnuckles.cartridge).save);
  assert.notEqual(readCartridge(rom, game.cartridge).save, null);
  for (const r of [invented(true), invented(false), invented(true, "GM 00001051-01"), new Uint8Array(0x400)]) {
    assert.deepEqual(game.identify(r), sonic3AndKnuckles.identify(r));
  }
});

test("the registry lists it once, as a module, after Sonic 2, under its product name", () => {
  const at = GAMES.findIndex((g) => g.game === game);
  assert.ok(at > GAMES.findIndex((g) => g.game.id === "sonic-2"));
  assert.equal(GAMES[at].path, "packages/games/sonic-3k/module.ts");
  assert.equal(
    CATALOGUE.some((g) => g.game.id === game.id),
    false,
  );
  assert.equal(ALL_GAMES.filter((g) => g.game.id === game.id).length, 1);
  assert.equal(gameFor(invented(true)).known.game, game);
  assert.equal(namedByProduct(GAMES[at]), true, "the header names another product");
  assert.equal(namedByProduct(GAMES.find((g) => g.game.id === "sonic-2")!), false);
});

test("the layout reader: header, row pointers, chunk, block and flips as documented (an invented level)", () => {
  const ram = new Uint8Array(0x10000);
  const w16 = (at: number, v: number) => {
    ram[at] = v >> 8;
    ram[at + 1] = v & 0xff;
  };
  w16(LAYOUT, 20); // foreground chunks per row
  w16(LAYOUT + 2, 10); // background chunks per row
  w16(LAYOUT + 4, 8); // foreground rows
  w16(LAYOUT + 6, 4); // background rows
  w16(LAYOUT + 8 + 3 * 4, 0x8200); // foreground row 3 at $FF8200
  w16(LAYOUT + 8 + 3 * 4 + 2, 0x8400); // background row 3 at $FF8400
  ram[0x8200 + 5] = 7; // foreground, row 3, column 5: chunk 7 (stored at 7 * $80)
  ram[0x8400 + 5] = 2; // background, same place: chunk 2 (all empty blocks)
  w16(7 * 0x80 + 6 * 0x10 + 4 * 2, 0x0400 | 9); // chunk 7, block row 6, column 4: block 9, mirrored
  w16(7 * 0x80 + 1 * 0x10 + 2 * 2, 0x0800 | 9); // chunk 7, block row 1, column 2: block 9, upside down
  for (let i = 0; i < 4; i++) w16(BLOCKS + 9 * 8 + i * 2, 0x2000 | (0x10 + i));
  const wx = 5 * 128 + 4 * 16;
  const wy = 3 * 128 + 6 * 16;
  assert.equal(layoutCell(ram, 0, wx >> 3, wy >> 3), 0x2800 | 0x11);
  assert.equal(layoutCell(ram, 0, (wx >> 3) + 1, (wy >> 3) + 1), 0x2800 | 0x12);
  const vx = 5 * 128 + 2 * 16;
  const vy = 3 * 128 + 1 * 16;
  assert.equal(layoutCell(ram, 0, vx >> 3, vy >> 3), 0x3000 | 0x12);
  assert.equal(layoutCell(ram, 1, wx >> 3, wy >> 3), 0);
  assert.equal(layoutCell(ram, 0, -1, 0), 0);
  assert.equal(layoutCell(ram, 0, 20 * 16, wy >> 3), 0, "beyond the row's width");
  assert.equal(layoutCell(ram, 0, wx >> 3, 8 * 16), 0, "below the last row");
});

test("the layout reader: a background row wraps over its leading non-zero run while keeping later populated chunks", () => {
  const ram = new Uint8Array(0x10000);
  const w16 = (at: number, v: number) => {
    ram[at] = v >> 8;
    ram[at + 1] = v & 0xff;
  };
  w16(LAYOUT, 40);
  w16(LAYOUT + 2, 40); // background row width in header
  w16(LAYOUT + 4, 4);
  w16(LAYOUT + 6, 4);
  w16(LAYOUT + 8 + 1 * 4, 0x8200); // fg row 1
  w16(LAYOUT + 8 + 1 * 4 + 2, 0x8300); // bg row 1
  w16(LAYOUT + 8 + 2 * 4 + 2, 0x8400); // bg row 2 (all zero)
  // Row 1: 4 chunks of sky at 0..3, zeros at 4..31, a second scene at 32..35 (as in Angel Island act 1).
  [4, 5, 6, 7].forEach((id, x) => {
    ram[0x8300 + x] = id;
  });
  [8, 9, 8, 9].forEach((id, x) => {
    ram[0x8300 + 32 + x] = id;
  });
  ram[0x8200] = 4; // foreground row 1 col 0
  for (const id of [4, 5, 6, 7, 8, 9]) for (let b = 0; b < 64; b++) w16(id * 0x80 + b * 2, id);
  for (const id of [4, 5, 6, 7, 8, 9]) for (let i = 0; i < 4; i++) w16(BLOCKS + id * 8 + i * 2, 0x10 * id + 1 + i);
  assert.equal(backgroundWidth(ram, 1), 4);
  assert.equal(backgroundWidth(ram, 2), 0);
  const y = 16; // layout row 1
  assert.equal(layoutCell(ram, 1, 0, y), 0x41);
  assert.equal(layoutCell(ram, 1, -1, y), 0x72, "left of 0 wraps to chunk 7 (col 3), not the later scene");
  assert.equal(layoutCell(ram, 1, 4 * 16, y), 0x41, "zeros after the leading run wrap to col 0");
  assert.equal(layoutCell(ram, 1, 40 * 16, y), 0x41, "past header width wraps to col 0");
  assert.equal(layoutCell(ram, 1, 32 * 16, y), 0x81, "later populated chunks still read directly");
  assert.equal(layoutCell(ram, 1, -1, 32), 0, "an all-zero background row stays empty");
  assert.equal(layoutCell(ram, 0, -1, y), 0, "foreground does not wrap");
  assert.equal(layoutCell(ram, 0, 4 * 16, y), 0, "foreground zeros stay empty");
});

test("the view counts as in a level only in game mode $0C, not interlaced, with the act's chip layout", () => {
  const machine = new Genesis(invented(true), { render: drawWide });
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
  r[12] = 0x87;
  assert.equal(inAct(machine), false, "interlaced");
  r[12] = 0x81;
  for (const mode of [0x00, 0x04, 0x08, 0x34, 0x4c, 0x8c]) {
    machine.ram[GAME_MODE] = mode;
    assert.equal(inAct(machine), false, `mode ${mode}`);
  }
});

const here = Boolean(romPath);

test("buttons reach the first act; the wide view grows there, keeps the console's middle and work RAM", {
  skip: here ? false : "no Sonic 3 & Knuckles file found",
}, () => {
  const rom = new Uint8Array(readFileSync(romPath!));
  assert.equal(game.identify(rom).support, "supported");
  const plain = new Genesis(rom, { render: drawWide, cartridge: readCartridge(rom, game.cartridge) });
  const wide = new Genesis(rom, { render: drawWide, cartridge: readCartridge(rom, game.cartridge) });
  plain.renderer!.spriteLimit = false;
  wide.renderer!.spriteLimit = false;
  const rules = game.wideView!(wide) as Sonic3kWideView;
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  let grown = 0;
  for (let f = 0; f < 3000; f++) {
    let mask = 0;
    // Start through the title and the save select (never in a level: there it pauses).
    if (f > 300 && plain.ram[GAME_MODE] !== 0x0c && f % 60 < 4) mask = buttonMask("Start");
    if (plain.ram[GAME_MODE] === 0x0c) mask = buttonMask(f % 90 < 20 ? ["Right", "C"] : ["Right"]);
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
  assert.ok(grown > 1000, `the wide view was on for ${grown} frames`);
});

test("first act far rows beside the picture: steady across the beach-to-jungle run, no empty margin cells", {
  skip: here ? false : "no Sonic 3 & Knuckles file found",
}, () => {
  const rom = new Uint8Array(readFileSync(romPath!));
  const wide = new Genesis(rom, { render: drawWide, cartridge: readCartridge(rom, game.cartridge) });
  const rules = game.wideView!(wide) as Sonic3kWideView;
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  const map = rules.map;
  const near = (a: number, b: number, n: number) => ((((a - b) % n) + n + n / 2) % n) - n / 2;
  let lit = 0;
  let changed = 0;
  let empty = 0;
  let before = new Map<number, number>();
  for (let f = 0; f < 3000; f++) {
    let mask = 0;
    if (f > 300 && wide.ram[GAME_MODE] !== 0x0c && f % 60 < 4) mask = buttonMask("Start");
    if (wide.ram[GAME_MODE] === 0x0c) mask = buttonMask(f % 90 < 20 ? ["Right", "C"] : ["Right"]);
    rules.beforeFrame();
    const now = new Map<number, number>();
    if (rules.scene === "act") {
      lit++;
      const vdp = wide.vdp;
      const ram = wide.ram;
      const hTable = (vdp.reg[13] & 0x3f) << 10;
      const bgX = word(ram, BG_X[0]);
      const bgY = word(ram, BG_Y);
      const by = bgY + near(vdp.vsram[1] & 0x3ff, bgY, 256);
      let fc = false;
      for (let k = 0; k < map.rowsCount; k++) {
        const row = map.rowsFrom + k;
        const sh = map.rowShift[k];
        now.set(row, sh);
        if (before.has(row) && before.get(row) !== sh) fc = true;
        const line = Math.max(0, Math.min(223, row * 8 + 4 - by));
        const hs = ((vdp.vram[(hTable + line * 4 + 2) & 0xffff] << 8) | vdp.vram[(hTable + line * 4 + 3) & 0xffff]) & 0x3ff;
        const sc = (bgX + near(-hs, bgX, 512)) >> 3;
        for (let c = -20; c < 60; c++) {
          if (c >= 0 && c < 40) continue;
          const cx = sc + c;
          const at = 0xe000 + (((row & 31) * 64 + (cx & 63)) << 1);
          const pb = blank((vdp.vram[at] << 8) | vdp.vram[at + 1]);
          if (map.tile(1, cx, row) === 0 && pb !== 0) empty++;
        }
      }
      if (fc) changed++;
    }
    before = now;
    wide.setButtons(0, mask);
    wide.runFrame();
  }
  assert.ok(lit > 2000, `the wide view was on for ${lit} frames`);
  assert.equal(empty, 0, "empty margin cells where plane B is non-zero");
  // The beach-to-jungle redraw takes 6 frames and a handful of parallax strips latch repeated once.
  assert.ok(changed <= 15, `expected <= 15 changed-row frames, got ${changed}`);
});
