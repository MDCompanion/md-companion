// Draws the whole current map from what the game keeps in memory: the layout (64 x 64 block numbers),
// the block definitions (3 x 3 tiles each) and the tiles and colours in video memory. It is the
// developer's way to see where to walk, and the proof that those three areas are enough to draw more of
// a map than the console's screen shows (the wide view's raw material). The picture shows the game,
// so it goes to local/shots/.
//
//   node packages/games/shining-force-2/tools/mapshot.ts <position> [--marks] [--check] [--crop x,y,w,h]
//
// --marks   tints squares the layout says cannot be walked on, numbers every 4th square, and
//           puts a numbered dot on every entity
// --check   compares the part under the camera with the console's own picture of that moment
//           (run one frame to get it) and prints how many pixels agree
// --crop    keeps only that part of the picture (in squares)

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Genesis, MachineState } from "../../../machine/src/genesis.ts";
import { Genesis as Machine } from "../../../machine/src/genesis.ts";
import { encodePng } from "../../../machine/src/cli/png.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { BLOCK_PIXELS, MAP_BLOCKS, SCREEN_TOP, blockTiles, layoutWord, mapPlane, viewPixels } from "../map.ts";
import { DEV, loadRom, positionName, writeOut } from "./harness.ts";
import { drawWide } from "../../../wideview/render.ts";

/** One colour of the video chip's table as R, G, B (the chip keeps 3 bits of each). */
function colour(m: Genesis, index: number): [number, number, number] {
  const c = m.vdp.cram[index & 63];
  const level = (v: number) => v * 34; // the renderer's levels
  return [level((c >> 1) & 7), level((c >> 5) & 7), level((c >> 9) & 7)];
}

/** Draws every block of the layout: 1,536 x 1,536 pixels, RGBA. */
export function drawMap(m: Genesis): Uint8Array {
  const size = MAP_BLOCKS * BLOCK_PIXELS;
  const out = new Uint8Array(size * size * 4);
  const vram = m.vdp.vram;
  const backdrop = colour(m, m.vdp.reg[7] & 63);
  for (let by = 0; by < MAP_BLOCKS; by++) {
    for (let bx = 0; bx < MAP_BLOCKS; bx++) {
      const tiles = blockTiles(m.ram, layoutWord(m.ram, bx, by) & 0x3ff);
      for (let t = 0; t < 9; t++) {
        const word = tiles[t];
        const pattern = (word & 0x7ff) * 32;
        const palette = (word >> 13) & 3;
        const hflip = (word & 0x800) !== 0;
        const vflip = (word & 0x1000) !== 0;
        for (let py = 0; py < 8; py++) {
          const row = pattern + (vflip ? 7 - py : py) * 4;
          for (let px = 0; px < 8; px++) {
            const sx = hflip ? 7 - px : px;
            const nibble = (vram[(row + (sx >> 1)) & 0xffff] >> (sx & 1 ? 0 : 4)) & 15;
            const [r, g, b] = nibble ? colour(m, palette * 16 + nibble) : backdrop;
            const o = ((by * BLOCK_PIXELS + Math.floor(t / 3) * 8 + py) * size + bx * BLOCK_PIXELS + (t % 3) * 8 + px) * 4;
            out[o] = r;
            out[o + 1] = g;
            out[o + 2] = b;
            out[o + 3] = 255;
          }
        }
      }
    }
  }
  return out;
}

// A 3 x 5 digit font for the marks.
const DIGITS = [
  "111101101101111",
  "010110010010111",
  "111001111100111",
  "111001111001111",
  "101101111001001",
  "111100111001111",
  "111100111101111",
  "111001001001001",
  "111101111101111",
  "111101111001111",
];
function number(out: Uint8Array, size: number, x: number, y: number, value: number, rgb: [number, number, number]): void {
  const text = String(value);
  for (let i = 0; i < text.length; i++) {
    const glyph = DIGITS[Number(text[i])];
    for (let p = 0; p < 15; p++) {
      const px = x + i * 4 + (p % 3);
      const py = y + Math.floor(p / 3);
      if (px < 0 || py < 0 || px >= size || py >= size) continue;
      const o = (py * size + px) * 4;
      const on = glyph[p] === "1";
      out[o] = on ? rgb[0] : 0;
      out[o + 1] = on ? rgb[1] : 0;
      out[o + 2] = on ? rgb[2] : 0;
    }
  }
}

function marks(m: Genesis, out: Uint8Array): void {
  const size = MAP_BLOCKS * BLOCK_PIXELS;
  for (let by = 0; by < MAP_BLOCKS; by++) {
    for (let bx = 0; bx < MAP_BLOCKS; bx++) {
      const word = layoutWord(m.ram, bx, by);
      const blocked = (word & 0xc000) === 0xc000;
      const special = (word & 0x3c00) !== 0;
      for (let py = 0; py < BLOCK_PIXELS; py++) {
        for (let px = 0; px < BLOCK_PIXELS; px++) {
          const o = ((by * BLOCK_PIXELS + py) * size + bx * BLOCK_PIXELS + px) * 4;
          if (blocked && (px + py) % 4 === 0) out[o] = 255;
          if (special && (px === 0 || py === 0 || px === 23 || py === 23)) {
            out[o] = 255;
            out[o + 1] = 255;
            out[o + 2] = 0;
          }
        }
      }
      if (bx % 4 === 0 && by % 4 === 0) number(out, size, bx * BLOCK_PIXELS + 1, by * BLOCK_PIXELS + 1, bx * 100 + by, [255, 255, 255]);
    }
  }
  for (let e = 0; e < 49; e++) {
    const a = 0xa902 + e * 32;
    const x = ((m.ram[a] << 8) | m.ram[a + 1]) / 16;
    const y = ((m.ram[a + 2] << 8) | m.ram[a + 3]) / 16;
    if (x >= size - 24 || y >= size - 24) continue;
    for (let py = 6; py < 18; py++) {
      for (let px = 6; px < 18; px++) {
        const o = ((Math.floor(y) + py) * size + Math.floor(x) + px) * 4;
        out[o] = e === 0 ? 0 : 255;
        out[o + 1] = e === 0 ? 255 : 0;
        out[o + 2] = 255;
      }
    }
    number(out, size, Math.floor(x) + 7, Math.floor(y) + 9, e, [255, 255, 255]);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const args = process.argv.slice(2);
  const name = args[0];
  const m = new Machine(loadRom(), { render: drawWide, battery: true, sound: true });
  m.restore(decodeState(new Uint8Array(readFileSync(resolve(DEV, `${positionName(name)}.state`)))) as MachineState);
  const size = MAP_BLOCKS * BLOCK_PIXELS;
  const picture = drawMap(m);
  if (args.includes("--check")) {
    // The console's own picture of the same moment. Sprites are in it and not in the map, so they
    // count as differences.
    const before = picture.slice();
    m.runFrame();
    const r = m.renderer!;
    const view = viewPixels(m.ram, mapPlane(m.ram));
    let same = 0;
    let total = 0;
    for (let y = 0; y < 224; y++) {
      for (let x = 0; x < r.width; x++) {
        const mx = view.x + x;
        const my = view.y + y + SCREEN_TOP;
        if (mx < 0 || my < 0 || mx >= size || my >= size) continue;
        const p = r.pixels[y * r.outWidth + x];
        const o = (my * size + mx) * 4;
        total++;
        if ((p & 0xff) === before[o] && ((p >> 8) & 0xff) === before[o + 1] && ((p >> 16) & 0xff) === before[o + 2]) same++;
      }
    }
    console.log(
      `under the camera (${view.x},${view.y}): ${same} of ${total} pixels equal the console's picture (${((same * 100) / Math.max(1, total)).toFixed(1)}%)`,
    );
  }
  if (args.includes("--marks")) marks(m, picture);
  // --crop x,y,w,h (in squares) keeps only that part of the picture.
  const crop = args.includes("--crop") ? args[args.indexOf("--crop") + 1].split(",").map(Number) : [0, 0, MAP_BLOCKS, MAP_BLOCKS];
  const cw = crop[2] * BLOCK_PIXELS;
  const ch = crop[3] * BLOCK_PIXELS;
  const cut = new Uint8Array(cw * ch * 4);
  for (let y = 0; y < ch; y++)
    cut.set(
      picture.subarray(
        ((crop[1] * BLOCK_PIXELS + y) * size + crop[0] * BLOCK_PIXELS) * 4,
        ((crop[1] * BLOCK_PIXELS + y) * size + crop[0] * BLOCK_PIXELS + cw) * 4,
      ),
      y * cw * 4,
    );
  const file = writeOut(`local/shots/map_${name}.png`, encodePng({ width: cw, height: ch, rgba: cut }));
  console.log(`map picture written: ${file}`);
}
