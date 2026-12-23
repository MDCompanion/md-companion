// From a trace of the verified cartridge (stage drawing is called at $1FA676). The draw call builds the list in work
// RAM. Its four loops test hardware X (screen X + 128) against 96 and 448. Only the private machine
// gets wider limits.
import { Genesis } from "../../machine/src/genesis.ts";
import { s16, u16 } from "../shared/bytes.ts";

const BUILD = 0x1fa676;
const RETURN = BUILD + 2;
const LAST = 0xe21c;
const TABLE = 0xe226;
const LIMIT = 80;
const TESTS = [0x1fb6d6, 0x1fb9b8, 0x1fbc76, 0x1fbe20];

function secondMachine(rom: Uint8Array): Genesis | null {
  if (rom.length !== 0x200000 || u16(rom, BUILD) !== 0x4e90) return null;
  const copy = new Uint8Array(rom);
  for (const p of TESTS) {
    if (u16(rom, p) !== 0x0c47 || u16(rom, p + 2) !== 96 || u16(rom, p + 6) !== 0x0c47 || u16(rom, p + 8) !== 448) return null;
    // Another 128 pixels each side. Keep signed coordinates, even outside the chip's nine bits.
    copy[p + 2] = 0xff;
    copy[p + 3] = 0xe0;
    copy[p + 8] = 2;
    copy[p + 9] = 0x40;
  }
  return new Genesis(copy);
}

function same(a: Uint8Array, i: number, b: Uint8Array, j: number): boolean {
  // The link byte changes as extra entries are inserted.
  return u16(a, i) === u16(b, j) && a[i + 2] === b[j + 2] && u16(a, i + 4) === u16(b, j + 4) && u16(a, i + 6) === u16(b, j + 6);
}

class Pieces {
  frame = -1;
  count = 0;
  readonly entries = new Int16Array(LIMIT * 4);
  private readonly own = new Uint8Array(LIMIT * 8);
  private length = 0;

  collect(m: Genesis, all: Uint8Array): void {
    this.count = 0;
    this.frame = m.frame;
    const last = u16(m.ram, LAST);
    const end = u16(all, LAST);
    if (last < TABLE || last > end || end >= TABLE + LIMIT * 8) return;
    let j = TABLE;
    for (let i = TABLE; i <= end; i += 8) {
      if (j <= last && same(all, i, m.ram, j)) {
        j += 8;
        continue;
      }
      const x = s16(all, i + 6) - 128;
      const size = all[i + 2];
      if (x < 320 && x + ((size >> 2) + 1) * 8 > 0) {
        this.count = 0;
        return;
      }
      const k = this.count++ * 4;
      this.entries[k] = x;
      this.entries[k + 1] = u16(all, i) - 128;
      this.entries[k + 2] = size;
      this.entries[k + 3] = u16(all, i + 4);
    }
    if (j <= last) this.count = 0;
    this.length = j - TABLE;
    this.own.set(m.ram.subarray(TABLE, j));
  }

  matches(m: Genesis): boolean {
    if (!this.count || this.frame + 1 !== m.frame) return false;
    const { reg, vram } = m.vdp;
    const base = (reg[5] & 126) << 9;
    for (let i = 0; i < this.length; i += 8) {
      if (!same(this.own, i, vram, base + i) || (vram[base + i + 3] & 127) !== (i + 8 === this.length ? 0 : (i >> 3) + 1)) return false;
    }
    return true;
  }
}

export class MarginSprites {
  private readonly lists = [new Pieces(), new Pieces()];
  enabled = false;
  constructor(m: Genesis) {
    const copy = secondMachine(m.rom);
    if (!copy) return;
    let built = false;
    m.onExec(BUILD, () => {
      built = false;
      if (!this.enabled) return;
      copy.ram.set(m.ram);
      const cpu = copy.cpu;
      cpu.restore(m.cpu.snapshot());
      for (let steps = 0; cpu.pc !== RETURN && !cpu.halted && steps < 60000; steps++) cpu.step();
      built = cpu.pc === RETURN;
    });
    m.onExec(RETURN, () => {
      if (built) this.lists[m.frame & 1].collect(m, copy.ram);
      built = false;
    });
  }

  // A build in frame n reaches video memory during vertical blanking in n+1.
  show(m: Genesis, entries: Int16Array): number {
    const list = this.lists[(m.frame + 1) & 1];
    if (!list.matches(m)) return 0;
    entries.set(list.entries);
    return list.count;
  }
}
