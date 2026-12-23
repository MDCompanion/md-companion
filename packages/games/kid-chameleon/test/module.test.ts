// Kid Chameleon: the layout reader follows the measured format on an invented level; the view stays
// off on the title and in the demo; and (with a local game file, skipped without it) buttons reach
// play, where the wide view grows, the middle of its picture is the console's, the empty far layer
// is a blank pattern (pattern 0 is not blank in this game), and work RAM stays equal to a plain
// machine's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { ALL_GAMES, CATALOGUE, GAMES, gameFor, namedByProduct } from "../../index.ts";
import { findGames } from "../../library.ts";
import { kidChameleon } from "../../catalogue/games.ts";
import { game } from "../module.ts";
import {
  BLOCKS,
  GAME_MODE,
  HEIGHT_BLOCKS,
  LAYOUT,
  MODE_PLAY,
  THEME,
  WIDTH_BLOCKS,
  blankPattern,
  contradictions,
  inPlay,
  layoutEntry,
} from "../wideview.ts";
import { drawWide } from "../../../wideview/render.ts";

function word(mem: Uint8Array, at: number, value: number): void {
  mem[at] = (value >> 8) & 0xff;
  mem[at + 1] = value & 0xff;
}

test("the module is the catalogue line with a wide view: same id, title and answers", () => {
  assert.equal(game.id, "kid-chameleon");
  assert.equal(game.title, kidChameleon.title);
  assert.equal(game.houseRules, undefined);
  assert.equal(kidChameleon.wideView, undefined);
  assert.equal(typeof game.wideView, "function");
  assert.deepEqual(game.cartridge, kidChameleon.cartridge);
  const found = findGames().find((g) => g.known.game.id === "kid-chameleon");
  if (found)
    assert.deepEqual(
      game.identify(new Uint8Array(readFileSync(found.path))),
      kidChameleon.identify(new Uint8Array(readFileSync(found.path))),
    );
});

test("the registry lists it once, as a module, and the chooser uses the product name", () => {
  const at = GAMES.findIndex((g) => g.game === game);
  assert.ok(at > GAMES.findIndex((g) => g.game.id === "shining-force-2"));
  assert.equal(GAMES[at].path, "packages/games/kid-chameleon/module.ts");
  assert.equal(
    CATALOGUE.some((g) => g.game.id === game.id),
    false,
  );
  assert.equal(ALL_GAMES.filter((g) => g.game.id === game.id).length, 1);
  assert.equal(namedByProduct(GAMES[at]), true);
});

test("the layout reader: theme patterns, the block table, priority, and cells outside the level", () => {
  const rom = new Uint8Array(0x400);
  const ram = new Uint8Array(0x10000);
  word(ram, WIDTH_BLOCKS, 4);
  word(ram, HEIGHT_BLOCKS, 2);
  word(ram, THEME, 0);
  word(ram, THEME + 2, 0x200);
  for (let i = 0; i < 4; i++) word(rom, 0x200 + 3 * 8 + i * 2, 0x100 + i);
  word(ram, LAYOUT + 1 * 2, 0x0003);
  assert.equal(layoutEntry(rom, ram, 2, 0), 0x0100);
  assert.equal(layoutEntry(rom, ram, 3, 0), 0x0101);
  assert.equal(layoutEntry(rom, ram, 2, 1), 0x0102);
  assert.equal(layoutEntry(rom, ram, 3, 1), 0x0103);
  word(ram, LAYOUT + 1 * 2, 0x0103);
  assert.equal(layoutEntry(rom, ram, 2, 0), 0x8100, "bit 8 sets priority on a theme pattern");
  for (let i = 0; i < 4; i++) word(ram, BLOCKS + 5 * 8 + i * 2, 0x2000 + i);
  word(ram, LAYOUT + 4 * 2, 0x8105);
  assert.equal(layoutEntry(rom, ram, 0, 2), 0x2000, "bit 15 reads the block table and ignores bit 8");
  assert.equal(layoutEntry(rom, ram, 1, 3), 0x2003);
  assert.equal(layoutEntry(rom, ram, -1, 0), 0);
  assert.equal(layoutEntry(rom, ram, 8, 0), 0);
  assert.equal(layoutEntry(rom, ram, 0, 4), 0);
  word(ram, THEME + 2, 0xffff);
  word(ram, LAYOUT, 0x0001);
  assert.equal(layoutEntry(rom, ram, 0, 0), 0, "a theme pointer past the ROM");
  word(ram, LAYOUT, 0x80ff);
  assert.equal(layoutEntry(rom, ram, 0, 0), 0, "a skin past the block table");
});

test("the far layer points at a blank pattern, not pattern 0, which this game fills with other data", () => {
  const vram = new Uint8Array(0x10000).fill(0x11);
  assert.equal(blankPattern(vram), 0, "no blank pattern at all: 0");
  vram.fill(0, 5 * 32, 6 * 32);
  vram.fill(0, 9 * 32, 10 * 32);
  assert.equal(blankPattern(vram), 9, "the search runs down from the top, away from the sprite art");
  assert.equal(
    blankPattern(vram, (t) => t === 9),
    5,
    "a pattern inside one of the chip's tables is passed over",
  );
  assert.equal(blankPattern(vram, undefined, 5), 5, "the pattern in use is kept while it stays blank");
  vram[5 * 32 + 31] = 1;
  assert.equal(blankPattern(vram, undefined, 5), 9, "one lit byte makes a pattern not blank");
});

test("the view is in play only in game mode $0C, and only while plane A matches the layout", () => {
  const machine = new Genesis(new Uint8Array(0x400), { render: drawWide });
  const reg = machine.vdp.reg;
  reg[12] = 0x81;
  reg[11] = 0x03;
  reg[2] = 0;
  word(machine.ram, GAME_MODE, MODE_PLAY);
  word(machine.ram, WIDTH_BLOCKS, 4);
  word(machine.ram, HEIGHT_BLOCKS, 2);
  word(machine.ram, THEME + 2, 0x200);
  assert.equal(inPlay(machine), true, "an empty picture matches an empty layout");
  word(machine.ram, WIDTH_BLOCKS, 0);
  assert.equal(inPlay(machine), false, "the level's size is not in yet");
  word(machine.ram, WIDTH_BLOCKS, 4);
  word(machine.ram, THEME + 2, 0);
  assert.equal(inPlay(machine), false, "no theme pointer yet");
  word(machine.ram, THEME + 2, 0x200);
  reg[12] = 0x87;
  assert.equal(inPlay(machine), false, "interlaced");
  reg[12] = 0x81;
  reg[11] = 0x07;
  assert.equal(inPlay(machine), false, "per-column vertical scroll");
  reg[11] = 0x03;
  for (const mode of [0x00, 0x04, 0x08, 0x10, 0x2c]) {
    word(machine.ram, GAME_MODE, mode);
    assert.equal(inPlay(machine), false, `mode ${mode.toString(16)}`);
  }
  word(machine.ram, GAME_MODE, MODE_PLAY);
  machine.vdp.vram[0] = 0x00;
  machine.vdp.vram[1] = 0x01;
  assert.ok(contradictions(machine) > 0);
  assert.equal(inPlay(machine), false, "plane A differs from the layout");
});

const found = findGames().find((g) => g.known.game.id === "kid-chameleon");

/** Reaches the title and the demo, and not play. */
const TO_DEMO: [number, string][] = [
  [700, ""],
  [8, "Start"],
  [200, ""],
  [8, "Start"],
  [400, ""],
  [360, "Right"],
  [360, "Left"],
];

/** Start held 12 frames at 750, 1600, 2100, 2600 and 3100, then Right after frame 3200. Stays in play. */
const PLAY: [number, string][] = [
  [749, ""],
  [12, "Start"],
  [838, ""],
  [12, "Start"],
  [488, ""],
  [12, "Start"],
  [488, ""],
  [12, "Start"],
  [488, ""],
  [12, "Start"],
  [89, ""],
  [400, "Right"],
];

test("on the title and in the demo the picture stays the console's, and the demo's level still matches", {
  skip: found ? false : "no Kid Chameleon ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  assert.equal(game.identify(rom).support, "supported");
  const wide = new Genesis(rom, { render: drawWide });
  wide.renderer!.spriteLimit = false;
  const rules = game.wideView!(wide);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  let sawTitle = false;
  let sawDemo = false;
  for (const [frames, button] of TO_DEMO) {
    const mask = button ? buttonMask(button) : 0;
    for (let i = 0; i < frames; i++) {
      rules.beforeFrame();
      wide.setButtons(0, mask);
      wide.runFrame();
      const mode = (wide.ram[GAME_MODE] << 8) | wide.ram[GAME_MODE + 1];
      if (mode === 0x2c) {
        sawTitle = true;
        assert.equal(inPlay(wide), false);
      }
      if (mode === 0x10) {
        sawDemo = true;
        assert.equal(inPlay(wide), false);
      }
      assert.equal(wide.renderer!.left, 0);
      assert.equal(wide.renderer!.right, 0);
      assert.equal(wide.renderer!.top, 0);
      assert.equal(wide.renderer!.bottom, 0);
    }
  }
  assert.equal(sawTitle, true);
  assert.equal(sawDemo, true);
  assert.equal(contradictions(wide), 0);
});

test("buttons reach play; the wide view grows there, keeps the console's middle and work RAM", {
  skip: found ? false : "no Kid Chameleon ROM found",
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
  for (const [frames, button] of PLAY) {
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
      const p = plain.renderer!;
      const r = wide.renderer!;
      if (r.outWidth > 320 || r.outHeight > 224) {
        grown++;
        assert.equal(r.outWidth, 640);
        assert.equal(r.outHeight, 360);
        assert.equal(contradictions(wide), 0);
        const far = (rules as unknown as { tile(layer: number, x: number, y: number): number }).tile(1, 0, 0) & 0x7ff;
        assert.ok(
          wide.vdp.vram.subarray(far << 5, (far << 5) + 32).every((b) => b === 0),
          "the far layer's pattern is blank",
        );
        for (let y = 0; y < 224; y += 7) {
          for (let x = 0; x < 320; x++) {
            assert.equal(r.pixels[(r.top + y) * r.outWidth + r.left + x], p.pixels[y * 320 + x], `middle differs at frame ${plain.frame}`);
          }
        }
      }
    }
  }
  assert.ok(grown > 100, `the wide view was on for ${grown} frames`);
  assert.equal(gameFor(rom).known.game, game);
});
