// The fog of war's bookkeeping, shared by every game's wide view. Pure.
//
// A game's wide view tells it:
//   - before every frame: `beforeFrame(jumped, first, expected)`;
//   - when a frame's picture is settled: `shown(...)` if the planes fitted the map, then
//     `settled(map or -1)`;
//   - and asks `covers(cellX, cellY)` for each cell of the margins.
// A game may also `learn` facts the player has found out (Explored.learn): they follow the same
// rules in time as the cells.
// The game supplies its map number in work RAM and how to find its own save slots (`FogGame`).
//
// Every frame on which the planes fit the map and the screen is lit, the cells of the console's
// own picture are marked in `explored`, whatever the view's size and whether the fog is shown or
// not. With `showUnexplored` false (Hidden) `covers` is true for every cell not marked. Jumps in
// time:
//   - a step back on the same timeline (rewind): the record is rebuilt from `base` and the log
//     of marks made since, without the entries from that frame on (once, when play goes on);
//   - a saved state: it carries its own record (stateSave, stateLoad);
//   - the game's own save and load: a snapshot per slot, found again by the slot's bytes; the
//     record and log from before a load are kept (`earlier`), so a rewind to before it gets them back.
// When in doubt the record holds less, never more.

import type { Genesis } from "../../machine/src/genesis.ts";
import { Explored, viewCells } from "./explored.ts";
import type { MapCells } from "./explored.ts";

/** Most snapshots of the explored record kept for the game's own saves (the oldest goes first). */
export const MAX_SNAPSHOTS = 32;
/** The log of marks for stepping back in time: past this many entries the oldest half is folded into the base. */
export const MAX_LOG = 100_000;
/** A save or a load moves a whole slot in one or two frames; anything less in a frame is not one. */
export const SLOT_TRAFFIC = 1024;
/** Most loads of the game's own saves a rewind can step back past (each keeps a copy of the record). */
const MAX_EARLIER = 4;

const SCREEN_HEIGHT = 224;

/** What the shared record needs to know of a game. */
export interface FogGame {
  /** The map number in work RAM now. */
  mapIndex(): number;
  /** The slot whose bytes in save memory equal the game's slot data in work RAM now, or -1. */
  slotInRam(): number;
  /** The bytes of a slot in save memory (for the snapshot's key). */
  slotBytes?(slot: number): Uint8Array;
  /**
   * Optional, for a game whose save or load does not fit the rule of `slotInRam` (a whole slot moved
   * in one or two frames of SLOT_TRAFFIC or more, work RAM equal to it afterwards): asked after
   * every frame played on, with that frame's save-memory writes and reads, it says whether the
   * game's own save or load of a slot finished on that frame. When given, `slotInRam` is not asked.
   */
  slotEvent?(writes: number, reads: number): { kind: "save" | "load"; slot: number } | null;
}

/** One entry of the log of marks: from frame `frame` on, map `map` (width x height cells) showed this rectangle. */
interface Mark {
  frame: number;
  map: number;
  width: number;
  height: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** For a fact found out (map -1), the fact; the rectangle is then unused. */
  fact?: number;
}

/** A short hash of a run of bytes or other small numbers (FNV-1a, 32 bits), as 8 hex digits. */
export function hashBytes(bytes: ArrayLike<number>): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193);
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** True when the display is off or every palette entry is black. */
export function isDark(machine: Genesis): boolean {
  const vdp = machine.vdp;
  if ((vdp.reg[1] & 0x40) === 0) return true;
  for (let i = 0; i < 64; i++) if ((vdp.cram[i] & 0x0eee) !== 0) return false;
  return true;
}

export class FogOfWar {
  /** Shown (true, the default) or Hidden: the player's setting "Unexplored areas". */
  showUnexplored = true;
  /** The explored record of the line of play in the machine now. */
  explored = new Explored();
  /** The map number marks are filed under now, or -1 when it is to be taken from the next frame that fits. */
  fileMap = -1;
  /** True when there is a snapshot not yet written beside the cartridge's save memory. */
  cartridgeDirty = false;
  /** The game's own saves and loads seen, for the tools and tests: slot and frame of the last ones. */
  lastGameSave: { slot: number; frame: number } | null = null;
  lastGameLoad: { slot: number; frame: number; found: boolean } | null = null;

  private coverCells: MapCells | undefined = undefined;
  private takenFrame = 0;
  private takenLit = false;
  private base = new Explored();
  private logStart = 0;
  private log: Mark[] = [];
  /** The base, log and start from before each recent load of the game's own save, newest last. */
  private earlier: { base: Explored; log: Mark[]; logStart: number }[] = [];
  private rebuildDue = false;
  private stateLoaded = false;
  private batteryWritesSeen = 0;
  private batteryReadsSeen = 0;
  private snapshots = new Map<string, { slot: number; record: string }>();

  private readonly machine: Genesis;
  private readonly game: FogGame;

  constructor(machine: Genesis, game: FogGame) {
    this.machine = machine;
    this.game = game;
  }

  /** True when the margin cell (cellX, cellY) of the map being drawn is hidden by the fog. */
  covers(cellX: number, cellY: number): boolean {
    if (this.showUnexplored) return false;
    const g = this.coverCells;
    return !(g && cellX < g.width && cellY < g.height && g.cells[cellY * g.width + cellX] === 1);
  }

  /**
   * Before a frame, after the machine moved to it: `jumped` when it is not the frame after the
   * last one (a state load or a rewind), `first` on the first call, `expected` the frame that
   * would have followed.
   */
  beforeFrame(jumped: boolean, first: boolean, expected: number): void {
    const m = this.machine;
    if (jumped) {
      if (!first) this.timeJumped(m.frame, expected);
    } else this.playedOn();
    this.stateLoaded = false;
    this.batteryWritesSeen = m.batteryWrites;
    this.batteryReadsSeen = m.batteryReads;
    const dark = isDark(m);
    // The game takes up a new map's number while the old map is still on screen; on a dark frame
    // nothing of either is shown, so the number in memory is the one to file marks under from now.
    if (dark) this.fileMap = this.game.mapIndex();
    this.takenFrame = m.frame;
    this.takenLit = !dark;
  }

  /**
   * The planes fitted the map on the frame just settled: the console's own picture showed the
   * rectangle at (cameraX, cameraY) of map `map`, `width` x `height` cells. `newLayouts` is true
   * when the map is not the one that fitted last (the number to file marks under is then taken).
   * `pictureWidth`, when given, is how many pixels of the screen's width show the map.
   */
  shown(map: number, width: number, height: number, cameraX: number, cameraY: number, newLayouts = false, pictureWidth = 0): void {
    if (this.fileMap < 0 || newLayouts) this.fileMap = map;
    if (!this.takenLit || isDark(this.machine)) return;
    const screenWidth = pictureWidth > 0 ? pictureWidth : (this.machine.vdp.reg[12] & 1) !== 0 ? 320 : 256;
    const r = viewCells(cameraX, cameraY, width, height, screenWidth, SCREEN_HEIGHT);
    if (!r) return;
    this.explored.mark(this.fileMap, width, height, r);
    const last = this.log.length ? this.log[this.log.length - 1] : null;
    if (
      last &&
      last.map === this.fileMap &&
      last.width === width &&
      last.height === height &&
      last.x0 === r.x0 &&
      last.y0 === r.y0 &&
      last.x1 === r.x1 &&
      last.y1 === r.y1
    )
      return;
    this.log.push({ frame: this.takenFrame, map: this.fileMap, width, height, ...r });
    if (this.log.length > MAX_LOG) {
      this.fold();
    }
  }

  /**
   * The player has found out `fact` (Explored.learn) from what the frame before this one did. It
   * is kept like the cells: in saved states and snapshots, and dropped by a step back past it.
   */
  learn(fact: number): void {
    if (!this.explored.learn(fact)) return;
    this.log.push({ frame: this.machine.frame - 1, map: -1, width: 0, height: 0, x0: 0, y0: 0, x1: 0, y1: 0, fact });
    if (this.log.length > MAX_LOG) this.fold();
  }

  private fold(): void {
    const old = this.log.splice(0, MAX_LOG >> 1);
    for (const e of old) apply(this.base, e);
    this.logStart = this.log[0].frame;
  }

  /** The frame is settled: `ok` when its surroundings are drawn from the map (then the fog follows the filed map). */
  settled(ok: boolean): void {
    this.coverCells = ok ? this.explored.grid(this.fileMap) : undefined;
  }

  private restartLog(frame: number): void {
    this.base = this.explored.copy();
    this.logStart = frame;
    this.log = [];
    this.rebuildDue = false;
  }

  private timeJumped(frame: number, expected: number): void {
    this.fileMap = -1;
    if (this.stateLoaded) return;
    // Back past a load of the game's own save: the record from before it is put back.
    let restored = false;
    while (frame < expected && frame < this.logStart && this.earlier.length) {
      const before = this.earlier.pop()!;
      this.base = before.base;
      this.log = before.log;
      this.logStart = before.logStart;
      restored = true;
    }
    if (frame < expected && frame >= this.logStart) {
      let keep = this.log.length;
      while (keep > 0 && this.log[keep - 1].frame >= frame) keep--;
      if (keep < this.log.length || restored) {
        this.log.length = keep;
        this.rebuildDue = true;
      }
      return;
    }
    this.explored = new Explored();
    this.earlier = [];
    this.restartLog(frame);
  }

  private playedOn(): void {
    if (this.rebuildDue) this.rebuild();
    const m = this.machine;
    const writes = m.batteryWrites - this.batteryWritesSeen;
    const reads = m.batteryReads - this.batteryReadsSeen;
    if (this.game.slotEvent) {
      const e = this.game.slotEvent(writes, reads);
      if (e && e.kind === "save") this.gameSaved(e.slot);
      else if (e) this.gameLoaded(e.slot);
      return;
    }
    if (writes < SLOT_TRAFFIC && reads < SLOT_TRAFFIC) return;
    const slot = this.game.slotInRam();
    if (slot < 0) return;
    if (writes > reads) this.gameSaved(slot);
    else this.gameLoaded(slot);
  }

  private rebuild(): void {
    const r = this.base.copy();
    for (const e of this.log) apply(r, e);
    r.version = this.explored.version + 1;
    this.explored = r;
    this.rebuildDue = false;
  }

  private slotKey(slot: number): string {
    return hashBytes(this.game.slotBytes ? this.game.slotBytes(slot) : new Uint8Array(0));
  }

  private gameSaved(slot: number): void {
    const key = this.slotKey(slot);
    this.snapshots.delete(key);
    this.snapshots.set(key, { slot, record: this.explored.encode() });
    while (this.snapshots.size > MAX_SNAPSHOTS) this.snapshots.delete(this.snapshots.keys().next().value!);
    this.cartridgeDirty = true;
    this.lastGameSave = { slot, frame: this.machine.frame };
  }

  private gameLoaded(slot: number): void {
    const snap = this.snapshots.get(this.slotKey(slot));
    const version = this.explored.version + 1;
    this.earlier.push({ base: this.base, log: this.log, logStart: this.logStart });
    if (this.earlier.length > MAX_EARLIER) this.earlier.shift();
    this.explored = snap ? Explored.decode(snap.record) : new Explored();
    this.explored.version = version;
    this.restartLog(this.machine.frame);
    this.fileMap = -1;
    this.lastGameLoad = { slot, frame: this.machine.frame, found: !!snap };
  }

  /** The record now, for a saved state. Numbers only. */
  stateSave(): string {
    if (this.rebuildDue) this.rebuild();
    return this.explored.encode();
  }

  /** A saved state was put into the machine: its record (none: an empty one) is the record from now on. */
  stateLoad(text: string | null): void {
    const version = this.explored.version + 1;
    this.explored = Explored.decode(text);
    this.explored.version = version;
    this.earlier = [];
    this.restartLog(this.machine.frame);
    this.fileMap = -1;
    this.coverCells = undefined;
    this.stateLoaded = true;
  }

  /** The snapshots for the game's own saves, as text kept beside the cartridge's save memory. Numbers only. */
  cartridgeSave(): string {
    this.cartridgeDirty = false;
    const list = Array.from(this.snapshots, ([key, s]) => ({ key, slot: s.slot, record: s.record }));
    return JSON.stringify({ version: 1, snapshots: list });
  }

  /** Takes back what `cartridgeSave` gave (null: nothing kept). What is unreadable is left out. */
  cartridgeLoad(text: string | null): void {
    this.snapshots = new Map();
    this.cartridgeDirty = false;
    if (!text) return;
    try {
      const data = JSON.parse(text) as { version?: number; snapshots?: { key?: unknown; slot?: unknown; record?: unknown }[] };
      if (data.version !== 1 || !Array.isArray(data.snapshots)) return;
      for (const s of data.snapshots.slice(-MAX_SNAPSHOTS)) {
        if (typeof s.key === "string" && /^[0-9a-f]{8}$/.test(s.key) && typeof s.slot === "number" && typeof s.record === "string")
          this.snapshots.set(s.key, { slot: s.slot, record: s.record });
      }
    } catch {
      // an unreadable file: no snapshots
    }
  }
}

function apply(r: Explored, e: Mark): void {
  if (e.fact !== undefined) r.learn(e.fact);
  else r.mark(e.map, e.width, e.height, e);
}
