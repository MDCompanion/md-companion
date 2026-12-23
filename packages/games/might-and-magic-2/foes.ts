// Might and Magic II: the foe and item tables read from the player's own ROM at run time, the foes of
// the current fight read from work RAM, the foe card at three reveal levels, the bestiary the
// companion keeps, and the item compare. Pure (no Node, no browser). Nothing here holds a name, a
// number or a line of the game's: every name and figure comes out of the ROM the player supplied.
//
// Measured on US/Europe revision 01, buttons only:
// - Foe table: ROM $2A03A, 256 records of 26 bytes, in the public foe list's index order. A name
//   of 14 characters with the high bit set, then 12 packed bytes (see `foeAt`). The game unpacks
//   the record of the kind it is looking at to work RAM $FFFEE0.
// - Item table: ROM $2BB66, 256 records of 6 bytes (see `itemAt`); item names are a text block.
// - Text blocks: a 12-byte header (count, number, packed size, unpacked size) and LZSS data
//   (flag byte, low bit first; a 1 is a literal; a 0 is two bytes: a 12-bit place in a 4096-byte
//   ring that starts at $FEE, and a length less 3). Each string is a length byte and its letters.
//   Number $3EE holds the 256 item names, $38A what a foe's touch does, $38B what a foe does
//   instead of hitting, $393 the names of the statistics an item can raise.
// - The fight in work RAM: the number of foes still standing is the byte $FFFE4A, their kinds one
//   byte each from $FFFDC2, their hit points one word each from $FFFF8E (both lists close up when
//   a foe falls). The byte $FFFE40 is 2 while the fight is fought, 0 at the "Encounter!" choice
//   (the kinds are known then, the hit points not yet) and 0 again afterwards.

import { u16 as word, u32 as long } from "../shared/bytes.ts";

export const FOE_TABLE = 0x2a03a;
export const FOE_BYTES = 26;
const FOE_NAME = 14;
export const ITEM_TABLE = 0x2bb66;
export const ITEM_BYTES = 6;
const COUNT = 256;

const BLOCK_ITEM_NAMES = 0x3ee;
const BLOCK_TOUCH = 0x38a;
const BLOCK_SPECIAL = 0x38b;
const BLOCK_STATS = 0x393;

const FOES_LEFT = 0xfe4a;
const FOE_KINDS = 0xfdc2;
const FOE_HP = 0xff8e;
const FIGHT_STATE = 0xfe40;
const FOUGHT = 2;
/** The most foes read from one fight: ten were seen at once, and the lists have room for no more than twelve. */
export const MOST_FOES = 10;

/** Unpacks one LZSS run, or null when the data does not give exactly `unpacked` bytes. */
export function unpack(rom: Uint8Array, at: number, packed: number, unpacked: number): Uint8Array | null {
  const ring = new Uint8Array(4096);
  let r = 0xfee;
  const out = new Uint8Array(unpacked);
  let n = 0;
  let pos = at;
  const end = at + packed;
  let flags = 0;
  while (n < unpacked) {
    flags >>= 1;
    if (!(flags & 0x100)) {
      if (pos >= end) return null;
      flags = rom[pos++] | 0xff00;
    }
    if (flags & 1) {
      if (pos >= end) return null;
      const c = rom[pos++];
      out[n++] = c;
      ring[r] = c;
      r = (r + 1) & 0xfff;
    } else {
      if (pos + 1 >= end) return null;
      const from = rom[pos] | ((rom[pos + 1] & 0xf0) << 4);
      const length = (rom[pos + 1] & 0x0f) + 3;
      pos += 2;
      for (let k = 0; k < length && n < unpacked; k++) {
        const c = ring[(from + k) & 0xfff];
        out[n++] = c;
        ring[r] = c;
        r = (r + 1) & 0xfff;
      }
    }
  }
  return out;
}

/** The game's letters as ours: it uses a few of the old Macintosh set's quote marks. */
function letter(c: number): string {
  if (c === 0xd5 || c === 0xd4) return "'";
  if (c === 0xd2 || c === 0xd3) return '"';
  return c >= 32 && c < 127 ? String.fromCharCode(c) : "";
}

/** The strings of the text block with this number and count, found by its header, or null. */
export function textBlock(rom: Uint8Array, id: number, count: number): string[] | null {
  for (let at = 0; at + 12 < rom.length; at += 2) {
    if (rom[at + 3] !== (id & 0xff) || word(rom, at) !== count || word(rom, at + 2) !== id) continue;
    const packed = long(rom, at + 4);
    const unpacked = long(rom, at + 8);
    if (packed < 1 || unpacked < count || unpacked > 0x10000 || at + 12 + packed > rom.length) continue;
    const data = unpack(rom, at + 12, packed, unpacked);
    if (!data) continue;
    const out: string[] = [];
    let p = 0;
    while (out.length < count && p < data.length) {
      const length = data[p++];
      let s = "";
      for (let k = 0; k < length && p + k < data.length; k++) s += letter(data[p + k]);
      p += length;
      out.push(s.trim());
    }
    if (out.length === count) return out;
  }
  return null;
}

export interface Foe {
  index: number;
  name: string;
  hp: number;
  ac: number;
  speed: number;
  /** Experience for beating one, or 0 when the byte is of a kind not decoded. */
  xp: number;
  attacks: number;
  /** Each attack does 1 to this much. */
  damage: number;
  /** What it shrugs off: Fire, Electricity, Acid, Cold, Poison, Sleep. */
  resists: string[];
  /** The chance in a hundred that a spell fails on it. */
  magic: number;
  /** What its touch does (the game's own words from the ROM), or "". */
  touch: string;
  /** What it may do instead of hitting (the game's own words), with the chance in a hundred; "" and 0 when nothing. */
  special: string;
  specialChance: number;
  undead: boolean;
  /** Attacks from a distance. */
  missile: boolean;
  /** Closes in on the party. */
  advances: boolean;
  regenerates: boolean;
  /** Calls more of its kind. */
  friends: boolean;
  /** 0 none, 1 a little gold, 2 a lot, 3 a hoard. */
  gold: number;
  gems: boolean;
  /** The level of item it may leave, 0 to 3. */
  itemLevel: number;
}

const scaled = (b: number) => ((b & 31) + 1) * (b & 0x20 ? 10 : 1);
/** The steps of the packed experience and price bytes: three bits of size, five of number. Size 3 was never seen with a known value. */
const SIZES = [1, 10, 100, 0, 1000, 10000, 100000, 1000000];

/**
 * One record of the foe table. The 12 packed bytes after the name; the six numbers were checked
 * against the public foe list for 55 kinds (none differ), the flags for about 20, and hit points
 * and experience against the game's own unpacked copy for one:
 * 0 hit points (six bits + 1, times 10 to the power of the top two); 1 experience (five bits + 1,
 * times the size in the top three); 2 treasure (bits 0-1 item level, bit 2 gems, bits 3-4 gold);
 * 3 what it does instead of hitting (five bits) and how often in sevenths (top three); 4 touch
 * (five bits), bit 6 missile, bit 7 undead; 5 bit 7 calls friends; 6 attacks less one (low four);
 * 8 armour class, 9 damage, 10 speed (five bits + 1, times ten when bit 5 is set), whose top two
 * bits are: 8 advances and regenerates, 9 fire and electricity, 10 acid and cold; 11 bit 0
 * sleep, bit 1 poison, top three bits the magic resistance in tens.
 */
export function foeAt(rom: Uint8Array, index: number, touch: string[], special: string[]): Foe | null {
  const at = FOE_TABLE + index * FOE_BYTES;
  if (at + FOE_BYTES > rom.length) return null;
  let name = "";
  for (let k = 0; k < FOE_NAME; k++) {
    const c = rom[at + k];
    if (c < 0xa0) return null;
    name += String.fromCharCode(c & 0x7f);
  }
  const b = rom.subarray(at + FOE_NAME, at + FOE_BYTES);
  const resists: string[] = [];
  if (b[9] & 0x40) resists.push("Fire");
  if (b[9] & 0x80) resists.push("Electricity");
  if (b[10] & 0x40) resists.push("Acid");
  if (b[10] & 0x80) resists.push("Cold");
  if (b[11] & 0x02) resists.push("Poison");
  if (b[11] & 0x01) resists.push("Sleep");
  const sevenths = b[3] >> 5;
  return {
    index,
    name: name.trim(),
    hp: ((b[0] & 63) + 1) * 10 ** (b[0] >> 6),
    ac: scaled(b[8]),
    speed: scaled(b[10]),
    xp: ((b[1] & 31) + 1) * SIZES[b[1] >> 5],
    attacks: (b[6] & 15) + 1,
    damage: scaled(b[9]),
    resists,
    magic: (b[11] >> 5) * 10,
    touch: b[4] & 31 ? (touch[(b[4] & 31) - 1] ?? "") : "",
    special: sevenths ? (special[b[3] & 31] ?? "") : "",
    specialChance: Math.round((sevenths * 100) / 7),
    undead: (b[4] & 0x80) !== 0,
    missile: (b[4] & 0x40) !== 0,
    advances: (b[8] & 0x40) !== 0,
    regenerates: (b[8] & 0x80) !== 0,
    friends: (b[5] & 0x80) !== 0,
    gold: (b[2] >> 3) & 3,
    gems: (b[2] & 4) !== 0,
    itemLevel: b[2] & 3,
  };
}

export type ItemKind = "weapon" | "two-handed weapon" | "missile weapon" | "shield" | "armour" | "helm" | "other";
/** The table's order, as the ROM has it: the kinds come in runs. */
const KIND_RUNS: [number, number, ItemKind][] = [
  [1, 65, "weapon"],
  [66, 91, "two-handed weapon"],
  [92, 110, "missile weapon"],
  [115, 126, "shield"],
  [127, 154, "armour"],
  [155, 159, "helm"],
];
export function itemKind(index: number): ItemKind {
  for (const [from, to, kind] of KIND_RUNS) if (index >= from && index <= to) return kind;
  return "other";
}
/** The place an item takes when worn: two things with the same place are compared. */
function place(kind: ItemKind): string {
  return kind === "weapon" || kind === "two-handed weapon" ? "hand" : kind;
}

export interface Item {
  index: number;
  name: string;
  kind: ItemKind;
  /** One bit per class that may NOT use it: bit 7 the first class (Knight) down to bit 0 the eighth (Barbarian). */
  barred: number;
  /** A weapon's most damage (1 to this), or a piece of armour's armour class; 0 for other things. */
  power: number;
  /** What wearing it adds, as "Luck +15", or "". */
  bonus: string;
  /** Its price in gold, or 0 when not decoded. */
  value: number;
}

/**
 * One record of the item table: 0 the classes barred, 1 what wearing it raises (top four bits,
 * a statistic's number) and by how much (low four), 2 not decoded (what using it does), 3 the
 * price (five bits times the size in the top three), 4 damage or armour class, 5 always 0.
 */
export function itemAt(rom: Uint8Array, index: number, names: string[], stats: string[]): Item | null {
  const at = ITEM_TABLE + index * ITEM_BYTES;
  if (at + ITEM_BYTES > rom.length) return null;
  const b = rom.subarray(at, at + ITEM_BYTES);
  const amount = b[1] & 15;
  return {
    index,
    name: names[index] ?? `Item ${index}`,
    kind: itemKind(index),
    barred: b[0],
    power: b[4],
    bonus: amount ? `${stats[b[1] >> 4] ?? "?"} +${amount}` : "",
    value: (b[3] & 31) * SIZES[b[3] >> 5],
  };
}

export interface Tables {
  foes: Foe[];
  items: Item[];
}

/** Both tables from a ROM, or null when it is not one they can be read from (another game, another revision). */
export function readTables(rom: Uint8Array): Tables | null {
  const names = textBlock(rom, BLOCK_ITEM_NAMES, COUNT);
  if (!names) return null;
  const touch = textBlock(rom, BLOCK_TOUCH, 30) ?? [];
  const special = textBlock(rom, BLOCK_SPECIAL, 32) ?? [];
  const stats = textBlock(rom, BLOCK_STATS, 16) ?? [];
  const foes: Foe[] = [];
  const items: Item[] = [];
  for (let i = 0; i < COUNT; i++) {
    const foe = foeAt(rom, i, touch, special);
    const item = itemAt(rom, i, names, stats);
    if (!foe || !item) return null;
    foes.push(foe);
    items.push(item);
  }
  // The item table has no name to check it by: its first record is the empty item and its sixth byte is never used.
  for (let i = 0; i < COUNT; i++) if (rom[ITEM_TABLE + i * ITEM_BYTES + 5] !== 0) return null;
  return { foes, items };
}

export interface Battle {
  /** "none"; "meeting" at the Encounter choice (kinds known, hit points not yet); "fight". */
  state: "none" | "meeting" | "fight";
  /** The foes still standing, in the game's order. `hp` is -1 before the fight is joined. */
  foes: { kind: number; hp: number }[];
}

/** The foes of the current fight from one work-RAM snapshot. */
export function battleOf(ram: Uint8Array): Battle {
  const left = ram[FOES_LEFT];
  const fought = ram[FIGHT_STATE] === FOUGHT;
  if (left < 1) return { state: "none", foes: [] };
  const foes: { kind: number; hp: number }[] = [];
  let any = false;
  for (let i = 0; i < Math.min(left, MOST_FOES); i++) {
    const kind = ram[FOE_KINDS + i];
    if (kind) any = true;
    foes.push({ kind, hp: fought ? word(ram, FOE_HP + i * 2) : -1 });
  }
  // After a lost fight the count stays but the kinds are wiped: that is no fight.
  if (!fought && !any) return { state: "none", foes: [] };
  return { state: fought ? "fight" : "meeting", foes };
}

/** The setting "Foe details": off (as the original game), what the party has met, or the whole table. */
export type FoeLevel = "off" | "seen" | "full";
export const FOE_LEVELS: { value: FoeLevel; label: string }[] = [
  { value: "off", label: "Off" },
  { value: "seen", label: "Seen" },
  { value: "full", label: "Full" },
];
export function foeLevel(text: string | null | undefined): FoeLevel {
  return text === "seen" || text === "full" ? text : "off";
}

/** What the companion keeps of one kind of foe. */
export interface Met {
  /** Fights it was in. */
  fights: number;
  /** The most met at once. */
  most: number;
  /** The areas it was met in (the game's own numbers). */
  areas: number[];
}

/** The foes met so far, fed with work-RAM snapshots; saved with the game. */
export class Bestiary {
  readonly met = new Map<number, Met>();
  changed = false;
  /** The kinds counted for the fight now on, and how many foes it had at the last look. */
  private now = new Set<number>();
  private left = 0;

  load(saved: unknown): void {
    if (!saved || typeof saved !== "object") return;
    for (const [key, value] of Object.entries(saved as Record<string, Met>)) {
      const kind = Number(key);
      if (!Number.isInteger(kind) || kind < 0 || kind >= COUNT || !value || !Number.isInteger(value.fights)) continue;
      this.met.set(kind, {
        fights: value.fights,
        most: Number.isInteger(value.most) ? value.most : 1,
        areas: Array.isArray(value.areas) ? value.areas.filter((a) => Number.isInteger(a)) : [],
      });
    }
  }

  save(): Record<string, Met> {
    return Object.fromEntries(this.met);
  }

  /** One snapshot: a new fight (or a new wave of one) adds a fight to each kind in it. */
  observe(ram: Uint8Array, area: number): void {
    const battle = battleOf(ram);
    if (battle.state === "none") {
      this.now.clear();
      this.left = 0;
      return;
    }
    // More foes than at the last look is a new wave: the kinds are counted again.
    if (battle.foes.length > this.left) this.now.clear();
    this.left = battle.foes.length;
    const count = new Map<number, number>();
    for (const f of battle.foes) count.set(f.kind, (count.get(f.kind) ?? 0) + 1);
    for (const [kind, n] of count) {
      let m = this.met.get(kind);
      if (!m) {
        m = { fights: 0, most: 0, areas: [] };
        this.met.set(kind, m);
      }
      if (!this.now.has(kind)) {
        this.now.add(kind);
        m.fights++;
        this.changed = true;
      }
      if (n > m.most) {
        m.most = n;
        this.changed = true;
      }
      if (!m.areas.includes(area)) {
        m.areas.push(area);
        this.changed = true;
      }
    }
  }

  /** True when the party has met this kind in a fight before the one now on. */
  knownBefore(kind: number): boolean {
    const m = this.met.get(kind);
    return !!m && (m.fights > 1 || !this.now.has(kind));
  }
}

/** The lines of a foe's card: what it is and what it can do, in our own words around the ROM's figures. */
export function foeLines(f: Foe): string[] {
  const lines = [
    `Hit points ${f.hp}, armour class ${f.ac}, speed ${f.speed}.`,
    `${f.attacks > 1 ? `${f.attacks} attacks` : "1 attack"} of 1 to ${f.damage}.`,
  ];
  const does: string[] = [];
  if (f.touch) does.push(`touch: ${f.touch}`);
  if (f.special) does.push(`${f.specialChance}% of turns: ${f.special}`);
  if (does.length) lines.push(`Can do: ${does.join("; ")}.`);
  const ways: string[] = [];
  if (f.undead) ways.push("undead");
  if (f.missile) ways.push("attacks from a distance");
  if (f.advances) ways.push("closes in");
  if (f.regenerates) ways.push("heals itself");
  if (f.friends) ways.push("calls friends");
  if (ways.length) lines.push(`Ways: ${ways.join(", ")}.`);
  if (f.resists.length || f.magic) lines.push(`Resists: ${[...f.resists, ...(f.magic ? [`magic ${f.magic}%`] : [])].join(", ")}.`);
  const leaves = [
    f.gold ? ["", "a little gold", "a lot of gold", "a hoard of gold"][f.gold] : "",
    f.gems ? "gems" : "",
    f.itemLevel ? `an item (level ${f.itemLevel})` : "",
  ].filter((s) => s);
  lines.push(`Worth ${f.xp ? f.xp : "?"} experience` + (leaves.length ? `; may leave ${leaves.join(", ")}.` : "."));
  return lines;
}

export interface FoeCard {
  kind: number;
  name: string;
  /** How many stand in this fight (0 in the bestiary). */
  count: number;
  /** Each one's hit points now; only on Full, and only once the fight is joined. */
  hp: number[];
  /** What the companion says of it at the chosen level. */
  lines: string[];
}

export interface BattleView {
  /** False when the setting is off or the tables could not be read; `why` says so. */
  on: boolean;
  why: string;
  state: Battle["state"];
  cards: FoeCard[];
}

/**
 * The Battle tab. Off: nothing, as the original game. Seen: each kind's name and number (the game
 * shows those itself) and, for a kind the party has fought before, what it can do. Full: the
 * table for every kind, and each foe's hit points now (which this version of the game never shows).
 */
export function battleView(
  ram: Uint8Array | null,
  tables: Tables | null,
  bestiary: Bestiary,
  level: FoeLevel,
  /** Lines about the party's spells against a foe (spells.ts, suitLines), added to the card of a foe the companion tells about. */
  suit: (foe: Foe) => string[] = () => [],
): BattleView {
  if (level === "off")
    return { on: false, why: "Foe details are off, as in the original game (the Foe details setting).", state: "none", cards: [] };
  if (!tables) return { on: false, why: "The foe table could not be read from this ROM.", state: "none", cards: [] };
  const battle = ram ? battleOf(ram) : { state: "none" as const, foes: [] };
  const cards: FoeCard[] = [];
  for (const f of battle.foes) {
    let card = cards.find((c) => c.kind === f.kind);
    if (!card) {
      const foe = tables.foes[f.kind];
      const known = level === "full" || bestiary.knownBefore(f.kind);
      card = {
        kind: f.kind,
        name: foe.name,
        count: 0,
        hp: [],
        lines: known ? [...foeLines(foe), ...suit(foe)] : ["First meeting: nothing is known of it yet."],
      };
      cards.push(card);
    }
    card.count++;
    if (level === "full" && f.hp >= 0) card.hp.push(f.hp);
  }
  return { on: true, why: battle.state === "none" ? "No fight." : "", state: battle.state, cards };
}

export interface BestiaryView {
  on: boolean;
  why: string;
  cards: (FoeCard & { fights: number; most: number; areas: number[] })[];
  /** How many kinds the party has met, and how many there are. */
  metCount: number;
  total: number;
}

/** The bestiary: on Seen the kinds met, each with its card; on Full every kind in the table. */
export function bestiaryView(tables: Tables | null, bestiary: Bestiary, level: FoeLevel): BestiaryView {
  if (level === "off") return { on: false, why: "Foe details are off, as in the original game.", cards: [], metCount: 0, total: 0 };
  if (!tables) return { on: false, why: "The foe table could not be read from this ROM.", cards: [], metCount: 0, total: 0 };
  const cards: BestiaryView["cards"] = [];
  for (const foe of tables.foes) {
    const m = bestiary.met.get(foe.index);
    if (!m && level !== "full") continue;
    cards.push({
      kind: foe.index,
      name: foe.name,
      count: 0,
      hp: [],
      lines: foeLines(foe),
      fights: m?.fights ?? 0,
      most: m?.most ?? 0,
      areas: m?.areas ?? [],
    });
  }
  return { on: true, why: cards.length ? "" : "No foe met yet.", cards, metCount: bestiary.met.size, total: tables.foes.length };
}

/** The setting "Item compare": off (as the original game) or on. */
export function compareOn(text: string | null | undefined): boolean {
  return text === "on";
}

export interface Compared {
  /** False when the member's class may not use the item. */
  can: boolean;
  /** More than 0: better than what is worn in that place; less: worse; 0: the same or not comparable. */
  change: number;
  text: string;
}

/**
 * Whether an item is better for a member than what they wear in the same place (hand, missile
 * weapon, shield, armour, helm), by the ROM's damage or armour class. `job` is the class number
 * (0 Knight to 7 Barbarian), `worn` the item numbers worn.
 */
export function compareItem(tables: Tables, index: number, job: number, worn: number[]): Compared {
  const item = tables.items[index];
  if (!item || index === 0) return { can: false, change: 0, text: "" };
  if (job >= 0 && job < 8 && item.barred & (0x80 >> job)) return { can: false, change: 0, text: "cannot use it" };
  if (item.kind === "other") return { can: true, change: 0, text: "can use it" + (item.bonus ? ` (${item.bonus})` : "") };
  const what = item.kind === "shield" || item.kind === "armour" || item.kind === "helm" ? "armour class" : "damage";
  const same = worn.map((w) => tables.items[w]).filter((w) => w && w.index !== 0 && place(w.kind) === place(item.kind));
  if (worn.includes(index)) return { can: true, change: 0, text: "wears it" };
  if (same.length === 0) return { can: true, change: item.power, text: `+${item.power} ${what}: nothing worn there` };
  const best = same.reduce((a, b) => (b.power > a.power ? b : a));
  const change = item.power - best.power;
  const against = `against the ${best.name}`;
  return {
    can: true,
    change,
    text:
      change > 0
        ? `better: +${change} ${what} ${against}`
        : change < 0
          ? `worse: ${change} ${what} ${against}`
          : `the same ${what} as the ${best.name}`,
  };
}

export interface GearView {
  on: boolean;
  why: string;
  members: { name: string; worn: { index: number; name: string }[]; pack: { index: number; name: string }[] }[];
  /** The picked item and how it compares for each member, or null when none is picked. */
  picked: {
    index: number;
    name: string;
    kind: ItemKind;
    summary: string;
    lines: { name: string; can: boolean; change: number; text: string }[];
  } | null;
}

/** The party's equipment and the compare for a picked item. `party` gives each member's name, class number and item numbers. */
export function gearView(
  tables: Tables | null,
  party: { name: string; jobNumber: number; worn: number[]; pack: number[] }[],
  on: boolean,
  picked: number,
): GearView {
  if (!on) return { on: false, why: "Item compare is off, as in the original game (the Item compare setting).", members: [], picked: null };
  if (!tables) return { on: false, why: "The item table could not be read from this ROM.", members: [], picked: null };
  const named = (list: number[]) => list.map((index) => ({ index, name: tables.items[index]?.name ?? `Item ${index}` }));
  const item = picked > 0 ? tables.items[picked] : undefined;
  return {
    on: true,
    why: "",
    members: party.map((m) => ({ name: m.name, worn: named(m.worn), pack: named(m.pack) })),
    picked: item
      ? {
          index: item.index,
          name: item.name,
          kind: item.kind,
          summary:
            (item.kind === "other"
              ? "Not a weapon or armour"
              : item.kind === "shield" || item.kind === "armour" || item.kind === "helm"
                ? `A ${item.kind}, armour class ${item.power}`
                : `A ${item.kind}, damage 1 to ${item.power}`) +
            (item.bonus ? `, ${item.bonus}` : "") +
            (item.value ? `, price ${item.value}` : "") +
            ".",
          lines: party.map((m) => ({ name: m.name, ...compareItem(tables, item.index, m.jobNumber, m.worn) })),
        }
      : null,
  };
}
