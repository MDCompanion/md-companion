// Addresses from Sonic Retro's s1disasm, _Variables.asm and _Constants.asm.
import { u16, u32 } from "../shared/bytes.ts";
import { GAME_MODE, MODE_ACT, LAYOUT, CHUNKS, CAMERA_X, CAMERA_Y } from "./wideview.ts";

const zones = ["Green Hill", "Labyrinth", "Marble", "Star Light", "Spring Yard", "Scrap Brain"];

export function actName(zone: number, act: number) {
  if (zone === 1 && act === 3) return "Scrap Brain 3";
  if (zone === 5 && act === 2) return "Final Zone";
  return zones[zone] && act < 3 ? zones[zone] + " " + (act + 1) : null;
}

/** Keep the layout and one 16-bit floor mask per block row of each
 * distinct chunk. Repeated scenery costs only a number per occurrence.
 * The top-solid flag marks a block, without its slope or alternate paths. */
export function floors(r: Uint8Array) {
  const chunks: Record<number, number[]> = {};
  const layout: number[] = [];
  let width = 0,
    height = 0;
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 64; x++) {
      const id = r[LAYOUT + y * 128 + x];
      layout.push(id);
      if (!id) continue;
      width = Math.max(width, x + 1);
      height = y + 1;
      if (chunks[id]) continue;
      const start = CHUNKS + ((id - 1) & 127) * 512;
      const rows: number[] = [];
      for (let row = 0; row < 16; row++) {
        let mask = 0;
        for (let col = 0; col < 16; col++) if (u16(r, start + row * 32 + col * 2) & 0x2000) mask |= 1 << col;
        rows.push(mask);
      }
      chunks[id] = rows;
    }
  return { layout, chunks, width, height };
}

export function status(r: Uint8Array) {
  const name = actName(r[0xfe10], r[0xfe11]);
  if (!name || r[GAME_MODE] !== MODE_ACT || r[0xd000] !== 1 || r[0xd040] !== 0x21) return null;
  return {
    name,
    lives: r[0xfe12],
    rings: u16(r, 0xfe20),
    score: u32(r, 0xfe26) * 10,
    time: r[0xfe23] + ":" + String(r[0xfe24]).padStart(2, "0"),
    air: r[0xd022] & 64 ? u16(r, 0xfe14) : null,
    x: u16(r, 0xd008),
    y: u16(r, 0xd00c) & 2047,
    cameraX: u16(r, CAMERA_X),
    cameraY: u16(r, CAMERA_Y) & 2047,
  };
}

export function views(r: Uint8Array) {
  const s = status(r);
  return s ? { ...s, terrain: floors(r) } : null;
}
export type View = ReturnType<typeof views>;
