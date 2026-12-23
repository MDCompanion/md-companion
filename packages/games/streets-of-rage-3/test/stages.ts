// Streets of Rage 3's wide view through Stages 1 and 2, played by buttons from power-on, one copy
// a run (skipped without its ROM): stages-us, stages-apr, stages-may and stages-jp each have a list
// of their own, as the copies play differently. At each place the same buttons go to a plain
// console and to the wide one, and the memory, the counters' strip and the margins are compared.
// Spoilers: the button lists play the stages through.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { versionRegister } from "../../../machine/src/game.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import type { WideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16 } from "../../shared/bytes.ts";
import { game } from "../module.ts";
import { CAM_AX_ADDR, HUD_LINES, wideView } from "../wideview.ts";

const WIDTH = 480;
/** The wide picture waits 45 frames before it grows; then this many are looked at in each place. */
const GROWN = 50;
const LOOK = 20;

export interface Place {
  readonly what: string;
  /** The frame the wide machine starts at. */
  readonly from: number;
  /** Which plane the counters are on there. */
  readonly counters: "A" | "B";
  /** The sea is behind the street, and must be sea in both margins. */
  readonly sea?: boolean;
  /** Past this pixel of the street there is nothing: black. */
  readonly end?: number;
}

/** The lines of the sea that the game draws only as wide as the console, clear of where they meet the rest. */
const SEA_LINES = [138, 150] as const;

/** The counters' own pixels in the console's top 40 lines, read from video memory: palette and colour, 0 for none. */
function counterPixels(vram: Uint8Array, g: Genesis, plane: "A" | "B"): Uint8Array {
  const { reg, vsram } = g.vdp;
  // The ground shakes: the counters go up and down with their plane.
  const shake = vsram[plane === "A" ? 0 : 1];
  const base = plane === "A" ? (reg[2] & 0x38) << 10 : (reg[4] & 7) << 13;
  const lit = new Uint8Array(HUD_LINES * 320);
  for (let y = 0; y < HUD_LINES; y++) {
    const line = (y + shake) & 255;
    if (line >= HUD_LINES) continue;
    for (let x = 0; x < 320; x++) {
      const entry = u16(vram, base + ((line >> 3) * 64 + (x >> 3)) * 2);
      const row = entry & 0x1000 ? 7 - (line & 7) : line & 7;
      const col = entry & 0x0800 ? 7 - (x & 7) : x & 7;
      const pair = vram[(entry & 0x7ff) * 32 + row * 4 + (col >> 1)];
      const colour = col & 1 ? pair & 15 : pair >> 4;
      if (colour) lit[y * 320 + x] = ((entry >> 9) & 48) | colour;
    }
  }
  return lit;
}

/**
 * With the counters at the edges: they are whole there, and everything else is where the console
 * has it. The game rewrites the counters while they are drawn, so a pixel of theirs that is not the
 * same before and after the frame is passed over.
 */
function checkStrip(vramBefore: Uint8Array, plane: "A" | "B", plain: Genesis, wide: WideRenderer, where: string): void {
  const before = counterPixels(vramBefore, plain, plane);
  const after = counterPixels(plain.vdp.vram, plain, plane);
  const from = (plain.renderer as WideRenderer).pixels;
  const moved = (x: number) => (x < 160 ? x : x + WIDTH - 320);
  let shown = 0;
  let torn = 0;
  let lost = 0;
  let black = 0;
  for (let y = 0; y < HUD_LINES; y++) {
    const taken = new Uint8Array(WIDTH);
    for (let x = 0; x < 320; x++) if (before[y * 320 + x] || after[y * 320 + x]) taken[moved(x)] = 1;
    for (let x = 0; x < 320; x++) {
      const pixel = from[y * 320 + x];
      if (before[y * 320 + x] !== after[y * 320 + x]) continue;
      if (before[y * 320 + x]) {
        shown++;
        if (wide.pixels[y * WIDTH + moved(x)] !== pixel) lost++;
      } else if (!taken[wide.left + x]) {
        if (wide.pixels[y * WIDTH + wide.left + x] !== pixel) torn++;
      }
      if (!taken[wide.left + x] && (wide.pixels[y * WIDTH + wide.left + x] & 0xffffff) === 0 && (pixel & 0xffffff) !== 0) black++;
    }
  }
  assert.ok(shown > 1500, `${where}: the counters are there (${shown} pixels)`);
  assert.equal(torn, 0, `${where}: scenery and fighters behind the counters stay where the console has them`);
  assert.equal(lost, 0, `${where}: the counters are whole at the edges`);
  assert.ok(black < 1500, `${where}: no black block where the counters were (${black} pixels)`);
}

export function playStages(name: string, version: string, list: string, places: readonly Place[]): void {
  test(`${name}: the wide view through Stages 1 and 2`, { timeout: 1200000 }, async (t) => {
    const copy = findGames()
      .filter((g) => g.known.game.id === game.id)
      .flatMap((g) => g.copies ?? [])
      .find((c) => c.identity.support === "supported" && c.identity.version === version);
    if (!copy) return t.skip("no verified ROM of this copy found");
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
    const region = versionRegister(game.region?.(rom));
    const log = JSON.parse(readFileSync(new URL(list, import.meta.url), "utf8")).log as [number, string][];
    const buttons = log.flatMap(([n, b]) => Array<number>(n).fill(buttonMask(b)));

    // The whole list on the plain console, for a state at each place.
    const lead = new Genesis(rom, { sound: true, version: region });
    const states = new Map<number, MachineState>();
    const last = Math.max(...places.map((p) => p.from));
    for (let f = 0; f <= last; f++) {
      if (places.some((p) => p.from === f)) states.set(f, lead.snapshot());
      lead.setButtons(0, buttons[f]);
      lead.runFrame();
    }

    for (const place of places)
      await t.test(place.what, () => {
        const plain = new Genesis(rom, { sound: true, version: region, render: true });
        const wide = new Genesis(rom, { sound: true, version: region, render: drawWide });
        const view = wideView(wide);
        view.viewWidth = WIDTH;
        view.viewHeight = 224;
        view.panelsAtEdges = true;
        const r = wideRenderer(wide)!;
        plain.restore(states.get(place.from)!);
        wide.restore(states.get(place.from)!);
        for (let f = place.from; f < place.from + GROWN + LOOK; f++) {
          plain.setButtons(0, buttons[f]);
          wide.setButtons(0, buttons[f]);
          const before = plain.vdp.vram.slice();
          plain.runFrame();
          view.beforeFrame();
          wide.runFrame();
          const where = `frame ${f}`;
          assert.equal(Buffer.compare(plain.ram, wide.ram), 0, `${where}: the memory is the plain game's`);
          if (f < place.from + GROWN) continue;
          assert.equal(r.outWidth, WIDTH, `${where}: wide`);
          assert.ok(r.mapDrawn, `${where}: margins drawn`);
          if (place.sea)
            for (const from of [0, WIDTH - 40]) {
              const colours = new Set<number>();
              for (let y = SEA_LINES[0]; y < SEA_LINES[1]; y++) for (let x = from; x < from + 40; x++) colours.add(r.pixels[y * WIDTH + x]);
              assert.ok(colours.size > 2, `${where}: the sea goes on at column ${from} (${colours.size} colours)`);
            }
          if (place.end !== undefined) {
            const from = place.end - u16(plain.ram, CAM_AX_ADDR) + r.left;
            assert.ok(from < WIDTH, `${where}: the end is in the picture`);
            let lit = 0;
            for (let y = HUD_LINES; y < 224; y++) for (let x = from; x < WIDTH; x++) if (r.pixels[y * WIDTH + x] & 0xffffff) lit++;
            assert.equal(lit, 0, `${where}: black past the end`);
          }
          checkStrip(before, place.counters, plain, r, where);
        }
      });
  });
}
