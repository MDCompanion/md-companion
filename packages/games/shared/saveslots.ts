// A game's own save slots, as the fog of war needs them (fog.ts `FogGame.slotEvent`). Pure; it only
// reads the machine (work RAM, the cartridge's save memory and its traffic counters).
//
// Shared by Phantasy Star III and II and Starflight's companion (its slot tags):
// each game's folder says where its slots are (`SlotLayout`), this file watches the traffic. A slot is an area of save memory holding pieces of
// work RAM. A burst is a run of consecutive frames with save-memory traffic; at most one event is
// told per burst:
//   - save: the burst wrote at least `saveWrites` bytes and a finished slot is within `near` data
//     bytes of work RAM; when the burst changed the bytes of one slot only, it must be that one;
//   - load: the burst read at least `loadReads` bytes and wrote none, and a finished slot is within
//     `near` of work RAM.
// When the game names the slot in work RAM (`named`), that slot is taken first if it qualifies.
// A game whose menus also read every slot without loading one (to list them) can cap a load's
// reads (`loadReadsMax`) and have the burst judged only once it has ended (`atBurstEnd`).

import type { Genesis } from "../../machine/src/genesis.ts";

/** A piece of a slot: work RAM address, offset in the slot's area, length. */
export type SlotPiece = readonly [ram: number, offset: number, length: number];

export interface SlotLayout {
  /** The game's slots: slot s is the area at s x `areaBytes` of save memory. */
  slots: number;
  areaBytes: number;
  /** What a slot holds of work RAM. */
  pieces: readonly SlotPiece[];
  /** True when the area of `slot` holds a finished save. */
  valid(battery: Uint8Array, slot: number): boolean;
  /** Most data bytes that may differ from work RAM for the slot still to be the one in work RAM. */
  near: number;
  /** Work RAM bytes not compared (the game rewrites them after a load). */
  ignored?: ReadonlySet<number>;
  /** Bytes written in a burst from which it may be a save. */
  saveWrites: number;
  /** Bytes read in a burst without writes from which it may be a load. */
  loadReads: number;
  /** The slot the game names in work RAM, if it keeps one there (-1 or out of range: none). */
  named?(ram: Uint8Array): number;
  /** Most bytes a burst may read and still be a load (default: no limit). */
  loadReadsMax?: number;
  /**
   * Judge a burst on its first quiet frame, with all of its traffic, instead of on the frame its
   * traffic first reaches `saveWrites` or `loadReads` (default false).
   */
  atBurstEnd?: boolean;
}

/** Bytes of a slot's data. */
export function dataBytes(layout: SlotLayout): number {
  return layout.pieces.reduce((n, p) => n + p[2], 0);
}

/** How many of slot `slot`'s data bytes differ from work RAM (the ignored bytes are not counted). */
export function slotDistance(layout: SlotLayout, battery: Uint8Array, ram: Uint8Array, slot: number): number {
  const at = slot * layout.areaBytes;
  const ignored = layout.ignored;
  let d = 0;
  for (const [r, off, len] of layout.pieces)
    for (let i = 0; i < len; i++) if (battery[at + off + i] !== ram[r + i] && !ignored?.has(r + i)) d++;
  return d;
}

/**
 * The finished slot nearest to work RAM, if no more than `near` bytes differ; else -1. `only`: the
 * slots that may be taken (all when absent). The slot the game names, when it qualifies, comes first.
 */
export function slotNearRam(layout: SlotLayout, battery: Uint8Array, ram: Uint8Array, only?: readonly number[]): number {
  const ok = (s: number) => s >= 0 && s < layout.slots && (!only || only.includes(s)) && layout.valid(battery, s);
  if (layout.named) {
    const n = layout.named(ram);
    if (ok(n) && slotDistance(layout, battery, ram, n) <= layout.near) return n;
  }
  let best = -1;
  let bestD = layout.near + 1;
  for (let s = 0; s < layout.slots; s++) {
    if (!ok(s)) continue;
    const d = slotDistance(layout, battery, ram, s);
    if (d < bestD) {
      best = s;
      bestD = d;
    }
  }
  return best;
}

/** A slot's data as save memory holds it, in the pieces' order (the key of the fog's snapshot). */
export function slotData(layout: SlotLayout, battery: Uint8Array, slot: number): Uint8Array {
  const out = new Uint8Array(dataBytes(layout));
  const at = slot * layout.areaBytes;
  let o = 0;
  for (const [, off, len] of layout.pieces) {
    out.set(battery.subarray(at + off, at + off + len), o);
    o += len;
  }
  return out;
}

/** Watches save-memory traffic frame by frame and says when the game's own save or load of a slot has finished. */
export class SaveSlotWatcher {
  private readonly machine: Genesis;
  private readonly layout: SlotLayout;
  private lastFrame = -2;
  private writes = 0;
  private reads = 0;
  private done = false;
  /** Save memory as it was before the burst under way (taken after the last quiet frame). */
  private before: Uint8Array | null = null;

  constructor(machine: Genesis, layout: SlotLayout) {
    this.machine = machine;
    this.layout = layout;
  }

  slotEvent(writes: number, reads: number): { kind: "save" | "load"; slot: number } | null {
    const m = this.machine;
    const L = this.layout;
    const continued = m.frame === this.lastFrame + 1;
    this.lastFrame = m.frame;
    const battery = m.battery;
    if (!battery) return null;
    const quiet = writes === 0 && reads === 0;
    // A burst judged at its end: the first quiet frame after it, before it is forgotten.
    const ended = L.atBurstEnd && continued && quiet && !this.done && (this.writes || this.reads) ? this.judge() : null;
    if (!continued || quiet) {
      // After a jump in time the burst under way (if any) is not known: it starts again here.
      if (!continued || this.writes || this.reads || !this.before) this.before = battery.slice();
      this.writes = 0;
      this.reads = 0;
      this.done = false;
    }
    if (quiet) return ended;
    this.writes += writes;
    this.reads += reads;
    if (this.done || L.atBurstEnd) return null;
    return this.judge();
  }

  /** The burst so far: a save or a load of one slot, or null. */
  private judge(): { kind: "save" | "load"; slot: number } | null {
    const m = this.machine;
    const L = this.layout;
    const battery = m.battery;
    if (!battery) return null;
    const save = this.writes >= L.saveWrites;
    const load = this.writes === 0 && this.reads >= L.loadReads && this.reads <= (L.loadReadsMax ?? Infinity);
    if (!save && !load) return null;
    let only: number[] | undefined;
    if (save && this.before) {
      const changed: number[] = [];
      for (let s = 0; s < L.slots; s++) {
        const at = s * L.areaBytes;
        for (let i = at; i < at + L.areaBytes; i++) {
          if (battery[i] !== this.before[i]) {
            changed.push(s);
            break;
          }
        }
      }
      if (changed.length === 1) only = changed;
    }
    const slot = slotNearRam(L, battery, m.ram, only);
    if (slot < 0) return null;
    this.done = true;
    return { kind: save ? "save" : "load", slot };
  }

  /** Not used (slotEvent decides); kept for the shared interface. */
  slotInRam(): number {
    return -1;
  }

  slotBytes(slot: number): Uint8Array {
    return slotData(this.layout, this.machine.battery!, slot);
  }
}
