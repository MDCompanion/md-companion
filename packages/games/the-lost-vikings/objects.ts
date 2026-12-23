import type { Genesis } from "../../machine/src/genesis.ts";
import { theLostVikings } from "../catalogue/games.ts";
import { s16, u16 } from "../shared/bytes.ts";
import { scratchCpu } from "../shared/scratchcpu.ts";
import { areaKey } from "./level.ts";

interface Piece {
  x: number;
  y: number;
  size: number;
  attr: number;
  dynamic: boolean;
}

interface Pose {
  /** The placement record it was read from. */
  record: Uint8Array;
  /** The level's switch word then: barriers stand or not by a bit of it. */
  switches: number;
  pieces: Piece[];
  /** Where the actor's script stops after a first step that sends no picture yet, or 0. */
  waits: number;
}

const MAX_EXTRA = 256;
const SENTINEL = 0x00ff0000;
const SCRATCH_SP = 0xfffffe00;
const CLASS_TABLE = 0x18000;
// All the actor slots: a free one has type 0. The game's own end mark, $FF834C, is lowered for a moment
// inside its collision checks.
const SLOTS = 0x28;
const SWITCHES = 0x9ab0;

export class FarObjects {
  readonly mapTiles = new Uint8Array(65536);
  /** First tiles of the actors in the sprite list whose own picture is not sent yet: they show what the last actor there left. */
  readonly unsent: number[] = [];
  private level = "";
  private readonly banks = new Map<number, number>();
  private readonly cache = new Map<number, Pose>();
  /** Placements whose actor is in the sprite list on the screen, and those awake in memory now. */
  private readonly shown = new Set<number>();
  private readonly awake = new Set<number>();
  private readonly hidden = new Uint8Array(256);
  private shakeX = 0;
  private shakeY = 0;
  private frame = -2;
  private refresh = false;
  private refreshed = -1;
  private readonly europe: boolean;

  constructor(rom: Uint8Array) {
    this.europe = theLostVikings.identify(rom).version === "Europe (dump)";
  }

  private reset(key: string) {
    this.level = key;
    this.banks.clear();
    this.cache.clear();
    this.refreshed = -1;
    this.shown.clear();
  }

  // An actor just woken has no picture until its first step moves its script on, and a few none until the second.
  private hasPicture(rom: Uint8Array, ram: Uint8Array, slot: number, hadOne: boolean) {
    const script = u16(ram, 0x8dbe + slot);
    if (!hadOne && script === this.cache.get(u16(ram, 0x91a6 + slot))?.waits) return false;
    return script !== ((u16(rom, CLASS_TABLE + u16(ram, 0x91ce + slot) * 20 + 4) + 3) & 0xffff);
  }

  /**
   * Call before every frame. The game moves its actors once in three frames, after building the last
   * of the step's three sprite lists, so memory is a frame or more ahead of the screen. $FF8304 names
   * the list the coming vertical interrupt sends (0 for none): 2 and 4 were built from the actors as
   * they are now, 6 from the step before.
   */
  beforeFrame(m: Genesis) {
    const r = m.ram;
    const list = u16(r, 0x8304);
    const key = areaKey(m.rom, r);
    const follows = key === this.level && m.frame === this.frame + 1;
    this.frame = m.frame;
    if (key !== this.level) this.reset(key);
    this.refresh = list === 2;
    if (list) {
      this.shakeX = s16(r, 0x836e);
      this.shakeY = s16(r, 0x8370);
    }
    if (follows && list !== 2 && list !== 4) return;
    const before = new Set(follows ? this.shown : []);
    this.shown.clear();
    for (let s = u16(r, 0x830c); s < SLOTS; s += 2) {
      const idx = u16(r, 0x91a6 + s);
      if (u16(r, 0x8de6 + s) && this.hasPicture(m.rom, r, s, before.has(idx))) this.shown.add(idx);
    }
  }

  private decode(rom: Uint8Array, ram: Uint8Array, idx: number): Pose {
    const at = 0x9ae8 + idx * 14;
    const pose: Pose = { record: ram.slice(at, at + 14), switches: u16(ram, SWITCHES), pieces: [], waits: 0 };
    const x = u16(ram, at),
      y = u16(ram, at + 2);
    const hw = u16(ram, at + 4),
      hh = u16(ram, at + 6);
    const type = u16(ram, at + 8),
      flags = u16(ram, at + 10),
      param = u16(ram, at + 12);
    const cls = CLASS_TABLE + type * 20;
    if (cls + 20 > rom.length) return pose;
    const artId = u16(rom, cls);
    if ((rom[cls + 2] & 0x7f) === 0) return pose;

    const { cpu, bytes, ok } = scratchCpu(rom);
    bytes.set(ram);
    const view = new DataView(bytes.buffer);
    const set16 = (a: number, v: number) => view.setUint16(a, v);
    const set32 = (a: number, v: number) => view.setUint32(a, v);

    // Clear non-Viking actor slots, sprite slots and the dynamic tile allocator
    // in private scratch storage so the cartridge spawner builds one clean pose.
    const firstSlot = u16(bytes, 0x830c);
    for (let s = firstSlot; s < SLOTS; s += 2) set16(0x8de6 + s, 0);
    for (let s = 0x10; s < 0x100; s += 2) bytes[0x87be + s] = 0;
    bytes.fill(0, 0x833c, 0x8348);
    bytes.fill(0, 0xa112, 0xa112 + 512);
    bytes[0x832c + (idx >> 3)] &= ~(1 << (idx & 7));
    set16(0x8302, 0);
    const cameraX = Math.max(0, x - 160);
    const parkedX = cameraX + 0x200; // where the spawner puts pieces the actor has not placed
    set16(0x8044, cameraX);
    set16(0x8046, Math.max(0, y - 112));
    set16(0x806c, x);
    set16(0x806e, y);
    set16(0x83ca, hw);
    set16(0x83cc, hh);
    set16(0x834e, param);
    set16(0x8042, 0xffff);

    set32(SCRATCH_SP & 0xffff, SENTINEL);
    cpu.r[0] = type;
    cpu.r[1] = flags;
    cpu.r[2] = idx;
    cpu.r[12] = 0xffff8000 | 0;
    cpu.r[15] = SCRATCH_SP | 0;
    cpu.pc = this.europe ? 0x19f8 : 0x1a30;
    for (let steps = 0; steps < 5000 && cpu.pc >>> 0 !== SENTINEL && ok(); steps++) cpu.step();
    if (cpu.pc >>> 0 !== SENTINEL || !ok() || (cpu.r[1] & 0xffff) === 0) return pose;

    const actorSlot = cpu.r[0] & 0xffff;
    const step = () => {
      // The game clears these two words before each pass over its actors.
      set16(0x8350, 0);
      set16(0x835e, 0);
      set32(SCRATCH_SP & 0xffff, SENTINEL);
      cpu.r[2] = actorSlot;
      cpu.r[12] = 0xffff8000 | 0;
      cpu.r[15] = SCRATCH_SP | 0;
      cpu.pc = this.europe ? 0x395e : 0x3982;
      for (let steps = 0; steps < 5000 && cpu.pc >>> 0 !== SENTINEL && ok(); steps++) cpu.step();
      return cpu.pc >>> 0 === SENTINEL && ok();
    };
    if (!step()) return pose;

    const dynamic = artId === 0xfffe;
    let bankTile = 0;
    let tileSlot = 0;
    if (dynamic) {
      tileSlot = u16(bytes, 0x9336 + actorSlot);
      const picture = bytes.subarray(0xa112 + tileSlot * 32, 0xa112 + tileSlot * 32 + 512);
      // Some enemies send their first picture on their second step.
      if (picture.every((b) => !b)) {
        const waits = u16(bytes, 0x8dbe + actorSlot);
        if (!step() || picture.every((b) => !b)) return pose;
        pose.waits = waits;
      }
      let bank = this.banks.get(idx);
      if (bank === undefined) {
        if (this.banks.size === 128) return pose;
        bank = this.banks.size * 16;
        this.banks.set(idx, bank);
      }
      bankTile = bank;
      this.mapTiles.set(picture, bankTile * 32);
    }
    const sprSlot = u16(bytes, 0x9566 + actorSlot);
    const count = u16(bytes, 0x958e + actorSlot);

    const { pieces } = pose;
    for (let k = 0; k < count; k++) {
      const i = sprSlot + k * 2;
      if ((bytes[0x87be + i] & 0xe1) !== 0x80) continue;
      const px = s16(bytes, 0x88be + i);
      const py = s16(bytes, 0x89be + i);
      const size = bytes[0x8bbf + i];
      const attr = u16(bytes, 0x8abe + i);
      if (px === parkedX) continue;
      if (!u16(bytes, 0x89be + i) && !size && !(attr & 0x7ff)) continue;
      if (dynamic) {
        const rel = ((attr & 0x7ff) - tileSlot) & 0xf;
        pieces.push({ x: px, y: py, size: size | 0x100, attr: (attr & 0xf800) | (bankTile + rel), dynamic: true });
      } else {
        pieces.push({ x: px, y: py, size, attr, dynamic: false });
      }
    }
    return pose;
  }

  fill(m: Genesis, ox: number, oy: number, left: number, right: number, top: number, bottom: number, out: Int16Array): number {
    const r = m.ram;
    const key = areaKey(m.rom, r);
    if (key !== this.level) this.reset(key);

    let count = 0;
    const base = u16(r, 0x814e);
    const minX = -left - 32,
      maxX = 320 + right;
    const minY = -top - 32,
      maxY = 224 + bottom;

    // The game chooses by the camera, then shakes the picture.
    const listed = (x: number, y: number) =>
      x + this.shakeX >= -32 && x + this.shakeX < 320 && y + this.shakeY >= -32 && y + this.shakeY < 224;
    const awake = this.awake;
    const hidden = this.hidden;
    awake.clear();
    hidden.fill(0);
    this.unsent.length = 0;
    for (let s = u16(r, 0x830c); s < SLOTS; s += 2) {
      const idx = u16(r, 0x91a6 + s);
      if (!u16(r, 0x8de6 + s) || idx & 0x8000) continue;
      awake.add(idx);
      if (this.shown.has(idx)) continue;
      const from = u16(r, 0x9566 + s);
      hidden.fill(1, from, from + u16(r, 0x958e + s) * 2);
      if (this.cache.get(idx)?.waits) this.unsent.push((base + u16(r, 0x9336 + s)) & 0x7ff);
    }

    // 1. Loaded sprite pieces the game's builder skips at its four screen bounds.
    for (let i = 16; i < 256 && count < MAX_EXTRA; i += 2) {
      if ((r[0x87be + i] & 0xe1) !== 0x80 || hidden[i]) continue;
      const x = s16(r, 0x88be + i) - ox;
      const y = s16(r, 0x89be + i) - oy;
      if (listed(x, y)) continue;
      if (x < minX || x >= maxX || y < minY || y >= maxY) continue;
      // Unused pieces can still have the active bit while parked beyond
      // the camera. Their initial tile, size and world Y remain unset.
      if (!u16(r, 0x89be + i) && !r[0x8bbf + i] && !(u16(r, 0x8abe + i) & 0x7ff)) continue;
      const at = count++ * 4;
      out[at] = x;
      out[at + 1] = y;
      out[at + 2] = r[0x8bbf + i];
      out[at + 3] = (base + u16(r, 0x8abe + i)) & 0xffff;
    }

    // 2. Placements the screen does not show: asleep, or woken since the sprite list was built.
    const switches = u16(r, SWITCHES);
    let refresh = this.refresh;
    this.refresh = false;
    for (let idx = 0, at = 0x9ae8; at + 14 <= r.length && count < MAX_EXTRA; idx++, at += 14) {
      const wx = u16(r, at);
      if (wx & 0x8000) break;
      const shown = this.shown.has(idx);
      if (shown && awake.has(idx)) continue;
      // Taken, used or killed: the game marks it, and never wakes it again.
      if (r[0x832c + (idx >> 3)] & (1 << (idx & 7))) continue;
      const wy = u16(r, at + 2);
      const sx = wx - ox,
        sy = wy - oy;
      const reachX = u16(r, at + 4) + 64,
        reachY = u16(r, at + 6) + 64;
      if (sx < minX - reachX || sx >= maxX + reachX || sy < minY - reachY || sy >= maxY + reachY) continue;
      let entry = this.cache.get(idx);
      // An enemy's or a lift's record changes when it goes to sleep elsewhere. In case a pose follows
      // anything else in the level, one object a step is read again.
      const again = refresh && idx > this.refreshed;
      if (again) {
        refresh = false;
        this.refreshed = idx;
      }
      if (entry === undefined || again || entry.switches !== switches || entry.record.some((b, i) => b !== r[at + i])) {
        entry = this.decode(m.rom, r, idx);
        this.cache.set(idx, entry);
      }
      for (const p of entry.pieces) {
        if (count >= MAX_EXTRA) break;
        const x = p.x - ox,
          y = p.y - oy;
        // Put to sleep since the list was built: the game still draws the part inside its bounds.
        if (shown && listed(x, y)) continue;
        if (x < minX || x >= maxX || y < minY || y >= maxY) continue;
        const dst = count++ * 4;
        out[dst] = x;
        out[dst + 1] = y;
        out[dst + 2] = p.size;
        out[dst + 3] = p.dynamic ? p.attr : (base + p.attr) & 0xffff;
      }
    }
    if (refresh) this.refreshed = -1;
    return count;
  }
}
