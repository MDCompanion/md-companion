// Starflight's watchers for the companion: what this game adds to the report a running machine sends a
// companion. Pure, so it runs in the browser page (packages/player) and in the tools alike.
//
// The playthrough tag, "campaign" and "jump" events are the companion
// kit's (packages/companion-kit/src/feed.ts), as in every game; what is left here is the game's own:
//
//   kind "wrap":   one line of message text was prepared for display. fields: start, next
//                  (addresses, hex), flags (hex), stack (eight hex longs, comma-separated);
//                  data: the line's characters
//   kind "print":  a string is about to be drawn at a screen position (not sent for wrapped
//                  lines). fields: pos (video-memory address), ptr, caller (hex); data: the string
//   kind "layout": a fixed screen layout is about to be drawn. fields: script, caller (hex)
//   kind "vram":   one of the two text planes changed (looked at every sixth frame, not while the
//                  feed holds events back). fields: plane ("0" or "1"); data: its bytes
//   kind "save_slot": the game wrote one of its two save slots, or read one back to start from
//                  it (from the title menu). fields: slot ("0" or "1"), op ("saved" or "loaded").
//                  The player ties slots to playthroughs with this (its feed's `adopt`).
//
// The characters and planes are game content: whoever receives them keeps them under local/ only.
// The core (core/session/tracker.ts) turns these and work-RAM snapshots into the log's events.

import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { SaveSlotWatcher, type SlotLayout } from "../shared/saveslots.ts";
import { gameStyleWatch } from "../shared/gamestyle.ts";
import { starflightStyle } from "./gamestyle.ts";
import { fontBase } from "./menus.ts";
import { REV01, addressesOf } from "./addresses.ts";
import { bytes } from "../shared/relocate.ts";

const VRAM_PLANES = [0x0000, 0x2000];
const VRAM_PLANE_BYTES = 28 * 128;
const VRAM_EVERY = 6;

// The game's three text routines, found by their first bytes so no address table is needed.
const SIG_WRAP = bytes("48e7e060244843f8899e42414242");
const SIG_WRAP_EXIT = bytes("4cdf06074e75");
const SIG_LAYOUT = bytes("40e746fc27001018b03c00ff");
const SIG_PRINT = bytes("48e7e08046fc27004eb8");
const WRAP_EXIT_OFFSET = 0x5e;

function find(rom: Uint8Array, sig: number[], from = 0): number {
  const last = rom.length - sig.length;
  outer: for (let i = from; i <= last; i++) {
    for (let j = 0; j < sig.length; j++) if (rom[i + j] !== sig[j]) continue outer;
    return i;
  }
  return -1;
}

const hex = (v: number) => (v >>> 0).toString(16).toUpperCase();

/**
 * The game's two save slots: slot s is the 4,096 bytes of save memory from s x
 * $1000 (odd bytes from $200001 + s x $2000), a block of 2,048 bytes written twice. The game packs a
 * slot in work RAM at $FFBC96 (checksum word, then the table's ranges, the mark $1234 at block offset
 * $7B0) and copies it to or from save memory whole, so that block is what a slot is compared with.
 * Measured in the running game: a save reads one copy (2,048 bytes) and writes two (4,096) in three
 * frames; a load reads one copy in one frame; the title menu reads all four copies (about 8,200 bytes)
 * to list the games, and at start-up the game reads and rewrites save memory on the title (bytes
 * unchanged), so loads are capped below two copies and judged when the burst has ended, and saves on
 * the title are not saves.
 */
export const SLOT_LAYOUT: SlotLayout = slotLayout(REV01.ram.SLOT_BLOCK);
/** The layout with the block where the given revision packs it (addresses.ts SLOT_BLOCK). */
export function slotLayout(block: number): SlotLayout {
  return {
    slots: 2,
    areaBytes: 0x1000,
    pieces: [[block, 0, 0x800]],
    valid: (battery, slot) => battery[slot * 0x1000 + 0x7b0] === 0x12 && battery[slot * 0x1000 + 0x7b1] === 0x34,
    near: 16,
    saveWrites: 0x800,
    loadReads: 0x800,
    loadReadsMax: 0xfff,
    atBurstEnd: true,
  };
}

/** Frames after leaving the title within which a slot read counts as loading it (the game loads only from the title menu). */
const LOAD_WINDOW = 240;

export interface StarflightWatch extends GameWatch {
  /** Where each text routine was found in the ROM (-1 when not found). */
  readonly hooks: { wrap: number; wrapExit: number; layout: number; print: number };
}

export function watch(machine: Genesis, feed: WatchFeed): StarflightWatch {
  const rom = machine.rom;
  const { LINE_BUFFER, TEXT_FLAGS, LOCATION_CLASS, SLOT_BLOCK } = addressesOf(rom).ram;
  const hooks = { wrap: -1, wrapExit: -1, layout: -1, print: -1 };
  let pendingStart: number | null = null;
  let pendingStack = "";
  const vramLast: (Uint8Array | null)[] = [null, null];

  const long = (addr: number): number => {
    const ram = machine.ram;
    const a = addr & 0xffff;
    return ((ram[a] << 24) | (ram[(a + 1) & 0xffff] << 16) | (ram[(a + 2) & 0xffff] << 8) | ram[(a + 3) & 0xffff]) >>> 0;
  };

  const wrapIn = () => {
    const cpu = machine.cpu;
    pendingStart = cpu.r[8] >>> 0;
    const parts: string[] = [];
    for (let i = 0; i < 8; i++) parts.push(hex(long(cpu.r[15] + i * 4)));
    pendingStack = parts.join(",");
  };
  const wrapOut = () => {
    if (pendingStart === null) return;
    const ram = machine.ram;
    const chars: number[] = [];
    while (chars.length < 80) {
      const b = ram[LINE_BUFFER + chars.length];
      if (b === 0xff) break;
      chars.push(b);
    }
    feed.push("wrap", { start: hex(pendingStart), next: hex(machine.cpu.r[8]), flags: hex(ram[TEXT_FLAGS]), stack: pendingStack }, chars);
    pendingStart = null;
  };
  const layout = () => {
    const cpu = machine.cpu;
    feed.push("layout", { script: hex(cpu.r[8]), caller: hex(long(cpu.r[15])) });
  };
  const print = () => {
    const m = machine;
    const a0 = m.cpu.r[8] & 0xffffff;
    // Lines printed from the line buffer were already reported by the wrap hook.
    if (a0 === 0xff0000 + LINE_BUFFER) return;
    const chars: number[] = [];
    while (chars.length < 60) {
      const a = a0 + chars.length;
      const b = a >= 0xe00000 ? m.ram[a & 0xffff] : a < m.rom.length ? m.rom[a] : 0xff;
      if (b === 0xff) break;
      chars.push(b);
    }
    if (!chars.length) return;
    feed.push("print", { pos: hex(m.cpu.r[0] & 0xffff), ptr: hex(a0), caller: hex(long(m.cpu.r[15])) }, chars);
  };

  const wrap = find(rom, SIG_WRAP);
  if (wrap >= 0 && find(rom, SIG_WRAP_EXIT, wrap + WRAP_EXIT_OFFSET) === wrap + WRAP_EXIT_OFFSET) {
    hooks.wrap = wrap;
    hooks.wrapExit = wrap + WRAP_EXIT_OFFSET;
    machine.onExec(wrap, wrapIn);
    machine.onExec(wrap + WRAP_EXIT_OFFSET, wrapOut);
  }
  hooks.layout = find(rom, SIG_LAYOUT);
  if (hooks.layout >= 0) machine.onExec(hooks.layout, layout);
  hooks.print = find(rom, SIG_PRINT);
  if (hooks.print >= 0) machine.onExec(hooks.print, print);

  // Save slots: the block the game packs a slot in is at its own place in each revision.
  const slots: SaveSlotWatcher | null = new SaveSlotWatcher(machine, slotLayout(SLOT_BLOCK));
  let readsSeen = machine.batteryReads;
  let writesSeen = machine.batteryWrites;
  let sinceTitle = Infinity;
  const atTitle = () => machine.ram[LOCATION_CLASS + 1] === 0;
  // The game's look for "Second screen theme: Game", read wherever the font is on this screen.
  const style = gameStyleWatch((m) => starflightStyle(fontBase(m)))(machine, feed);

  return {
    hooks,
    afterFrame() {
      const m = machine;
      style.afterFrame();
      // The two text planes, when they changed; not while it is unknown which playthrough this is (nothing
      // is sent then, and the next look compares with the last sent).
      if (m.frame % VRAM_EVERY === 0 && !feed.holding) {
        for (let i = 0; i < VRAM_PLANES.length; i++) {
          const now = m.vdp.vram.subarray(VRAM_PLANES[i], VRAM_PLANES[i] + VRAM_PLANE_BYTES);
          const last = vramLast[i];
          let same = last !== null;
          if (last)
            for (let k = 0; k < now.length; k++)
              if (now[k] !== last[k]) {
                same = false;
                break;
              }
          if (!same) {
            vramLast[i] = now.slice();
            feed.push("vram", { plane: String(i) }, now);
          }
        }
      }
      const title = atTitle();
      if (title) sinceTitle = 0;
      else if (sinceTitle < Infinity) sinceTitle++;
      const reads = m.batteryReads - readsSeen;
      const writes = m.batteryWrites - writesSeen;
      readsSeen = m.batteryReads;
      writesSeen = m.batteryWrites;
      const e = slots ? slots.slotEvent(writes, reads) : null;
      if (e && e.kind === "save" && !title) feed.push("save_slot", { slot: String(e.slot), op: "saved" });
      if (e && e.kind === "load" && sinceTitle <= LOAD_WINDOW) feed.push("save_slot", { slot: String(e.slot), op: "loaded" });
    },
    reset() {
      style.reset();
      pendingStart = null;
      vramLast[0] = null;
      vramLast[1] = null;
      readsSeen = machine.batteryReads;
      writesSeen = machine.batteryWrites;
      sinceTitle = Infinity;
    },
  };
}
