// Sprites of Sonic objects that sit outside the console's picture. Pure. Reads work RAM,
// the ROM's mappings and video memory.
//
// The record and the mapping piece are the ones BuildSprites uses (sonicretro/s1disasm, branch
// AS, `_inc/BuildSprites.asm`, checked against the sprite table): $40 bytes, render flags at +1
// (bit 0 mirrored, bit 1 flipped, bit 2 playfield coordinates, bit 7 the game drew it), art word at
// +2, mappings long at +4, x word at +8, y word at +$C, priority at +$18, frame at +$1A. A frame is
// a word offset from the mappings, then a count, then 5 bytes a piece (y, size, art word, x). The
// art word is added to the object's art word. Render bit 5 means the mappings address is that one
// piece, not a frame table. Screen-coordinate objects (bit 2 clear: the status display) are left
// where the console drew them.
//
// Only an object the game did not draw this frame is added, and only a piece that lies wholly
// outside the console's picture and whose tiles are already in video memory.

import type { Genesis } from "../../machine/src/genesis.ts";
import { s16, u16 as w16, u32 as longAt } from "./bytes.ts";

const SCREEN_W = 320;
const SCREEN_H = 224;

export interface ObjectTable {
  /** Work RAM address of the first record (low 16 bits). */
  base: number;
  count: number;
  stride: number;
  /** Work RAM addresses of the camera's x and y words. Sonic 2's sprite builder uses the camera copy, not the camera itself. */
  cameraX: number;
  cameraY: number;
  /**
   * "s1": a byte count, then 5 bytes a piece (y, size, art word, x byte).
   * "s2": a word count, then 8 bytes a piece (y, size, art word, two skipped bytes, x word).
   * "s3": a word count, then 6 bytes a piece (y, size, art word, x word).
   * Absent means "s1".
   */
  pieces?: "s1" | "s2" | "s3";
  /**
   * When this render bit is set, the mappings address is one piece, not a frame table.
   * Sonic 1 uses bit 5 (s1disasm `sprite_rawmappings_bit`). Sonic 3 & Knuckles uses the same bit
   * (skdisasm `render_flags` bit 5).
   */
  rawBit?: number;
  /**
   * Where the fields sit. Absent means the Sonic 1 places: render +1, art +2, mappings +4,
   * x +8, y +$C, priority byte +$18, frame +$1A, id byte +0. Sonic 3 & Knuckles sets its own
   * (skdisasm sonic3k.constants.asm).
   */
  renderAt?: number;
  artAt?: number;
  mapAt?: number;
  xAt?: number;
  yAt?: number;
  frameAt?: number;
  priorityAt?: number;
  /** 2 reads the priority as a word. Absent reads one byte. */
  priorityBytes?: number;
  idAt?: number;
  /** How many bytes the id is. Absent reads one. */
  idBytes?: number;
  /** Object ids whose on-screen pieces did not match the sprite table, so they are not drawn. */
  omit?: number[];
  /** True for an object the game keeps but does not show now; its "drawn" bit is stale, so it would linger in the margins. */
  hidden?: (ram: Uint8Array, id: number) => boolean;
}

export interface ObjectDraw {
  /** Sprites written into the destination (four numbers each). */
  count: number;
  /** Sprites drawn outside the picture, by the object's id byte. */
  drawn: Map<number, number>;
  /** Objects not drawn, by id, and why. */
  left: { id: number; why: string }[];
}

const s8 = (v: number) => (v << 24) >> 24;

const NO_MAP = "mappings are not in the ROM or in work RAM";
const NO_ART = "art is not in video memory";
const CROSSES = "the piece crosses into the console picture";
const SCREEN = "screen coordinates; the console already places it";
const OMIT = "its on-screen pieces do not match the sprite table";

interface Places {
  render: number;
  art: number;
  map: number;
  x: number;
  y: number;
  frame: number;
  priority: number;
  priorityWord: boolean;
  idAt: number;
  idBytes: number;
  kind: "s1" | "s2" | "s3";
}

/** Field places. The defaults are the Sonic 1 record. */
function places(table: ObjectTable): Places {
  return {
    render: table.renderAt ?? 1,
    art: table.artAt ?? 2,
    map: table.mapAt ?? 4,
    x: table.xAt ?? 8,
    y: table.yAt ?? 0x0c,
    frame: table.frameAt ?? 0x1a,
    priority: table.priorityAt ?? 0x18,
    priorityWord: (table.priorityBytes ?? 1) === 2,
    idAt: table.idAt ?? 0,
    idBytes: table.idBytes ?? 1,
    kind: table.pieces ?? "s1",
  };
}

function idOf(ram: Uint8Array, base: number, p: Places): number {
  let v = 0;
  for (let i = 0; i < p.idBytes; i++) v = (v << 8) | ram[base + p.idAt + i];
  return v >>> 0;
}

function priorityOf(ram: Uint8Array, base: number, p: Places): number {
  return p.priorityWord ? w16(ram, base + p.priority) : ram[base + p.priority];
}

/** The pieces of one object. `raw` means the mappings address is the piece itself. */
function objectPieces(
  mem: Uint8Array,
  at: number,
  frame: number,
  art: number,
  objX: number,
  objY: number,
  render: number,
  kind: "s1" | "s2" | "s3",
  raw: boolean,
): { x: number; y: number; size: number; attr: number }[] | null {
  let map = at;
  let count = 1;
  const step = kind === "s1" ? 5 : kind === "s3" ? 6 : 8;
  if (!raw) {
    if (at + frame * 2 + 1 >= mem.length) return null;
    map = at + s16(mem, at + frame * 2);
    if (map < 0 || map >= mem.length) return null;
    count = kind === "s1" ? mem[map] : w16(mem, map);
    map += kind === "s1" ? 1 : 2;
    if (count === 0 || count > 16 || map + count * step > mem.length) return null;
  } else if (map + step > mem.length) return null;
  const xflip = (render & 0x01) !== 0;
  const yflip = (render & 0x02) !== 0;
  const out: { x: number; y: number; size: number; attr: number }[] = [];
  for (let i = 0; i < count; i++) {
    const size = mem[map + 1];
    const pw = ((size << 1) & 0x18) + 8;
    const ph = ((size << 3) & 0x18) + 8;
    let dy = s8(mem[map]);
    let dx = kind === "s1" ? s8(mem[map + 4]) : s16(mem, map + (kind === "s3" ? 4 : 6));
    if (yflip) dy = -dy - ph;
    if (xflip) dx = -dx - pw;
    let attr = (w16(mem, map + 2) + art) & 0xffff;
    if (xflip) attr ^= 0x0800;
    if (yflip) attr ^= 0x1000;
    map += step;
    out.push({ x: objX + dx, y: objY + dy, size, attr });
  }
  return out;
}

/** The pieces of the object whose record is at `base`, from the camera's top left; null when its mappings cannot be read. */
function piecesAt(machine: Genesis, table: ObjectTable, p: Places, base: number, render: number, camX: number, camY: number) {
  const ram = machine.ram;
  const found = source(machine.rom, ram, longAt(ram, base + p.map));
  if (!found) return null;
  const raw = table.rawBit !== undefined && (render & table.rawBit) !== 0;
  return objectPieces(
    found.mem,
    found.at,
    ram[base + p.frame],
    w16(ram, base + p.art),
    s16(ram, base + p.x) - camX,
    s16(ram, base + p.y) - camY,
    render,
    p.kind,
    raw,
  );
}

function source(rom: Uint8Array, ram: Uint8Array, addr: number): { mem: Uint8Array; at: number } | null {
  const a = addr >>> 0;
  if (a >= 0x200 && a < rom.length) return { mem: rom, at: a };
  if ((a & 0xffff0000) === 0xff0000) return { mem: ram, at: a & 0xffff };
  return null;
}

function artLoaded(vram: Uint8Array, attr: number, size: number): boolean {
  const cellsH = ((size >> 2) & 3) + 1;
  const cellsV = (size & 3) + 1;
  let tile = attr & 0x7ff;
  for (let col = 0; col < cellsH; col++) {
    for (let row = 0; row < cellsV; row++) {
      const at = ((tile + row) & 0x7ff) << 5;
      for (let b = 0; b < 32; b++) if (vram[at + b]) return true;
    }
    tile += cellsV;
  }
  return false;
}

interface Pending {
  id: number;
  priority: number;
  x: number;
  y: number;
  size: number;
  attr: number;
}

/**
 * Writes sprites that lie wholly outside the console picture into `dest` (x, y from the
 * picture's top left, the size byte, the attribute word). Front-most first.
 */
export function drawFarObjects(machine: Genesis, table: ObjectTable, dest: Int16Array): ObjectDraw {
  const ram = machine.ram;
  const vram = machine.vdp.vram;
  const camX = s16(ram, table.cameraX);
  const camY = s16(ram, table.cameraY);
  const p = places(table);
  const drawn = new Map<number, number>();
  const left: { id: number; why: string }[] = [];
  const pending: Pending[] = [];
  const cap = dest.length >> 2;
  for (let n = 0; n < table.count; n++) {
    const base = (table.base + n * table.stride) & 0xffff;
    const id = idOf(ram, base, p);
    if (id === 0) continue;
    const render = ram[base + p.render];
    if ((render & 0x04) === 0) {
      left.push({ id, why: SCREEN });
      continue;
    }
    if (render & 0x80) continue; // the game drew it; its sprites are already in the table
    if (p.kind !== "s1" && render & 0x40) {
      left.push({ id, why: "several sprites, each at its own position" });
      continue;
    }
    if (table.hidden?.(ram, id)) {
      left.push({ id, why: "the game does not show it now" });
      continue;
    }
    if (table.omit?.includes(id)) {
      left.push({ id, why: OMIT });
      continue;
    }
    const parts = piecesAt(machine, table, p, base, render, camX, camY);
    if (!parts) {
      left.push({ id, why: NO_MAP });
      continue;
    }
    const priority = priorityOf(ram, base, p);
    let any = false;
    let blank = false;
    let cross = false;
    for (const part of parts) {
      const cellsH = ((part.size >> 2) & 3) + 1;
      const cellsV = (part.size & 3) + 1;
      if (part.x + cellsH * 8 > 0 && part.y + cellsV * 8 > 0 && part.x < SCREEN_W && part.y < SCREEN_H) {
        cross = true;
        continue;
      }
      if (!artLoaded(vram, part.attr, part.size)) {
        blank = true;
        continue;
      }
      pending.push({ id, priority, x: part.x, y: part.y, size: part.size, attr: part.attr });
      any = true;
    }
    if (!any && blank) left.push({ id, why: NO_ART });
    else if (!any && cross) left.push({ id, why: CROSSES });
  }
  pending.sort((a, b) => a.priority - b.priority);
  const keep = Math.min(pending.length, cap);
  for (let i = 0; i < keep; i++) {
    const p = pending[i];
    const at = i << 2;
    dest[at] = p.x;
    dest[at + 1] = p.y;
    dest[at + 2] = p.size;
    dest[at + 3] = p.attr;
    drawn.set(p.id, (drawn.get(p.id) ?? 0) + 1);
  }
  return { count: keep, drawn, left };
}

/** Every piece of one object, in video-chip coordinates (128 is the picture's top left), for checking against the sprite table. */
export interface TablePiece {
  id: number;
  y: number;
  x: number;
  size: number;
  attr: number;
}

/**
 * The pieces BuildSprites would write for the objects it did draw (render bit 7).
 * `camX` and `camY` are the camera the game subtracted. Used to confirm the decoder.
 */
export function drawnPieces(machine: Genesis, table: ObjectTable, camX: number, camY: number): TablePiece[] {
  const ram = machine.ram;
  const p = places(table);
  const out: TablePiece[] = [];
  for (let n = 0; n < table.count; n++) {
    const base = (table.base + n * table.stride) & 0xffff;
    const id = idOf(ram, base, p);
    const render = ram[base + p.render];
    if (id === 0 || (render & 0x04) === 0 || (render & 0x80) === 0 || (p.kind !== "s1" && render & 0x40)) continue;
    for (const part of piecesAt(machine, table, p, base, render, camX, camY) ?? []) {
      // The sprite builder keeps X in 9 bits and writes 1 instead of 0, so a sprite is never masked.
      let x = (part.x + 128) & 0x1ff;
      if (x === 0) x = 1;
      out.push({ id, y: (part.y + 128) & 0x3ff, x, size: part.size & 0x0f, attr: part.attr });
    }
  }
  return out;
}
