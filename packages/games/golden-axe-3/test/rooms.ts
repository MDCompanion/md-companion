// Spoilers. Japan 60 Hz stage select, then walk right into the first fight.
// https://gamefaqs.gamespot.com/genesis/586215-golden-axe-iii/cheats/
// https://gamefaqs.gamespot.com/genesis/586215-golden-axe-iii/faqs/82353/walkthrough
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16, u32 } from "../../shared/bytes.ts";
import { scratchCpu } from "../../shared/scratchcpu.ts";
import { marginPixels } from "../../shared/axemargins.ts";
import { status } from "../status.ts";
import { wideView, planeAMismatches, cellEntry, mapBaseCells } from "../wideview.ts";

const copy = findGames().find((g) => g.known.game.id === "golden-axe-3" && g.identity.support === "supported");
assert.ok(copy, "Supply the verified cartridge");
const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
const g = new Genesis(rom, { sound: true, render: drawWide, version: 0x20 });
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

// Each plane record in the cartridge stage directory ends with the grid,
// chunk table and tile-set pointers. Check distinct grids including alternate
// entrances with the cartridge's column reader on a private scratch bus.
function checkGrids() {
  const { cpu, bytes, ok } = scratchCpu(rom);
  const grids = new Set<number>();
  let cells = 0;
  const rec = 0xdc9a;
  for (let at = 0x2c86c; at < 0x2ddde; at += 2) {
    const width = u16(rom, at + 10),
      grid = u32(rom, at + 12),
      table = u32(rom, at + 16),
      sets = u32(rom, at + 20);
    if (width < 4 || width > 18 || grid < 0x2c86c || grid >= table || table >= sets || sets > 0x2de54 || grids.has(grid)) continue;
    grids.add(grid);
    bytes.set(rom.subarray(at, at + 4), rec + 4);
    bytes.set(rom.subarray(at + 4, at + 8), rec + 10);
    bytes.set(rom.subarray(at + 10, at + 24), rec + 18);
    const { baseX, baseY } = mapBaseCells(bytes, rec);
    let used = false;
    for (let row = 1; row < 8 && grid + (row + 1) * width <= table; row++) {
      let nonempty = false;
      for (let col = 1; col < width - 1; col++) {
        const index = rom[grid + row * width + col];
        if (!index) continue;
        nonempty = true;
        const ptr = u32(rom, table + 4 * index);
        assert.ok(table + 4 * index < sets);
        const header = sets + 6 * (ptr >>> 28);
        cpu.r[9] = u32(rom, header);
        cpu.r[3] = u16(rom, header + 4);
        for (let y = 0; y < 28; y++)
          for (let x = 0; x < 20; x++) {
            cpu.r[13] = (ptr & 0xffffff) + (y >> 1) * 10 + (x >> 1);
            cpu.r[4] = (x & 1) * 2;
            cpu.r[7] = (y & 1) * 4;
            cpu.pc = 0xd16a;
            for (let i = 0; i < 16 && cpu.pc !== 0xd188; i++) cpu.step();
            assert.ok(ok() && cpu.pc === 0xd188);
            assert.equal(cellEntry(rom, bytes, col * 20 + x - baseX, row * 28 + y - baseY), cpu.r[2] & 65535);
            cells++;
          }
      }
      if (used && !nonempty) break;
      used ||= nonempty;
    }
    assert.ok(used, grid.toString(16));
  }
  assert.equal(grids.size, 36);
  assert.equal(cells, 287280);
  console.log(grids.size, "grids", cells, "cells");
}
function background() {
  const rec = 0xdcba;
  const sx = (u16(g.ram, rec + 10) - 256) >> 3;
  const sy = (u16(g.ram, rec + 2) << 16) >> 19;
  let bad = 0;
  for (let y = sy; y < sy + 28; y++)
    for (let x = sx; x < sx + 40; x++) {
      if (u16(g.vdp.vram, 0xe000 + 128 * (y & 31) + 2 * (x & 63)) !== view.tile(1, x, y)) bad++;
    }
  return bad;
}
checkGrids();
function checkCounters(top: number, end: number) {
  const before = g.snapshot();
  run(1);
  const edges = renderer.pixels.slice(),
    ram = g.ram.slice();
  g.restore(before);
  view.panelsAtEdges = false;
  run(1);
  assert.deepEqual(g.ram, ram);
  let moved = 0;
  for (let y = top; y < end; y++)
    for (let x = 0; x < 160; x++) {
      const at = y * 480 + x;
      if (edges[at] !== renderer.pixels[at] && edges[at] === renderer.pixels[at + 80]) moved++;
    }
  assert.ok(moved > 20, "counter pixels moved " + moved);
  view.panelsAtEdges = true;
}
function tap(b: string, n: number) {
  run(2, b);
  run(n);
}
run(240);
for (let i = 0; i < 4; i++) tap("Start", 98);
run(60);
for (const b of ["A", "A", "A", "A", "Start", "C", "C", "C", "C", "C", "C"]) {
  run(1, b);
  run(1);
}
run(160);
const menu = g.snapshot();
const stages = ["1", "2A", "2B", "3A", "3B", "4A", "4B", "5A", "5B", "6A", "6B", "7", "8"];
for (const [i, name] of stages.entries()) {
  g.restore(menu);
  for (let j = 0; j < i; j++) tap("Down", 4);
  assert.equal(g.ram[0xf18a], i);
  tap("Start", 315);
  assert.equal(u16(g.ram, 0xc776), i === 9 ? 10 : i === 10 ? 9 : i);
  assert.deepEqual(status(g.ram), [{ number: 1, lives: 3, health: 51, magic: 1 }]);
  if (name === "1" || name === "7") {
    for (let j = 0; j < 5; j++) {
      run(6, "B");
      run(70, "Right");
    }
  }
  let bg = name === "7" ? 0 : background();
  let bad = 0,
    drops = 0,
    far = 0,
    scroll = 0;
  for (let frame = 0; frame < 390; frame++) {
    run(1, "Right");
    scroll = Math.max(scroll, u16(g.ram, 0xdca4) - 256);
    if (name === "7") {
      assert.equal(renderer.outWidth, 320);
      continue;
    }
    if (!renderer.mapDrawn || renderer.outWidth !== 480) drops++;
    bad = Math.max(bad, planeAMismatches(g));
    if (far < 50) far = Math.max(far, marginPixels(g, 48, 224));
  }
  if (name !== "7") bg = Math.max(bg, background());
  console.log(name, { bg, bad, drops, far, scroll });
  if (name === "7") {
    assert.equal(scroll, 0);
    continue;
  }
  assert.equal(bg, 0);
  assert.equal(drops, 0);
  assert.equal(bad, 0);
  assert.ok(scroll > 0 && far >= 50);
  for (const start of [16, 400]) {
    let lit = 0;
    for (let y = 64; y < 208; y++)
      for (let x = start; x < start + 64; x++) {
        if (renderer.pixels[y * 480 + x] & 0xffffff) lit++;
      }
    assert.ok(lit > 1000, `${name} margin at ${start} has ${lit} lit pixels`);
  }
  checkCounters(12, 44);
}
