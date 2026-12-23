// Phantasy Star II's companion panels: the party, and the dungeon floor map (dungeon.ts, the same
// FloorBook the Node host feeds). Pure. Never writes the game's memory. Fed by work-RAM snapshots
// only, so the same code runs in the standalone page (companion/pagepanels.ts) and in tests.
//
// The party (the public disassembly jon13doe/SEGA_ps2_disasm, ps2.constants.asm, names only;
// checked on the running game): eight character records of $40 bytes from $FFC000 (the first piece of
// a save slot, saveslots.ts): the condition byte at +0 (bit 7 poisoned), hit points now and greatest
// at +2 and +4, technique points at +6 and +8, the level word at +$A, and the name at +$38: eight
// bytes, letters from $27 (A) to $40 (Z), $26 a space. The same constants name two more conditions:
// bit 6 of the condition byte asleep, and the byte at +1 a paralysis timer (paralysed while it is not
// 0); bits 0 and 1 are a battle's defence and a technique's effect, not conditions, and are not shown.
// The word at $FFC600 is the number of members less one (the opening party of two has 1 there; both
// earned the first fight's experience), and the words from $FFC608 are the members' numbers, the
// leader first.
//
// Enemies in battle (the same disassembly, ps2.asm's enemy loading and the enemy name window;
// checked on ps2_battle one frame on, a Mosquito and a Fire Ant at 9 / 9 each): the byte at
// $FFF600 is the game mode, $14 in battle. Up to two groups of one kind each: at $FFCB10 the
// number in the first group less one and at $FFCB12 its enemy number, at $FFCB14 and $FFCB16 the
// same for the second ($FFFF when there is none). Each enemy has a $40-byte record from $FFC200,
// the first group's first, laid out as a member's: hit points now at +2 and most at +4. The names
// are a table in the ROM, ten bytes per enemy number (A is $0B, 0 is a space), found at run time
// by the bytes of the routine that reads it (lea table,a3; move.w d0,d1; mulu.w #$A,d1).

import { FloorBook, isDungeon } from "./dungeon.ts";
import { Keeper } from "../shared/keptmap.ts";
import type { KeptRecord } from "../shared/keptmap.ts";
import type { FloorView } from "./dungeon.ts";
import type {
  AreaView,
  ArtPanelView,
  ChestDetail,
  EnemyView,
  MapStyle,
  MemberView,
  Scene,
  UnexploredMode,
} from "../phantasy-star-4/panels.ts";
import { OBJECTS, OBJECTS_END, OBJECT_BYTES } from "./sprites.ts";
import { u16 as word, u32 } from "../shared/bytes.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";
import type { PictureView } from "../shared/artmap.ts";
import { MAP_HEIGHT, MAP_INDEX, MAP_WIDTH, MODE_MAP } from "./wideview.ts";
import { goalOf } from "./goals.ts";

export const RECORDS = 0xc000;
export const RECORD_BYTES = 0x40;
export const CHARACTERS = 8;
export const STATUS_AT = 0x00;
export const HP_AT = 0x02;
export const HP_MAX_AT = 0x04;
export const TP_AT = 0x06;
export const TP_MAX_AT = 0x08;
export const LEVEL_AT = 0x0a;
export const NAME_AT = 0x38;
export const NAME_BYTES = 8;
export const POISONED = 0x80;
export const ASLEEP = 0x40;
export const PARALYSIS_AT = 0x01;
export const PARTY_LESS_ONE = 0xc600;
export const PARTY_IDS = 0xc608;
export const MAX_PARTY = 4;

function letter(b: number): string {
  if (b >= 0x27 && b <= 0x40) return String.fromCharCode(65 + b - 0x27);
  return " ";
}

/** The game mode byte; $14 is a battle. */
export const GAME_MODE = 0xf600;
export const MODE_BATTLE = 0x14;
export const ENEMY_RECORDS = 0xc200;
export const ENEMY_GROUPS = 0xcb10;
const NAME_LETTERS = 10;

/** Enemy number to its name from the ROM's table, or null when the table is not found. Pure. */
export function enemyNamesReader(rom: Uint8Array | null): ((id: number) => string) | null {
  if (!rom) return null;
  for (let i = 0; i + 12 <= rom.length; i += 2) {
    // lea (table).l,a3 / move.w d0,d1 / mulu.w #$A,d1
    if (
      rom[i] !== 0x47 ||
      rom[i + 1] !== 0xf9 ||
      word(rom, i + 6) !== 0x3200 ||
      word(rom, i + 8) !== 0xc2fc ||
      word(rom, i + 10) !== 0x000a
    )
      continue;
    const table = u32(rom, i + 2);
    if (table >= rom.length) return null;
    return (id) => {
      let name = "";
      for (let k = 0; k < NAME_LETTERS; k++) {
        const b = rom[table + id * NAME_LETTERS + k] ?? 0;
        name +=
          b >= 0x0b && b <= 0x24
            ? String.fromCharCode(54 + b)
            : b >= 1 && b <= 10
              ? String.fromCharCode(47 + b)
              : b === 0x46
                ? "-"
                : b === 0x40
                  ? "."
                  : " ";
      }
      return name.trim();
    };
  }
  return null;
}

/** The enemies of the battle under way, first group first; call only in battle. Pure. */
export function enemiesView(ram: Uint8Array, names: ((id: number) => string) | null): EnemyView[] {
  const out: EnemyView[] = [];
  let slot = 0;
  for (let g = 0; g < 2; g++) {
    const lessOne = word(ram, ENEMY_GROUPS + g * 4);
    if (lessOne >= 8) continue;
    const id = word(ram, ENEMY_GROUPS + g * 4 + 2);
    for (let k = 0; k <= lessOne && slot < 8; k++, slot++) {
      const base = ENEMY_RECORDS + slot * RECORD_BYTES;
      const hpMax = word(ram, base + HP_MAX_AT);
      // A record not yet filled (the first frame of a battle) is left out.
      if (hpMax) out.push({ name: names?.(id) || `Enemy ${slot + 1}`, hp: word(ram, base + HP_AT), hpMax });
    }
  }
  return out;
}

/** The party in the game's order, from one snapshot; empty when the record does not look like one. */
export function partyView(ram: Uint8Array): MemberView[] {
  const count = word(ram, PARTY_LESS_ONE) + 1;
  if (count < 1 || count > MAX_PARTY) return [];
  const out: MemberView[] = [];
  for (let i = 0; i < count; i++) {
    const id = word(ram, PARTY_IDS + i * 2);
    if (id >= CHARACTERS) return [];
    const base = RECORDS + id * RECORD_BYTES;
    let name = "";
    for (let k = 0; k < NAME_BYTES; k++) name += letter(ram[base + NAME_AT + k]);
    const hp = word(ram, base + HP_AT);
    const hpMax = word(ram, base + HP_MAX_AT);
    const level = word(ram, base + LEVEL_AT);
    if (hpMax === 0 || level === 0 || hpMax > 9999 || level > 999) return [];
    const conditions = [ram[base + PARALYSIS_AT] ? "paralysed" : "", ram[base + STATUS_AT] & ASLEEP ? "asleep" : ""].filter(Boolean);
    out.push({
      name: name.trim() || String(id + 1),
      level,
      hp,
      hpMax,
      tp: word(ram, base + TP_AT),
      tpMax: word(ram, base + TP_MAX_AT),
      poisoned: (ram[base + STATUS_AT] & POISONED) !== 0,
      down: hp === 0,
      ...(conditions.length ? { conditions } : {}),
    });
  }
  return out;
}

/** The game's facing word as Phantasy Star IV's panel draws it (0 down, 4 up, 8 right, 12 left). */
const FACING: Record<number, number> = { 0: 4, 3: 0, 6: 12, 9: 8 };

/**
 * The floor as the shared map panel draws it (Phantasy Star IV's AreaView, one cell a 32 x 32
 * block): a stair is a way in or out, a chest a ring.
 */
export function floorArea(v: FloorView): AreaView {
  if (!v.on) return { on: false, map: v.map, width: 0, height: 0, cells: "", party: null, field: false, cellPixels: 32, places: [] };
  const cells = v.cells.split("");
  for (const [x, y] of v.stairs) if (x >= 0 && y >= 0 && x < v.width && y < v.height) cells[y * v.width + x] = "3";
  const party = v.party ? { x: v.party.x, y: v.party.y, facing: FACING[v.party.facing] ?? 4 } : null;
  return {
    on: true,
    map: v.map,
    width: v.width,
    height: v.height,
    cells: cells.join(""),
    party,
    field: false,
    cellPixels: 32,
    places: v.chests.map(([x, y]) => ({ x, y, to: -1 })),
  };
}

/** The leader in pixels (route words: $FFE40A, $FFE40E, a 16-pixel cell's corner) and plane A's camera. */
const LEADER_X = 0xe40a;
const LEADER_Y = 0xe40e;
const LEADER_FACING = 0xe42a;
const CAMERA_X = 0xf71e;
const CAMERA_Y = 0xf71c;
/** The game's facing word as a screen angle in degrees (0 right, 90 down). */
const ANGLE: Record<number, number> = { 0: 270, 3: 90, 6: 180, 9: 0 };

/** Where the party stands on a town or field map, in the map's pixels, and the part of it on screen. */
export interface Spot {
  party: { x: number; y: number; angle: number } | null;
  screen: { x: number; y: number; width: number; height: number };
}

/** The party and the screen on a map `width` x `height` blocks big (a town, the field or a dungeon floor), in the map's pixels. */
export function spotOf(ram: Uint8Array, width: number, height: number): Spot {
  const x = word(ram, LEADER_X) + 8;
  const y = word(ram, LEADER_Y) + 8;
  const inside = x < width << 5 && y < height << 5 && (x > 8 || y > 8);
  return {
    party: inside ? { x, y, angle: ANGLE[word(ram, LEADER_FACING)] ?? 90 } : null,
    screen: { x: word(ram, CAMERA_X), y: word(ram, CAMERA_Y), width: 320, height: 224 },
  };
}

/** Chest objects: $39 (Dezolis) and $3A (Motavia), ObjID_DezoTreasureChest and ObjID_MotaTreasureChest in the public disassembly. */
const CHEST_KINDS = new Set([0x39, 0x3a]);
/** One byte a chest, at this address plus the chest object's byte $2F; opening a chest sets its bit 0 (measured on Shure's ground floor). */
const CHEST_FLAGS = 0xc780;

/** Every chest in the object table: its x and y on the map in pixels, and whether it has been opened. */
export function chestDetailsOf(ram: Uint8Array): ChestDetail[] {
  const out: ChestDetail[] = [];
  for (let a = OBJECTS; a < OBJECTS_END; a += OBJECT_BYTES) {
    if (!CHEST_KINDS.has(word(ram, a))) continue;
    const opened = (ram[(CHEST_FLAGS + ram[a + 0x2f]!) & 0xffff]! & 1) !== 0;
    out.push({ x: word(ram, a + 0x0a), y: word(ram, a + 0x0e), opened, white: false });
  }
  return out;
}

/**
 * A town or the open field as the shared map panel takes it: the whole map in 32-pixel blocks,
 * drawn from the game-art picture (artmap.ts), its cells the blocks seen so far (`book`, for
 * "Unexplored: Hidden"); null on a dungeon floor or off the map.
 */
export function townArea(ram: Uint8Array, book: FloorBook | null = null): { area: AreaView; spot: Spot } | null {
  const map = word(ram, MAP_INDEX);
  const width = word(ram, MAP_WIDTH) >> 5;
  const height = word(ram, MAP_HEIGHT) >> 5;
  if (ram[GAME_MODE] !== MODE_MAP || isDungeon(map) || width <= 0 || height <= 0) return null;
  const spot = spotOf(ram, width, height);
  return {
    area: {
      on: true,
      map,
      width,
      height,
      cells: book ? book.seenCells(map, width, height) : "",
      party: spot.party ? { x: spot.party.x >> 5, y: spot.party.y >> 5, facing: 4 } : null,
      field: true,
      cellPixels: 32,
      places: [],
    },
    spot,
  };
}

export interface PanelViews {
  technique?: import("./techniques.ts").TechniqueView;
  shop?: import("./shop.ts").ShopView;
  journey?: import("./walk.ts").Journey;
  party: MemberView[];
  area: AreaView;
  /** What the game is doing, for following it: "battle" (game mode $14), "walking" (a map, $0C), "other". */
  scene: Scene;
  /** On a map (and kept through a battle or a menu after one): the party and the screen in the map's pixels. */
  spot?: Spot;
  /** With `spot`: the chests of the map in play (kept through a battle or a menu, as the spot is). */
  chests?: ChestDetail[];
  /** With `spot`: the game-art picture the page's observer has for this map (companion/pagepanels.ts). */
  art?: ArtPanelView;
  /** In battle the enemies; absent out of battle (the party panel then shows the compact battle view). */
  enemies?: EnemyView[];
  /** The place, on the Map tab ("Map 23"). */
  areaTitle: string;
  /** With `art`: the Map panel's kept options (the page's observer, as Phantasy Star IV's). */
  mapStyle?: MapStyle;
  unexplored?: UnexploredMode;
  /** The game's window font and colours once read from the console, for "Second screen theme: Game" (gamestyle.ts). */
  gameStyle?: GameStyleView | null;
  /** Outside battle, where the story bytes tell it: what to do next (goals.ts). */
  goal?: string;
}

/**
 * A fresh observer of work RAM (the page host's `views`): the party, and the floor seen so far.
 * Given a kept record, the floors seen are taken back from it at the start and kept as they
 * grow, and `flush` keeps what is not yet kept (the game page is closing).
 */
export function panelViews(
  record: KeptRecord | null = null,
  rom: Uint8Array | null = null,
): ((ram: Uint8Array, frame?: number, view?: PictureView | null) => PanelViews) & { flush(): void } {
  const book = new FloorBook();
  const names = enemyNamesReader(rom);
  if (record) book.restore(record.kept);
  const keeper = record
    ? new Keeper(
        record,
        () => book.edits,
        () => book.keep(),
      )
    : null;
  // The last map shown stays through a battle, a menu or a building.
  let place: Pick<PanelViews, "area" | "areaTitle" | "spot" | "chests"> | null = null;
  const observe = (ram: Uint8Array, frame?: number, view: PictureView | null = null): PanelViews => {
    const floor = book.observe(ram, frame, view);
    keeper?.tick();
    const town = floor.on ? null : townArea(ram, book);
    const mode = ram[GAME_MODE];
    if (floor.on) {
      // Through a battle or a menu the floor's last spot and chests stay, as a town's do.
      const walking = mode === MODE_MAP;
      const spot = walking ? spotOf(ram, floor.width, floor.height) : place?.spot;
      const chests = walking ? chestDetailsOf(ram) : place?.chests;
      place = { area: floorArea(floor), areaTitle: `Map ${floor.map}`, ...(spot ? { spot } : {}), ...(chests ? { chests } : {}) };
    } else if (town) place = { ...town, areaTitle: `Map ${town.area.map}`, chests: chestDetailsOf(ram) };
    place ??= { area: floorArea(floor), areaTitle: "No map yet" };
    return {
      party: partyView(ram),
      scene: mode === MODE_BATTLE ? "battle" : mode === MODE_MAP ? "walking" : "other",
      ...place,
      ...(ram[GAME_MODE] === MODE_BATTLE ? { enemies: enemiesView(ram, names) } : { goal: goalOf(ram) }),
    };
  };
  return Object.assign(observe, { flush: () => keeper?.flush() });
}
