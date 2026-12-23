import type { Genesis } from "../../machine/src/genesis.ts";
import { u16 as word } from "../shared/bytes.ts";

export const names = ["Erik", "Baleog", "Olaf"] as const;

export function area(r: Uint8Array): [number, number] | null {
  const width = word(r, 0x9acc),
    height = word(r, 0x9ace);
  if (!width || !height || word(r, 0x9a26) !== width * 2 || word(r, 0x8050) !== 0xff || word(r, 0x8054) !== 0xff) return null;
  if (word(r, 0x8052) + width * height * 2 > word(r, 0x8056) || word(r, 0x8056) >= 0x8000) return null;
  return [width * 16, height * 16];
}

export function playing(m: Genesis) {
  // The window across the first six rows contains the three inventories.
  return m.vdp.reg[18] === 6 && (m.vdp.reg[3] & 0x3c) === 0x34 && !!area(m.ram);
}

export function areaKey(_rom: Uint8Array, r: Uint8Array) {
  return String(word(r, 0x9ad2));
}

// Each plane has a grid of 16-pixel blocks, a table of four name words per block
// and a tile offset. Repeat the smaller background behind the foreground.
export function cell(_rom: Uint8Array, r: Uint8Array, layer: number, x: number, y: number) {
  const pointers = 0x8052 + layer * 8;
  const width = word(r, layer ? 0x9ad8 : 0x9acc);
  const height = word(r, layer ? 0x9ada : 0x9ace);
  if (!width || !height || word(r, pointers - 2) !== 0xff || word(r, pointers + 2) !== 0xff) return 0;
  const index = ((y >> 1) % height) * width + ((x >> 1) % width);
  const block = word(r, word(r, pointers) + 2 * index) & 0x3ff;
  const tile = word(r, pointers + 4) + block * 8 + (y & 1) * 4 + (x & 1) * 2;
  return (word(r, tile) + word(r, 0x9a1a + layer * 2)) & 0xffff;
}

export function party(r: Uint8Array) {
  return names.map((name, i) => ({
    name,
    x: word(r, 0x8e86 + 2 * i),
    y: word(r, 0x8eae + 2 * i),
    active: word(r, 0x839e) === i * 2,
    health: word(r, 0x908e + 2 * i),
    items: Array.from({ length: 4 }, (_, j) => word(r, 0x83ce + i * 8 + j * 2)),
  }));
}

export type Marker = { x: number; y: number } & ({ kind: "Exit" | "Switch" } | { kind: "Key" | "Lock"; colour: number });

// These are level placements, including objects with no live actor yet.
export function markers(r: Uint8Array): Marker[] {
  return area(r) ? placements(r, 0x9a9e) : [];
}

export function placements(r: Uint8Array, header: number): Marker[] {
  const points: Marker[] = [];
  const width = word(r, header + 46) * 16,
    height = word(r, header + 48) * 16;
  for (let at = header + 74; at + 14 <= r.length; at += 14) {
    const x = word(r, at),
      y = word(r, at + 2),
      type = word(r, at + 8),
      item = word(r, at + 12);
    if (x === 0xffff) break;
    if (x >= width || y >= height) continue;
    if (type === 0x43 || type === 0x40) points.push({ kind: "Exit", x, y });
    else if (type === 0x1d && item >= 6 && item <= 8) points.push({ kind: "Key", colour: item - 6, x, y });
    else if (type >= 0x1a && type <= 0x1c) points.push({ kind: "Lock", colour: type - 0x1a, x, y });
    else if (type === 0x13 || type === 0x16 || type === 0x17) points.push({ kind: "Switch", x, y });
  }
  return points;
}
