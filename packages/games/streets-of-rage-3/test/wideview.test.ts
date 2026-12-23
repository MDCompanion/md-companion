// Streets of Rage 3's wide view: the map reader and the guard, then, with local ROMs (skipped
// without them), Plane A's cells matched exactly and real scenery in both margins of Stage 1, and
// the console's picture on the title screen.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { versionRegister } from "../../../machine/src/game.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import {
  GRID_ADDR,
  HUD_LINES,
  P1_ACTIVE,
  P1_STATE_ADDR,
  P2_INACTIVE,
  P2_STATE_ADDR,
  cellEntry,
  gridSane,
  inPlay,
  planeAMismatches,
  rowScreens,
  wideView,
} from "../wideview.ts";

function put16(mem: Uint8Array, at: number, value: number): void {
  mem[at & 0xffff] = (value >> 8) & 0xff;
  mem[(at + 1) & 0xffff] = value & 0xff;
}

function makeGridRam(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  // Row 0: 4 screens ($0000, $0800, $1000, $1800), rest 0
  put16(ram, GRID_ADDR + 0, 0x0000);
  put16(ram, GRID_ADDR + 2, 0x0800);
  put16(ram, GRID_ADDR + 4, 0x1000);
  put16(ram, GRID_ADDR + 6, 0x1800);
  return ram;
}

test("rowScreens, gridSane and cellEntry decode 256x256-pixel RAM screens and reject out-of-bounds", () => {
  const ram = makeGridRam();
  assert.equal(rowScreens(ram, 0), 4);
  assert.equal(gridSane(ram), true);

  // Screen 1 ($0800): put tile $C11F at local cell (3, 7) -> world cell (35, 7)
  put16(ram, 0x0800 + (7 * 32 + 3) * 2, 0xc11f);
  assert.equal(cellEntry(ram, 35, 7), 0xc11f);
  // Out of bounds left, right (>= 4*32 = 128), and blank row 1 -> 0
  assert.equal(cellEntry(ram, -1, 7), 0);
  assert.equal(cellEntry(ram, 128, 7), 0);
  assert.equal(cellEntry(ram, 5, 32), 0);
  // Unaligned grid offset fails gridSane
  put16(ram, GRID_ADDR + 2, 0x0123);
  assert.equal(gridSane(ram), false);
});

test("inPlay guards title/menus and two-player play", () => {
  const ram = makeGridRam();
  put16(ram, P1_STATE_ADDR, P1_ACTIVE);
  put16(ram, P2_STATE_ADDR, P2_INACTIVE);
  const reg = new Uint8Array(24);
  reg[12] = 0x81;
  reg[16] = 0x01;
  reg[11] = 0x02;
  const fake = { ram, vdp: { reg } } as unknown as Genesis;

  assert.equal(inPlay(fake), true);
  // Two-player active (P2 = $0002 instead of $005C) -> console size
  put16(ram, P2_STATE_ADDR, P1_ACTIVE);
  assert.equal(inPlay(fake), false);
  put16(ram, P2_STATE_ADDR, P2_INACTIVE);
  // Title/menus (P1 inactive) -> console size
  put16(ram, P1_STATE_ADDR, 0);
  assert.equal(inPlay(fake), false);
});

test("verified ROMs: wide view stays console on title and draws both margins in Stage 1", (t) => {
  const found = findGames().filter((g) => g.known.game.id === game.id && g.identity.support === "supported");
  if (found.length === 0) {
    t.skip("no verified Streets of Rage 3 ROM found");
    return;
  }

  for (const copy of found) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
    const version = versionRegister(game.region?.(rom));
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

    // Intro and title stay at console size
    run(360);
    assert.equal(wv.scene, "console", `${copy.identity.version}: intro stays console`);
    run(6, "Start");
    run(60);
    assert.equal(wv.scene, "console", `${copy.identity.version}: title stays console`);

    for (let k = 0; k < 24; k++) {
      if (((g.ram[P1_STATE_ADDR] << 8) | g.ram[P1_STATE_ADDR + 1]) === P1_ACTIVE && gridSane(g.ram)) break;
      run(6, "Start");
      run(60);
    }
    // Wait past Stage 1 banner and walk right so both side margins hold real street scenery
    run(540);
    run(180, "Right");

    assert.equal(wv.scene, "level", `${copy.identity.version}: Stage 1 grows to wide view`);
    assert.equal(planeAMismatches(g), 0, `${copy.identity.version}: Plane A zero mismatches`);

    const r = wideRenderer(g)!;
    assert.equal(r.outWidth, 480);
    assert.equal(r.outHeight, 224);
    assert.equal(r.mapDrawn, true, `${copy.identity.version}: margins drawn from map`);

    let leftLit = 0;
    let rightLit = 0;
    for (let y = HUD_LINES; y < 224; y++) {
      const row = y * r.outWidth;
      for (let x = 0; x < 80; x++) if ((r.pixels[row + x] & 0x00ffffff) !== 0) leftLit++;
      for (let x = 400; x < 480; x++) if ((r.pixels[row + x] & 0x00ffffff) !== 0) rightLit++;
    }
    assert.ok(leftLit > 2000, `${copy.identity.version}: left margin has real scenery (${leftLit} lit px)`);
    assert.ok(rightLit > 2000, `${copy.identity.version}: right margin has real scenery (${rightLit} lit px)`);

    // Switching back to console size drops cleanly
    wv.forceConsole = true;
    run(2);
    assert.equal(wv.scene, "console");
    assert.equal(r.outWidth, 320);
  }
});
