// Thunder Force II's wide view: pure map-reader tests always run; live checks against local
// verified ROMs verify title stays at console size and Stage 1 widens with real scenery on both
// sides while keeping the 24-pixel top status bar.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { align9, inPlay, planeMismatches, sideCell, topCell, wideView } from "../wideview.ts";

function put16(mem: Uint8Array, at: number, value: number): void {
  mem[at & 0xffff] = (value >> 8) & 0xff;
  mem[(at + 1) & 0xffff] = value & 0xff;
}

test("topCell wraps Plane A (512x512) and Plane B (256x256) and drops priority on Stage 5", () => {
  const ram = new Uint8Array(0x10000);
  // Plane A block (127, 127) -> block 5, tile (3, 3) = $2A
  ram[0x4000 + (127 << 7) + 127] = 5;
  ram[0x0000 + (5 << 4) + 15] = 0x2a;
  assert.equal(topCell(ram, 0, -1, -1, 1), 0x802a);
  assert.equal(topCell(ram, 0, 511, 511, 5), 0x002a);

  // Plane B block (63, 63) -> block 9, tile (3, 3) = $01BC
  ram[0x3000 + (63 << 6) + 63] = 9;
  put16(ram, 0x1000 + (9 << 5) + 15 * 2, 0x01bc);
  assert.equal(topCell(ram, 1, -1, -1, 1), 0x01bc);
  assert.equal(topCell(ram, 1, 255, 255, 1), 0x01bc);
});

test("sideCell reads column-major layouts and returns 0 outside stage bounds", () => {
  const ram = new Uint8Array(0x10000);
  // Plane A col 10, row 2 -> block 7, tile (1, 2) = $44
  ram[0x4000 + (10 << 3) + 2] = 7;
  ram[0x0000 + (7 << 4) + (2 << 2) + 1] = 0x44;
  assert.equal(sideCell(ram, 0, 41, 10, 1), 0x8044);
  assert.equal(sideCell(ram, 0, -1, 10, 1), 0);
  assert.equal(sideCell(ram, 0, 41, 32, 1), 0);
  assert.equal(sideCell(ram, 0, 256 * 4, 10, 1), 0);

  // Plane B col 3, row 1 -> block 4, tile (2, 0) = $0215
  ram[0x3000 + (3 << 3) + 1] = 4;
  put16(ram, 0x1000 + (4 << 5) + 2 * 2, 0x0215);
  assert.equal(sideCell(ram, 1, 14, 4, 1), 0x0215);
});

test("align9 snaps camera coordinates to the nearest 9-bit VDP scroll value", () => {
  assert.equal(align9(-612, 396), -628);
  assert.equal(align9(510, 2), 514);
  assert.equal(align9(2, 510), -2);
});

test("wide view stays console-sized on title and draws real scenery on both sides in Stage 1", (t) => {
  const found = findGames().filter((g) => g.known.game.id === game.id && g.identity.support === "supported");
  if (found.length === 0) {
    t.skip("Thunder Force II ROM not present locally");
    return;
  }

  for (const copy of found) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
    const machine = new Genesis(rom, { sound: true, render: drawWide });
    const rules = wideView(machine);
    rules.viewWidth = 426;
    rules.viewHeight = 224;

    const step = () => {
      rules.beforeFrame();
      machine.runFrame();
    };

    // Boot to title screen: must stay at console size.
    for (let i = 0; i < 650; i++) step();
    assert.equal(rules.scene, "console", `${copy.identity.version}: title stays console`);
    const r = wideRenderer(machine)!;
    assert.equal(r.outWidth, 320);

    // Press Start to enter Stage 1 Top-View.
    machine.setButtons(0, buttonMask("Start"));
    for (let i = 0; i < 10; i++) step();
    machine.setButtons(0, 0);
    for (let i = 0; i < 650; i++) step();

    assert.equal(inPlay(machine), true, `${copy.identity.version}: inPlay true`);
    assert.equal(rules.scene, "top-view", `${copy.identity.version}: Stage 1 top-view`);
    assert.equal(r.outWidth, 426);
    assert.equal(r.outHeight, 224);
    assert.equal(r.mapDrawn, true, `${copy.identity.version}: margins drawn from map`);
    assert.equal(planeMismatches(machine, 0, r.map!.originX[0], r.map!.originY[0]), 0);

    // Check real non-black scenery drawn in both left (x < 53) and right (x >= 373) margins below the 24-px HUD.
    let leftLit = 0;
    let rightLit = 0;
    for (let y = 24; y < 224; y++) {
      for (let x = 0; x < 53; x++) {
        if ((r.pixels[y * 426 + x] & 0x00ffffff) !== 0) leftLit++;
      }
      for (let x = 373; x < 426; x++) {
        if ((r.pixels[y * 426 + x] & 0x00ffffff) !== 0) rightLit++;
      }
    }
    assert.ok(leftLit > 500, `${copy.identity.version}: expected real scenery in left margin, got ${leftLit} lit pixels`);
    assert.ok(rightLit > 500, `${copy.identity.version}: expected real scenery in right margin, got ${rightLit} lit pixels`);
    assert.ok(marginSprites(machine, rules, step) > 0, `${copy.identity.version}: expected enemies or shots in the top-view margins`);
  }
});

/**
 * Pixels of sprites drawn in the margins in the first frame that has any (up to 300 frames on). Each
 * frame is drawn twice from the same moment, the second time with every sprite moved away round the
 * picture; a difference in the margins is a sprite drawn there.
 */
function marginSprites(machine: Genesis, rules: ReturnType<typeof wideView>, step: () => void): number {
  const r = wideRenderer(machine)!;
  const map = r.map!;
  for (let f = 0; f < 300; f++) {
    const before = machine.snapshot();
    step();
    const shown = r.pixels.slice();
    machine.restore(before);
    map.spriteSet.fill(1);
    map.spriteEntry.fill(-2000);
    step();
    map.spriteSet.fill(0);
    let pixels = 0;
    for (let y = 0; y < 224; y++) {
      for (let x = 0; x < rules.viewWidth; x++) {
        if ((x < 53 || x >= 373) && shown[y * rules.viewWidth + x] !== r.pixels[y * rules.viewWidth + x]) pixels++;
      }
    }
    if (pixels) return pixels;
  }
  return 0;
}

test("the side-view stage of the attract demo stays wide to its end, shot-away blocks included, with sprites in the margins", (t) => {
  const found = findGames().filter((g) => g.known.game.id === game.id && g.identity.support === "supported");
  if (found.length === 0) {
    t.skip("Thunder Force II ROM not present locally");
    return;
  }
  const machine = new Genesis(cartridgeImage(new Uint8Array(readFileSync(found[0].path))), { sound: true, render: drawWide });
  const rules = wideView(machine);
  rules.viewWidth = 426;
  rules.viewHeight = 224;
  const step = () => {
    rules.beforeFrame();
    machine.runFrame();
  };
  // The demo plays Stage 1's top view, then its side view from about frame 7,640 to 11,980.
  for (let i = 0; i < 7700; i++) step();
  assert.equal(rules.scene, "side-view");
  assert.ok(marginSprites(machine, rules, step) > 0, "expected enemies or shots in the side-view margins");
  let narrow = 0;
  for (let i = 0; i < 4200; i++) {
    step();
    if (rules.scene !== "side-view" && inPlay(machine)) narrow++;
  }
  assert.equal(narrow, 0, "side view fell back to console size during play");
});
