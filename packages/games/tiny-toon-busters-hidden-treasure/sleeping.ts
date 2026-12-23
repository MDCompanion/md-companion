// The cartridge's placement lists and first poses. The dispatchers are at
// $E97C and $112CE. The first picture is cached, and the game's own placement
// flag decides when to stop showing it.
import { u16, s16 } from "../shared/bytes.ts";
import { scratchCpu } from "../shared/scratchcpu.ts";

export interface Placement {
  x: number;
  y: number;
  kind: number;
  index: number;
  pose?: Pose[] | null;
}

interface Pose {
  frame: number;
  attr: number;
  dx: number;
  dy: number;
}

export function placements(rom: Uint8Array, round: number): Placement[] {
  const result: Placement[] = [];
  if (round < 0 || round >= 40) return result;
  const base = 0x2b3cc + u16(rom, 0x2b3cc + 2 * round);
  // $143A6: the first word skips the whole camera index, not a fixed header.
  let p = base + u16(rom, base);
  for (let index = 0; index < 511 && p + 6 <= rom.length && u16(rom, p) !== 65535; index++, p += 6)
    result.push({ x: u16(rom, p), y: u16(rom, p + 2), kind: u16(rom, p + 4), index });
  return result;
}

// Ask just the object's initializer and animation reader for the first
// mapping. All inputs below go into private scratch space. No game state,
// video ports or controller are attached to this CPU.
export function firstPose(rom: Uint8Array, ram: Uint8Array, item: Placement, cell: (x: number, y: number) => number): Pose[] | null {
  const { kind, x, y } = item;
  const { cpu, bytes, ok } = scratchCpu(rom);
  const view = new DataView(bytes.buffer);
  const set = (at: number, value: number) => view.setUint16(at, value);
  // $14534-$145B8: two pools, selected by bit 12. Use the first slot
  // and a local origin that keeps the object's anchor inside the cull box.
  const second = (kind & 0x1000) !== 0;
  const slot = second ? 0x800 : 0x200;
  const p = 0xa000 + slot;
  const cx = (x & 0xfff0) - 192,
    cy = (y & 0xfff0) - 112;
  set(0xf700, cx);
  set(0xf708, cy);
  set(0xf940, u16(ram, 0xf940));
  // In rounds other than 24 a timed platform waits for one of the
  // two switches tested at $13E7A and $13E84.
  if ((kind & 0x10ff) === 0x1069) bytes[kind & 0x100 ? 0xbcdf : 0xbcd1] = 1;
  bytes.set(ram.subarray(0xc000, 0xc800), 0xc000);
  // $10848 starts the crossing actor only on its own row. Its first
  // visible x is screen-relative ($10852-$10864), so use the placement's
  // x for the still picture, until the real actor enters from the edge.
  // $106C6 starts another at horizontal distance 32, 48 above
  // the approach row. Align the first frame with its placement.
  if (kind === 0x41) {
    set(0xa002, 320 - 32);
    set(0xa006, 240 + 48);
  }
  if (kind === 0x43) set(0xa006, 240);
  // Two proximity gates in the initializer. $F7FE needs a horizontal
  // separation of at most 64, $14036 a vertical separation of at least
  // 256. Decode at the boundary in scratch coordinates.
  if ((kind & 0x10ff) === 0x1b) set(0xa002, 320 - 64);
  if (kind === 0x186d) set(0xa006, 240 - 256);
  set(p + 2, 320);
  set(p + 6, 240);
  set(p + 0x12, 3);
  set(p + 0x1a, (kind >> 1) & 0x7f80);
  set(p + 0x24, (kind & 255) * 2);
  set(p + 0x28, item.index);
  set(p + 0x2c, 512 + 32 * (x & 15));
  set(p + 0x2e, 416 + 32 * (y & 15));
  cpu.r[14] = -0x6000;
  // $E716 can give a parent several more slots (for instance $1207C).
  // Run those handlers too, in pool order, before taking the first pose.
  let current = slot;
  let tile = 0;
  function begin() {
    const back = current >= 0x800;
    cpu.r[13] = back ? 0x11348 : 0xe9c0;
    cpu.r[12] = back ? 0xfc0 : 0x800;
    cpu.r[7] = current;
    cpu.r[15] = -256;
    cpu.pc = back ? 0x112ce : 0xe97c;
  }
  begin();
  const result: Pose[] = [];
  for (let step = 0, pass = 0; step < 8192 && ok(); step++) {
    if (cpu.pc === (current >= 0x800 ? 0x112ea : 0xe99a)) {
      const at = 0xa000 + current,
        frame = u16(bytes, at);
      if (frame && u16(bytes, at + 0x24)) {
        result.push({ frame, attr: u16(bytes, at + 0x12), dx: kind === 0x43 ? 0 : s16(bytes, at + 2) - 320, dy: s16(bytes, at + 6) - 240 });
      }
      do current += 64;
      while (current < 0xfc0 && !u16(bytes, 0xa024 + current));
      if (current >= 0xfc0) {
        if (result.length) return result;
        if (++pass >= 8 || !u16(bytes, p + 0x24)) return null;
        // $13EB6-$13ED4: the timed platform selects its mapping in
        // the visible third of its cycle.
        if ((kind & 0x10ff) === 0x1069) set(0xbccc, (0x55 - u16(bytes, p + 0x30)) & 255);
        // $E094 allocates in the earlier pool. Those children
        // first get their turn on the next pass.
        current = 0x200;
        while (current < slot && !u16(bytes, 0xa024 + current)) current += 64;
      }
      begin();
      continue;
    }
    // $87DC tests the ground under a sprite by reading plane A. Supply
    // the same cell from the complete layout instead of the wrapping page.
    if (cpu.pc === 0x87dc) tile = cell(((cpu.r[1] >> 16) + cx - 128) >> 3, ((cpu.r[0] >> 16) + cy - 128) >> 3);
    if (cpu.pc === 0x8812) {
      cpu.r[2] = (cpu.r[2] & ~65535) | tile;
      cpu.pc = 0x8818;
      cpu.n = tile >> 15;
      cpu.z = Number(tile === 0);
      continue;
    }
    // A sound request has no bearing on the pose. Return at the
    // routine's own RTS, after skipping its queue writes.
    if (cpu.pc === 0x4a0) cpu.pc = 0x4be;
    cpu.step();
  }
  return null;
}

export class WaitingObjects {
  private round = -1;
  private items: Placement[] = [];
  each(
    rom: Uint8Array,
    ram: Uint8Array,
    width: number,
    height: number,
    cell: (x: number, y: number) => number,
    draw: (pose: Pose, x: number, y: number) => void,
  ) {
    const round = u16(ram, 0xf940);
    if (this.round !== round) {
      this.round = round;
      this.items = placements(rom, round);
    }
    // The live draw list uses the pending camera ($AED4), one frame
    // ahead of the displayed scroll. Keep the same origin on handover.
    const cx = u16(ram, 0xbcbe),
      cy = u16(ram, 0xbcc2);
    const left = -((width - 320) >> 1),
      top = -((height - 224) >> 1);
    for (const item of this.items) {
      // $14524/$1452E claim a placement. $DFAE/$E2F6 release it for
      // distance. A collected carrot stays claimed even without a slot.
      if (ram[0xba8d + item.index] & 1) continue;
      const x = (item.x & 0xfff0) - cx,
        y = (item.y & 0xfff0) - cy;
      const padX = 128 + 16 * (item.x & 15),
        padY = 128 + 16 * (item.y & 15);
      if (x < left - padX || x >= left + width + padX || y < top - padY || y >= top + height + padY) continue;
      if (item.pose === undefined) item.pose = firstPose(rom, ram, item, cell);
      if (item.pose) for (const part of item.pose) draw(part, x + part.dx, y + part.dy);
    }
  }
}
