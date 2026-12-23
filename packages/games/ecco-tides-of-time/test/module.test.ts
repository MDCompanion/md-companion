// Ecco: The Tides of Time: the block reader follows the measured format on an invented level; the
// view stays off on the title; and (with a local game file, skipped without it) buttons reach play,
// where the wide view grows, the middle of its picture is the console's and work RAM stays equal to
// a plain machine's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { ALL_GAMES, CATALOGUE, GAMES, gameFor, namedByProduct } from "../../index.ts";
import { findGames } from "../../library.ts";
import { ecco2 } from "../../catalogue/games.ts";
import { game } from "../module.ts";
import { LEVEL, contradictions, edgeCell, inPlay, layoutEntry } from "../wideview.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";

function putWord(mem: Uint8Array, at: number, value: number): void {
  mem[at] = (value >> 8) & 0xff;
  mem[at + 1] = value & 0xff;
}

function putLong(mem: Uint8Array, at: number, value: number): void {
  putWord(mem, at, value >>> 16);
  putWord(mem, at + 2, value & 0xffff);
}

test("the module is the catalogue line with a wide view and Tweaks: same id, title and answers", () => {
  assert.equal(game.id, "ecco-tides-of-time");
  assert.equal(game.title, ecco2.title);
  assert.deepEqual(
    game.houseRules?.map((r) => r.id),
    ["swim", "air", "health"],
  );
  assert.equal(ecco2.wideView, undefined);
  assert.equal(typeof game.wideView, "function");
  assert.deepEqual(game.cartridge, ecco2.cartridge);
  const found = findGames().find((g) => g.known.game.id === "ecco-tides-of-time");
  if (found)
    assert.deepEqual(game.identify(new Uint8Array(readFileSync(found.path))), ecco2.identify(new Uint8Array(readFileSync(found.path))));
});

test("the registry lists it once, as a module, and the chooser uses the product name", () => {
  const at = GAMES.findIndex((g) => g.game === game);
  assert.ok(at > GAMES.findIndex((g) => g.game.id === "landstalker"));
  assert.equal(GAMES[at].path, "packages/games/ecco-tides-of-time/module.ts");
  assert.equal(
    CATALOGUE.some((g) => g.game.id === game.id),
    false,
  );
  assert.equal(ALL_GAMES.filter((g) => g.game.id === game.id).length, 1);
  assert.equal(namedByProduct(GAMES[at]), true);
});

test("the block reader: a plain block, flips, a filler, an overlay cut at the block edge, and the wrap", () => {
  const rom = new Uint8Array(0x800);
  const ram = new Uint8Array(0x10000);
  // One block of 16 by 16 words at ROM 0x200. Word (x, y) is 0x1000 + y * 16 + x.
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) putWord(rom, 0x200 + (y * 16 + x) * 2, 0x1000 + y * 16 + x);
  putLong(ram, 0xdd1a, 0x400);
  putLong(rom, 0x400, 0x200);
  // Plane A: 2 by 1 blocks. Chunk 0 is block 0. Chunk 1 is block 0 flipped both ways, with an overlay.
  putLong(ram, 0xdcc6 + 0x14, 0xff0000);
  putWord(ram, 0xdcc6 + 0x1a, 2);
  putWord(ram, 0xdcc6 + 0x1c, 1);
  putWord(ram, 0x0000, 0x0400);
  putWord(ram, 0x0002, 0x8700);
  putLong(ram, 0xdcc6 + 0x22, 0xff0100);
  putWord(ram, 0x0100, 0xffff);
  putWord(ram, 0x0102, 0x2105);
  putLong(ram, 0xa568, 0x500);
  putLong(rom, 0x500 + 5 * 4, 0x600);
  rom[0x600] = 3;
  rom[0x601] = 2;
  for (let i = 0; i < 6; i++) putWord(rom, 0x602 + i * 2, 0x2000 + i);
  assert.equal(layoutEntry(rom, ram, 0, 0, 0), 0x1000);
  assert.equal(layoutEntry(rom, ram, 0, 1, 0), 0x1001);
  assert.equal(layoutEntry(rom, ram, 0, 0, 1), 0x1010);
  // Both flips: cell (16, 0) reads source (15, 15) and xors both flip bits.
  assert.equal(layoutEntry(rom, ram, 0, 16, 0), (0x1000 + 15 * 16 + 15) ^ 0x1800);
  // Overlay at block cell (1, 2), picture 5, 3 by 2. Cell (17, 2) is the picture's (0, 0).
  assert.equal(layoutEntry(rom, ram, 0, 17, 2), 0x2000);
  assert.equal(layoutEntry(rom, ram, 0, 19, 3), 0x2005);
  // Past the picture, the flipped block shows through: cell (20, 2) is block cell (4, 2).
  assert.equal(layoutEntry(rom, ram, 0, 20, 2), (0x1000 + 13 * 16 + 11) ^ 0x1800);
  // A filler (bit 10 clear, bit 11 set) is $8000, and a map narrower than the picture wraps.
  putWord(ram, 0x0000, 0x0800);
  assert.equal(layoutEntry(rom, ram, 0, 0, 0), 0x8000);
  assert.equal(layoutEntry(rom, ram, 0, -1, 0), layoutEntry(rom, ram, 0, 31, 0));
});

test("past the level's edges the copy holding the picture is mirrored; a picture across two copies wraps", () => {
  assert.deepEqual(edgeCell(5, 100, 0, 39), [5, false]);
  assert.deepEqual(edgeCell(-1, 100, 0, 39), [0, true]);
  assert.deepEqual(edgeCell(100, 100, 60, 99), [99, true]);
  // Positions here often run a level along: the picture in the second copy mirrors about its edges.
  assert.deepEqual(edgeCell(99, 100, 100, 139), [0, true]);
  assert.deepEqual(edgeCell(150, 100, 100, 139), [50, false]);
  assert.deepEqual(edgeCell(-1, 100, -10, 29), [99, false]);
  // On the block reader: plane A 4 by 1 blocks (64 by 16 cells), the picture at a level's width.
  const rom = new Uint8Array(0x800);
  const ram = new Uint8Array(0x10000);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) putWord(rom, 0x200 + (y * 16 + x) * 2, 0x1000 + y * 16 + x);
  putLong(ram, 0xdd1a, 0x400);
  putLong(rom, 0x400, 0x200);
  putLong(ram, 0xdcc6 + 0x14, 0xff0000);
  putWord(ram, 0xdcc6 + 0x1a, 4);
  putWord(ram, 0xdcc6 + 0x1c, 1);
  for (let i = 0; i < 4; i++) putWord(ram, i * 2, 0x0400);
  putWord(ram, 0xdcc6 + 0x08, 512);
  assert.equal(layoutEntry(rom, ram, 0, 64, 0), 0x1000);
  assert.equal(layoutEntry(rom, ram, 0, 63, 0), 0x1000 ^ 0x0800, "left of the level: its first column, mirrored");
  assert.equal(layoutEntry(rom, ram, 0, 62, 1), 0x1011 ^ 0x0800);
});

test("the scroll that goes with a plane's position is the position's own, not the chip's from the frame before", () => {
  const machine = new Genesis(new Uint8Array(0x800), { render: drawWide });
  const rules = game.wideView!(machine);
  rules.viewWidth = 400;
  putWord(machine.ram, 0xdcc6 + 0x08, 4106);
  putWord(machine.ram, 0xdcc6 + 0x0a, 1537);
  machine.vdp.reg[13] = 0;
  // The chip still has the step before (measured: position 4106 with the chip at 1019, which is -4101).
  putWord(machine.vdp.vram, 0, 1019);
  machine.vdp.vsram[0] = 1538 & 0x3ff;
  rules.beforeFrame();
  const map = wideRenderer(machine)!.map!;
  assert.equal(map.originX[0], 4106);
  assert.equal(map.scrollX[0], -4106 & 0x3ff);
  assert.equal(map.scrollY[0], 1537 & 0x3ff);
});

test("the view is in play only while the level byte is set and both planes match", () => {
  const machine = new Genesis(new Uint8Array(0x800), { render: drawWide });
  const reg = machine.vdp.reg;
  reg[12] = 0x81;
  reg[11] = 0x08;
  reg[16] = 0x01;
  reg[2] = 0;
  reg[4] = 0;
  machine.ram[LEVEL] = 0x08;
  putWord(machine.ram, 0xdcc6 + 0x1a, 1);
  putWord(machine.ram, 0xdcc6 + 0x1c, 1);
  putWord(machine.ram, 0xdcf0 + 0x1a, 1);
  putWord(machine.ram, 0xdcf0 + 0x1c, 1);
  putLong(machine.ram, 0xdd1a, 0x200);
  putLong(machine.rom, 0x200, 0x300);
  putLong(machine.ram, 0xdcc6 + 0x14, 0xff0000);
  putLong(machine.ram, 0xdcf0 + 0x14, 0xff0002);
  putWord(machine.ram, 0x0000, 0x0400);
  putWord(machine.ram, 0x0002, 0x0400);
  assert.equal(inPlay(machine), true, "an empty picture matches an empty block");
  machine.ram[LEVEL] = 0;
  assert.equal(inPlay(machine), false, "the title has no level");
  machine.ram[LEVEL] = 0x08;
  putWord(machine.ram, 0xdcc6 + 0x1a, 0);
  assert.equal(inPlay(machine), false, "the level's size is not in yet");
  putWord(machine.ram, 0xdcc6 + 0x1a, 1);
  reg[12] = 0x87;
  assert.equal(inPlay(machine), false, "interlaced");
  reg[12] = 0x81;
  reg[11] = 0x0b;
  assert.equal(inPlay(machine), false, "per-line scroll");
  machine.ram[LEVEL] = 0x19;
  reg[11] = 3;
  assert.equal(inPlay(machine), true, "Tube of Medusa supports per-line scroll on matching planes");
  machine.ram[LEVEL] = 0x08;
  reg[11] = 0x08;
  machine.vdp.vram[0] = 0x00;
  machine.vdp.vram[1] = 0x01;
  assert.ok(contradictions(machine, 0) > 0);
  assert.equal(inPlay(machine), false, "plane A differs from the level");
});

const found = findGames().find((g) => g.known.game.id === "ecco-tides-of-time");

/** Sits on the title, then reaches the first level and the one after it. */
// Right is held on so the scene change and the next stretch are both on screen.
const TO_PLAY: [number, string][] = [
  [700, ""],
  [8, "Start"],
  [200, ""],
  [8, "Start"],
  [400, ""],
  [900, "Right"],
];

test("on the title the picture stays the console's", { skip: found ? false : "no Ecco: The Tides of Time ROM found" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  assert.equal(game.identify(rom).support, "supported");
  const wide = new Genesis(rom, { render: drawWide });
  wide.renderer!.spriteLimit = false;
  const rules = game.wideView!(wide);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  let sawTitle = false;
  for (let i = 0; i < 700; i++) {
    rules.beforeFrame();
    wide.setButtons(0, 0);
    wide.runFrame();
    if (wide.ram[LEVEL] === 0) sawTitle = true;
    assert.equal(inPlay(wide), false);
    assert.equal(wide.renderer!.left, 0);
    assert.equal(wide.renderer!.right, 0);
    assert.equal(wide.renderer!.top, 0);
    assert.equal(wide.renderer!.bottom, 0);
  }
  assert.equal(sawTitle, true);
});

test("the attract demo keeps the wide view when both planes match", {
  skip: found ? false : "no Ecco: The Tides of Time ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const plain = new Genesis(rom, { render: drawWide });
  const wide = new Genesis(rom, { render: drawWide });
  plain.renderer!.spriteLimit = false;
  wide.renderer!.spriteLimit = false;
  const rules = game.wideView!(wide);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  let titleEnd = -1;
  let on = 0;
  let bad = 0;
  for (let i = 0; i < 12000; i++) {
    rules.beforeFrame();
    plain.setButtons(0, 0);
    wide.setButtons(0, 0);
    plain.runFrame();
    wide.runFrame();
    assert.ok(
      plain.ram.every((v, a) => v === wide.ram[a]),
      `work RAM differs at frame ${plain.frame}`,
    );
    if (titleEnd < 0 && wide.ram[LEVEL] !== 0) titleEnd = wide.frame;
    const r = wide.renderer!;
    if (r.outWidth > 320 || r.outHeight > 224) {
      on++;
      if (contradictions(wide, 0) !== 0 || contradictions(wide, 1) !== 0) bad++;
      const p = plain.renderer!;
      for (let y = 0; y < 224; y += 14) {
        for (let x = 0; x < 320; x += 4) {
          assert.equal(r.pixels[(r.top + y) * r.outWidth + r.left + x], p.pixels[y * 320 + x], `middle differs at frame ${plain.frame}`);
        }
      }
    }
  }
  assert.ok(titleEnd > 0 && 12000 - titleEnd >= 3000, `title ended at ${titleEnd}`);
  assert.ok(on > 50, `the wide view was on for ${on} frames of the demo`);
  assert.ok(bad < 20, `${bad} demo frames disagreed after the frame`);
});

test("buttons reach play; the wide view grows there, keeps the console's middle and work RAM", {
  skip: found ? false : "no Ecco: The Tides of Time ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const plain = new Genesis(rom, { render: drawWide });
  const wide = new Genesis(rom, { render: drawWide });
  plain.renderer!.spriteLimit = false;
  wide.renderer!.spriteLimit = false;
  const rules = game.wideView!(wide);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  let grown = 0;
  let settled = 0;
  let sawSecond = false;
  for (const [frames, button] of TO_PLAY) {
    const mask = button ? buttonMask(button) : 0;
    for (let i = 0; i < frames; i++) {
      rules.beforeFrame();
      plain.setButtons(0, mask);
      wide.setButtons(0, mask);
      plain.runFrame();
      wide.runFrame();
      assert.ok(
        plain.ram.every((v, a) => v === wide.ram[a]),
        `work RAM differs at frame ${plain.frame}`,
      );
      const agreed = contradictions(wide, 0) === 0 && contradictions(wide, 1) === 0;
      if (wide.ram[LEVEL] === 0x0e && agreed) sawSecond = true;
      const p = plain.renderer!;
      const r = wide.renderer!;
      if (r.outWidth > 320 || r.outHeight > 224) {
        grown++;
        if (agreed) settled++;
        assert.equal(r.outWidth, 640);
        assert.equal(r.outHeight, 360);
        for (let y = 0; y < 224; y += 7) {
          for (let x = 0; x < 320; x++) {
            assert.equal(r.pixels[(r.top + y) * r.outWidth + r.left + x], p.pixels[y * 320 + x], `middle differs at frame ${plain.frame}`);
          }
        }
      }
    }
  }
  assert.ok(grown > 100, `the wide view was on for ${grown} frames`);
  assert.ok(settled > 100, `both planes agreed on ${settled} of those frames`);
  assert.equal(sawSecond, true, "the second stretch agreed");
  assert.equal(gameFor(rom).known.game, game);
});
