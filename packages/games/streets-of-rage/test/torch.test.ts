// Streets of Rage's wide view, pictures bigger than the console's: a juggler's torch thrown high beside
// the console's picture in Round 2 is drawn, while the piece the game keeps behind its counters and the
// tile left over in the closed end of its sprite list are not. Played by buttons from power-on on every
// verified copy (skipped without one).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { HUD_LINES, wideView } from "../wideview.ts";

const read = (name: string) => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8")).log as [number, string][];
const LOG = [...read("round1.json"), ...read("round2.json")];
/** The torch is beside the picture, higher than the counters' last line, from frame 21,061 to 21,120. */
const START = 21000;
const TORCH = 21061;
const SIZES = [
  [480, 270],
  [640, 360],
  [960, 540],
] as const;

const found = findGames()
  .filter((g) => g.known.game.id === game.id)
  .flatMap((g) => g.copies ?? [])
  .filter((c) => c.identity.support === "supported");
if (found.length === 0) test("verified ROMs: a torch beside the picture", (t) => t.skip("no verified Streets of Rage ROM found"));

for (const copy of found) {
  test(`${copy.identity.version}: a torch thrown high beside the picture is drawn, the game's hidden pieces are not`, () => {
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
    const plain = new Genesis(rom, { sound: true, render: true });
    const lead = new Genesis(rom, { sound: true });
    const wides = SIZES.map(([width, height]) => {
      const machine = new Genesis(rom, { sound: true, render: drawWide });
      const view = wideView(machine);
      view.viewWidth = width;
      view.viewHeight = height;
      return { machine, view, r: wideRenderer(machine)!, name: `${width}x${height}`, torch: 0, missing: 0, shown: 0 };
    });

    let frame = 0;
    for (const [count, buttons] of LOG) {
      const mask = buttonMask(buttons);
      for (let i = 0; i < count; i++, frame++) {
        if (frame < START) {
          lead.setButtons(0, mask);
          lead.runFrame();
          continue;
        }
        if (frame === START) {
          const state = lead.snapshot();
          plain.restore(state);
          for (const w of wides) w.machine.restore(state);
        }
        plain.setButtons(0, mask);
        plain.runFrame();
        for (const w of wides) {
          w.machine.setButtons(0, mask);
          w.view.beforeFrame();
          w.machine.runFrame();
          assert.equal(Buffer.compare(plain.ram, w.machine.ram), 0, `${w.name}, frame ${frame}: work RAM`);
          if (frame < TORCH) continue;
          assert.ok(w.r.outWidth > 320 && w.r.mapDrawn, `${w.name}, frame ${frame}: wide`);
          const lit = (x: number, y: number) => {
            const at = (y + w.r.top) * w.r.outWidth + x + w.r.left;
            return x >= -w.r.left && y >= -w.r.top && (w.r.pixels[at] & 0xffffff) !== 0;
          };
          for (const p of piecesBeside(w.machine)) {
            for (const [x, y] of p.ink) {
              if (x < -w.r.left || x >= 320 + w.r.left || y < -w.r.top) continue;
              // Above the street's top row the wide view is black, figures too.
              if (p.real && y + w.view.originY[0] < 0) continue;
              if (p.real) {
                w.torch++;
                if (!lit(x, y)) w.missing++;
              } else if (lit(x, y)) w.shown++;
            }
          }
        }
      }
    }
    for (const w of wides) {
      assert.ok(w.torch > 1000, `${w.name}: the list reaches the torch (${w.torch} pixels)`);
      assert.equal(w.missing, 0, `${w.name}: pixels of the torch not drawn`);
      assert.equal(w.shown, 0, `${w.name}: pixels of the game's hidden pieces drawn`);
    }
  });
}

/**
 * The pieces of the chip's sprite list that lie wholly beside the console's picture and above the
 * counters' last line, with their opaque pixels. The game never gives a figure's piece a place
 * below $60 across or down, so one that has such a place is no figure's.
 */
function piecesBeside(machine: Genesis): { real: boolean; ink: [number, number][] }[] {
  const { reg, vram } = machine.vdp;
  const word = (at: number) => (vram[at] << 8) | vram[at + 1];
  const table = (reg[5] & 0x7e) << 9;
  const out: { real: boolean; ink: [number, number][] }[] = [];
  for (let n = 0, left = 80; left > 0; left--) {
    const at = table + n * 8;
    const down = word(at);
    const across = word(at + 6);
    const cellsV = 1 + (vram[at + 2] & 3);
    const width = 8 * (1 + ((vram[at + 2] >> 2) & 3));
    const attr = word(at + 4);
    if (across !== 0 && (across - 128 + width <= 0 || across - 128 >= 320) && down - 128 + cellsV * 8 <= HUD_LINES) {
      const ink: [number, number][] = [];
      for (let y = 0; y < cellsV * 8; y++)
        for (let x = 0; x < width; x++) {
          const col = attr & 0x0800 ? width - 1 - x : x;
          const row = attr & 0x1000 ? cellsV * 8 - 1 - y : y;
          const tile = (attr + (col >> 3) * cellsV + (row >> 3)) & 0x7ff;
          const byte = vram[tile * 32 + (row & 7) * 4 + ((col & 7) >> 1)];
          if ((col & 1 ? byte & 15 : byte >> 4) !== 0) ink.push([across - 128 + x, down - 128 + y]);
        }
      out.push({ real: across >= 0x60 && down >= 0x60, ink });
    }
    n = vram[at + 3] & 0x7f;
    if (n === 0) break;
  }
  return out;
}
