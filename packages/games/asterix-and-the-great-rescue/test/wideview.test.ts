// Asterix and the Great Rescue's wide view: the map reader and the guard, then, with local ROMs
// (skipped without them), Plane A matched exactly and real level art in both margins of Stage 1,
// and the console's picture on the title screen.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { EU_DELTA, US_DELTA, areaCells, cellEntry, inPlay, planeBSane, planeMismatches, recordSane, wideView } from "../wideview.ts";

function put16(mem: Uint8Array, at: number, value: number): void {
  mem[at & 0xffff] = (value >> 8) & 0xff;
  mem[(at + 1) & 0xffff] = value & 0xff;
}

function put32(mem: Uint8Array, at: number, value: number): void {
  put16(mem, at, value >>> 16);
  put16(mem, at + 2, value & 0xffff);
}

test("pure map reader decodes Plane A (16-bit grid with border) and Plane B (8-bit looping grid)", () => {
  const ram = new Uint8Array(0x10000);
  const rom = new Uint8Array(0x200000);
  // Plane A: 111x42 blocks (stride=222), metatile table at $04550C
  put16(ram, 0xabb8, 222);
  put16(ram, 0xabbc, 42);
  put32(ram, 0xabc4, 0x04550c);
  // Put block 5 at world (0, 0) -> grid (bx=7, by=7)
  put16(ram, 7 * 222 + 7 * 2, 5);
  // Metatile 5 in ROM: TL=$1111, TR=$2222, BL=$3333, BR=$4444
  const mA = 0x04550c + 5 * 8;
  rom[mA] = 0x11;
  rom[mA + 1] = 0x11;
  rom[mA + 2] = 0x22;
  rom[mA + 3] = 0x22;
  rom[mA + 4] = 0x33;
  rom[mA + 5] = 0x33;
  rom[mA + 6] = 0x44;
  rom[mA + 7] = 0x44;

  assert.deepEqual(areaCells(ram, US_DELTA), [(111 - 8) * 2, (42 - 7) * 2]);
  assert.equal(recordSane(ram, rom.length, US_DELTA), true);
  assert.equal(cellEntry(ram, rom, US_DELTA, 0, 0, 0), 0x1111);
  assert.equal(cellEntry(ram, rom, US_DELTA, 0, 1, 0), 0x2222);
  assert.equal(cellEntry(ram, rom, US_DELTA, 0, 0, 1), 0x3333);
  assert.equal(cellEntry(ram, rom, US_DELTA, 0, 1, 1), 0x4444);

  // Plane B: 62x15 blocks, metatile table at $0470C4, stream enabled, addend $0298
  put16(ram, 0xabc0, 62);
  put16(ram, 0xabc2, 15);
  put32(ram, 0xabc8, 0x0470c4);
  put32(ram, 0xabd0, 0x045ec4);
  put16(ram, 0xabe8, 0x0298);
  ram[0x8000 + 61] = 3; // last column wraps to cellX = -2..-1
  const mB = 0x0470c4 + 3 * 8;
  rom[mB] = 0x00;
  rom[mB + 1] = 0x10;
  rom[mB + 2] = 0x00;
  rom[mB + 3] = 0x11;
  assert.equal(planeBSane(ram, rom.length, US_DELTA), true);
  assert.equal(cellEntry(ram, rom, US_DELTA, 1, -2, 0), 0x02a8);
  assert.equal(cellEntry(ram, rom, US_DELTA, 1, -1, 0), 0x02a9);

  // Locked one-screen room (width <= 28 blocks => playable <= 320px) stays at console size
  put16(ram, 0xabb8, 56);
  assert.equal(recordSane(ram, rom.length, US_DELTA), false);

  // inPlay requires H40, 64x32 planes, full-screen scroll, no window
  put16(ram, 0xabb8, 222);
  const g = new Genesis(rom);
  g.ram.set(ram);
  g.vdp.reg[11] = 0x00;
  g.vdp.reg[12] = 0x81;
  g.vdp.reg[16] = 0x01;
  g.vdp.reg[17] = 0x00;
  g.vdp.reg[18] = 0x00;
  assert.equal(inPlay(g, US_DELTA), true);
  // Per-line scroll (reg 11 = 3) keeps console size
  g.vdp.reg[11] = 0x03;
  assert.equal(inPlay(g, US_DELTA), false);
});

test("verified ROMs: console size on title, wide view in Stage 1 with both margins drawn", (t) => {
  const found = findGames().filter((g) => g.known.game.id === game.id && g.identity.support === "supported");
  if (found.length === 0) {
    t.skip("no verified Asterix and the Great Rescue ROM found");
    return;
  }

  for (const copy of found) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
    const isEu = copy.identity.version === "Europe (dump)";
    const version = isEu ? 0xe0 : 0xa0;
    const delta = isEu ? EU_DELTA : US_DELTA;
    const g = new Genesis(rom, { sound: true, version, render: drawWide });
    const wv = wideView(g);
    wv.viewWidth = 480;
    wv.viewHeight = 224;

    const run = (n: number, btns = "") => {
      g.setButtons(0, btns ? buttonMask(btns) : 0);
      for (let i = 0; i < n; i++) {
        wv.beforeFrame();
        g.runFrame();
      }
      g.setButtons(0, 0);
    };
    const hA = () => {
      const b = (g.vdp.reg[13] & 0x3f) << 10;
      return ((g.vdp.vram[b] << 8) | g.vdp.vram[b + 1]) & 0x3ff;
    };

    run(240);
    assert.equal(wv.scene, "console", `${copy.identity.version}: title stays console`);

    let entered = false;
    for (let k = 0; k < 20; k++) {
      run(4, "Start");
      run(120);
      const h0 = hA();
      run(20);
      const hStill = hA();
      run(30, "Right");
      const h1 = hA();
      const dR = (hStill - h1) & 0x3ff;
      if (h0 === hStill && dR > 5 && dR < 300) {
        entered = true;
        break;
      }
    }
    assert.equal(entered, true, `${copy.identity.version}: entered Stage 1`);

    // Walk right so both left and right margins are inside the stage
    run(120, "Right");
    assert.equal(wv.scene, "level", `${copy.identity.version}: wide view active in Stage 1`);
    assert.equal(planeMismatches(g, delta, 32), 0, `${copy.identity.version}: exact Plane A match`);

    const renderer = wideRenderer(g)!;
    assert.equal(renderer.outWidth, 480);
    assert.equal(renderer.outHeight, 224);
    assert.equal(renderer.mapDrawn, true, `${copy.identity.version}: margins drawn from map`);

    const px = renderer.pixels;
    let leftLit = 0;
    let rightLit = 0;
    for (let y = 0; y < 224; y++) {
      for (let x = 0; x < 80; x++) {
        if ((px[y * 480 + x] & 0x00ffffff) !== 0) leftLit++;
        if ((px[y * 480 + (400 + x)] & 0x00ffffff) !== 0) rightLit++;
      }
    }
    assert.ok(leftLit > 5000, `${copy.identity.version}: left margin drawn (${leftLit})`);
    assert.ok(rightLit > 5000, `${copy.identity.version}: right margin drawn (${rightLit})`);
  }
});
