// Spoilers. One-player Arcade stage select, RJ Harrison's Genesis guide
// https://gamefaqs.gamespot.com/genesis/563326-golden-axe/faqs/60348
// Hold Down+Left+B+Start through character selection. Tap Up to choose
// the stage, confirm, advance past the opening dialogue and walk right.
// Run with node packages/games/golden-axe/test/rooms.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16, s16 } from "../../shared/bytes.ts";
import { status } from "../status.ts";
import { scratchCpu } from "../../shared/scratchcpu.ts";
import { cellEntry, wideView, mapSize, planeBMismatches, CAM_X } from "../wideview.ts";

// Run the cartridge's column locator and metatile writer on scratch storage.
// Check every cell, including the final arena, without moving the live camera.
function checkMap(g: Genesis, width: number, height: number) {
  const { cpu, bytes, ok } = scratchCpu(g.rom);
  bytes.set(g.ram);
  const locate = g.rom[0x18d] === 0x31 ? 0x100e : 0xf24;
  function untilReturn(start: number) {
    cpu.pc = start;
    for (let i = 0; i < 16 && u16(g.rom, cpu.pc) !== 0x4e75; i++) cpu.step();
    assert.ok(ok() && u16(g.rom, cpu.pc) === 0x4e75);
  }
  for (let x = 0; x < width; x++) {
    cpu.r[1] = x - (u16(bytes, CAM_X) >> 4);
    untilReturn(locate);
    for (let y = 0; y < height; y++) {
      cpu.r[0] = bytes[(cpu.r[14] + 128 * y) & 65535];
      cpu.r[12] = 0xff0000;
      untilReturn(locate + 22);
      for (let q = 0; q < 4; q++) {
        const want = u16(bytes, (q >> 1) * 128 + (q & 1) * 2);
        assert.equal(cellEntry(g.rom, g.ram, 2 * x + (q & 1), 2 * y + (q >> 1)), want);
      }
    }
  }
}

// Inspect a whole piece beyond the console, independent of the map reader.
// Match opaque pixels against its own live tile and palette in the output.
function farPixels(g: Genesis, borderWidth: number): number {
  const { reg, vram, cram } = g.vdp;
  const renderer = wideRenderer(g)!;
  const { pixels, levels, left, outWidth } = renderer;
  const bytes = new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength);
  const table = (reg[5] & 126) << 9;
  let matched = 0,
    index = 0;
  for (let i = 0; i < 80 && index < 80; i++) {
    const at = table + index * 8;
    const x = s16(vram, at + 6) - 128,
      y = (u16(vram, at) & 1023) - 128;
    const size = vram[at + 2],
      attr = u16(vram, at + 4);
    const width = 8 * (1 + ((size >> 2) & 3)),
      height = 8 * (1 + (size & 3));
    if ((x + width <= 0 || x >= 320) && x + left >= 0 && x + left + width <= outWidth && y >= 0 && y + height <= 224) {
      for (let col = 0; col < width; col++)
        for (let row = 0; row < height; row++) {
          const tile = (attr + (col >> 3) * (height >> 3) + (row >> 3)) & 2047;
          const pair = vram[tile * 32 + (row & 7) * 4 + ((col & 7) >> 1)];
          const c = col & 1 ? pair & 15 : pair >> 4;
          const colour = cram[((attr >> 9) & 48) + c];
          if (!c || !colour) continue;
          const sx = x + (attr & 2048 ? width - 1 - col : col);
          // In the short sixth stage insist on sprites beyond the actual map,
          // where the black cover would otherwise hide an arriving enemy.
          const worldX = sx + u16(g.ram, CAM_X);
          if (borderWidth && worldX >= 0 && worldX < borderWidth) continue;
          const dst = 4 * ((y + (attr & 4096 ? height - 1 - row : row)) * outWidth + left + sx);
          if (
            bytes[dst] === levels[(colour >> 1) & 7] &&
            bytes[dst + 1] === levels[(colour >> 5) & 7] &&
            bytes[dst + 2] === levels[(colour >> 9) & 7]
          )
            matched++;
        }
    }
    index = vram[at + 3] & 127;
    if (!index) break;
  }
  return matched;
}

const game = findGames().find((g) => g.known.game.id === "golden-axe");
const copies = game?.copies?.filter((c) => c.identity.support === "supported") ?? [];
assert.ok(copies.length, "Supply a verified Golden Axe cartridge");
for (const copy of copies) {
  const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
  const g = new Genesis(rom, { sound: true, render: drawWide });
  const view = wideView(g),
    renderer = wideRenderer(g)!;
  view.viewWidth = 480;
  function run(n: number, b = "") {
    g.setButtons(0, buttonMask(b));
    for (let i = 0; i < n; i++) {
      view.beforeFrame();
      g.runFrame();
    }
  }
  run(380);
  run(10, "Start");
  run(60);
  run(10, "Start");
  run(39);
  run(22, "Down+Left+B+Start");
  run(40);
  assert.equal(status(g.ram), null);
  const menu = g.snapshot();
  let cells = 0;
  for (let stage = 1; stage <= 8; stage++) {
    g.restore(menu);
    for (let i = 1; i < stage; i++) {
      run(4, "Up");
      run(5);
    }
    run(90);
    run(8, "Start");
    run(260);
    assert.deepEqual(status(g.ram), { stage, players: [{ number: 1, lives: 3, health: 48, pots: 1 }] });
    const [width, height] = mapSize(g.ram);
    checkMap(g, width, height);
    cells += width * height * 4;
    assert.equal(width, [96, 80, 80, 80, 54, 26, 80, 20][stage - 1]);
    if (stage === 1) {
      for (let i = 0; i < 5; i++) {
        run(30, "B");
        run(70, "Right");
      }
    }
    if (stage === 8) {
      assert.equal(view.scene, "console");
      assert.equal(renderer.outWidth, 320);
      console.log(copy.identity.version, stage, width * 16, height * 16, "fixed");
      continue;
    }
    let far = 0,
      scroll = 0,
      bad = 0,
      drops = 0;
    for (let i = 0; i < 410; i++) {
      run(1, stage === 1 && i % 100 < 30 ? "B" : "Right");
      if (!renderer.mapDrawn || renderer.outWidth !== 480) drops++;
      bad = Math.max(bad, planeBMismatches(g));
      scroll = Math.max(scroll, u16(g.ram, CAM_X));
      if (far < 32) far = Math.max(far, farPixels(g, stage === 6 ? width * 16 : 0));
    }
    console.log(copy.identity.version, stage, width * 16, height * 16, { scroll, bad, drops, far });
    assert.equal(drops, 0);
    assert.equal(bad, 0);
    assert.ok(scroll > 0 && far >= 32);
    const before = g.snapshot();
    run(1);
    const edges = renderer.pixels.slice(),
      ram = g.ram.slice();
    g.restore(before);
    view.panelsAtEdges = false;
    run(1);
    assert.deepEqual(g.ram, ram);
    for (const [top, end] of [
      [8, 32],
      [200, 216],
    ]) {
      let moved = 0;
      for (let y = top; y < end; y++)
        for (let x = 0; x < 160; x++) {
          const at = y * 480 + x;
          if (edges[at] !== renderer.pixels[at] && edges[at] === renderer.pixels[at + 80]) moved++;
        }
      assert.ok(moved > 20, `stage ${stage}, HUD at ${top}: ${moved}`);
    }
    view.panelsAtEdges = true;
  }
  console.log(copy.identity.version, cells, "map cells checked");
}
