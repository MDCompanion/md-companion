// The portability seam: everything that can supply a game's memory implements this (our own
// runtime in the page, NativeSource, is the only one). A companion only ever sees bytes and frame numbers.

export const WORK_RAM_BASE = 0xff0000;
export const WORK_RAM_SIZE = 0x10000;

export interface SourceStatus {
  connected: boolean;
  /** Short transport name, e.g. "native". */
  transport: string;
  /** Free-text detail for diagnostics; never game content. */
  detail: string;
}

export type SnapshotCallback = (frame: number, ram: Uint8Array) => void;

/**
 * Something reported at the instant it happened, between snapshots. The kinds every source of
 * our own runtime sends (feed.ts, and sources/native.ts for "shot"):
 *   kind "campaign": which playthrough is being played; fields: id (empty at the title screen)
 *   kind "jump":     the machine was put back to another moment (a saved state loaded, or the
 *                    player rewound); the next snapshot is a discontinuity
 *   kind "shot":     a picture of the screen that was asked for has been written
 * A game module adds its own kinds (for example a line of text caught as it is printed).
 */
export interface HookEvent {
  frame: number;
  kind: string;
  fields: Record<string, string>;
  data: Uint8Array;
}
export type HookCallback = (event: HookEvent) => void;

export interface MemorySource {
  /** Called with a full 64 KB copy of 68K work RAM ($FF0000-$FFFFFF), big-endian byte order. */
  onSnapshot(cb: SnapshotCallback): void;
  onHook?(cb: HookCallback): void;
  status(): SourceStatus;
}

/** Big-endian accessors over a work-RAM snapshot, addressed by 68K bus address. */
export class RamView {
  readonly ram: Uint8Array;
  constructor(ram: Uint8Array) {
    if (ram.length !== WORK_RAM_SIZE) throw new Error(`Work RAM snapshot must be ${WORK_RAM_SIZE} bytes, got ${ram.length}.`);
    this.ram = ram;
  }
  private off(addr: number): number {
    // Accept full ($FFxxxx), sign-extended short ($FFFFxxxx) and bare 16-bit offsets.
    return addr & 0xffff;
  }
  u8(addr: number): number {
    return this.ram[this.off(addr)];
  }
  u16(addr: number): number {
    const o = this.off(addr);
    return (this.ram[o] << 8) | this.ram[(o + 1) & 0xffff];
  }
  s16(addr: number): number {
    const v = this.u16(addr);
    return v & 0x8000 ? v - 0x10000 : v;
  }
  u32(addr: number): number {
    return ((this.u16(addr) << 16) | this.u16(addr + 2)) >>> 0;
  }
  bytes(addr: number, len: number): Uint8Array {
    const o = this.off(addr);
    return this.ram.slice(o, o + len);
  }
}
