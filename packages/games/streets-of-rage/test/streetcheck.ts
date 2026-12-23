import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16, s16 } from "../../shared/bytes.ts";

// Inspect a whole piece beyond the console, independent of the map reader.
// Match opaque pixels against its own live tile and palette in the output.
function farPixels(g: Genesis, minY = 40): number {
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
    if ((x + width <= 0 || x >= 320) && x + left >= 0 && x + left + width <= outWidth && y >= minY && y + height <= 224) {
      for (let col = 0; col < width; col++)
        for (let row = 0; row < height; row++) {
          const tile = (attr + (col >> 3) * (height >> 3) + (row >> 3)) & 2047;
          const pair = vram[tile * 32 + (row & 7) * 4 + ((col & 7) >> 1)];
          const c = col & 1 ? pair & 15 : pair >> 4;
          const colour = cram[((attr >> 9) & 48) + c];
          if (!c || !colour) continue;
          const sx = x + (attr & 2048 ? width - 1 - col : col);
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

export function start(id: string) {
  const found = findGames().filter((c) => c.known.game.id === id && c.identity.support === "supported");
  const copy = found.find((c) => c.path.includes("(U)")) ?? found[0];
  assert.ok(copy, "Requires a verified cartridge");
  console.log(copy.identity.version);
  return new Genesis(cartridgeImage(new Uint8Array(readFileSync(copy.path))), { sound: true, render: drawWide });
}

export function controls(g: Genesis, v: { viewWidth: number; viewHeight: number; panelsAtEdges: boolean; beforeFrame(): boolean }) {
  v.viewWidth = 480;
  v.viewHeight = 224;
  v.panelsAtEdges = true;
  // Some arrivals pass between walk samples. Watch every
  // rendered frame below the opening banner until a whole piece matches.
  let arrival = -1;
  function watchArrivals() {
    arrival = 0;
  }
  function checkArrival(stage: number, special = false) {
    // The factory's first wave needs a fight before the next arrival.
    for (let j = 0; j < 80 && !arrival; j++) {
      run(5, special && j % 14 === 0 ? "A" : "Right+B");
      run(10, "Right");
    }
    console.log("Arrival", stage, arrival);
    assert.ok(arrival > 0, "No off-screen sprite pixels matched in " + stage);
  }
  function run(count: number, b = "", p = "") {
    g.setButtons(0, buttonMask(b));
    g.setButtons(1, buttonMask(p));
    for (let i = 0; i < count; i++) {
      v.beforeFrame();
      g.runFrame();
      const r = wideRenderer(g)!;
      if (arrival === 0 && r.mapDrawn && r.outWidth === 480) arrival = farPixels(g, 120);
    }
  }
  function tap(b: string, t = 10) {
    run(5, b);
    run(t);
  }
  function sample(direction = "Right") {
    const r = wideRenderer(g)!;
    let far = 0,
      wide = 0,
      left = 0,
      right = 0;
    for (let i = 0; i < 24; i++) {
      run(10, direction);
      if (!r.mapDrawn || r.outWidth !== 480) continue;
      wide++;
      far += farPixels(g);
      for (let y = 40; y < 224; y++)
        for (let x = 0; x < 80; x++) {
          if (r.pixels[y * 480 + x] & 0xffffff) left++;
          if (r.pixels[y * 480 + 400 + x] & 0xffffff) right++;
        }
    }
    if (wide) {
      const before = g.snapshot();
      run(1);
      const edge = r.pixels.slice(0, 32 * 480);
      g.restore(before);
      v.panelsAtEdges = false;
      run(1);
      v.panelsAtEdges = true;
      let moved = 0;
      for (let i = 0; i < edge.length; i++) if (i % 480 < 120 && edge[i] !== r.pixels[i] && edge[i] === r.pixels[i + 80]) moved++;
      assert.ok(moved > 0, "Counters move");
    }
    return { wide, left, right, far };
  }
  return { run, tap, sample, watchArrivals, checkArrival };
}
