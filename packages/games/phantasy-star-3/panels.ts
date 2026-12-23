// Phantasy Star III's companion panels: the party, and a map of what the console has shown of the
// current map. Pure. Never writes the game's memory. Fed by work-RAM snapshots only, so the same
// code runs in the standalone page (companion/pagepanels.ts) and in the tests.
//
// The party (read from the game's code and two saved positions):
//   - the word at $FFD026 is the number of members less one: the battle set-up at ROM $9470 loops
//     over it with dbf, and the routine at $A40 lowers it when a member leaves;
//   - the words from $FFD050 are each member's record, as an offset from $FFC000 ($80 apart, the
//     leader's at $C080; the same records carry the walking objects' places);
//   - in a record: the name in plain letters from +$27 up to a $FC byte, the level word at +$2C,
//     the greatest hit and technique points at +$2E and +$30, the points now at +$32 and +$34
//     (the inn's heal at ROM $32AA copies +$2E to +$32 and +$30 to +$34). A member at 0 points is
//     drawn as down. The public constants (ps3.constants.asm) name no other condition kept in a
//     record, so none is shown.
//   - the facing byte of the leader's record is +$0E: 0 up, 1 right, 2 down, 3 left (the opening
//     route's steps 3 to 5, and the last direction pressed in the `field` script).
//
// The map is the fog of war's explored record (../shared/explored.ts, the same cells and rules as
// the wide view's fog in ../shared/fog.ts): a cell is 8 x 8 pixels, marked once any of it was
// inside the console's 320 x 224 picture while the game showed the map. The record here is the
// panel's own, filled from snapshots a few times a second (the fog's lives inside the machine);
// it is kept between sessions in the page's storage (companion/pagepanels.ts).
//
// Open or blocked is the game's own walking test (read from the ROM). Each block's first word ($FF4400
// + 34 n) picks a 16-byte pattern from a table in the ROM, and the drawing routine ($7836) copies it
// into two rings of collision bytes, one per layer: $FF0000 for plane A's layer and $FF1000 for plane
// B's, 64 x 64 cells of 8 x 8 pixels each, indexed by (cell row mod 64) x 64 + (cell column mod 64), so
// the ring always holds the cells round the camera. The walking objects add bit 1 there for themselves
// ($67FA). A step ($6882) gathers the cells round the feet from both rings (plane B's left out when
// $FFD222 is set), ORs the ones on the side it moves to ($6904 on), and ends at $6A92: the step is
// refused when that byte has any of $B2 ($80, $20, $10 the ground, $02 another walker); a byte at
// $FFC001 swaps the mask for $80 or $40 alone (a vehicle). So a cell is blocked to the walking party
// when (A | B) & $B0 is not 0: on the open field the forest is $20 and blocks (a walk into it stops at
// its edge), the grass is $40 and does not. Each cell in the picture is read from the rings when it is
// marked, and kept as open or blocked. Cells whose walking the record does not say are drawn as
// "seen, not known", except blocks whose pair of layout bytes the leader stood on, which are
// ground. Nothing of a map's contents is kept: cell marks and pairs of block numbers only.

import { Explored, viewCells } from "../shared/explored.ts";
import { LAYOUT, WORLD_SCENES } from "./wideview.ts";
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
import { u16 as word, u32 } from "../shared/bytes.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";

export const PARTY_LESS_ONE = 0xd026;
export const PARTY_RECORDS = 0xd050;
export const RECORDS = 0xc000;
export const RECORD_BYTES = 0x80;
export const MAX_PARTY = 5;
export const NAME_AT = 0x27;
export const NAME_END = 0xfc;
export const LEVEL_AT = 0x2c;
export const HP_MAX_AT = 0x2e;
export const TP_MAX_AT = 0x30;
export const HP_AT = 0x32;
export const TP_AT = 0x34;
// brecert/ps3disasm: the battle display at $D160 and the status window at $10BC8 test the
// character ID bits against CharID_TechUsers_Mask before displaying stored points.
const CHARACTER_ID = 0x3e;
const TECH_USERS = 0xbe;
export const FACING_AT = 0x0e;
/** The leader's record, whose place is the party's (map pixels plus 128). */
export const LEADER = 0xc080;
export const LEADER_X = 0x08;
export const LEADER_Y = 0x0a;
export const PLACE_OFFSET = 128;

/** The party in the game's order, from one snapshot; empty when the record does not look like one. */
export function partyView(ram: Uint8Array): MemberView[] {
  const count = word(ram, PARTY_LESS_ONE) + 1;
  if (count < 1 || count > MAX_PARTY) return [];
  const out: MemberView[] = [];
  for (let i = 0; i < count; i++) {
    const offset = word(ram, PARTY_RECORDS + i * 2);
    if (offset < RECORD_BYTES || offset > RECORD_BYTES * MAX_PARTY || offset % RECORD_BYTES) return [];
    const base = RECORDS + offset;
    let name = "";
    for (let k = 0; k < 8; k++) {
      const b = ram[base + NAME_AT + k];
      if (b === NAME_END) break;
      name += b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : " ";
    }
    const hp = word(ram, base + HP_AT);
    const hpMax = word(ram, base + HP_MAX_AT);
    const level = word(ram, base + LEVEL_AT);
    if (hpMax === 0 || level === 0 || hpMax > 9999 || level > 999) return [];
    const usesTech = (ram[base + CHARACTER_ID] & TECH_USERS) !== 0;
    out.push({
      name: name.trim() || String(i + 1),
      level,
      hp,
      hpMax,
      tp: usesTech ? word(ram, base + TP_AT) : 0,
      tpMax: usesTech ? word(ram, base + TP_MAX_AT) : 0,
      poisoned: false,
      down: hp === 0,
    });
  }
  return out;
}

/** The main game's routine word: 4 in free play (the map then holds still). */
export const ROUTINE = 0xd014;
export const ROUTINE_PLAY = 4;
/** Word: the battle and text-box routine; bit 15 set ($FFxx) when neither runs, $00xx in a battle or while a text box is open. */
export const WINDOW_ROUTINE = 0xd284;

/** The two rings of collision bytes (plane A's layer, then plane B's), 64 x 64 cells each. */
export const RING_A = 0x0000;
export const RING_B = 0x1000;
/** The bits that stop the walking party (the ground's; $02, another walker, is left out). */
export const BLOCKS_WALKING = 0xb0;

/** True when the cell (column, row) of the map, in 8-pixel cells, stops the walking party: from the rings, so only near the camera. */
export function cellBlocked(ram: Uint8Array, x: number, y: number): boolean {
  const i = ((y & 63) << 6) | (x & 63);
  return ((ram[RING_A + i] | ram[RING_B + i]) & BLOCKS_WALKING) !== 0;
}

/** The game's facing byte as Phantasy Star IV's panel draws it (0 down, 4 up, 8 right, 12 left). */
const FACING: Record<number, number> = { 0: 4, 1: 8, 2: 0, 3: 12 };

const OFF: AreaView = { on: false, map: -1, width: 0, height: 0, cells: "", party: null, field: false, cellPixels: 8, places: [] };

/** What is kept between sessions: the explored record and, per map, the block pairs stood on. */
export interface KeptMap {
  explored: string;
  ground: Record<string, number[]>;
  /** Cells read from the rings as open, and as blocked (the same encoding as `explored`). */
  open?: string;
  walls?: string;
}

/** The explored map, built from snapshots: what the panel draws, and what is kept. */
export class ExploredMap {
  explored = new Explored();
  /** Cells read from the game's collision rings: open, and blocked (a cell once blocked stays drawn so). */
  open = new Explored();
  walls = new Explored();
  private ground = new Map<number, Set<number>>();
  private last: { map: number; width: number; height: number } | null = null;
  private view: AreaView = OFF;
  private viewKey = "";
  /** What the next view is built from, when it is asked for (at most a few times a second). */
  private pending: { map: number; columns: number; rows: number; party: AreaView["party"]; pairs: Uint16Array } | null = null;
  /** Rises whenever the view would change: the explored record, the ground, the place or the map. */
  version = 0;
  dirty = false;
  /** Rises whenever the record itself changes (not the party's place): a cheap "is there more to keep". */
  changes = 0;

  private touch(): void {
    this.dirty = true;
    this.changes++;
  }

  /** One snapshot. Marks only when the game shows the same map as the snapshot before (not mid-change). */
  take(ram: Uint8Array): void {
    // A battle, a menu or a scene over the whole screen: the map last shown stays. A battle's
    // background passes the layout test (it is drawn as a map, scene 562 and up), so the window
    // routine word tells it apart: $FFxx when no battle or text box runs.
    if (!LAYOUT.onMap(ram) || !(word(ram, WINDOW_ROUTINE) & 0x8000)) {
      this.last = null;
      return;
    }
    const map = LAYOUT.mapIndex(ram);
    const [columns, rows] = LAYOUT.size(ram);
    if (!(columns > 0 && rows > 0 && columns * rows <= LAYOUT.layoutBytes)) {
      this.last = null;
      this.setView(OFF, "off");
      return;
    }
    const width = columns << 2;
    const height = rows << 2;
    const steady = !!this.last && this.last.map === map && this.last.width === width && this.last.height === height;
    this.last = { map, width, height };
    const [cameraX, cameraY] = LAYOUT.cameras(ram);
    const px = word(ram, LEADER + LEADER_X) - PLACE_OFFSET;
    const py = word(ram, LEADER + LEADER_Y) - PLACE_OFFSET;
    const onMap = px >= 0 && py >= 0 && px < width * 8 && py < height * 8;
    // The leader stands inside the picture on a steady map, or the snapshot is from a moment between maps.
    const inPicture = onMap && px >= cameraX && py >= cameraY && px < cameraX + 320 && py < cameraY + 224;
    // Routine $FFD014 is 4 in free play and 0 while a map is changing, when the map's number is the
    // new one but its size, layout and camera are still the old map's for some 100 frames.
    if (steady && inPicture && word(ram, ROUTINE) === ROUTINE_PLAY) {
      const r = viewCells(cameraX, cameraY, width, height);
      if (r && this.explored.mark(map, width, height, r)) this.touch();
      if (r && this.markWalking(ram, map, width, height, r)) this.touch();
      const key = this.pairAt(ram, columns, px >> 5, py >> 5);
      let set = this.ground.get(map);
      if (!set) this.ground.set(map, (set = new Set()));
      if (!set.has(key)) {
        set.add(key);
        this.touch();
        this.viewKey = "";
      }
    }
    const party = onMap ? { x: px >> 3, y: py >> 3, facing: FACING[ram[LEADER + FACING_AT]] ?? 4 } : null;
    const key = `${map}:${width}:${height}:${this.explored.version}:${this.open.version}:${this.walls.version}:${party ? `${party.x},${party.y},${party.facing}` : "-"}`;
    if (key === this.viewKey) return;
    this.viewKey = key;
    const pairs = new Uint16Array(columns * rows);
    for (let i = 0; i < pairs.length; i++) pairs[i] = (ram[LAYOUT.layoutA + i] << 8) | ram[LAYOUT.layoutB + i];
    this.pending = { map, columns, rows, party, pairs };
    this.version++;
  }

  /** Reads each cell of `r` from the rings and marks it open or blocked, in runs along each row. Returns how many were new. */
  private markWalking(
    ram: Uint8Array,
    map: number,
    width: number,
    height: number,
    r: { x0: number; y0: number; x1: number; y1: number },
  ): number {
    let added = 0;
    for (let y = r.y0; y <= r.y1; y++) {
      let start = r.x0;
      let blocked = cellBlocked(ram, r.x0, y);
      for (let x = r.x0 + 1; x <= r.x1 + 1; x++) {
        const now = x <= r.x1 ? cellBlocked(ram, x, y) : !blocked;
        if (now === blocked) continue;
        added += (blocked ? this.walls : this.open).mark(map, width, height, { x0: start, y0: y, x1: x - 1, y1: y });
        start = x;
        blocked = now;
      }
    }
    return added;
  }

  private setView(v: AreaView, key: string): void {
    if (this.viewKey === key) return;
    this.viewKey = key;
    this.view = v;
    this.pending = null;
    this.version++;
  }

  private pairAt(ram: Uint8Array, columns: number, bx: number, by: number): number {
    const i = by * columns + bx;
    return (ram[LAYOUT.layoutA + i] << 8) | ram[LAYOUT.layoutB + i];
  }

  private build(map: number, columns: number, rows: number, party: AreaView["party"], pairs: Uint16Array): AreaView {
    const width = columns << 2;
    const height = rows << 2;
    const grid = this.explored.grid(map);
    const open = this.open.grid(map);
    const walls = this.walls.grid(map);
    const ground = this.ground.get(map);
    const blockGround = new Uint8Array(columns * rows);
    for (let i = 0; i < blockGround.length; i++) blockGround[i] = ground?.has(pairs[i]) ? 1 : 0;
    const cells = new Array<string>(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (!grid || grid.width !== width || !grid.cells[i]) cells[i] = "0";
        else if (walls && walls.width === width && walls.cells[i]) cells[i] = "2";
        else if (open && open.width === width && open.cells[i]) cells[i] = "1";
        else cells[i] = blockGround[(y >> 2) * columns + (x >> 2)] ? "1" : "4";
      }
    }
    return { on: true, map, width, height, cells: cells.join(""), party, field: WORLD_SCENES.has(map), cellPixels: 8, places: [] };
  }

  /** Time jumped (a rewind, a state loaded, a power cycle): the next snapshot marks nothing. */
  jumped(): void {
    this.last = null;
  }

  area(): AreaView {
    const p = this.pending;
    if (p) {
      this.pending = null;
      this.view = this.build(p.map, p.columns, p.rows, p.party, p.pairs);
    }
    return this.view;
  }

  /** What to keep (numbers only); the record counts as kept after this. */
  keep(): KeptMap {
    this.dirty = false;
    return this.snapshot();
  }

  /** The record as `keep` gives it, without counting it as kept (a checkpoint for a rewind). */
  snapshot(): KeptMap {
    const ground: Record<string, number[]> = {};
    for (const [map, set] of this.ground) ground[map] = [...set].sort((a, b) => a - b);
    return { explored: this.explored.encode(), ground, open: this.open.encode(), walls: this.walls.encode() };
  }

  /** Takes back what `keep` gave; anything unreadable is left out. */
  restore(kept: unknown): void {
    if (!kept || typeof kept !== "object") return;
    const k = kept as Partial<KeptMap>;
    this.explored = Explored.decode(typeof k.explored === "string" ? k.explored : null);
    this.open = Explored.decode(typeof k.open === "string" ? k.open : null);
    this.walls = Explored.decode(typeof k.walls === "string" ? k.walls : null);
    this.ground = new Map();
    if (k.ground && typeof k.ground === "object") {
      for (const [map, list] of Object.entries(k.ground)) {
        const n = Number(map);
        if (Number.isInteger(n) && n >= 0 && Array.isArray(list))
          this.ground.set(n, new Set(list.filter((v) => Number.isInteger(v) && v >= 0 && v <= 0xffff)));
      }
    }
    // The next snapshot may be of another moment (a rewind or a state loaded): it marks nothing.
    this.last = null;
    this.viewKey = "";
    this.version++;
    this.changes++;
  }
}

/** The scene number of a battle (the byte pair at $D022). */
export const SCENE = 0xd022;
export const BATTLE_SCENE = 562;

/** What the game is doing, for following it: "battle" (the battle scene), "walking" (a map with no battle or text box, as ExploredMap.take reads it), "other". */
export function sceneOf(ram: Uint8Array): Scene {
  if (word(ram, SCENE) === BATTLE_SCENE) return "battle";
  return LAYOUT.onMap(ram) && word(ram, WINDOW_ROUTINE) & 0x8000 ? "walking" : "other";
}
/**
 * Enemies in battle (the public disassembly brecert/ps3disasm, ps3.asm's battle set-up after `$D3C6`):
 * one object of $40 bytes per enemy from $FFC980 (`tertiary_obj_table`), byte 0 with its top bit set
 * while in use. Hit points now at +$32; at +$34 a long ROM pointer to the name (plain letters, ended by
 * $FC); at +$3C a long ROM pointer to the enemy's data, whose word at +$0A is its full hit points.
 */
export const ENEMY_OBJECTS = 0xc980;
const ENEMY_SLOTS = 8;

/** The enemies of the battle under way; call only in battle. Names and full hit points come from the ROM. Pure. */
export function enemiesView(ram: Uint8Array, rom: Uint8Array | null): EnemyView[] {
  const out: EnemyView[] = [];
  for (let n = 0; n < ENEMY_SLOTS; n++) {
    const o = ENEMY_OBJECTS + n * 0x40;
    if (!(ram[o] & 0x80)) continue;
    const nameAt = u32(ram, o + 0x34);
    const dataAt = u32(ram, o + 0x3c);
    // Other objects (attack effects) share the table: an enemy's two pointers lie in the ROM.
    if (!rom || nameAt >= rom.length || dataAt + 0x0c > rom.length) continue;
    let name = "";
    for (let k = 0; k < 12 && rom[nameAt + k] !== 0xfc; k++)
      name += rom[nameAt + k] >= 0x20 && rom[nameAt + k] < 0x7f ? String.fromCharCode(rom[nameAt + k]) : " ";
    out.push({
      name: name.trim() || `Enemy ${out.length + 1}`,
      hp: Math.max(0, (word(ram, o + 0x32) << 16) >> 16),
      hpMax: word(rom, dataAt + 0x0a),
    });
  }
  return out;
}

/** The leader's facing byte as a screen angle in degrees (0 right, 90 down). */
const ANGLE: Record<number, number> = { 0: 270, 1: 0, 2: 90, 3: 180 };

/** Where the party stands on the map walked and the console's picture on it, in the map's pixels (the art map's marks). */
export interface Spot {
  party: ArtPanelView["party"];
  screen: { x: number; y: number; width: number; height: number };
}

/** The party and plane A's camera on the map in work RAM; null off a map or in a battle. */
export function spotOf(ram: Uint8Array): Spot | null {
  if (!LAYOUT.onMap(ram) || word(ram, SCENE) === BATTLE_SCENE) return null;
  const [columns, rows] = LAYOUT.size(ram);
  const [cameraX, cameraY] = LAYOUT.cameras(ram);
  const x = word(ram, LEADER + LEADER_X) - PLACE_OFFSET;
  const y = word(ram, LEADER + LEADER_Y) - PLACE_OFFSET;
  const inside = x >= 0 && y >= 0 && x < columns << 5 && y < rows << 5;
  return {
    party: inside ? { x, y, angle: ANGLE[ram[LEADER + FACING_AT]] ?? 90 } : null,
    screen: { x: cameraX, y: cameraY, width: 320, height: 224 },
  };
}

/**
 * Chests (read from the ROM): every chest is an object of $40 bytes in the table from $FFC300 whose
 * handler (the long at +4) is ROM $17F3E. That handler takes the chest's number from the subtype byte
 * (+1) and keeps it in the byte at +$32, places the object from the table at ROM $180B6 (6 bytes a
 * chest), and draws it open when the flag byte $FFBCA0 + number is set (the public disassembly's
 * `treasure_chest_flags`; opening the cell's two chests set $FFBCA0 and $FFBCA1).
 */
export const OBJECTS = 0xc300;
export const OBJECTS_END = 0xc980;
export const OBJECT_BYTES = 0x40;
export const CHEST_HANDLER = 0x17f3e;
export const CHEST_NUMBER_AT = 0x32;
export const CHEST_FLAGS = 0xbca0;

/** The chests in the object table, in the map's pixels, open or shut. */
export function chestsOf(ram: Uint8Array): ChestDetail[] {
  const out: ChestDetail[] = [];
  const [columns, rows] = LAYOUT.size(ram);
  for (let o = OBJECTS; o < OBJECTS_END; o += OBJECT_BYTES) {
    if (!(ram[o] & 0x80) || u32(ram, o + 4) !== CHEST_HANDLER) continue;
    const x = word(ram, o + LEADER_X) - PLACE_OFFSET;
    const y = word(ram, o + LEADER_Y) - PLACE_OFFSET;
    if (x < 0 || y < 0 || x >= columns << 5 || y >= rows << 5) continue;
    out.push({ x, y, opened: ram[CHEST_FLAGS + ram[o + CHEST_NUMBER_AT]] !== 0, white: false });
  }
  return out;
}

export interface PanelViews {
  party: MemberView[];
  area: AreaView;
  /** What the game is doing (sceneOf), for following it; absent before the first snapshot. */
  scene?: Scene;
  /** In battle the enemies; absent out of battle (the party panel then shows the compact battle view). */
  enemies?: EnemyView[];
  /** The game's window font and colours once read from the console, for "Second screen theme: Game" (gamestyle.ts). */
  gameStyle?: GameStyleView | null;
  /** Outside battle, where the story flags tell it: what to do next (goals.ts). */
  goal?: string;
  /** The game-art picture the page's observer has for this map (artmap.ts, companion/pagepanels.ts). */
  art?: ArtPanelView;
  /** The Map panel's kept options, as Phantasy Star IV's. */
  mapStyle?: MapStyle;
  unexplored?: UnexploredMode;
  /** On a map whose picture is not built yet: the Map panel says "Loading". */
  loading?: boolean;
}
