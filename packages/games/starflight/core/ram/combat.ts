// A fight in space: our ship's shields, armour and systems, and the enemy ships. All read from work
// RAM as the game keeps it (measured on the running game, revision 01).
// The names are the game's own words on its Repair and Analysis screens. The enemy's
// full hit points come from the ROM: a table per race, one entry per ship type, whose first word the
// game copies into a new enemy's record.

import { romAddress } from "../../addresses.ts";
import type { RamView } from "../memory/source.ts";
import { ALIEN_SHIPS, ALIEN_SHIP_STRIDE, type RevisionMap } from "./map-rev01.ts";

/** The six systems of the Engineer's Repair screen, in the order of `systemEfficiency`. */
export const SYSTEM_NAMES = ["Hull", "Engine", "Sensor", "Comm", "Shield", "Weapons"] as const;
/** Ship types as the Analysis names them: 1 to 3, any other a scout ship. */
const SHIP_TYPES = ["Scout ship", "Transport", "Warship", "Unknown"];
/** Weapon types as the Analysis names them, 0 to 9. */
export const WEAPON_NAMES = [
  "None",
  "Pulse cannon",
  "Tricannon",
  "Buzzbomb",
  "Fusion blaster",
  "Photon torpedo",
  "Lance",
  "Twin beam",
  "Phaser",
  "Plasma bolt",
] as const;

/** Revision 01: per race, a pointer to its ship table (the Science officer's Analysis reads it, `$00ECAE`). */
const RACE_SHIPS = 0x075bd2;
const SHIP_ENTRY = 26;

export interface EnemyShip {
  type: string;
  weapon: string;
  /** Hit points left; below 0 the ship is wreckage. */
  hitPoints: number;
  /** Hit points it started with, from the ROM; null when the table is not readable. */
  full: number | null;
  destroyed: boolean;
  /** Where it is from our ship, in pixels (x to the right, y down). */
  from: { x: number; y: number };
  /** Which way its picture on the game's screen points, in degrees from up, clockwise; null when it is out of the picture. */
  facing: number | null;
  /** Its picture on the Science officer's screen (art.ts `sensor<n>`), or null. */
  picture: number | null;
}

export interface Combat {
  /** The set of pictures the game draws the other ships with (art.ts `alien<n>-<frame>`). */
  look: number;
  shields: number;
  shieldsRaised: boolean;
  armor: number;
  /** The game's own ship-damage bar, 0 to 447 (447 when the hull is gone): 8 per 10 points lost over the six systems. */
  damage: number;
  /** Efficiency per system, 0 to 100, named by SYSTEM_NAMES. */
  systems: number[];
  enemies: EnemyShip[];
  /** The enemy group raises its shields and arms its weapons together. */
  enemyShieldsRaised: boolean;
  enemyWeaponsArmed: boolean;
}

/** The game's own list of sprites for the next frame: y, size and link, picture, x, a word each. */
const SPRITES = 0xff8334;
const SPRITE_COUNT = 80;
/** The other ships' three pictures in video memory: up, up and right, right. */
const SHIP_TILE = 0x550;
/** The stand-in the game draws for ships not identified yet (the last set of art.ts). */
const UNKNOWN_LOOK = 14;

/** The way the sprite at a ship's place points: its picture, mirrored across and down by the two flip bits. */
function facingAt(view: RamView, x: number, y: number): number | null {
  for (let i = 0; i < SPRITE_COUNT; i++) {
    const at = SPRITES + i * 8,
      attr = view.u16(at + 4),
      frame = ((attr & 0x7ff) - SHIP_TILE) / 16;
    if (view.u8(at + 2) === 0x0f && (frame === 0 || frame === 1 || frame === 2))
      if (Math.abs(view.u16(at + 6) - x) <= 4 && Math.abs(view.u16(at) - y) <= 4) {
        const right = frame * 45,
          across = attr & 0x800 ? (360 - right) % 360 : right;
        return attr & 0x1000 ? (540 - across) % 360 : across;
      }
    if (!view.u8(at + 3)) break;
  }
  return null;
}

const s16 = (n: number) => (n << 16) >> 16;

/** The fight, or null when the ship is not in an encounter. */
export function decodeCombat(view: RamView, map: RevisionMap, rom?: Uint8Array): Combat | null {
  const f = map.fields;
  if (!view.u16(f.inEncounter.addr)) return null;
  const race = view.u16(f.alienRace.addr);
  const table = rom ? romAddress(map.revision === "REV00" ? "00" : "01", RACE_SHIPS) : -1;
  const r32 = (a: number) =>
    a >= 0 && a + 4 <= rom!.length ? ((rom![a] << 24) | (rom![a + 1] << 16) | (rom![a + 2] << 8) | rom![a + 3]) >>> 0 : -1;
  const enemies: EnemyShip[] = [];
  const ownX = s16(view.u16(f.ownShipX.addr)),
    ownY = s16(view.u16(f.ownShipY.addr));
  for (let i = 0; i < ALIEN_SHIPS; i++) {
    const at = f.alienShips.addr + i * ALIEN_SHIP_STRIDE;
    const type = view.u16(at + 4);
    if (!type) continue; // an empty slot
    const hitPoints = s16(view.u16(at + 0x1c));
    const list = table >= 0 && race > 0 ? r32(table + (race - 1) * 4) : -1;
    const entry = list >= 0 ? list + 8 + (type - 1) * SHIP_ENTRY : -1;
    enemies.push({
      type: SHIP_TYPES[type] ?? SHIP_TYPES[0],
      weapon: WEAPON_NAMES[view.u16(at + 0x20)] ?? "?",
      hitPoints,
      full: entry >= 0 && entry + 2 <= rom!.length ? (rom![entry] << 8) | rom![entry + 1] : null,
      destroyed: hitPoints < 0,
      from: { x: s16(view.u16(at) - ownX) / 64, y: s16(view.u16(at + 2) - ownY) / 64 },
      facing: facingAt(view, s16(view.u16(at)) / 64 - 1, s16(view.u16(at + 2)) / 64 - 1),
      // The race's record starts with the pictures of its ship types, a word each.
      picture: list >= 0 ? (rom![list + (Math.min(type, 4) - 1) * 2] << 8) | rom![list + (Math.min(type, 4) - 1) * 2 + 1] : null,
    });
  }
  return {
    look: view.u16(f.alienKnown.addr) === 1 && race > 0 && race < UNKNOWN_LOOK ? race - 1 : UNKNOWN_LOOK,
    shields: view.u16(f.shieldPoints.addr),
    shieldsRaised: view.u16(f.shieldsRaised.addr) !== 0,
    armor: view.u16(f.armorPoints.addr),
    damage: view.u16(f.shipDamage.addr),
    systems: SYSTEM_NAMES.map((_, k) => view.u8(f.systemEfficiency.addr + k)),
    enemies,
    enemyShieldsRaised: view.u16(f.alienShieldsRaised.addr) !== 0,
    enemyWeaponsArmed: view.u16(f.alienWeaponsArmed.addr) !== 0,
  };
}
