// At $9B54 the game visits up to 40 records at $FFB1B6, 58 bytes each.
// Most handlers update an actor and then discard its sprite. Some, including
// the spider, stop before even updating it. Repeat just that pass on a private
// machine so an offscreen actor can be drawn without advancing its live state.
import { Genesis } from "../../machine/src/genesis.ts";
import { u16, s16 } from "../shared/bytes.ts";

export const ACTOR_PASS = 0x9b54;
const LIMITS = [0xaa2c, 0xab54, 0xabfc, 0xacc0, 0xae86, 0xb0c2, 0xb216, 0xb332, 0xb452, 0xb708, 0xb86c, 0xb9ec, 0xbb0c, 0xbbd6, 0xbce2];

// The signed tests after subtracting the camera: x < -width, x >= 320.
// Leave the separate sound test at $BA5A alone. Refuse unfamiliar code.
function actorRom(rom: Uint8Array): Uint8Array | null {
  if (rom.length !== 0x80000 || u16(rom, ACTOR_PASS) !== 0x45f9) return null;
  const copy = new Uint8Array(rom);
  for (const at of LIMITS) {
    if (
      u16(rom, at - 2) !== 0x8044 ||
      u16(rom, at) !== 0xb07c ||
      s16(rom, at + 2) >= 0 ||
      rom[at + 4] !== 0x6d ||
      u16(rom, at + 6) !== 0xb07c ||
      u16(rom, at + 8) !== 320 ||
      rom[at + 10] !== 0x6c
    )
      return null;
    // Widen both comparisons on this copy. Keep the game's branch distances.
    copy[at + 2] = 0x80;
    copy[at + 3] = 0;
    copy[at + 8] = 0x7f;
    copy[at + 9] = 0xff;
  }
  return copy;
}

export class ActorPass {
  private readonly scratch: Genesis | null;
  readonly entries = new Int16Array(4 * 160);
  count = 0;
  area = -1;
  camera = 0;
  constructor(rom: Uint8Array) {
    const copy = actorRom(rom);
    this.scratch = copy ? new Genesis(copy) : null;
  }
  draw(live: Genesis): void {
    this.count = 0;
    const scratch = this.scratch;
    if (!scratch) return;
    const { cpu, ram } = scratch;
    ram.set(live.ram);
    cpu.setSR(0x2700);
    cpu.r.set(live.cpu.r);
    const sp = cpu.r[15] & 0xffff;
    if (sp > 0xfffc) return;
    ram.fill(0, sp, sp + 4);
    cpu.pc = ACTOR_PASS;
    this.area = u16(ram, 0x80c2);
    this.camera = u16(ram, 0x8044);
    // Read each piece before link truncation or coordinate wrap. Redirect
    // every scratch write to the first slot to keep long webs in bounds.
    let n = 0;
    for (let step = 0; step < 40000 && !cpu.halted; step++) {
      if (cpu.pc === 0) {
        this.count = n;
        return;
      }
      if (cpu.pc === 0x2388) {
        ram[0x8028] = ram[0x8029] = 0xff;
        ram[0x802a] = 0xcc;
        ram[0x802b] = 0xca;
      } else if (cpu.pc === 0x23b8) {
        if (4 * n >= this.entries.length) return;
        this.entries[n * 4] = s16(ram, 0xccd0) - 128;
        this.entries[n * 4 + 1] = s16(ram, 0xccca) - 128;
        this.entries[n * 4 + 2] = ram[0xcccc];
        this.entries[n * 4 + 3] = u16(ram, 0xccce);
        n++;
      }
      cpu.step();
    }
  }

  append(out: Int16Array, n: number, area: number, camera: number): number {
    if (this.area !== area || this.camera !== camera) return n;
    for (let i = 0; i < this.count; i++) {
      const at = i * 4,
        x = this.entries[at],
        width = 8 * (1 + ((this.entries[at + 2] >> 2) & 3));
      if ((x >= 0 && x + width <= 320) || 4 * n >= out.length) continue;
      out.set(this.entries.subarray(at, at + 4), 4 * n++);
    }
    return n;
  }
}
