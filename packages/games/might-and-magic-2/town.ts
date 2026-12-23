// Might and Magic II: the town board, the shop helper, the hireling roster and the scene the party
// is in. Pure (no Node, no browser).
//
// Measured on US/Europe revision 01, buttons only:
// - The blacksmiths' stock: four lists in the ROM from $BF9A6, each five towns (in area order,
//   Middlegate first) of six item numbers: weapons ($BF9A6), armour ($BF9C4), other things
//   ($BF9E2) and the day's specials ($BFA00, the same items with a bonus that changes by day).
//   Found by walking into Middlegate's blacksmith (4,4) and searching the ROM for the six weapons
//   the shop showed (Dagger 8 ... Nunchakas 30, item numbers 4, 6, 7, 10, 12, 13); its armour,
//   other things and specials agree with the next lists. Prices are the item table's.
// - A rest: the byte $FFCB91 was 0 while the party rested and until the "Rest complete" box was
//   closed; 3 walking, with the menu open, in a shop and in a fight (one rest measured).
// - Hirelings: a member waits at the inn of the town in +$10 of the record (area + 1). The game's
//   own roster (in the cartridge's save memory, which the companion does not read) holds the 24
//   hirelings with their class, level and inn; the list below gives them from the public lists.
//   Their daily pay is not known.

import { compareItem, ITEM_TABLE } from "./foes.ts";
import type { Item, Tables } from "./foes.ts";
import { battleOf } from "./foes.ts";
import { SERVICES, isTown, placeName, serviceAt } from "./places.ts";
import type { NotesLevel, Service } from "./places.ts";
import { areaOf, onMap } from "./panels.ts";
import type { PriceView } from "./prices.ts";

const SHOP_TABLE = 0xbf9a6;
const SHOP_ITEMS = 6;
const TOWNS = 5;
export const SHOP_LISTS = ["Weapons", "Armour", "Other things", "Today's specials"] as const;
const REST = 0xcb91;

/** The blacksmiths' lists: [town][list] of six item numbers, or null when the ROM does not hold them where expected. */
export function shopLists(rom: Uint8Array, tables: Tables | null): number[][][] | null {
  if (!tables || rom.length < SHOP_TABLE + SHOP_LISTS.length * TOWNS * SHOP_ITEMS || ITEM_TABLE > rom.length) return null;
  const out: number[][][] = [];
  for (let t = 0; t < TOWNS; t++) {
    const lists: number[][] = [];
    for (let l = 0; l < SHOP_LISTS.length; l++) {
      const at = SHOP_TABLE + (l * TOWNS + t) * SHOP_ITEMS;
      const list = Array.from(rom.subarray(at, at + SHOP_ITEMS));
      // Weapons and specials are weapons, armour is armour: anything else is not this table.
      const fits = list.every((n) => {
        const kind = tables.items[n]?.kind;
        if (l === 0 || l === 3) return kind === "weapon" || kind === "two-handed weapon" || kind === "missile weapon";
        if (l === 1) return kind === "shield" || kind === "armour" || kind === "helm";
        return n > 0;
      });
      if (!fits) return null;
      lists.push(list);
    }
    out.push(lists);
  }
  return out;
}

/** What the party is doing: the panel surface follows it (companion/pagepanels.ts). */
export type Scene = "none" | "walking" | "town" | "battle" | "rest";

/** The scene of one snapshot: a fight, a rest, standing at a town's service, walking, or none of these (title, menus). */
export function sceneOf(ram: Uint8Array | null): Scene {
  if (!ram) return "none";
  if (battleOf(ram).state !== "none") return "battle";
  if (!onMap(ram)) return "none";
  if (ram[REST] === 0) return "rest";
  const area = areaOf(ram);
  if (isTown(area) && serviceAt(area, ram[0xf3a4], ram[0xf3a6])) return "town";
  return "walking";
}

export interface BoardLine {
  text: string;
  kind: string;
  x?: number;
  y?: number;
  /** The party has stood on or next to it. */
  seen: boolean;
  /** The party stands on it now. */
  here: boolean;
}

export interface ShopItem {
  index: number;
  name: string;
  price: number;
  /** What it is, in a few words (damage or armour class). */
  what: string;
  /** For each member: may use it, and the change against what they wear. */
  members: { name: string; can: boolean; change: number; text: string }[];
}

export interface TownView {
  on: boolean;
  why: string;
  /** The town shown: the one the party is in, else the last one it was in; -1 for none. */
  area: number;
  title: string;
  /** True when the party is in that town now. */
  inside: boolean;
  lines: BoardLine[];
  /** The blacksmith's lists, with the Item compare on (null when off or the table could not be read). */
  shop: { at: boolean; lists: { title: string; items: ShopItem[] }[] } | null;
  shopWhy: string;
  /** What the temple and the training ground would charge each member here (prices.ts); null with the board off or no tables. Set by the companion. */
  prices: PriceView | null;
}

/**
 * The town board at a reveal level (the Place notes setting): Seen, the services the party has
 * stood on or next to; Hints, those and a nudge for the rest; Full, every service with its square.
 * The blacksmith's lists come with the Item compare setting.
 */
export function townView(
  area: number,
  inside: boolean,
  party: { x: number; y: number } | null,
  level: NotesLevel,
  near: (x: number, y: number) => boolean,
  shop: number[][][] | null,
  tables: Tables | null,
  members: { name: string; jobNumber: number; worn: number[] }[],
  compare: boolean,
): TownView {
  const off = (why: string): TownView => ({
    on: false,
    why,
    area,
    title: area >= 0 ? placeName(area) : "",
    inside,
    lines: [],
    shop: null,
    shopWhy: "",
    prices: null,
  });
  if (area < 0) return off("Not in a town yet: the board shows the town the party is in, or was in last.");
  const lines: BoardLine[] = [];
  if (level === "off")
    return {
      ...off("Place notes are off, as in the original game (the Place notes setting)."),
      ...shopPart(area, inside, party, shop, tables, members, compare),
    };
  for (const s of SERVICES) {
    if (s.area !== area) continue;
    const square = s.x !== undefined && s.y !== undefined;
    const seen = square && near(s.x!, s.y!);
    const here = !!party && inside && square && party.x === s.x && party.y === s.y;
    const line = (text: string, withSquare: boolean): BoardLine => ({
      text,
      kind: s.kind,
      ...(withSquare && square ? { x: s.x, y: s.y } : {}),
      seen,
      here,
    });
    if (seen || level === "full") lines.push(line(s.what, true));
    else if (level === "hints" && s.hint) lines.push(line(s.hint, false));
  }
  return {
    on: true,
    why: lines.length ? "" : level === "seen" ? "No service the party has stood next to yet." : "No notes for this town.",
    area,
    title: placeName(area),
    inside,
    lines,
    prices: null,
    ...shopPart(area, inside, party, shop, tables, members, compare),
  };
}

function blacksmithOf(area: number): Service | undefined {
  return SERVICES.find((s) => s.area === area && s.kind === "blacksmith");
}

function shopPart(
  area: number,
  inside: boolean,
  party: { x: number; y: number } | null,
  shop: number[][][] | null,
  tables: Tables | null,
  members: { name: string; jobNumber: number; worn: number[] }[],
  compare: boolean,
): { shop: TownView["shop"]; shopWhy: string } {
  if (!compare)
    return { shop: null, shopWhy: "The blacksmith's lists come with the Item compare setting (Party), off as in the original game." };
  if (!shop || !tables) return { shop: null, shopWhy: "The blacksmiths' lists could not be read from this ROM." };
  const smith = blacksmithOf(area);
  const at = !!party && inside && !!smith && smith.x === party.x && smith.y === party.y;
  const describe = (item: Item) =>
    (item.kind === "shield" || item.kind === "armour" || item.kind === "helm"
      ? `armour class ${item.power}`
      : item.kind === "other"
        ? ""
        : `damage 1 to ${item.power}`) + (item.bonus ? `${item.kind === "other" ? "" : ", "}${item.bonus}` : "");
  const lists = shop[area].map((list, l) => ({
    title: SHOP_LISTS[l],
    items: list.map((index) => {
      const item = tables.items[index];
      return {
        index,
        name: item.name,
        price: item.value,
        what: describe(item),
        members: members.map((m) => ({ name: m.name, ...compareItem(tables, index, m.jobNumber, m.worn) })),
      };
    }),
  }));
  return { shop: { at, lists }, shopWhy: "" };
}

export interface Hireling {
  name: string;
  /** The class as the game numbers it (0 Knight ... 7 Barbarian). */
  job: number;
  /** The level the hireling starts at. */
  level: number;
  /** The town whose inn the hireling waits at, once free to hire (area number). */
  inn: number;
  /** Where the party meets or frees the hireling, in our own words (public lists). */
  met: string;
}

const h = (name: string, job: number, level: number, inn: number, met: string): Hireling => ({ name, job, level, inn, met });

/**
 * The 24 hirelings: names, classes and starting levels from the public lists (almarsguides.com
 * and dungeoncrawl-classics.com, which agree but for one class); the inn each waits at is the
 * game's own (+$10 of each record in its roster, read once from a saved game; not kept here).
 */
export const HIRELINGS: Hireling[] = [
  h("Sir Hyron", 0, 1, 0, "held by kobolds in the cavern under Middlegate (0,15); their mother Nordonna asks for them"),
  h("Drog", 7, 1, 0, "held with Sir Hyron in the cavern under Middlegate (0,15)"),
  h("H K Phooey", 6, 1, 4, "met in Sandsobar (4,10) after a meal at the tavern"),
  h("Thund R.", 7, 3, 3, "met in Vulcania (4,2) after a meal at the tavern and a fight"),
  h("Aeriel", 4, 3, 3, "met with Thund R. in Vulcania (4,2)"),
  h("Big Bootay", 3, 5, 1, "met in Atlantium (0,14)"),
  h("Cleogotcha", 2, 5, 1, "met with Big Bootay in Atlantium (0,14)"),
  h("Harry Kari", 6, 6, 0, "in the cavern under Vulcania (1,14)"),
  h("No Name", 1, 6, 0, "with Harry Kari in the cavern under Vulcania (1,14)"),
  h("Gertrude", 7, 7, 2, "freed in Tundara (15,10)"),
  h("Rat Fink", 5, 7, 2, "freed with Gertrude in Tundara (15,10)"),
  h("Friar Fly", 3, 9, 4, "in Castle Hillstone (8,4)"),
  h("Dark Mage", 4, 9, 4, "with Friar Fly in Castle Hillstone (8,4)"),
  h("Red Duke", 1, 11, 3, "in sector D1 (14,1)"),
  h("Dead Eye", 2, 11, 3, "with Red Duke in sector D1 (14,1)"),
  h("Nakazawa", 6, 13, 1, "in sector B4 (10,1)"),
  h("Sherman", 1, 13, 1, "with Nakazawa in sector B4 (10,1)"),
  h("Flailer", 0, 14, 1, "in sector A3 (8,1)"),
  h("Fumbler", 5, 16, 1, "with Flailer in sector A3 (8,1)"),
  h("Sir Kill", 0, 15, 2, "in Sarakin's Mine (7,2)"),
  h("Jed I", 2, 15, 2, "with Sir Kill in Sarakin's Mine (7,2)"),
  h("Holy Moley", 3, 19, 1, "in Dawn's Cavern (4,11)"),
  h("Slick Pick", 5, 25, 1, "with Holy Moley in Dawn's Cavern (4,11)"),
  h("Mr. Wizard", 4, 21, 4, "in sector D3 (1,14)"),
];

const CLASS_NAMES = ["Knight", "Paladin", "Archer", "Cleric", "Sorcerer", "Robber", "Ninja", "Barbarian"];
/** Names compared without case, spaces or full stops ("Mr. Wizard" and "Mr Wizard" are one). */
export const nameKey = (name: string) => name.toLowerCase().replace(/[\s.]/g, "");

/** The setting "Hirelings": off (as the original game), the ones met, or all 24. */
export type HireLevel = "off" | "met" | "all";
export const HIRE_LEVELS: { value: HireLevel; label: string }[] = [
  { value: "off", label: "Off" },
  { value: "met", label: "Met" },
  { value: "all", label: "All" },
];
export function hireLevel(text: string | null | undefined): HireLevel {
  return text === "met" || text === "all" ? text : "off";
}

/** What the companion keeps of a hireling met: the level last seen, and where and when first met. */
export interface HireMet {
  level: number;
  area: number;
  day: number;
  year: number;
}

/** The hirelings met, fed with the party and the journal; kept with the game in hirelings.json. */
export class HireRecord {
  readonly met = new Map<string, HireMet>();
  changed = false;

  load(saved: unknown): void {
    if (!saved || typeof saved !== "object") return;
    for (const [key, v] of Object.entries(saved as Record<string, HireMet>)) {
      if (!HIRELINGS.some((x) => nameKey(x.name) === key) || !v || !Number.isInteger(v.level)) continue;
      this.met.set(key, {
        level: v.level,
        area: Number.isInteger(v.area) ? v.area : -1,
        day: Number(v.day) || 0,
        year: Number(v.year) || 0,
      });
    }
  }

  save(): Record<string, HireMet> {
    return Object.fromEntries(this.met);
  }

  /** A member of the party, or a name in a line the game showed: either is a hireling met. */
  see(name: string, level: number | null, area: number, when: { day: number; year: number } | null): void {
    const key = nameKey(name);
    const known = HIRELINGS.find((x) => nameKey(x.name) === key);
    if (!known) return;
    const had = this.met.get(key);
    if (!had) {
      this.met.set(key, { level: level ?? known.level, area, day: when?.day ?? 0, year: when?.year ?? 0 });
      this.changed = true;
    } else if (level !== null && level !== had.level) {
      had.level = level;
      this.changed = true;
    }
  }

  /** Every hireling named in a text (the journal's lines). */
  seeText(text: string, area: number, when: { day: number; year: number } | null): void {
    const flat = nameKey(text);
    for (const x of HIRELINGS) if (nameKey(x.name).length >= 4 && flat.includes(nameKey(x.name))) this.see(x.name, null, area, when);
  }
}

export interface HireLine {
  name: string;
  job: string;
  level: number;
  /** The town whose inn the hireling waits at. */
  waits: string;
  met: boolean;
  inParty: boolean;
  /** Where the party meets or frees the hireling (All only, and for the ones not yet met). */
  where: string;
}

export interface HireView {
  on: boolean;
  why: string;
  lines: HireLine[];
  metCount: number;
  /** In the party now. */
  hired: string[];
  /** The party's gold. */
  gold: number;
  /** The pay a day for the hirelings in the party, in words (the game's rule is not known). */
  pay: string;
}

/** The hireling roster: Met, the hirelings met (and any in the party); All, the 24. */
export function hireView(record: HireRecord, party: { name: string; level: number; gold: number }[], level: HireLevel): HireView {
  if (level === "off")
    return {
      on: false,
      why: "The hireling roster is off, as in the original game (the Hirelings setting).",
      lines: [],
      metCount: 0,
      hired: [],
      gold: 0,
      pay: "",
    };
  const inParty = new Map(party.map((m) => [nameKey(m.name), m]));
  const lines: HireLine[] = [];
  for (const x of HIRELINGS) {
    const key = nameKey(x.name);
    const member = inParty.get(key);
    const met = record.met.get(key);
    if (!met && !member && level !== "all") continue;
    lines.push({
      name: x.name,
      job: CLASS_NAMES[x.job],
      level: member?.level ?? met?.level ?? x.level,
      waits: placeName(x.inn),
      met: !!met || !!member,
      inParty: !!member,
      where: met || member ? "" : x.met,
    });
  }
  const hired = HIRELINGS.filter((x) => inParty.has(nameKey(x.name))).map((x) => x.name);
  return {
    on: true,
    why: lines.length ? "" : "No hireling met yet.",
    lines,
    metCount: record.met.size,
    hired,
    gold: party.reduce((s, m) => s + m.gold, 0),
    pay: hired.length
      ? "Pay a day: not known yet (it rises with the hireling's level and is paid at each rest)."
      : "No hireling in the party: nothing to pay.",
  };
}
