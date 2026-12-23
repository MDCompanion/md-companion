// The handful of Phantasy Star II's variables the tools print and test. Structure only. Addresses
// are work RAM offsets (US/Europe revision 02), from the public disassembly bot/read.ts names.

import type { Genesis } from "../../../machine/src/genesis.ts";
import { hashes, lit } from "../../phantasy-star-4/tools/fields.ts";

export { hashes, lit };

const w = (m: Genesis, at: number) => (m.ram[at & 0xffff] << 8) | m.ram[(at + 1) & 0xffff];

export const FIELDS: Record<string, (m: Genesis) => number> = {
  /** Game mode (public: $C map, $10 building, $14 battle). */
  mode: (m) => m.ram[0xf600],
  /** Map number (public). */
  map: (m) => w(m, 0xc640),
  /** Camera of the first layer, in pixels (public). */
  camx: (m) => w(m, 0xf71e),
  camy: (m) => w(m, 0xf71c),
  /** The leader's position on the map in pixels (record at $FFE400, public; the words found by walking). */
  x: (m) => w(m, 0xe40a),
  y: (m) => w(m, 0xe40e),
  /** Map size in pixels (public). */
  mapw: (m) => w(m, 0xf722),
  maph: (m) => w(m, 0xf720),
  /** The random-battle counter (public). */
  enc: (m) => w(m, 0xcb0c),
  lit: (m) => (lit(m) ? 1 : 0),
};

export function where(m: Genesis): string {
  return Object.keys(FIELDS)
    .filter((k) => k !== "lit")
    .map((k) => `${k} ${FIELDS[k](m)}`)
    .join(" ");
}

export function readField(m: Genesis, field: string): number {
  if (field in FIELDS) return FIELDS[field](m);
  const at = parseInt(field.slice(2), 16);
  return field[0] === "w" ? w(m, at) : m.ram[at & 0xffff];
}

export function stateLine(m: Genesis): string {
  return Object.keys(FIELDS)
    .map((k) => `${k}=${FIELDS[k](m)}`)
    .join(" ");
}
