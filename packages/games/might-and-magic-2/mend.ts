// Records kept before the automap read the right row of the game's Auto-Map table and before the
// title's demonstration was left out, put right once. Pure (no Node, no browser).
//
// What was wrong in them, all of it seen on the running game:
// - The app copied Middlegate's row into `game` of whichever area the party was in. So `game` of
//   every other area is that fault and nothing else, and is emptied; the game's own row for the
//   area is read again as soon as the party is there. `stood` was always the area's own.
// - The demonstration's walk was marked as the player's: always the same 20 squares of Middlegate in
//   the same order (DEMO_WAY), never in `game` (nobody in it is a Cartographer). It also met two hirelings.
//
// The mended record goes to a file of its own (automap-2.json, hirelings-2.json), which is the one
// used from then on. The original is never written again, so mending can stop anywhere and start over
// from the same original with the same result.

import { SIZE } from "./panels.ts";
import type { AreaRecord } from "./panels.ts";
import type { HireMet } from "./town.ts";

/** Marks a record made with the right rows and without the demonstration. An older app passes over it. */
export const MARK = { checked: 1 };

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** The name a mended record is kept under, beside the original. */
export const mendedName = (file: string): string => file.replace(/\.json$/, "-2.json");

/** The record to use, the name to keep it under, and whether it is still to be mended. */
export function openRecord(kept: Record<string, unknown>, file: string): { value: unknown; file: string; mend: boolean } {
  const second = mendedName(file);
  if (isRecord(kept[second])) return { value: kept[second], file: second, mend: false };
  const value = kept[file];
  const mend = isRecord(value) && !("checked" in value);
  return { value, file: mend ? second : file, mend };
}

const DEMO_WAY = "7,3 7,4 7,5 7,6 7,7 6,6 5,6 4,6 5,7 5,8 5,9 5,10 5,11 5,12 5,13 6,13 7,13 7,14 5,14 5,15"
  .split(" ")
  .map((s) => s.split(",").map(Number))
  .map(([x, y]) => y * SIZE + x);
/** The hirelings in the demonstration's party, as the record names them. */
const DEMO_HIRELINGS = ["sirhyron", "drog"];

/**
 * `met` is the record of hirelings as it was. The demonstration put both of its hirelings on record
 * in the same look as its squares, so with only one there it was never seen. With both, or with no
 * record to go by, a square of its way cannot be told from a walked one: it is taken out, unless the
 * game's own map has it. Where a square of the way is missing the demonstration had stopped before
 * it, so the ones behind it were walked.
 */
export function mendAutomap(areas: Map<number, AreaRecord>, met: unknown): void {
  const none = "0".repeat(SIZE * SIZE);
  for (const [area, r] of areas) if (area !== 0) r.game = none;
  const home = areas.get(0);
  // A marked record was begun by this app, later than the map: nothing to go by either.
  const never = isRecord(met) && !("checked" in met) && !DEMO_HIRELINGS.every((key) => key in met);
  if (!home || never) return;
  const stood = [...home.stood];
  for (const square of DEMO_WAY) {
    if (home.stood[square] !== "1") break;
    if (home.game[square] !== "1") stood[square] = "0";
  }
  home.stood = stood.join("");
  // Nothing of the player's left in it: Middlegate was never visited.
  if (home.stood === none && home.game === none && !home.notes.length) areas.delete(0);
}

/** The squares of the demonstration's way in a record from before, as it was: mending may have taken them out, walked or not. */
export function wayBefore(value: unknown): number[] {
  const home = isRecord(value) && !("checked" in value) && value[0];
  const stood = isRecord(home) ? home.stood : null;
  return typeof stood === "string" ? DEMO_WAY.filter((square) => stood[square] === "1") : [];
}

/**
 * Takes the demonstration's hirelings out: met at level 1 on no day at all, which play never writes.
 * Seen after a game was played, they have that game's day and cannot be told from ones really met; they stay.
 */
export function mendHirelings(met: Map<string, HireMet>): void {
  for (const key of DEMO_HIRELINGS) {
    const m = met.get(key);
    if (m && m.level === 1 && m.area === 0 && !m.day && !m.year) met.delete(key);
  }
}
