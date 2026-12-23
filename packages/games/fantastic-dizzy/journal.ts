// What this particular game has shown. A new game copies the object table at
// $2A12. Drop and exchange go through $3214 / $3238 with the outgoing id in D0.
// The table is updated *before* the three slots finish moving. Only a settled,
// loose object counts. Nothing is inferred from a difference across a load.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { bytesToBase64, cramPaletteRgb } from "../shared/artmap.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { Explored } from "../shared/explored.ts";
import { isDark } from "../shared/fog.ts";
import {
  AREA,
  CAMERA_X,
  CARRIED,
  FRAMES,
  IN_PLAY,
  LOADED_WIDTH,
  OBJECT_COUNT,
  OBJECTS_RAM,
  SCREEN,
  sliding,
  screensSeen,
} from "./companion.ts";
import { areaRecord } from "./layout.ts";
import { pickups, placePickups } from "./pickups.ts";
import { styleWatch } from "./gamestyle.ts";

export interface Drop {
  index: number;
  area: number;
  x: number;
  y: number;
}

export function stillThere(ram: Uint8Array, d: Drop): boolean {
  const p = OBJECTS_RAM + d.index * 16;
  return (
    d.index >= 0 &&
    d.index < OBJECT_COUNT &&
    d.area >= 0 &&
    d.area < 50 &&
    d.x < 0xff00 &&
    d.y < SCREEN.height &&
    u16(ram, p) === d.area &&
    u16(ram, p + 2) === d.x &&
    u16(ram, p + 4) === d.y
  );
}

// The hardware sprite table. The panel only illustrates pictures a slot actually
// displayed. Requiring an exact tile and palette match also rejects an old frame
// immediately after a door, where the same picture number can mean another item.
function displayed(vram: Uint8Array, x: number, y: number, size: number, tile: number): boolean {
  for (let i = 0xd800; i < 0xda80; i += 8) {
    if (u16(vram, i + 6) === x && u16(vram, i) === y && vram[i + 2] === size && u16(vram, i + 4) === tile) return true;
    if (!vram[i + 3]) break;
  }
  return false;
}

export function slotPicture(m: Genesis, slot: number): Uint8Array | null {
  const id = u16(m.ram, CARRIED[slot]);
  if (id >= OBJECT_COUNT || sliding(m.ram) || isDark(m)) return null;
  const picture = u16(m.ram, OBJECTS_RAM + id * 16 + 10);
  if (picture >= 256) return null;
  const p = 0xbcca + 16 * picture;
  const first = u16(m.ram, p),
    palette = u16(m.ram, p + 6);
  if (first > 2044 || palette > 3 || u16(m.ram, p + 2) !== 2 || u16(m.ram, p + 4) !== 2) return null;
  const { vram, cram } = m.vdp;
  if (!displayed(vram, 240 + slot * 40, 328, 5, first | (palette << 13))) return null;
  const rgb = cramPaletteRgb(cram);
  const rgba = new Uint8Array(16 * 16 * 4);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const tile = first + (x >> 3) * 2 + (y >> 3);
      const pair = vram[tile * 32 + (y & 7) * 4 + ((x & 7) >> 1)];
      const ink = x & 1 ? pair & 15 : pair >> 4;
      if (!ink) continue;
      const colour = (palette * 16 + ink) * 3;
      const at = (y * 16 + x) * 4;
      rgba.set(rgb.subarray(colour, colour + 3), at);
      rgba[at + 3] = 255;
    }
  return rgba;
}

export interface RecordView {
  seen: string;
  drops: Drop[];
  picked?: number;
}
export function readRecord(text: string | null): RecordView {
  if (text) {
    try {
      const r = JSON.parse(text);
      if (typeof r?.seen === "string" && Array.isArray(r.drops) && r.drops.every((d: Drop) => d && Number.isInteger(d.index))) return r;
    } catch {
      // An older or unreadable state has no record.
    }
  }
  return { seen: "", drops: [] };
}

class Journal {
  seen = new Explored();
  drops: Drop[] = [];
  picked?: number;
  // Changes are infrequent. Keep only the previous versions needed to rewind.
  history: { frame: number; text: string }[] = [];
  loaded = false;
  old = false;
  changed = true;
  save(): string {
    return JSON.stringify({ seen: this.seen.encode(), drops: this.drops, picked: this.picked });
  }
  restore(text: string | null) {
    const state = readRecord(text);
    this.seen = Explored.decode(state.seen);
    this.drops = state.drops;
    this.picked = state.picked;
    this.changed = true;
  }
  load(text: string | null) {
    this.history = [];
    this.loaded = true;
    this.old = !text;
    this.restore(text);
  }
  reset(frame: number) {
    if (!this.loaded) {
      while (this.history.length && this.history.at(-1)!.frame > frame) this.history.pop();
      this.restore(this.history.at(-1)?.text ?? null);
    }
    this.loaded = false;
  }
}

const books = new WeakMap<Genesis, Journal>();
export function journal(machine: Genesis): Journal {
  let book = books.get(machine);
  if (!book) books.set(machine, (book = new Journal()));
  return book;
}

export function watch(m: Genesis, feed: WatchFeed): GameWatch {
  const style = styleWatch(m, feed);
  const book = journal(m);
  let released = -1,
    incoming = -1,
    air = false,
    lastAir = false,
    fresh = false;
  let area = -1,
    artKey = "",
    lastIcons = "";
  let stars: ReturnType<typeof pickups> = [];
  const entry = new Int16Array(4);
  m.onExec(0x2a12, () => {
    book.restore(null);
    incoming = released = -1;
    fresh = true;
  });
  for (const pc of [0x3214, 0x3238])
    m.onExec(pc, () => {
      const index = m.cpu.r[0] & 65535;
      if (index < OBJECT_COUNT && index === u16(m.ram, CARRIED[2]) && u16(m.ram, OBJECTS_RAM + index * 16) === 0xffff) released = index;
    });
  m.onExec(0x310e, () => {
    incoming = u16(m.ram, (m.cpu.r[9] & 65535) + 8);
  });
  m.onExec(0x12514, () => {
    air = true;
  });

  function readRoom() {
    const r = m.ram;
    const room = u16(r, AREA);
    const width = u16(r, LOADED_WIDTH);
    if (!width || room >= 50 || areaRecord(m.rom, room)?.width !== width || isDark(m)) return;
    if (area !== room) {
      area = room;
      stars = pickups(m.rom, area).filter((p) => p.kind === 2);
      artKey = "";
    }
    const camera = u16(r, CAMERA_X);
    const seen = book.seen;
    const version = seen.version;
    for (const [x] of screensSeen(camera + 1)) seen.mark(area, Math.ceil(width / 10), 1, { x0: x, x1: x, y0: 0, y1: 0 });
    for (const star of stars) {
      if (seen.knows(star.id) || star.x < camera || star.x + 16 > camera + SCREEN.width || star.y + 16 > SCREEN.height) continue;
      if (placePickups(entry, r, [star], camera, true) && displayed(m.vdp.vram, entry[0] + 128, entry[1] + 128, entry[2], entry[3] & 65535))
        seen.learn(star.id);
    }
    if (seen.version !== version) book.changed = true;
    if (sliding(r)) return;
    const ids = CARRIED.map((at) => u16(r, at));
    if (released !== -1) {
      const p = OBJECTS_RAM + released * 16;
      const d = { index: released, area, x: u16(r, p + 2), y: u16(r, p + 4) };
      if (!ids.includes(released) && d.x < width * 32 && stillThere(r, d)) {
        book.drops = [d, ...book.drops.filter((t) => t.index !== released)];
        book.picked = undefined;
        book.changed = true;
      }
      released = -1;
    }
    if (incoming !== -1) {
      if (ids.includes(incoming)) {
        book.picked = incoming;
        book.changed = true;
      }
      incoming = -1;
    }
    const key = area + "/" + ids.join(",");
    if (key === artKey || feed.holding) return;
    const icons: Record<string, string> = {};
    let waiting = false;
    ids.forEach((id, slot) => {
      if (id >= OBJECT_COUNT) return;
      const pixels = slotPicture(m, slot);
      if (pixels) icons[id] = bytesToBase64(pixels);
      else waiting = true;
    });
    if (!waiting) artKey = key;
    const available = key + ":" + Object.keys(icons).join(",");
    if (available !== lastIcons) feed.push("dizzy_icons", icons);
    lastIcons = available;
  }

  return {
    afterFrame() {
      style.afterFrame();
      if (m.ram[IN_PLAY] === 1) {
        const left = book.drops.filter((d) => stillThere(m.ram, d));
        if (left.length !== book.drops.length) {
          book.drops = left;
          book.changed = true;
        }
        readRoom();
      }
      if (book.changed && !feed.holding) {
        const text = book.save();
        if (text !== book.history.at(-1)?.text) book.history.push({ frame: m.frame, text });
        if (book.history.length > 512) book.history.shift();
        feed.push("dizzy_record", { text, fresh: fresh ? "1" : "", old: book.old ? "1" : "", at: String(u32(m.ram, FRAMES)) });
        book.old = false;
        fresh = book.changed = false;
      }
      if (air !== lastAir && !feed.holding) {
        feed.push("dizzy_bar", { air: air ? "1" : "" });
        lastAir = air;
      }
      air = false;
    },
    reset() {
      style.reset();
      book.reset(m.frame);
      incoming = released = area = -1;
      fresh = lastAir = air = false;
      lastIcons = artKey = "";
    },
  };
}
