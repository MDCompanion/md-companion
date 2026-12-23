// Castle of Illusion's wide view: the map reader and the guard, then, with local ROMs (skipped
// without them), cells matched exactly and clean margins in Stage 1, and the console's picture on
// the title screen and in the castle hall.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { LAYER, UPSIDE_DOWN, bounds, cellEntry, inPlay, planeMismatches, recordSane, wideView } from "../wideview.ts";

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
  // Plane A: 64 metatiles wide (1024 px), boundsX=[0, 704], boundsY=[0, 32]
  put32(ram, LAYER[0] + 0x08, 0xff2000);
  put16(ram, LAYER[0] + 0x0e, 64);
  put32(ram, LAYER[0] + 0x10, 0xff0000);
  put16(ram, LAYER[0] + 0x20, 0);
  put16(ram, LAYER[0] + 0x22, 0);
  put16(ram, LAYER[0] + 0x24, 32);
  put16(ram, LAYER[0] + 0x26, 704);
  // Plane B: 32 metatiles wide (512 px), repeating
  put32(ram, LAYER[1] + 0x08, 0xff5000);
  put16(ram, LAYER[1] + 0x0e, 32);
  put32(ram, LAYER[1] + 0x10, 0xff0800);
  put16(ram, LAYER[1] + 0x20, 0);
  put16(ram, LAYER[1] + 0x22, 0);
  put16(ram, LAYER[1] + 0x24, 32);
  put16(ram, LAYER[1] + 0x26, 192);
  return ram;
}

test("map reader decodes 16x16 metatiles and wraps plane B sideways", () => {
  const ram = makeRecords();
  assert.equal(recordSane(ram, 0), true);
  assert.equal(recordSane(ram, 1), true);
  assert.deepEqual(bounds(ram, 0), [0, 704, 0, 32]);

  // Plane A metatile (5, 3) = 7
  ram[0x2000 + 3 * 64 + 5] = 7;
  for (let q = 0; q < 4; q++) put16(ram, 0x0000 + 7 * 8 + q * 2, 0x2100 + q);
  assert.equal(cellEntry(ram, 0, 10, 6), 0x2100);
  assert.equal(cellEntry(ram, 0, 11, 6), 0x2101);
  assert.equal(cellEntry(ram, 0, 10, 7), 0x2102);
  assert.equal(cellEntry(ram, 0, 11, 7), 0x2103);
  assert.equal(cellEntry(ram, 0, -1, 6), 0);
  assert.equal(cellEntry(ram, 0, 128, 6), 0);

  // Plane B wraps negatively and past stride
  ram[0x5000 + 1 * 32 + 31] = 4;
  put16(ram, 0x0800 + 4 * 8, 0x4210);
  assert.equal(cellEntry(ram, 1, -2, 2), 0x4210);
  assert.equal(cellEntry(ram, 1, 62, 2), 0x4210);
});

test("guard rejects locked one-screen rooms (bosses) and upside-down mode", () => {
  const ram = makeRecords();
  // Locked one-screen room: maxX === minX
  put16(ram, LAYER[0] + 0x26, 0);
  assert.equal(recordSane(ram, 0), false);

  // Upside-down flag rejects inPlay
  const g = new Genesis(new Uint8Array(0x80000));
  g.ram.set(makeRecords());
  g.vdp.reg[11] = 0x00;
  g.vdp.reg[12] = 0x81;
  g.vdp.reg[16] = 0x11;
  g.vdp.reg[18] = 0x98;
  assert.equal(inPlay(g), true);
  g.ram[UPSIDE_DOWN] = 1;
  assert.equal(inPlay(g), false);
});

test("verified ROMs: console size on title/hub, wide view in Stage 1 with exact plane match", (t) => {
  const found = findGames().filter((g) => g.known.game.id === game.id && g.identity.support === "supported");
  if (found.length === 0) {
    t.skip("no verified Castle of Illusion ROM found");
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

    run(520);
    assert.equal(wv.scene, "console", `${copy.identity.version}: title stays console`);

    // Reach Castle Hub: still console size
    for (let k = 0; k < 25; k++) {
      run(60);
      if (g.vdp.reg[18] !== 0) break;
      run(10, "Start");
      if (g.vdp.reg[18] !== 0) break;
    }
    run(90);
    assert.equal(wv.scene, "console", `${copy.identity.version}: hub stays console`);

    for (let step = 0; step < 30; step++) {
      run(25, "Right");
      run(10, "Up");
      run(30);
      const mapPtr = ((g.ram[0xfa88] << 24) | (g.ram[0xfa89] << 16) | (g.ram[0xfa8a] << 8) | g.ram[0xfa8b]) >>> 0;
      if (mapPtr !== 0) break;
    }
    run(180);
    // Walk right so both left and right margins show real level ground
    run(260, "Right");

    assert.equal(wv.scene, "level", `${copy.identity.version}: Stage 1 grows to wide view`);
    assert.equal(planeMismatches(g, 0), 0, `${copy.identity.version}: Plane A zero mismatches`);
    assert.equal(planeMismatches(g, 1), 0, `${copy.identity.version}: Plane B zero mismatches`);

    const r = wideRenderer(g)!;
    assert.equal(r.outWidth, 480);
    assert.equal(r.outHeight, 224);
    assert.equal(r.mapDrawn, true, `${copy.identity.version}: margins drawn from map`);

    let leftLit = 0;
    let rightLit = 0;
    for (let y = 0; y < 192; y++) {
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
