// Decisions for the second screen. The room names and landmarks come from the button
// route. An unrecognised room keeps its number. Only the current room gets a marker.
import { u16, u32 } from "../../shared/bytes.ts";
import { musicDoor } from "../artmap.ts";
import { WESTERN, buildOf } from "../builds.ts";
import { RAM, statsOf, thingNames, price, cheaperPrice, type Stats, type WbKept, type WbViews } from "../status.ts";

export interface Landmark {
  label: string;
  x: number;
  y: number;
}

export interface Battle {
  name: string;
  full: number;
  health: number[];
}

export interface Gear {
  name: string;
  stats: Stats;
  worn: boolean;
  pygmy: boolean;
  spear: boolean;
}

export interface Stock {
  house: number;
  name: string;
  price: number;
  stats?: Stats;
  owned: boolean;
  kind?: number;
}

export interface Guide {
  place: string;
  menu?: { tab: number; choice?: number };
  ocarinaSide?: string;
  target?: Landmark;
  battle?: Battle;
  gear: Gear[][];
  // Only the pictures of things the player knows, packed as four column-major tiles.
  icons: Record<string, string>;
  shops: Stock[];
  counter: Stock[];
  elixir: boolean;
  twoHands: boolean;
  small: boolean;
}

const areas: Record<number, string> = {
  0: "Home",
  1: "Coast",
  2: "Alsedo",
  3: "Alsedo Cave",
  4: "Purapril sewers",
  5: "Purapril",
  6: "Jungle",
  7: "Ruins",
  8: "Open sea",
  9: "Poseidon's shrine",
  10: "Maugham Desert",
  11: "Pyramid",
  12: "Begonia",
};
const rooms: Record<string, string> = {
  "1/0": "Cliff",
  "1/1": "Castle wall",
  "1/2": "Beach",
  "1/3": "Wooden roof",
  "1/4": "Alsedo shore",
  "3/1": "Myconid",
  "4/1": "Sewer knight",
  "4/2": "Castle",
  "4/5": "Purapril Tower",
  "5/1": "West gate",
  "6/1": "Lilypad",
  "6/5": "Hotta's fire",
  "6/8": "Axe throwers",
  "7/6": "Four torches",
  "7/10": "Gragg and Glagg",
  "8/8": "Four palms",
  "10/2": "Desert well",
  "11/6": "Sphinx",
};

export function placeName(area: number, room?: number): string {
  return rooms[area + "/" + room] ?? areas[area] ?? "Area " + area;
}

// The shop counter ($12D92) uses one reference per thing. $22C0 takes the
// page from the upper bits, clears the raw-data flag and adds a tile offset.
export function iconBytes(rom: Uint8Array, thing: number): Uint8Array | null {
  if (thing < 0 || thing >= 0x3c || !Number.isInteger(thing)) return null;
  const [references, pages] = (buildOf(rom) ?? WESTERN).icons;
  const ref = u16(rom, references + 2 * thing);
  if (!ref || ref === 0x2034) return null; // empty quick slot
  const page = u32(rom, pages + ((ref & 0xffe0) >> 3));
  if (page >>> 24 !== 1) return null;
  const at = (page & 0xffffff) + (ref & 31) * 32;
  return at + 128 <= rom.length ? rom.subarray(at, at + 128) : null;
}

function packed(tiles: Uint8Array | null): string {
  if (!tiles) return "";
  let s = "";
  for (const b of tiles) s += b.toString(16).padStart(2, "0");
  return s;
}

export function boss(ram: Uint8Array): Battle | undefined {
  const area = ram[RAM.area],
    room = ram[RAM.room];
  const first = u16(ram, RAM.twins);
  // The same entity slots hold ordinary monsters elsewhere. Keep zero on a
  // fallen head, and clear the display once the last one is down.
  if (area === 7 && room === 10) {
    const second = u16(ram, RAM.twins + 4);
    if (first + second && first <= 512 && second <= 512) return { name: "Gragg and Glagg", full: 512, health: [first, second] };
  }
  if (room === 1 && first > 0) {
    if (area === 4 && !(ram[RAM.purapril] & 2) && first <= 192) return { name: "Sewer knight", full: 192, health: [first] };
    if (area === 3 && !(ram[RAM.myconid] & 128) && first <= 256) return { name: "Myconid", full: 256, health: [first] };
  }
  return;
}

function landmark(rom: Uint8Array, ram: Uint8Array, v: WbViews): Landmark | undefined {
  if (v.shop.inside) return;
  const pin = (label: string, x: number, y: number) => ({ label, x, y });
  switch (v.area + "/" + v.room) {
    case "3/0": {
      const door = musicDoor(rom, ram);
      if (door === 0) return pin("Boss door", 48, 304);
      if (door && ram[RAM.ocarina])
        return [pin("First tune", 432, 80), pin("Second tune", 928, 160), pin("Third tune", 353, 304)][door - 1];
      return;
    }
    case "5/0":
      return pin("Inn", 656, 112);
    case "6/1":
      return pin("Inn", 320, 128);
    case "6/2":
      if (ram[RAM.hotta] & 0x20) return pin("Hidden entrance", 168, 88);
      return;
    case "7/4":
      if (!(ram[RAM.chests] & 8)) return pin("Heart door", 248, 152);
      return;
    case "7/8":
      if (!(ram[RAM.myconid] & 0x10)) return pin("Refill chest", 432, 160);
      if (!(ram[RAM.myconid] & 0x20)) return pin("Shield door", 232, 296);
      return;
    case "1/3":
      if (!(ram[RAM.owned + 1] & 128)) return pin("Armour chest", 1152, 128);
      return;
    case "8/8":
      if (!ram[RAM.items + 2]) return pin("Secret door", 144, 112);
      return;
    case "11/1":
      if (!(ram[RAM.pyramidChests] & 1)) return pin("Refill chest", 377, 144);
      return;
  }
}

// $805A saves the return address while the Start menu waits. The cursor
// means a category on the first page and an index into $9608 in a gear list.
// The Japanese build waits at other addresses.
export function menuChoice(ram: Uint8Array, build = WESTERN): Guide["menu"] {
  const [page, gear, item, magic] = build.menuWaits;
  if (u16(ram, 0x8ae4) !== 224) return;
  const at = u32(ram, 0x9634),
    cursor = u16(ram, 0x9606);
  if (at === page && cursor < 6) return { tab: cursor };
  const tab = u16(ram, 0x95fa) - 1;
  if (at === gear && tab >= 0 && tab < 4 && cursor < 8) return { tab, choice: cursor };
  if ((at === item && tab === 4) || (at === magic && tab === 5)) return { tab };
  return;
}

// $12D22 reads six-byte stock records. An owned item may never spawn, and
// buying one can clear its active byte without clearing the picture number.
// Match each *live* counter sprite to its record by position and script.
export function counterGoods(rom: Uint8Array, ram: Uint8Array): number[] {
  if (!(ram[RAM.place] & 16) || !(ram[0x9995] & 128)) return [];
  const goods: { x: number; thing: number }[] = [];
  for (let slot = 0x40; slot < 0x100; slot += 4) {
    if (!(ram[0xc000 + slot] & 128) || u16(ram, 0xd402 + slot) !== 0x600) continue;
    const tile = u16(ram, 0xc202 + slot);
    if (tile < 0x7f0 || tile > 0x7fc || tile & 3) continue;
    const source = u16(ram, 0xd500 + slot);
    if (source > 0x100) continue;
    const base = u32(ram, 0xa2ec + source);
    if (!base || base + 6 > rom.length) continue;
    const x = u16(ram, 0xc800 + slot),
      y = u16(ram, 0xc900 + slot);
    for (let at = base; at < base + 24 && at + 6 <= rom.length; at += 6) {
      if (rom[at] === 255) break;
      if (rom[at + 1] !== ram[0xd800 + slot] || u16(rom, at + 2) !== x || u16(rom, at + 4) !== y) continue;
      const code = rom[at] >> 1;
      const thing = code >= 0x60 && code < 0x66 ? code - 0x40 : code;
      if (thing < 0x3c && price(rom, thing) > 0) goods.push({ x, thing });
      break;
    }
  }
  return goods.sort((a, b) => a.x - b.x).map((g) => g.thing);
}

/** Prepare ROM-only pictures once per cartridge. Rebuild comparisons after
 * every load or change of armour, including the shield penalty of a spear. */
export function guideReader(rom: Uint8Array, kept: WbKept, changed: () => void) {
  const names = thingNames(rom);
  const icons = names.map((_, i) => packed(iconBytes(rom, i)));
  return (ram: Uint8Array, v: WbViews): Guide => {
    const worn = Array.from(ram.subarray(RAM.worn, RAM.worn + 4));
    const small = !!(ram[RAM.form] & 16);
    const tryOn = (thing: number) => {
      const copy = worn.slice();
      copy[thing >> 3] = thing & 7;
      return statsOf(rom, copy, small);
    };
    // $7DB2 refuses the last entry of each set on this menu. Those four
    // pieces work as a set when Shion shrinks, never as individual upgrades.
    const gear = v.slots.map((slot) =>
      slot.owned.map((name) => {
        const t = names.indexOf(name);
        const pygmy = (t & 7) === 7;
        return { name, stats: pygmy ? v.stats : tryOn(t), worn: small ? pygmy : name === slot.worn, pygmy, spear: t >= 4 && t <= 6 };
      }),
    );
    const stock = (house: number, t: number, discount = false): Stock => {
      const cost = price(rom, t);
      const kind = t < 0x20 ? t >> 3 : undefined;
      return {
        house,
        name: names[t],
        price: discount ? cheaperPrice(cost) : cost,
        stats: kind !== undefined ? tryOn(t) : undefined,
        kind,
        owned: kind !== undefined && !!(ram[RAM.owned + kind] & (1 << (t & 7))),
      };
    };
    const counter = counterGoods(rom, ram).map((t) => {
      const list = (kept.shops[v.shop.house] ??= []);
      if (!list.includes(t)) {
        list.push(t);
        changed();
      }
      return stock(v.shop.house, t, v.shop.cheaper);
    });
    const shops = Object.entries(kept.shops).flatMap(([h, items]) =>
      items.filter((t) => t < 0x41 && names[t]).map((t) => stock(Number(h), t)),
    );
    const pictures: Record<string, string> = {};
    for (const item of [...gear.flat(), ...v.magic, ...v.items, ...shops]) {
      const icon = icons[names.indexOf(item.name)];
      if (icon) pictures[item.name] = icon;
    }
    return {
      place: placeName(v.area, v.room),
      menu: menuChoice(ram, buildOf(rom) ?? WESTERN),
      ocarinaSide: ram[RAM.slots] === 12 ? "Left" : ram[RAM.slots + 1] === 12 ? "Right" : undefined,
      target: landmark(rom, ram, v),
      battle: boss(ram),
      gear,
      icons: pictures,
      shops,
      counter,
      elixir: !!ram[0x959d],
      twoHands: !small && worn[0] >= 4 && worn[0] < 0x80,
      small,
    };
  };
}
