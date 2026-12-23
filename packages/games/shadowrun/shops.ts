// Shadowrun's shops: who sells what, and for how much, read from the ROM's own tables. Pure.
//
// Found from the shop screens' code, after the shops' headings ("Display Available Weapons" and so
// on) were found as text near $1AAA00:
//   $FFF0B6  the shop open now (byte), 0 to 11; $FFF0B7 its kind ($FF guns, 0 magic, 1
//            cyberware, 2 decks), set by each place's code ($1F84E to $1FD6A); $FFF0B8 the
//            counter chosen on its menu, $FFF0D0 the row.
//   $1AAB50  12 longs to the shops' names (the title drawn at the top of the shop, $56B4A).
//   $D4540   the items, $30 bytes each: the name and kind as text (a $80 between, up to $FF),
//            and the price (word +$22). 0 to 14 are guns and grenades, 15 to 49 kit and armour,
//            50 to 63 the spells.
//   Guns ($56E3A): three lists per gun shop (0 to 2), 24 bytes each (8 entries of 3 bytes): the
//            guns at $1AAC86, the kit at $1AAD77, the armour at $1AADBF. An entry is the item,
//            a count given with it (grenades come six to a box) and the shop's price in tenths
//            of the item's own (0: the item's own price; $57A44). Item $45 is the gun clip: its
//            third byte is the price of one clip.
//   Magic ($56E96, shop less 3): the foci at $1AAEB0 and the magic items at $1AAEF8 (the same
//            3-byte entries, the second byte the rating), the spells at $1AAF40, 32 bytes per
//            shop of 4-byte entries: the spell, the highest level taught and the price a level.
//   Decks ($57400): shop 6 is deck shop 0 and any other (the Crime Mall) deck shop 1. The decks
//            at $1AB196, $70 bytes per shop of 14-byte entries (the deck, then its price as a
//            long at +2), named at $1AB100 (24 bytes each); the programs at $1AB276, $30 bytes
//            per shop (combat, defence, mask and sense, $10 each) of 2-byte entries, named at
//            $1AB378 (10 bytes each).
//   Cyberware ($57F40, shop less 7): the prices at $1AB060, 8 longs per shop, in the order of
//            the names at $1AAFA0 (24 bytes each).
//   $1AAC6E  per shop a Negotiation threshold (2 in every shop): above it, each point takes
//            1/32 of the price off, up to 10 points ($57B04).
// Some shops also cut prices for story favours (flags in $FF018F, $57A72); those are not shown.

import { DISTRICTS, districtName } from "./names.ts";

export const SHOP_NAMES = 0x1aab50;
export const SHOP_COUNT = 12;
export const ITEMS = 0xd4540;
export const ITEM_BYTES = 0x30;
export const ITEM_PRICE = 0x22;
export const GUN_LISTS = [0x1aac86, 0x1aad77, 0x1aadbf];
export const MAGIC_FOCI = 0x1aaeb0;
export const MAGIC_ITEMS = 0x1aaef8;
export const MAGIC_SPELLS = 0x1aaf40;
export const SPELL_FIRST = 50;
export const DECKS = 0x1ab196;
export const DECK_NAMES = 0x1ab100;
export const PROGRAMS = 0x1ab276;
export const PROGRAM_NAMES = 0x1ab378;
export const CYBER_PRICES = 0x1ab060;
export const CYBER_NAMES = 0x1aafa0;
export const NEGOTIATION_FLOOR = 0x1aac6e;
export const GUN_CLIP = 0x45;
/** The maglock passkey: its second byte is its rating. */
export const MAGLOCK = 19;

export type ShopKind = "guns" | "magic" | "decks" | "cyberware";

/**
 * Each shop's district (the number of its street area, names.ts) and its way in (the place
 * number, names.ts), from the place tables: the place's name begins with the shop's. The kinds
 * are what each place's code sets ($FFF0B7); the Crime Mall has a gun counter and a deck counter.
 */
export const SHOP_PLACES: { district: number; place: number; kinds: ShopKind[]; what: string }[] = [
  { district: 5, place: 5, kinds: ["guns"], what: "Gun shop" },
  { district: 2, place: 11, kinds: ["guns"], what: "Gun shop" },
  { district: 1, place: 5, kinds: ["guns", "decks"], what: "Guns and decks" },
  { district: 4, place: 3, kinds: ["magic"], what: "Talismonger" },
  { district: 1, place: 3, kinds: ["magic"], what: "Talismonger" },
  { district: 5, place: 3, kinds: ["magic"], what: "Talismonger" },
  { district: 5, place: 4, kinds: ["decks"], what: "Deck shop" },
  { district: 5, place: 2, kinds: ["cyberware"], what: "Cyberware" },
  { district: 2, place: 1, kinds: ["cyberware"], what: "Cyberware" },
  { district: 1, place: 6, kinds: ["cyberware"], what: "Street doc" },
  { district: 4, place: 4, kinds: ["cyberware"], what: "Hospital" },
  { district: 0, place: 0, kinds: ["cyberware"], what: "Hospital" },
];

export interface ShopItem {
  capacity?: number;
  name: string;
  /** Nuyen; for a spell, a level. */
  price: number;
  /** "6 to a box", "rating 3", "to level 6", "each"; "" for none. */
  note: string;
}

export interface ShopSection {
  title: string;
  items: ShopItem[];
}

export interface Shop {
  n: number;
  name: string;
  district: number;
  place: number;
  what: string;
  sections: ShopSection[];
}

function long(rom: Uint8Array, at: number): number {
  return at >= 0 && at + 3 < rom.length ? ((rom[at] << 24) | (rom[at + 1] << 16) | (rom[at + 2] << 8) | rom[at + 3]) >>> 0 : 0xffffffff;
}
const word = (rom: Uint8Array, at: number) => (at + 1 < rom.length ? (rom[at] << 8) | rom[at + 1] : 0);

/** The text at `at` up to $FF (at most `most` bytes), parts split by $80 and trimmed; null when it is not text. */
export function parts(rom: Uint8Array, at: number, most: number): string[] | null {
  const out = [""];
  for (let i = at; i < rom.length && i < at + most; i++) {
    const c = rom[i];
    if (c === 0xff) return out.map((s) => s.replace(/\s+/g, " ").trim());
    if (c === 0x80) out.push("");
    else if (c >= 0x20 && c <= 0x7e) out[out.length - 1] += String.fromCharCode(c);
    else return null;
  }
  return null;
}

/** An item's name from its record ("Predator (heavy pistol)", "Armor Jacket", "Stim Patch"). */
export function itemName(rom: Uint8Array, n: number): string {
  const p = parts(rom, ITEMS + n * ITEM_BYTES, 26);
  if (!p) return "";
  const [name, kind] = [p[0], p[1] ?? ""];
  if (!kind) return name;
  if (!name) return kind;
  return n <= 14 ? `${name} (${kind.toLowerCase()})` : `${name} ${kind}`;
}

export function itemPrice(rom: Uint8Array, n: number): number {
  return word(rom, ITEMS + n * ITEM_BYTES + ITEM_PRICE);
}

/** A list of 3-byte entries (item, count or rating, price in tenths) up to $FF. */
export function itemList(rom: Uint8Array, at: number, rating: boolean): ShopItem[] {
  const out: ShopItem[] = [];
  for (let k = 0; k < 8; k++) {
    const [item, second, tenths] = [rom[at + k * 3], rom[at + k * 3 + 1], rom[at + k * 3 + 2]];
    if (item === undefined || item & 0x80) break;
    if (item === GUN_CLIP) {
      out.push({ name: "Gun clips", price: tenths, note: "each" });
      continue;
    }
    const base = itemPrice(rom, item);
    const price = tenths ? Math.floor((base * tenths) / 10) : base;
    const note =
      rating || item === MAGLOCK ? (second ? `rating ${second}` : "") : second && item >= 12 && item <= 14 ? `${second} to a box` : "";
    out.push({ name: itemName(rom, item), price, note, ...(item < 12 ? { capacity: rom[ITEMS + item * ITEM_BYTES + 0x24] } : {}) });
  }
  return out;
}

const caches = new WeakMap<Uint8Array, Shop[]>();

/** Every shop with what it sells, from the ROM (empty when the ROM does not hold the tables). */
export function shopList(rom: Uint8Array): Shop[] {
  let got = caches.get(rom);
  if (got) return got;
  got = [];
  for (let n = 0; n < SHOP_COUNT; n++) {
    // Each name follows two words (where the title is drawn).
    const p = parts(rom, long(rom, SHOP_NAMES + n * 4) + 4, 40);
    if (!p || p.length !== 1 || !p[0]) {
      got = [];
      break;
    }
    const at = SHOP_PLACES[n];
    const sections: ShopSection[] = [];
    for (const kind of at.kinds) {
      if (kind === "guns") {
        sections.push({ title: "Guns", items: itemList(rom, GUN_LISTS[0] + n * 24, false) });
        sections.push({ title: "Kit", items: itemList(rom, GUN_LISTS[1] + n * 24, false) });
        sections.push({ title: "Armour", items: itemList(rom, GUN_LISTS[2] + n * 24, false) });
      } else if (kind === "magic") {
        const k = n - 3;
        const spells: ShopItem[] = [];
        for (let e = 0; e < 8; e++) {
          const s = MAGIC_SPELLS + k * 32 + e * 4;
          if (rom[s] & 0x80) break;
          spells.push({ name: itemName(rom, SPELL_FIRST + rom[s]), price: word(rom, s + 2), note: `a level, to level ${rom[s + 1]}` });
        }
        sections.push({ title: "Spells", items: spells });
        sections.push({ title: "Magic items", items: itemList(rom, MAGIC_ITEMS + k * 24, true) });
        sections.push({ title: "Foci", items: itemList(rom, MAGIC_FOCI + k * 24, true) });
      } else if (kind === "decks") {
        const k = n === 6 ? 0 : 1;
        const decks: ShopItem[] = [];
        for (let e = 0; e < 8; e++) {
          const s = DECKS + k * 0x70 + e * 14;
          if (rom[s] & 0x80) break;
          decks.push({
            name: (parts(rom, DECK_NAMES + rom[s] * 24, 24) ?? []).filter(Boolean).join(" "),
            price: long(rom, s + 2),
            note: "",
          });
        }
        sections.push({ title: "Cyberdecks", items: decks });
        const programs: string[] = [];
        for (let e = 0; e < 24; e++) {
          const s = PROGRAMS + k * 0x30 + e * 2;
          if (rom[s] & 0x80) continue;
          const name = (parts(rom, PROGRAM_NAMES + rom[s] * 10, 10) ?? [""])[0];
          if (name && !programs.includes(name)) programs.push(name);
        }
        sections.push({
          title: "Programs (the price is by level, in the shop)",
          items: programs.map((name) => ({ name, price: 0, note: "" })),
        });
      } else {
        const k = n - 7;
        const ware: ShopItem[] = [];
        for (let e = 0; e < 8; e++) {
          ware.push({
            name: (parts(rom, CYBER_NAMES + e * 24, 24) ?? []).filter(Boolean).join(" "),
            price: long(rom, CYBER_PRICES + k * 32 + e * 4),
            note: "",
          });
        }
        sections.push({ title: "Cyberware", items: ware });
      }
    }
    got.push({ n, name: p[0], district: at.district, place: at.place, what: at.what, sections: sections.filter((s) => s.items.length) });
  }
  caches.set(rom, got);
  return got;
}

/** The shop behind way in `place` of district `district`, or null. */
export function shopAt(rom: Uint8Array, district: number, place: number): Shop | null {
  return shopList(rom).find((s) => s.district === district && s.place === place) ?? null;
}

/** The share of the price the game takes off for this Negotiation skill (every shop's threshold is read). Pure. */
export function negotiationOff(rom: Uint8Array, negotiation: number, shop = 0): number {
  const floor = rom.length > NEGOTIATION_FLOOR + shop * 2 ? rom[NEGOTIATION_FLOOR + shop * 2] : 2;
  return Math.max(0, Math.min(10, negotiation - floor)) / 32;
}

export interface ShopsView {
  /** False before a game is under way or when the ROM has no shop tables. */
  on: boolean;
  /** The district on show now (a street's number), -1 inside a building or none. */
  here: number;
  /** The player character's Negotiation skill (record +$8C) and the share it takes off. */
  negotiation: number;
  off: number;
  shops: Shop[];
  /** The districts' names by number (names.ts), for the page with no ROM. */
  districts: string[];
}

export const NO_SHOPS: ShopsView = { on: false, here: -1, negotiation: 0, off: 0, shops: [], districts: [] };

/** The shops' view: every shop, the district on show, and what Negotiation takes off. */
export function shopsView(rom: Uint8Array, ram: Uint8Array, here: number): ShopsView {
  const shops = shopList(rom);
  if (!shops.length) return NO_SHOPS;
  const negotiation = ram.length > 0x18c ? ram[0x18c] : 0;
  return {
    on: true,
    here,
    negotiation,
    off: negotiationOff(rom, negotiation),
    shops,
    districts: Array.from({ length: DISTRICTS }, (_, d) => districtName(rom, d)),
  };
}
