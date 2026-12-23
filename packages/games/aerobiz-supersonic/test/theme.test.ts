// Aerobiz Supersonic's "Second screen theme: Game" (the small font at ASCII from tile $3E4, see-through
// letters over the message window's black, its named frame tiles on plane B) and the Region panel's
// regions (every city in one region; the region on show found from the city markers). Made-up tiles,
// colours and sprites only.

import assert from "node:assert/strict";
import { test } from "node:test";
import { base64ToBytes } from "../../shared/artmap.ts";
import { readGameStyle } from "../../shared/gamestyle.ts";
import { AERO_STYLE } from "../gamestyle.ts";
import { CITY_COUNT, REGIONS, citiesOf, regionOf } from "../panels.ts";
import { regionOnShow } from "../regionmap.ts";

const PLANE_B = 0xe000;
const SPRITES = 0xd800;

function fillTile(vram: Uint8Array, tile: number, colour: (x: number, y: number) => number) {
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x += 2) vram[tile * 32 + y * 4 + (x >> 1)] = (colour(x, y) << 4) | colour(x + 1, y);
}

function vdpWith(box: boolean) {
  const vram = new Uint8Array(0x10000);
  const cram = new Uint16Array(64);
  const reg = new Uint8Array(32);
  reg[2] = 0xc000 >> 10;
  reg[4] = PLANE_B >> 13;
  reg[16] = 0x01;
  cram[5] = 0x000; // the window's black
  cram[7] = 0xccc; // the letters' grey
  for (let code = 0; code <= AERO_STYLE.lastCode; code++)
    fillTile(vram, AERO_STYLE.fontTile + code, (x, y) => (AERO_STYLE.charOf(code) && y === 3 && x >= 2 && x <= 4 ? 7 : 0));
  for (const t of AERO_STYLE.frameTiles!) fillTile(vram, t, (x) => (x === 4 ? 7 : 5));
  if (box) {
    const nine = AERO_STYLE.frameTiles!;
    for (let y = 18; y <= 22; y++)
      for (let x = 1; x <= 30; x++) {
        const e = nine[(y === 18 ? 0 : y === 22 ? 2 : 1) * 3 + (x === 1 ? 0 : x === 30 ? 2 : 1)]!;
        vram[PLANE_B + 2 * (y * 64 + x)] = e >> 8;
        vram[PLANE_B + 2 * (y * 64 + x) + 1] = e & 255;
      }
  }
  return { vram, cram, reg };
}

test("Aerobiz Supersonic's style: see-through letters from tile $3E4 over the message window on plane B", () => {
  assert.equal(readGameStyle(AERO_STYLE, vdpWith(false)), null, "no message window: no style");
  const style = readGameStyle(AERO_STYLE, vdpWith(true));
  assert.ok(style);
  assert.equal(style.back, "#000000");
  assert.equal(style.text, "#cccccc");
  const glyphs = base64ToBytes(style.glyphs)!;
  assert.equal(glyphs[(0x41 - 1) * 8 + 3], 0b00111000, "A holds the made-up stroke");
  for (const code of [0x26, 0x3c, 0x40, 0x5b, 0x60]) assert.equal(AERO_STYLE.charOf(code), "", `code ${code.toString(16)} is a picture`);
  assert.equal(AERO_STYLE.charOf(0x24), "$");
});

test("every city is in one region, and the region on show is the one whose spots carry markers", () => {
  const all = REGIONS.flatMap((_, r) => citiesOf(r));
  assert.deepEqual(
    [...all].sort((a, b) => a - b),
    Array.from({ length: CITY_COUNT }, (_, c) => c),
  );
  assert.equal(regionOf(4), 0, "Rome is in Europe");
  assert.equal(regionOf(27), 5, "Atlanta is in North America");
  // Made-up spots: city c at (c, c); markers on five of Africa's seven cities.
  const points = Array.from({ length: CITY_COUNT }, (_, c): [number, number] => [c, c]);
  const vram = new Uint8Array(0x10000);
  const reg = new Uint8Array(32);
  reg[5] = SPRITES >> 9;
  const africa = citiesOf(1).slice(0, 5);
  africa.forEach((c, i) => {
    const a = SPRITES + i * 8;
    vram[a + 1] = c + 128;
    vram[a + 3] = i + 1 < africa.length ? i + 1 : 0;
    vram[a + 7] = c + 128;
  });
  assert.equal(regionOnShow({ vram, reg }, points), 1);
  assert.equal(regionOnShow({ vram: new Uint8Array(0x10000), reg }, points), -1, "no markers: no region");
});
