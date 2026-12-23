// Gunstar Heroes' wide view: the stage reader follows the measured table layout on invented
// tables; the floor is the lowest cell that draws something; the guard needs the player in a stage
// and plain scroll; and (with a local game file, skipped without it) buttons from power-on keep the
// console's picture on the intro, the title and the weapon choice, then in stage 1 the picture
// grows, its middle is the console's pixel for pixel and work RAM stays equal to a plain machine's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { BLOCKS, CAMERA_X, CHUNKS, LAYOUT, PLAYER_IN_STAGE, floorRow, stageEntry, stageTables } from "../wideview.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";

function word(mem: Uint8Array, at: number, value: number): void {
  mem[at] = (value >> 8) & 0xff;
  mem[at + 1] = value & 0xff;
}

test("the module offers a wide view", () => {
  assert.equal(typeof game.wideView, "function");
});

test("the stage reader: layout of chunks, chunks of blocks, blocks of entries, nothing outside", () => {
  const ram = new Uint8Array(0x10000);
  ram[LAYOUT + 2 * 32 + 3] = 5; // chunk 5 at chunk column 3, chunk row 2
  ram[CHUNKS + 5 * 64 + 6 * 8 + 1] = 9; // block 9 at block column 1, block row 6 of chunk 5
  word(ram, BLOCKS + 9 * 32 + 2 * 8 + 3 * 2, 0xa123); // entry at cell column 3, cell row 2 of block 9
  const cx = 3 * 32 + 1 * 4 + 3;
  const cy = 2 * 32 + 6 * 4 + 2;
  assert.equal(stageEntry(ram, cx, cy), 0xa123);
  assert.equal(stageEntry(ram, cx - 1, cy), 0);
  assert.equal(stageEntry(ram, -1, 0), 0);
  assert.equal(stageEntry(ram, 1024, 0), 0);
  assert.equal(stageEntry(ram, 0, 1024), 0);
});

test("a column's floor is its lowest cell whose tile has pixels; entry 0 and empty tiles do not count", () => {
  const ram = new Uint8Array(0x10000);
  const vram = new Uint8Array(0x10000);
  ram[LAYOUT + 7 * 32] = 1;
  ram[CHUNKS + 64 + 6 * 8] = 2; // block 2 at block row 6 of chunk 1
  ram[CHUNKS + 64 + 7 * 8] = 3; // block 3 at block row 7
  word(ram, BLOCKS + 2 * 32 + 3 * 8, 0x0040); // cell row 7*32+6*4+3 = 251: tile $40
  word(ram, BLOCKS + 3 * 32 + 1 * 8, 0x0041); // cell row 7*32+7*4+1 = 253: tile $41, empty
  vram[0x40 * 32 + 5] = 0x11;
  assert.equal(floorRow(ram, vram, 0), 251);
  vram[0x41 * 32] = 0x10;
  assert.equal(floorRow(ram, vram, 0), 253);
  assert.equal(floorRow(ram, vram, 1), -1);
  assert.equal(floorRow(ram, vram, -1), -1);
});

test("the guard: the player in a stage, a layout, a camera inside it, plain full-screen scroll", () => {
  const machine = new Genesis(new Uint8Array(0x400), { render: drawWide });
  const reg = machine.vdp.reg;
  reg[11] = 0;
  reg[12] = 0x81;
  reg[16] = 0x01;
  machine.ram[LAYOUT] = 1;
  machine.ram[PLAYER_IN_STAGE] = 1;
  assert.equal(stageTables(machine), true);
  machine.ram[PLAYER_IN_STAGE] = 0;
  assert.equal(stageTables(machine), false, "the title, the weapon choice, the stage select");
  machine.ram[PLAYER_IN_STAGE] = 1;
  reg[11] = 2;
  assert.equal(stageTables(machine), false, "scroll per cell row");
  reg[11] = 0;
  reg[16] = 0x11;
  assert.equal(stageTables(machine), false, "another plane size");
  reg[16] = 0x01;
  word(machine.ram, CAMERA_X, 8000);
  assert.equal(stageTables(machine), false, "camera past the layout");
  word(machine.ram, CAMERA_X, 0);
  machine.ram[LAYOUT] = 0;
  assert.equal(stageTables(machine), false, "an empty layout");
});

const found = findGames().find((g) => g.known.game.id === "gunstar-heroes");

/** From power-on: wait 700 frames, Start five times 206 frames apart, wait 300, A five times; stage 1 runs by 3,000; then walk right, firing. */
function buttonsAt(frame: number): number {
  if (frame < 700) return 0;
  if (frame < 700 + 5 * 206) return (frame - 700) % 206 < 5 ? buttonMask("Start") : 0;
  const a = 700 + 5 * 206 + 300;
  if (frame < a) return 0;
  if (frame < a + 5 * 206) return (frame - a) % 206 < 5 ? buttonMask("A") : 0;
  return buttonMask(frame % 8 < 4 ? ["Right", "B"] : ["Right"]);
}

test("buttons from power-on: the console's picture until stage 1, then wider with the console's middle and the same work RAM", {
  skip: found ? false : "no Gunstar Heroes ROM found",
}, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  const plain = new Genesis(rom, { render: drawWide });
  const wide = new Genesis(rom, { render: drawWide });
  plain.renderer!.spriteLimit = false;
  wide.renderer!.spriteLimit = false;
  const rules = game.wideView!(wide);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  let grown = 0;
  let checked = 0;
  for (let f = 0; f < 4200; f++) {
    rules.beforeFrame();
    const mask = buttonsAt(f);
    plain.setButtons(0, mask);
    wide.setButtons(0, mask);
    plain.runFrame();
    wide.runFrame();
    const r = wideRenderer(wide)!;
    const p = wideRenderer(plain)!;
    if (f % 50 === 0)
      assert.ok(
        plain.ram.every((v, a) => v === wide.ram[a]),
        `work RAM differs at frame ${f}`,
      );
    // Until the stage (intro, title, weapon choice) the picture is the console's size.
    if (f < 2700) assert.equal(r.left + r.right + r.top + r.bottom, 0, `grew at frame ${f}`);
    if (r.outWidth > 320) {
      grown++;
      assert.equal(r.outWidth, 640);
      assert.equal(r.outHeight, 360);
      if (f % 3 === 0 && r.mapDrawn) {
        checked++;
        for (let y = 0; y < 224; y += 5) {
          for (let x = 0; x < 320; x++) {
            assert.equal(r.pixels[(r.top + y) * r.outWidth + r.left + x], p.pixels[y * 320 + x], `middle differs at frame ${f}, ${x},${y}`);
          }
        }
      }
    }
  }
  assert.ok(grown > 1000, `the wide view was on for ${grown} frames`);
  assert.ok(checked > 300, `${checked} frames compared`);
  assert.ok(wideRenderer(wide)!.mapDrawn, "the margins come from the stage at the end");
});
