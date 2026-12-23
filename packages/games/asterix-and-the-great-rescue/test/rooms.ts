// Spoilers. Direct check of the six world starts via Options, outside the unit suite.
// Password order and route: https://gamefaqs.gamespot.com/genesis/586034-asterix-and-the-great-rescue/faqs/8535
// Read the letters from the cartridge's own comparison table. No game state edits.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16, u32 } from "../../shared/bytes.ts";
import { scratchCpu } from "../../shared/scratchcpu.ts";
import { game } from "../module.ts";
import { pieces } from "../objects.ts";
import { status } from "../status.ts";
import { cellEntry, planeMismatches, recordSane, wideView } from "../wideview.ts";

// Exercise both cartridge tile readers independently of the live machine.
// The scratch CPU has no devices or access to game state.
function checkGrid(rom: Uint8Array, header: number, delta: number, layer: number) {
  const { cpu, bytes, ok } = scratchCpu(rom);
  const source = u32(rom, header + (layer ? 46 : 26));
  if (!source) return 0;
  const grid = layer ? 0x8000 : 0;
  cpu.r[8] = source;
  cpu.r[9] = 0xff0000 + grid;
  cpu.r[15] = -16;
  cpu.pc = delta ? 0x695e : 0x6a28;
  for (let i = 0; i < 4000000 && cpu.pc !== 0 && ok(); i++) cpu.step();
  assert.ok(ok() && cpu.pc === 0, "unpack room");
  const data = new DataView(bytes.buffer);
  const table = u32(rom, header + (layer ? 58 : 38));
  const width = u16(rom, header + (layer ? 12 : 8)) / (layer ? 1 : 2);
  const height = u16(rom, header + (layer ? 14 : 10)) / (layer ? 1 : 2);
  data.setUint32((layer ? 0xabc8 : 0xabc4) + delta, table);
  data.setUint16((layer ? 0xabc0 : 0xabb8) + delta, layer ? width : 2 * width);
  data.setUint16((layer ? 0xabc2 : 0xabbc) + delta, layer ? height : 2 * height);
  const offset = u16(rom, header + 36) >> 5;
  data.setUint32(0xabe8 + delta, offset * 65537);
  cpu.r[10] = table;
  const shift = delta ? 0x5e : 0;
  let checked = 0;
  for (let y = layer ? 0 : 7; y < height; y++) {
    for (let x = layer ? 0 : 7; x < width; x++) {
      cpu.r[9] = 0xff0000 + grid + (y * width + x) * (layer ? 1 : 2);
      cpu.pc = (layer ? 0x2c3c : 0x2ade) - shift;
      const stop = (layer ? 0x2c56 : 0x2aee) - shift;
      for (let step = 0; step < 12 && cpu.pc !== stop; step++) cpu.step();
      assert.ok(ok() && cpu.pc === stop);
      for (let i = 0; i < 4; i++) {
        const expected = (cpu.r[i < 2 ? 3 : 4] >>> (i & 1 ? 0 : 16)) & 65535;
        const actual = cellEntry(bytes, rom, delta, layer, x * 2 + (i & 1) - (layer ? 0 : 14), y * 2 + (i >> 1) - (layer ? 0 : 14));
        assert.equal(actual, expected);
        checked++;
      }
    }
  }
  return checked;
}
// Compare the entire object vocabulary in both directions with the two
// cartridge routines that choose a frame and emit its sprite list. This
// uses a single isolated record, well inside a synthetic right margin.
function checkFrames(rom: Uint8Array, delta: number) {
  const { cpu, bytes, ok } = scratchCpu(rom);
  const data = new DataView(bytes.buffer);
  const object = 0xacb8 + delta;
  const shift = delta ? 0x5e : 0;
  data.setUint16(object, 1);
  data.setUint16(object + 4, 640);
  data.setUint16(object + 8, 224);
  const entries = new Int16Array(320);
  const tiles = new Uint8Array(65536);
  let total = 0;
  for (let id = 0; id < 920; id++) {
    for (const flip of [0, 0x8000]) {
      data.setUint16(object + 0x4a, id | flip);
      cpu.r[15] = -16;
      cpu.r[12] = 0xff0000 + object;
      cpu.r[11] = 0xff9000;
      cpu.r[0] = id;
      cpu.r[3] = 0;
      cpu.pc = 0x2f4a - shift;
      for (let step = 0; step < 512 && cpu.pc !== 0x2fa8 - shift; step++) cpu.step();
      assert.equal(cpu.pc, 0x2fa8 - shift);
      const source = cpu.r[0];
      const length = cpu.r[2] & 65535;
      cpu.pc = 0x3066 - shift;
      for (let step = 0; step < 1024 && cpu.pc !== 0x30ee - shift; step++) cpu.step();
      assert.ok(ok() && cpu.pc === 0x30ee - shift);
      const count = pieces(rom, bytes, delta, 0, 0, 480, entries, tiles);
      assert.equal(count, (cpu.r[11] - 0xff9000) / 8);
      assert.deepEqual(tiles.subarray(0, length), rom.subarray(source, source + length));
      for (let i = 0; i < count; i++) {
        const at = 0x9000 + 8 * i;
        assert.equal(entries[i * 4], u16(bytes, at + 6) - 128);
        assert.equal(entries[i * 4 + 1], u16(bytes, at) - 128);
        assert.equal(entries[i * 4 + 2], bytes[at + 2]);
        assert.equal(entries[i * 4 + 3] & 65535, u16(bytes, at + 4));
        total++;
      }
    }
  }
  console.log(total, "sprite pieces matched");
}

// Decode visible objects too for comparison only. The chip receives the
// sprite table on the frame following the builder.
function matches(g: Genesis, delta: number, step: () => void) {
  const sprites = new Int16Array(320 * 4),
    tiles = new Uint8Array(65536);
  const count = pieces(g.rom, g.ram, delta, u16(g.ram, 0xab96 + delta), u16(g.ram, 0xab9c + delta), 0, sprites, tiles, false);
  step();
  const v = g.vdp.vram,
    table = (g.vdp.reg[5] & 126) << 9;
  let matched = 0;
  for (let n = 0; n < count; n++) {
    const [x, y, size, attr] = sprites.subarray(n * 4, n * 4 + 4);
    for (let at = table; at < table + 640; at += 8) {
      const word = u16(v, at + 4);
      if (u16(v, at + 6) - 128 === x && u16(v, at) - 128 === y && v[at + 2] === size && ((word ^ attr) & 0xf800) === 0) {
        const length = ((size >> 2) + 1) * ((size & 3) + 1) * 32;
        const src = (attr & 2047) * 32,
          dst = (word & 2047) * 32;
        assert.deepEqual(tiles.subarray(src, src + length), v.subarray(dst, dst + length));
        matched++;
        break;
      }
      if (!v[at + 3]) break;
    }
  }
  return matched;
}

const paths =
  process.argv.length > 2
    ? process.argv.slice(2)
    : findGames()
        .filter((c) => c.known.game.id === game.id)
        .flatMap((c) => [...(c.copies ?? [c])])
        .filter((c) => c.identity.support === "supported")
        .map((c) => c.path);
assert.ok(paths.length);
for (const path of paths) {
  const rom = cartridgeImage(new Uint8Array(readFileSync(path)));
  const identity = game.identify(rom);
  assert.equal(identity.support, "supported");
  const eu = identity.version === "Europe (dump)";
  let cells = 0;
  const delta = eu ? -2 : 0;
  checkFrames(rom, delta);
  // Check every room header independently of play. The loader selects a
  // world table, then a room pointer. $38 is the camera's horizontal lock.
  const locked: string[] = [];
  const order = eu ? 0xb5c : 0xb64;
  let rooms = 0;
  for (let at = order; u16(rom, at) !== 0xffff; at += 4) {
    const world = u16(rom, at),
      room = u16(rom, at + 2);
    const header = u32(rom, u32(rom, (eu ? 0x53d0 : 0x5460) + world * 4) + room * 4);
    cells += checkGrid(rom, header, delta, 0) + checkGrid(rom, header, delta, 1);
    const sample = new Uint8Array(65536);
    sample.set(rom.subarray(header + 8, header + 10), 0xabb8 + delta);
    sample.set(rom.subarray(header + 10, header + 12), 0xabbc + delta);
    sample.set(rom.subarray(header + 38, header + 42), 0xabc4 + delta);
    const fixed = u16(rom, header + 8) === 56;
    assert.equal(recordSane(sample, rom.length, delta), !fixed);
    if (fixed) locked.push(`${world + 1}-${room + 1}`);
    rooms++;
  }
  assert.equal(rooms, 47);
  console.log(identity.version, cells, "cells,", rooms, "headers, locked", locked.join(", "));
  const g = new Genesis(rom, { version: eu ? 0xe0 : 0xa0, sound: true, render: drawWide });
  const run = (frames: number, buttons = "") => {
    g.setButtons(0, buttonMask(buttons));
    for (let i = 0; i < frames; i++) g.runFrame();
  };
  const tap = (button: string) => {
    run(3, button);
    run(4);
  };
  run(240);
  for (let i = 0; i < 4; i++) {
    run(4, "Start");
    run(170);
  }
  if (eu) run(80);
  run(8, "Down");
  run(8);
  run(4, "Start");
  run(240);
  tap("Up");
  tap("Up");
  tap("Start");
  const menu = g.snapshot();
  for (let world = 0; world < 6; world++) {
    g.restore(menu);
    for (let i = 0; i < 6; i++) {
      const n = rom[(eu ? 0xcd2 : 0xcda) + world * 6 + i] - 2;
      for (let j = 0; j < Math.min(n, 26 - n); j++) tap(n <= 13 ? "Up" : "Down");
      if (i < 5) tap("Right");
    }
    tap("Start");
    tap("Down");
    tap("Down");
    tap("Start");
    run(240);
    tap("Up");
    for (let i = 0; i < 9; i++) {
      tap("Start");
      run(160);
      if (u16(g.ram, 0xabb8 + delta) && u16(g.ram, 0xabae + delta)) break;
    }
    assert.equal(u16(g.ram, eu ? 0xcab2 : 0xcc34), world);
    run(75);
    const view = wideView(g);
    assert.ok(view.movesPanels);
    view.viewWidth = 480;
    view.viewHeight = 224;
    const renderer = wideRenderer(g)!;
    let matched = 0;
    let far = 0,
      frames = 0,
      bad = 0,
      drops = 0;
    // Rome opens at a pit. Check the descent up to the first landing height.
    for (let i = 0; i < (world === 5 ? 65 : 245); i++) {
      view.beforeFrame();
      if (i % 10 === 0) matched += matches(g, delta, () => run(1, "Right"));
      else run(1, "Right");
      if (i < 46) continue;
      frames++;
      if (!renderer.mapDrawn) drops++;
      bad = Math.max(bad, planeMismatches(g, delta), renderer.mapMismatches(renderer.map!, 1));
      const map = renderer.map!;
      assert.equal(map.spriteSet[16], 2);
      assert.equal(map.spriteEntry[8 * 4], -64);
      assert.equal(map.spriteEntry[13 * 4], 332);
      for (let j = 0; j < (map.extraCount ?? 0); j++) {
        const y = map.extraEntry![j * 4 + 1];
        if (y >= -24 && y < 224) {
          far++;
          break;
        }
      }
    }
    const panel = status(g.ram);
    console.log(world + 1, { frames, bad, drops, far, matched }, panel);
    assert.ok(panel);
    assert.ok(matched > 0);
    assert.equal(bad, 0);
    assert.equal(drops, 0);
    if (world < 5) assert.ok(far > 0);
    view.panelsAtEdges = false;
    view.beforeFrame();
    assert.equal(renderer.map!.spriteSet[16], 0);
  }
}
