// "Second screen theme: Game" for Wonder Boy in Monster World: the font at ASCII codes from tile 0,
// the status bar's message box on the window plane (named tiles, its corner mirrored with the flip
// bits), the hearts' red and the yellow of the bar's "GOLD". Made-up tiles and colours only.

import assert from "node:assert/strict";
import { test } from "node:test";
import { base64ToBytes } from "../../shared/artmap.ts";
import { existsSync, readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { readGameStyle, styleGlyphs } from "../../shared/gamestyle.ts";
import { WB_STYLE } from "../gamestyle.ts";

const WINDOW = 0xb000;

function fillTile(vram: Uint8Array, tile: number, colour: (x: number, y: number) => number) {
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x += 2) vram[tile * 32 + y * 4 + (x >> 1)] = (colour(x, y) << 4) | colour(x + 1, y);
}

function vdpWith(box: boolean) {
  const vram = new Uint8Array(0x10000);
  const cram = new Uint16Array(64);
  const reg = new Uint8Array(32);
  reg[2] = 0xc000 >> 10;
  reg[3] = WINDOW >> 10;
  reg[4] = 0xe000 >> 13;
  reg[16] = 0x01; // 64 x 32 cells; 32 cells wide: a window plane of 32 x 32
  cram[1] = 0x000; // back
  cram[15] = 0xeee; // text
  cram[11] = 0x00c; // a heart's red
  cram[16 + 15] = 0x0ee; // line 1: the word GOLD
  for (let code = 0; code <= WB_STYLE.lastCode; code++)
    fillTile(vram, code, (x, y) => (WB_STYLE.charOf(code) && y === 3 && x >= 2 && x <= 4 ? 15 : 1));
  for (const t of WB_STYLE.frameTiles!) if ((t & 0x7ff) !== 0x20) fillTile(vram, t & 0x7ff, (x) => (x === 4 ? 15 : 1));
  if (box) {
    reg[18] = 0x08; // the window over the top 8 rows, as the status bar
    const nine = WB_STYLE.frameTiles!;
    for (let y = 4; y <= 6; y++)
      for (let x = 1; x <= 18; x++) {
        const e = nine[(y === 4 ? 0 : y === 6 ? 2 : 1) * 3 + (x === 1 ? 0 : x === 18 ? 2 : 1)]!;
        vram[WINDOW + 2 * (y * 32 + x)] = e >> 8;
        vram[WINDOW + 2 * (y * 32 + x) + 1] = e & 255;
      }
  }
  return { vram, cram, reg };
}

test("Wonder Boy in Monster World's style: ASCII letters, the message box on the window plane, the bar's red and yellow", () => {
  assert.equal(readGameStyle(WB_STYLE, vdpWith(false)), null, "no status bar: no style");
  const style = readGameStyle(WB_STYLE, vdpWith(true));
  assert.ok(style);
  assert.equal(style.back, "#000000");
  assert.equal(style.text, "#eeeeee");
  assert.equal(style.accents, "heart=#cc0000,gold=#eeee00");
  // The letter G (code $47) holds the made-up stroke; the middle dot after "z" is not read.
  const glyphs = base64ToBytes(style.glyphs)!;
  assert.equal(glyphs[(0x47 - 1) * 8 + 3], 0b00111000);
  assert.equal(WB_STYLE.charOf(0x7b), "");
  assert.equal(WB_STYLE.charOf(0x5c), "");
  assert.equal(WB_STYLE.charOf(0x5b), "[");
});

const found = findGames().find((g) => g.known.game.id === "wonder-boy-in-monster-world");
const lilypad = localPath("states/wonder-boy-in-monster-world/lilypad.state");

test("the look read in play holds the font's small letters, each its own shape", {
  skip: !found || !existsSync(lilypad) ? "no Wonder Boy in Monster World ROM or saved state" : false,
}, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  const m = new Genesis(rom, { render: false, sound: true, cartridge: readCartridge(rom, found!.known.game.cartridge) });
  m.restore(decodeState(new Uint8Array(readFileSync(lilypad))) as MachineState);
  for (let i = 0; i < 10; i++) m.runFrame();
  const look = readGameStyle(WB_STYLE, m.vdp);
  assert.ok(look);
  const glyphs = new Map(styleGlyphs(WB_STYLE, look).map((g) => [String.fromCharCode(g.char), Array.from(g.rows).join()]));
  for (const c of "abcdefghijklmnopqrstuvwxyz") {
    assert.ok(glyphs.get(c)?.match(/[1-9]/), c);
    assert.notEqual(glyphs.get(c), glyphs.get(c.toUpperCase()), c);
  }
});
