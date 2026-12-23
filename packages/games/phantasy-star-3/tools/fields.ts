// The handful of Phantasy Star III's variables the tools print and test. Structure only. Addresses
// are work RAM offsets (US/Europe). Those marked "public" come from the public disassembly
// brecert/ps3disasm; the leader's x and y were found in the running game's memory by walking.

import type { Genesis } from "../../../machine/src/genesis.ts";
import { hashes, lit } from "../../phantasy-star-4/tools/fields.ts";

export { hashes, lit };

const w = (m: Genesis, at: number) => (m.ram[at & 0xffff] << 8) | m.ram[(at + 1) & 0xffff];

export const FIELDS: Record<string, (m: Genesis) => number> = {
  /** Screen ($10 main game) and routine (public). */
  mode: (m) => w(m, 0xd012),
  routine: (m) => w(m, 0xd014),
  /** Scene (map) number (public). */
  map: (m) => w(m, 0xd022),
  /** State bits: $D005 bit 1 battle, bit 3 menu; $D006 bit 1 dialogue (public). */
  st5: (m) => m.ram[0xd005],
  st6: (m) => m.ram[0xd006],
  /** Camera in pixels (public). */
  camx: (m) => w(m, 0xd218),
  camy: (m) => w(m, 0xd21e),
  /** Map size in pixels (public). */
  mapw: (m) => w(m, 0xd20c),
  maph: (m) => w(m, 0xd212),
  /** The leader (first party record, public: $FFC080), words found by walking. */
  x: (m) => w(m, 0xc088),
  y: (m) => w(m, 0xc08a),
  /** Encounter timer byte (public). */
  enc: (m) => m.ram[0xc03f],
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
