// Dune's status, for the Status panel: each house's credits, power made and used, units and
// buildings, and the player's spice quota. Read from work RAM only.
//
// Measured on the US cartridge (buttons only; missions 2-9 entered by password):
// - Houses are records of $46 bytes from $FF4D10, house 0 first. +$12 long credits, +$1A word power
//   made, +$1C word power used (the radar's rule at $1A7FE compares the two).
// - +$20 word, in the player's house: the spice quota, 1000 on mission 1 and 2700 on mission 2 for
//   each of the three houses, 0 from mission 3 on (those missions have no quota). The other houses
//   hold another number there (0), and one in +$1E.
// - The ROM names houses 0 to 2 at $A697C: HARKONNEN, ATREIDES, ORDOS. Mission 9's other house is
//   house 4, which has no name there.
// - Units: records of $8C bytes from $FF1000; one is in use when its first word is its own number
//   and its flags long (+4) is not 0 (a harvester reads $00070001: its first byte alone is 0).
//   Types 19-24 are projectiles, not counted; sandworms (25) belong to house 3 and are counted on
//   their own. Buildings: as build.ts counts them for the yard.

import { BUILDINGS, BUILDING_BYTES, BUILDING_COUNT } from "./build.ts";
import { PLAYER_HOUSE, UNITS, UNIT_BYTES, UNIT_HOUSE } from "./panels.ts";
import { UNIT_RECORDS } from "./sprites.ts";
import { SANDWORM } from "./danger.ts";
import { u16 as word, u32 as long } from "../shared/bytes.ts";

export const HOUSES = 0x4d10;
export const HOUSE_BYTES = 0x46;
const HOUSE_COUNT = 6;
export const HOUSE_NAMES = ["Harkonnen", "Atreides", "Ordos"];

export interface HouseStatus {
  house: number;
  name: string;
  mine: boolean;
  credits: number;
  powerMade: number;
  powerUsed: number;
  units: number;
  buildings: number;
}

export interface DuneStatusView {
  on: boolean;
  /** The player's spice quota in credits, 0 when the mission has none. */
  quota: number;
  /** Houses with credits, units or buildings; the player's first. */
  houses: HouseStatus[];
  sandworms: number;
}

export const STATUS_OFF: DuneStatusView = { on: false, quota: 0, houses: [], sandworms: 0 };

export function readStatus(ram: Uint8Array, inPlay: boolean): DuneStatusView {
  if (!inPlay) return STATUS_OFF;
  const mine = word(ram, PLAYER_HOUSE);
  const units = new Array<number>(HOUSE_COUNT).fill(0);
  const buildings = new Array<number>(HOUSE_COUNT).fill(0);
  let sandworms = 0;
  for (let n = 0; n < UNIT_RECORDS; n++) {
    const at = UNITS + n * UNIT_BYTES;
    if (word(ram, at) !== n || long(ram, at + 4) === 0) continue;
    const type = ram[at + 2];
    const house = ram[at + UNIT_HOUSE];
    if (type >= 19 && type <= 24) continue;
    if (type === SANDWORM) {
      sandworms++;
      continue;
    }
    if (house < HOUSE_COUNT) units[house]++;
  }
  for (let n = 0; n < BUILDING_COUNT; n++) {
    const at = BUILDINGS + n * BUILDING_BYTES;
    if (ram[at + 4] === 0 || word(ram, at + 4) & 4) continue;
    const house = ram[at + 8];
    if (house < HOUSE_COUNT) buildings[house]++;
  }
  const houses: HouseStatus[] = [];
  for (let h = 0; h < HOUSE_COUNT; h++) {
    const at = HOUSES + h * HOUSE_BYTES;
    const s: HouseStatus = {
      house: h,
      name: HOUSE_NAMES[h] ?? `House ${h}`,
      mine: h === mine,
      credits: long(ram, at + 0x12),
      powerMade: word(ram, at + 0x1a),
      powerUsed: word(ram, at + 0x1c),
      units: units[h],
      buildings: buildings[h],
    };
    if (s.mine || s.credits || s.units || s.buildings) houses.push(s);
  }
  houses.sort((a, b) => Number(b.mine) - Number(a.mine) || a.house - b.house);
  return { on: true, quota: word(ram, HOUSES + mine * HOUSE_BYTES + 0x20), houses, sandworms };
}
