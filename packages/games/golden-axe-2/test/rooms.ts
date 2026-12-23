// Spoilers. Normal mode stage select and opening fights.
// https://gamefaqs.gamespot.com/genesis/586214-golden-axe-ii/faqs/28531
// The World cartridge checks held A+B at Options exit ($C72C).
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
import { wideView, planeAMismatches, cellEntry } from "../wideview.ts";

// Exercise the cartridge's own column decoder and tile arithmetic on a private
// scratch bus. Stop just before the video port write.
function checkMap(g: Genesis, width: number) {
  const { cpu, bytes, ok } = scratchCpu(g.rom);
  bytes.set(g.ram);
  const mem = new DataView(bytes.buffer);
  const record = 0x1fd4;
  const grid = u32(bytes, record + 14);
  const table = u32(bytes, record + 18);
  const output = 0x3000;
  function execute(pc: number, stop: number) {
    cpu.pc = pc;
    for (let i = 0; i < 80 && cpu.pc !== stop; i++) cpu.step();
    assert.ok(ok() && cpu.pc === stop);
  }
  let cells = 0;
  for (let cy = 1; cy <= 2; cy++)
    for (let cx = 1; cx < width - 1; cx++) {
      const index = g.rom[grid + cy * width + cx];
      if (!index) continue;
      const pointer = u32(g.rom, table + index * 4);
      cpu.r[8] = 0xff0000 + record;
      cpu.r[3] = pointer;
      execute(0xbac8, 0xbadc);
      cpu.r[11] = 0xff0000 + output;
      mem.setUint16(output + 0x50, cpu.r[1]);
      mem.setUint16(output + 0x52, cpu.r[2]);
      const tiles = cpu.r[0];
      for (let y = 0; y < 28; y++)
        for (let x = 0; x < 20; x++) {
          cpu.r[13] = (pointer & 0x7ffff) + (y >> 1) * 10 + (x >> 1);
          cpu.r[9] = tiles;
          cpu.r[4] = (y & 1) * 4 + (x & 1) * 2;
          execute(0xbc06, 0xbc1e);
          assert.equal(cellEntry(g.rom, g.ram, (cx - 1) * 20 + x, (cy - 1) * 28 + y), cpu.r[7] & 65535);
          cells++;
        }
    }
  return cells;
}
const copy = findGames().find((g) => g.known.game.id === "golden-axe-2" && g.identity.support === "supported");
assert.ok(copy, "Supply the verified cartridge");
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
run(360);
run(6, "A+B+C+Start");
run(320, "A");
function tap(b: string, n = 22) {
  run(5, "A+" + b);
  run(n, "A");
}
tap("Start+B+C", 90);
tap("Up");
tap("B+C", 100);
tap("Up");
tap("B", 120);
tap("B+C", 120);
tap("B+C", 100);
tap("Up+B+C+Start", 180);
run(10);
const menu = g.snapshot();
for (let stage = 1; stage <= 7; stage++) {
  g.restore(menu);
  for (let i = 1; i < stage; i++) {
    run(4, "A");
    run(5);
  }
  assert.equal(g.ram[0x76b], stage - 1);
  run(5, "Start");
  run(350);
  const width = u16(g.ram, 0x1fec);
  const p = status(g.ram);
  assert.ok(p && p.length === 1 && p[0].lives === 3 && p[0].health === 3);
  if (stage === 1) assert.equal(p[0].magic, 1);
  const cells = checkMap(g, width);
  if (stage === 7) {
    assert.equal(width, 4);
    assert.equal(renderer.outWidth, 320);
    console.log(stage, cells, "fixed");
    continue;
  }
  let bad = 0,
    drops = 0,
    far = 0,
    scroll = 0;
  for (let i = 0; i < 380; i++) {
    run(1, "Right");
    if (!renderer.mapDrawn || renderer.outWidth !== 480) drops++;
    bad = Math.max(bad, planeAMismatches(g));
    scroll = Math.max(scroll, u16(g.ram, 0x1fde) - 160);
    if (far < 64) far = Math.max(far, marginPixels(g, 0, 192));
  }
  console.log(stage, (width - 2) * 160, { cells, scroll, drops, bad, far });
  assert.equal(drops, 0);
  assert.equal(bad, 0);
  assert.ok(scroll > 0 && far > 0);
  checkCounters(192, 216);
}
