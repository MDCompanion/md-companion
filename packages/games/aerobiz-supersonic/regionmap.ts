// Aerobiz Supersonic's region map picture for the Region panel: the map the game shows behind the
// command screen and the city choices, read from video memory while it is on screen. Nothing of
// the game is stored in the repository; the picture travels with the panels' views.
//
// Which region is on show comes from the city markers: they are sprites placed at each city's spot
// from the ROM table (panels.ts `CITY_POINTS`), so the region whose cities' spots carry the most
// sprites is the one drawn. The map is the top 18 rows of cells (256 x 144 pixels; the command bar
// and the message window start lower), planes A and B as the console draws them without sprites.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import { bytesToBase64, composeCell, cramPaletteRgb } from "../shared/artmap.ts";
import { CITY_COUNT, citiesOf, readCityPoints, regionOf } from "./panels.ts";

export const REGION_MAP_EVENT = "aero_region_map";
export const MAP_W = 256;
export const MAP_H = 144;
export const PICTURE_BYTES = 48 + (MAP_W * MAP_H) / 2;
/** Fewest city markers on their spots before a region counts as on show. */
const LEAST_MARKERS = 4;
/** Frames between looks. */
const EVERY = 30;

/** The region whose city spots carry the most sprites, or -1. */
export function regionOnShow(vdp: { vram: Uint8Array; reg: Uint8Array }, points: [number, number][]): number {
  const at = new Map<string, number[]>();
  for (const [c, [x, y]] of points.entries()) at.set(`${x},${y}`, [...(at.get(`${x},${y}`) ?? []), c]);
  const votes = new Array<number>(7).fill(0);
  const base = (vdp.reg[5]! & 0x7f) << 9;
  const word = (a: number) => (vdp.vram[a & 0xffff]! << 8) | vdp.vram[(a + 1) & 0xffff]!;
  let i = 0;
  for (let n = 0; n < 80; n++) {
    const a = base + i * 8;
    for (const c of at.get(`${(word(a + 6) & 0x1ff) - 128},${(word(a) & 0x3ff) - 128}`) ?? []) votes[regionOf(c)]!++;
    i = vdp.vram[(a + 3) & 0xffff]! & 0x7f;
    if (!i) break;
  }
  const best = votes.indexOf(Math.max(...votes));
  // A spot two regions share (Rostov and Papeete) votes for both; the region needs most of its own cities.
  return votes[best]! >= LEAST_MARKERS && votes[best]! * 2 >= citiesOf(best).length ? best : -1;
}

/**
 * The map picture, packed: 16 colours as RGB (48 bytes), then two pixels a byte (high half first),
 * row by row. Null when the map uses more than 16 colours (the region maps use about ten).
 */
export function readMapPicture(vdp: { vram: Uint8Array; cram: Uint16Array; reg: Uint8Array }): Uint8Array | null {
  const r = vdp.reg;
  const width = [32, 64, 32, 128][r[16]! & 3]!;
  const planeA = (r[2]! & 0x38) << 10;
  const planeB = (r[4]! & 7) << 13;
  const word = (a: number) => (vdp.vram[a & 0xffff]! << 8) | vdp.vram[(a + 1) & 0xffff]!;
  const rgb = cramPaletteRgb(vdp.cram);
  const out = new Uint8Array(PICTURE_BYTES);
  const slot = new Map<number, number>();
  const cell = new Uint8Array(64);
  for (let cy = 0; cy < MAP_H / 8; cy++)
    for (let cx = 0; cx < MAP_W / 8; cx++) {
      const at = (cy * width + cx) * 2;
      composeCell(vdp.vram, word(planeA + at), word(planeB + at), r[7]! & 0x3f, false, cell, 0);
      for (let p = 0; p < 64; p++) {
        let n = slot.get(cell[p]!);
        if (n === undefined) {
          if (slot.size === 16) return null;
          n = slot.size;
          slot.set(cell[p]!, n);
          out.set(rgb.subarray(cell[p]! * 3, cell[p]! * 3 + 3), n * 3);
        }
        const i = (cy * 8 + (p >> 3)) * MAP_W + cx * 8 + (p & 7);
        out[48 + (i >> 1)]! |= i & 1 ? n : n << 4;
      }
    }
  return out;
}

/** `GameModule.watch` part: sends the region map once it has held still, and again when it changes. */
export function regionMapWatch(machine: Genesis, sink: WatchFeed): GameWatch {
  const points = readCityPoints(machine.rom);
  let frames = 0;
  let last = "";
  let pending = "";
  return {
    afterFrame() {
      if (!points || points.length !== CITY_COUNT || ++frames % EVERY) return;
      const region = regionOnShow(machine.vdp, points);
      if (region < 0) return void (pending = "");
      const picture = readMapPicture(machine.vdp);
      if (!picture) return;
      let sum = 0;
      for (let i = 0; i < picture.length; i++) sum = (sum * 31 + picture[i]!) | 0;
      const key = `${region}:${sum}`;
      // Sent only after two looks agree, so a fade or a half-drawn map is never kept.
      if (key !== pending) return void (pending = key);
      if (key === last) return;
      last = key;
      sink.push(REGION_MAP_EVENT, { region: String(region), key }, picture);
    },
    reset() {
      last = "";
      pending = "";
    },
  };
}

export function regionMapFromEvent(ev: HookEvent): { region: number; key: string; picture: string } | null {
  if (ev.kind !== REGION_MAP_EVENT || ev.data.length !== PICTURE_BYTES) return null;
  return { region: Number(ev.fields.region), key: ev.fields.key ?? "", picture: bytesToBase64(ev.data) };
}
