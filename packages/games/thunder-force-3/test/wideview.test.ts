// Thunder Force III's wide view: pure map-reader tests always run; live checks against the local
// verified ROM verify title stays at console size and all five starting planets widen with real scenery on
// both sides while keeping the 32-pixel top status bar.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { status } from "../status.ts";
import { ADDR_PRI_A, ADDR_PRI_B, ADDR_STAGE, align8, align9, cellA, cellB, inPlay, planeAMismatches, wideView } from "../wideview.ts";

function put16(mem: Uint8Array, at: number, value: number): void {
  mem[at & 0xffff] = (value >> 8) & 0xff;
  mem[(at + 1) & 0xffff] = value & 0xff;
}

function press(m: Genesis, step: () => void, btn: string, hold = 8, wait = 20): void {
  m.setButtons(0, buttonMask(btn));
  for (let i = 0; i < hold; i++) step();
  m.setButtons(0, 0);
  for (let i = 0; i < wait; i++) step();
}

test("cellA and cellB read column-major layouts, wrap down, apply $39FF mask and priority flags", () => {
  const ram = new Uint8Array(0x10000);
  // Plane A col 10, block row 3 -> block 7, tile (1, 2) = $FFFF (masked to $39FF)
  ram[0x4000 + (10 << 4) + 3] = 7;
  put16(ram, 0x0000 + (7 << 5) + ((2 << 2) + 1) * 2, 0xffff);
  assert.equal(cellA(ram, 41, 14), 0x39ff);
  ram[ADDR_PRI_A] = 1;
  assert.equal(cellA(ram, 41, 14), 0xb9ff);
  assert.equal(cellA(ram, -1, 14), 0);
  assert.equal(cellA(ram, 41, 78), 0xb9ff); // wraps every 64 cells down

  // Plane B col 3, block row 1 -> block 4, tile (2, 0) = $4215 (masked to $0015)
  ram[0x6000 + (3 << 3) + 1] = 4;
  put16(ram, 0x2000 + (4 << 5) + 2 * 2, 0x4215);
  assert.equal(cellB(ram, 14, 4), 0x0015);
  ram[ADDR_PRI_B] = 1;
  assert.equal(cellB(ram, 14, 36), 0x8015); // wraps vertically mod 32
  assert.equal(cellB(ram, -1, 4), 0);
});

test("align9 and align8 snap camera coordinates to the nearest VDP scroll values", () => {
  assert.equal(align9(510, 2), 514);
  assert.equal(align9(2, 510), -2);
  assert.equal(align8(254, 2), 258);
  assert.equal(align8(2, 254), -2);
});

test("wide view stays console-sized on title and draws real scenery on both sides in all five starting planets", (t) => {
  const found = findGames().filter((g) => g.known.game.id === game.id && g.identity.support === "supported");
  if (found.length === 0) {
    t.skip("Thunder Force III ROM not present locally");
    return;
  }

  const rom = cartridgeImage(new Uint8Array(readFileSync(found[0].path)));

  for (const stage of [
    { name: "Hydra", downs: 0 },
    { name: "Gorgon", downs: 1 },
    { name: "Seiren", downs: 2 },
    { name: "Haides", downs: 3 },
    { name: "Ellis", downs: 4 },
  ]) {
    const machine = new Genesis(rom, { sound: true, render: drawWide });
    const rules = wideView(machine);
    rules.viewWidth = 426;
    rules.viewHeight = 224;

    const step = () => {
      rules.beforeFrame();
      machine.runFrame();
    };

    // Boot to title screen: must stay at console size.
    for (let i = 0; i < 600; i++) step();
    assert.equal(rules.scene, "console", `${stage.name}: title stays console`);
    assert.equal(status(machine.ram), null);
    const r = wideRenderer(machine)!;
    assert.equal(r.outWidth, 320);

    // Enter stage select and pick planet.
    press(machine, step, "Start", 8, 60);
    assert.equal(rules.scene, "console", `${stage.name}: stage select stays console`);
    for (let k = 0; k < stage.downs; k++) press(machine, step, "Down", 6, 15);
    press(machine, step, "Start", 8, 120);

    // Fly into the stage so both left and right margins have real scenery.
    for (let i = 0; i < 550; i++) step();

    assert.equal(machine.ram[ADDR_STAGE + 1], stage.downs);
    assert.equal(status(machine.ram)?.next, 20000);
    assert.equal(inPlay(machine), true, `${stage.name}: inPlay true`);
    assert.equal(rules.scene, "stage", `${stage.name}: stage active`);
    assert.equal(r.outWidth, 426);
    assert.equal(r.outHeight, 224);
    assert.equal(r.mapDrawn, true, `${stage.name}: margins drawn from map`);
    assert.equal(planeAMismatches(machine, r.map!.originX[0], r.map!.originY[0]), 0);

    let leftLit = 0;
    let rightLit = 0;
    for (let y = 32; y < 224; y++) {
      for (let x = 0; x < 53; x++) {
        if ((r.pixels[y * 426 + x] & 0x00ffffff) !== 0) leftLit++;
      }
      for (let x = 373; x < 426; x++) {
        if ((r.pixels[y * 426 + x] & 0x00ffffff) !== 0) rightLit++;
      }
    }
    assert.ok(leftLit > 500, `${stage.name}: expected real scenery in left margin, got ${leftLit}`);
    assert.ok(rightLit > 500, `${stage.name}: expected real scenery in right margin, got ${rightLit}`);

    // Far objects: the game keeps enemies and shots at their true places past the picture, and the
    // margins show them. Each frame is drawn twice from the same moment, the second time with every
    // sprite moved away round the picture; a difference in the margins is a sprite drawn there.
    const map = r.map!;
    let marginSprites = 0;
    for (let f = 0; f < 600 && marginSprites === 0; f++) {
      const before = machine.snapshot();
      step();
      const shown = r.pixels.slice();
      machine.restore(before);
      map.spriteSet.fill(1);
      map.spriteEntry.fill(-2000);
      step();
      map.spriteSet.fill(0);
      for (let y = 32; y < 224; y++) {
        for (let x = 0; x < 426; x++) {
          if ((x < 53 || x >= 373) && shown[y * 426 + x] !== r.pixels[y * 426 + x]) marginSprites++;
        }
      }
    }
    assert.ok(marginSprites > 0, `${stage.name}: expected enemies or shots drawn in the margins`);
  }
});
