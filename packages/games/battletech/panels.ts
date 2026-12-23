// BattleTech's panels: the mech's status and the missions (status.ts), and the whole mission map, one square a block (32 by 32 pixels), with the
// mech's place from the camera. Read from one work-RAM
// snapshot: the two byte maps and the camera the wide view uses (wideview.ts).
//
// The kinds of square are read from the maps alone: a building (the buildings map holds a block
// there), open ground (a ground block that covers at least 1 in 50 of the map: the plain grass of
// mission 1), or other ground (roads, rocks and the rest). The map keeps its bytes after a
// mission, so the panel says so only while the camera is on the map and the ground there is not
// empty.
//
// Marks from the game's solid-object list (objects.ts): every enemy mech, vehicle and turret the
// game has placed on the mission now, and the ones destroyed that it still lists; the player's
// mech with its facing ($FFD377).
//
// Structures from the game's table of things that can be shot down (structures.ts): each one
// still standing, at its foot, as a building, a mission target (its kind counts down an
// objective) or another thing (the gate, lone trees); and how many are down. The buildings map
// above is the whole upper layer (forest, cliffs and walls as well as buildings), so these are
// what tells a building from a wood.
//
// Each target carries the line of the Missions panel it serves (structures.ts, OBJECTIVE_OF_KIND;
// Avon's bomb parts and Comstar's gene canisters by what their structure leaves behind), marked
// `now` for the objective now; destroyed structures are listed where they stood (`fallen`); and
// pick-ups lying on the ground come from the pool (objects.ts, readPool).

import { PLAYER_FACING, readAircraft, readObjects, readPool } from "./objects.ts";
import { readMech, readMissions } from "./status.ts";
import { readStructures } from "./structures.ts";
import type { MechView, MissionsView } from "./status.ts";
import { BUILDINGS, CAMERA_X, CAMERA_Y, GROUND, MAP_COLUMNS, MAP_ROWS } from "./wideview.ts";
import { u16 as word } from "../shared/bytes.ts";

export interface MissionMapView {
  on: boolean;
  width: number;
  height: number;
  /** One character a block, row by row: 0 nothing, 1 open ground, 2 other ground, 3 building. */
  squares: string;
  /** The block at the middle of the console's picture (where the mech stands), or null. */
  at: { x: number; y: number } | null;
  /** The player's mech centre in blocks (world pixel / 32), for the live radar. */
  mech?: { x: number; y: number } | null;
  /** The player's facing, 0 (up) to 7, clockwise. */
  facing: number;
  /** Enemies, in blocks (a world pixel / 32): live, destroyed wrecks, aircraft, and pick-ups lying on the ground. */
  marks: { x: number; y: number; kind: "enemy" | "wreck" | "pickup" | "aircraft" }[];
  /**
   * Structures still standing, in blocks (the foot a world pixel / 32, raised half a block to the
   * picture's middle). `objective`: the line of the Missions panel it serves (from 1), for a
   * target or a structure holding an objective's item; `now` when that is the objective now.
   */
  structures: { x: number; y: number; kind: StructureKind; objective?: number; now?: boolean }[];
  /** Structures of the table destroyed so far (every kind but the gate, which opens). */
  down: number;
  /** Where they stood, in blocks (the gate's records, cleared when it opens, are left out). */
  fallen?: { x: number; y: number }[];
}

/** A building, a mission target, or another thing that can be shot down (the gate, a lone tree). */
export type StructureKind = "building" | "target" | "other";

export const MAP_OFF: MissionMapView = {
  on: false,
  width: 0,
  height: 0,
  squares: "",
  at: null,
  facing: 0,
  marks: [],
  structures: [],
  down: 0,
  fallen: [],
};

/** The structures standing now, in blocks, and how many are down. */
export function mapStructures(ram: Uint8Array): {
  structures: MissionMapView["structures"];
  down: number;
  fallen: { x: number; y: number }[];
} {
  const all = readStructures(ram).filter((s) => s.x < MAP_COLUMNS * 32 && s.y < MAP_ROWS * 32);
  // The gate's records are cleared when it opens, not destroyed: never down.
  const fallen = all.filter((s) => !s.standing && s.kind !== GATE);
  const r = (v: number) => Math.round(v * 10) / 10;
  const now = readMissions(ram, true).objectives.findIndex((o) => o.now) + 1;
  return {
    structures: all
      .filter((s) => s.standing)
      .map((s) => {
        const kind = s.target || s.objective ? ("target" as const) : s.building ? ("building" as const) : ("other" as const);
        const mark: MissionMapView["structures"][number] = { x: r(s.x / 32), y: r(Math.max(0, s.y - 16) / 32), kind };
        if (s.objective) {
          mark.objective = s.objective;
          if (s.objective === now) mark.now = true;
        }
        return mark;
      }),
    down: fallen.length,
    fallen: fallen.map((s) => ({ x: r(s.x / 32), y: r(Math.max(0, s.y - 16) / 32) })),
  };
}

/** The gate's kind on Alshain: its records are cleared when the Star Captain opens it, not destroyed. */
const GATE = 0x17;

/** The enemy, aircraft and pick-up marks now, in blocks. */
export function mapMarks(ram: Uint8Array): MissionMapView["marks"] {
  return [...readObjects(null, ram), ...readAircraft(null, ram), ...readPool(null, ram).filter((o) => o.kind === "pickup")]
    .filter((o) => !o.player && o.x >= 0 && o.y >= 0 && o.x < MAP_COLUMNS * 32 && o.y < MAP_ROWS * 32)
    .map((o) => ({
      x: Math.round((o.x / 32) * 10) / 10,
      y: Math.round((o.y / 32) * 10) / 10,
      kind:
        o.kind === "pickup"
          ? ("pickup" as const)
          : o.kind === "aircraft"
            ? ("aircraft" as const)
            : o.destroyed
              ? ("wreck" as const)
              : ("enemy" as const),
    }));
}

/** The player's mech centre in blocks (world pixel / 32), falling back to the camera centre. */
export function mechPoint(ram: Uint8Array, camX: number, camY: number): { x: number; y: number } {
  const player = readObjects(null, ram).find((o) => o.player);
  const wx = player && player.x >= 0 && player.x < MAP_COLUMNS * 32 ? player.x : camX + 160;
  const wy = player && player.y >= 0 && player.y < MAP_ROWS * 32 ? player.y : camY + 112;
  return { x: Math.round((wx / 32) * 10) / 10, y: Math.round((wy / 32) * 10) / 10 };
}

const BYTES = MAP_COLUMNS * MAP_ROWS;
/** A ground block this common (1 in 50 of the map) is open ground. */
const OPEN_SHARE = BYTES / 50;

export function mapSquares(ram: Uint8Array): string {
  const count = new Uint32Array(256);
  for (let i = 0; i < BYTES; i++) count[ram[GROUND + i]]++;
  const out = new Array<string>(BYTES);
  for (let i = 0; i < BYTES; i++) {
    const g = ram[GROUND + i];
    out[i] = ram[BUILDINGS + i] !== 0 ? "3" : g === 0 ? "0" : count[g] >= OPEN_SHARE ? "1" : "2";
  }
  return out.join("");
}

/** Keeps the last map's squares and remakes them only when the maps' bytes change. */
export class MissionMapBook {
  private last = new Uint8Array(BYTES * 2);
  private squares = "";

  observe(ram: Uint8Array): MissionMapView {
    const camX = word(ram, CAMERA_X);
    const camY = word(ram, CAMERA_Y);
    const x = (camX + 160) >> 5;
    const y = (camY + 112) >> 5;
    if (x >= MAP_COLUMNS || y >= MAP_ROWS || ram[GROUND + y * MAP_COLUMNS + x] === 0) return MAP_OFF;
    const now = ram.subarray(BUILDINGS, BUILDINGS + BYTES * 2);
    let same = this.squares !== "";
    for (let i = 0; same && i < now.length; i++) if (now[i] !== this.last[i]) same = false;
    if (!same) {
      this.last.set(now);
      this.squares = mapSquares(ram);
    }
    return {
      on: true,
      width: MAP_COLUMNS,
      height: MAP_ROWS,
      squares: this.squares,
      at: { x, y },
      mech: mechPoint(ram, camX, camY),
      facing: ram[PLAYER_FACING] & 7,
      marks: mapMarks(ram),
      ...mapStructures(ram),
    };
  }
}

/** What both hosts give: the Node host at /companion/panels, the page host on the panel channel. */
export interface BtViews {
  map: MissionMapView;
  mech: MechView;
  missions: MissionsView;
}

/** A fresh observer of work-RAM snapshots: the map, the mech's status and the missions, all off outside a mission. */
export function btViews(): (ram: Uint8Array) => BtViews {
  const book = new MissionMapBook();
  return (ram) => {
    const map = ram.length >= 0x10000 ? book.observe(ram) : MAP_OFF;
    return { map, mech: readMech(ram, map.on), missions: readMissions(ram, map.on) };
  };
}
