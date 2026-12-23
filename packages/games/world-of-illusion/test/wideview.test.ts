// World of Illusion's wide view: the chunk reader and the guard, then, with local ROMs (skipped
// without them), cells matched exactly and clean margins in Stage 1, and the console's picture on
// the title screen and in two-player mode.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { LAYER, MODE, bounds, cellEntry, inAct, recordSane, wideView } from "../wideview.ts";

function put16(mem: Uint8Array, at: number, value: number): void {
  mem[at & 0xffff] = (value >> 8) & 0xff;
  mem[(at + 1) & 0xffff] = value & 0xff;
}

function put32(mem: Uint8Array, at: number, value: number): void {
  put16(mem, at, value >>> 16);
  put16(mem, at + 2, value & 0xffff);
}

function makeRecords(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  // Plane A: layout $FFFA00, chunks $FF0000, metatiles $FFC000, bounds X=[0, 704], Y=[0, 256]
  put32(ram, LAYER[0] + 0x00, 0xfffffa00);
  put32(ram, LAYER[0] + 0x04, 0x00ff0000);
  put32(ram, LAYER[0] + 0x08, 0x00ffc000);
  put16(ram, LAYER[0] + 0x28, 0);
  put16(ram, LAYER[0] + 0x2c, 704);
  put16(ram, LAYER[0] + 0x50, 0);
  put16(ram, LAYER[0] + 0x54, 256);
  // Plane B: layout $FFFB00, chunks $FF5000, metatiles $FFCE10
  put32(ram, LAYER[1] + 0x00, 0xfffffb00);
  put32(ram, LAYER[1] + 0x04, 0x00ff5000);
  put32(ram, LAYER[1] + 0x08, 0x00ffce10);
  put16(ram, LAYER[1] + 0x28, 0);
  put16(ram, LAYER[1] + 0x2c, 704);
  put16(ram, LAYER[1] + 0x50, 0);
  put16(ram, LAYER[1] + 0x54, 256);
  return ram;
}

test("chunk reader decodes 256x256 chunks and 9-bit metatile indices", () => {
  const ram = makeRecords();
  assert.equal(recordSane(ram, 0), true);
  assert.equal(recordSane(ram, 1), true);
  assert.deepEqual(bounds(ram, 0), [0, 704, 0, 256]);

  // Plane A layout chunk (1, 0) = 2; inside chunk 2, metatile (3, 4) = 0x1407 (collision bits + index 7)
  ram[0xfa00 + 0 * 32 + 1] = 2;
  put16(ram, 0x0000 + 2 * 512 + (4 * 16 + 3) * 2, 0x1407);
  for (let q = 0; q < 4; q++) put16(ram, 0xc000 + 7 * 8 + q * 2, 0x4100 + q);
  const cx = (16 + 3) * 2;
  const cy = 4 * 2;
  assert.equal(cellEntry(ram, 0, cx, cy), 0x4100);
  assert.equal(cellEntry(ram, 0, cx + 1, cy), 0x4101);
  assert.equal(cellEntry(ram, 0, cx, cy + 1), 0x4102);
  assert.equal(cellEntry(ram, 0, cx + 1, cy + 1), 0x4103);
  // Outside camera bounds returns 0
  assert.equal(cellEntry(ram, 0, -1, cy), 0);
  assert.equal(cellEntry(ram, 0, 128, cy), 0);
});

test("guard rejects locked one-screen rooms (bosses) and two-player mode", () => {
  const ram = makeRecords();
  put16(ram, LAYER[0] + 0x2c, 0);
  assert.equal(recordSane(ram, 0), false);

  const g = new Genesis(new Uint8Array(0x100000));
  g.ram.set(makeRecords());
  g.vdp.reg[2] = 0x30;
  g.vdp.reg[4] = 0x07;
  g.vdp.reg[11] = 0x03;
  g.vdp.reg[12] = 0x81;
  g.vdp.reg[16] = 0x01;
  g.vdp.reg[17] = 0x00;
  g.vdp.reg[18] = 0x00;
  g.ram[MODE] = 0x01;
  assert.equal(inAct(g), true);
  // Two-player mode (bit 1) keeps the console picture
  g.ram[MODE] = 0x02;
  assert.equal(inAct(g), false);
});

test("verified ROMs: console size on title, wide view in Stage 1 with both margins drawn", (t) => {
  const found = findGames().filter((g) => g.known.game.id === game.id && g.identity.support === "supported");
  if (found.length === 0) {
    t.skip("no verified World of Illusion ROM found");
    return;
  }

  for (const copy of found) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
    const g = new Genesis(rom, { sound: true, render: drawWide });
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

    for (let k = 0; k < 25; k++) {
      run(5, k % 2 === 0 ? "Start" : "C");
      run(55);
      if (k >= 17) {
        const before = hA();
        run(30, "Right");
        if (hA() !== before) break;
      }
    }
    // Walk right so both left and right margins show real level ground past x=0
    run(180, "Right");

    assert.equal(wv.scene, "act", `${copy.identity.version}: Stage 1 grows to wide view`);
    assert.equal(wv.map.ok, true, `${copy.identity.version}: map matches plane A`);

    const r = wideRenderer(g)!;
    assert.equal(r.outWidth, 480);
    assert.equal(r.outHeight, 224);
    assert.equal(r.mapDrawn, true, `${copy.identity.version}: margins drawn from map`);

    let leftLit = 0;
    let rightLit = 0;
    for (let y = 0; y < 224; y++) {
      for (let x = 0; x < 80; x++) {
        if ((r.pixels[y * 480 + x] & 0x00ffffff) !== 0) leftLit++;
      }
      for (let x = 400; x < 480; x++) {
        if ((r.pixels[y * 480 + x] & 0x00ffffff) !== 0) rightLit++;
      }
    }
    assert.ok(leftLit > 5000, `${copy.identity.version}: left margin drawn (${leftLit} lit pixels)`);
    assert.ok(rightLit > 5000, `${copy.identity.version}: right margin drawn (${rightLit} lit pixels)`);
  }
});
