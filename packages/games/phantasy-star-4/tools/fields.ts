// The handful of the game's variables the tools print and test. Structure only. Addresses are work
// RAM offsets (US version). Those marked "public" come from a public disassembly's constants and
// are to be trusted only where a run of the game has shown them.

import { createHash } from "node:crypto";
import type { Genesis } from "../../../machine/src/genesis.ts";

const w = (m: Genesis, at: number) => (m.ram[at & 0xffff] << 8) | m.ram[(at + 1) & 0xffff];
const s = (m: Genesis, at: number) => (w(m, at) << 16) >> 16;

/** True when the display is on and at least one palette entry is not black. */
export function lit(m: Genesis): boolean {
  if ((m.vdp.reg[1] & 0x40) === 0) return false;
  for (let i = 0; i < 64; i++) if ((m.vdp.cram[i] & 0x0eee) !== 0) return true;
  return false;
}

export const FIELDS: Record<string, (m: Genesis) => number> = {
  /** Game mode index (public). */
  mode: (m) => w(m, 0xef00),
  /** Routine within the mode (public). */
  routine: (m) => w(m, 0xec20),
  /** Field map index and its second word (public). */
  map: (m) => w(m, 0xec28),
  map2: (m) => w(m, 0xec2a),
  /** Camera of the foreground layer, in pixels (public). */
  camx: (m) => s(m, 0xef94),
  camy: (m) => s(m, 0xef90),
  /** Number of windows open (public). */
  win: (m) => m.ram[0xec9a],
  /** The first field object's position on the map, in pixels (public). */
  x: (m) => s(m, 0xc030),
  y: (m) => s(m, 0xc034),
  /** The game's copy of the pad: held and newly pressed (public). */
  pad: (m) => m.ram[0xef02],
  lit: (m) => (lit(m) ? 1 : 0),
};

/** SHA-256 of work RAM and of video memory, for checking that a script still reaches a position. */
export function hashes(m: Genesis): { ram: string; vram: string } {
  const h = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
  return { ram: h(m.ram), vram: h(m.vdp.vram) };
}

/**
 * Mode, routine and map in one short string ("mode 12 routine 0 map 19"). Positions files keep it so
 * a sweep can tell that a script still reaches the same kind of screen, not only the same bytes:
 * after a change to the machine, old buttons can replay to a different moment of the game.
 */
export function where(m: Genesis): string {
  return `mode ${readField(m, "mode")} routine ${readField(m, "routine")} map ${readField(m, "map")}`;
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
