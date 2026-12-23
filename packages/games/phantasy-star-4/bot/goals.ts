// The walks the bot follows. Cells are 16 pixels. Each segment is one goal. A talk segment ends on the
// cell where C is pressed. An untilBattle segment is finished by winning the battle, wherever along the
// cells it starts.

/** Current hit points under this, and still under the maximum, use the healing action. */
export const HEAL_BELOW = 12;
/** Or under this share of that member's maximum, when that is higher. */
export const HEAL_SHARE = 0.5;

/**
 * Who has the restoring technique, by member number (the record at $F500 + n * $80), and where
 * it is on that member's lists. Measured: in the camp list it is entry 0 (3 points, a member
 * under the line rose). The battle list shows the learned techniques (record +$52, in the order
 * learned) sorted by technique id, so the restore (id `technique`, after the public disassembly
 * squidfeatures/ps4disasm) comes after every learned id below it: entry 1 with Gelun, entry 2 once
 * Wat is learned too. It opens the ally target list. The battle target cursor counts members by
 * number, not by party place (on the party 1,0,2: cursor 0 restored member 0, 1 member 1, 2 member 2).
 */
export const HEALERS = [{ member: 2, campEntry: 0, technique: 0x18, cost: 3 }];

export interface Segment {
  map: number;
  cells: [number, number][];
  talk?: boolean;
  untilBattle?: boolean;
  /** The step's number in the route, when this segment is one. */
  step?: number;
  /**
   * The map a door on this segment must load. Any other map stops the run at once.
   * Absent when the segment stays on `map`.
   */
  to?: number;
  /** Standing on the last cell does not finish this segment. A map other than `to` stops the run. */
  door?: boolean;
  /** This segment ends when the leader is standing on this cell. */
  arrive?: [number, number];
  /**
   * Pages of a talk (counted from the first text advance) where the second listed choice is
   * confirmed. Every other page is confirmed as it stands. The segment then waits until the
   * party list changes.
   */
  choose?: number[];
  /**
   * The stay at the end of the segment. The first choice is confirmed with C, the same as a talk.
   * It finishes when that stay has been seen and every member's current hit points equal the maximum.
   */
  rest?: boolean;
  /**
   * Keep walking the cells, and fight whatever starts, until every member's level word is at
   * least this. The walk repeats the cells instead of finishing at the last one.
   */
  untilLevel?: number;
  /** With untilLevel: one fight that leaves someone under half hit points ends the segment, so the run can rest. */
  hurtBreak?: boolean;
  /** Segment index to take when untilLevel is reached. */
  then?: number;
  /** Segment index to take when untilLevel is not reached. */
  restNext?: number;
  /** After this segment, go back to this index while its untilLevel is not reached. */
  backTo?: number;
}

const cells = (pairs: number[]): [number, number][] => {
  const out: [number, number][] = [];
  for (let i = 0; i < pairs.length; i += 2) out.push([pairs[i], pairs[i + 1]]);
  return out;
};

/** Corners measured by replaying a recorded walk and keeping each turn. */
export const SEGMENTS: Segment[] = [
  { map: 19, cells: cells([48, 18, 48, 16, 38, 16]) },
  { map: 19, to: 20, cells: cells([37, 16, 37, 15, 36, 15, 36, 11, 32, 11, 32, 9]) },
  { map: 20, cells: cells([15, 19, 15, 15]), talk: true },
  { map: 20, to: 19, cells: cells([15, 15, 15, 20]) },
  { map: 19, to: 17, cells: cells([31, 10, 31, 16, 24, 16, 24, 18, 17, 18]) },
  { map: 17, to: 18, cells: cells([16, 18, 16, 15, 27, 15, 27, 9, 30, 9, 30, 7]) },
  { map: 18, cells: cells([14, 20, 14, 17, 13, 17]), talk: true },
  { map: 18, to: 21, cells: cells([13, 17, 13, 12, 18, 12]) },
  { map: 21, cells: cells([48, 9, 48, 20, 48, 14]), untilBattle: true },
  { map: 21, to: 22, cells: cells([48, 14, 48, 17, 30, 17, 30, 13, 27, 13, 27, 8, 32, 8]) },
  { map: 22, to: 23, cells: cells([48, 8, 48, 10, 46, 10, 46, 15, 45, 15, 45, 18, 15, 18]) },
  { map: 23, cells: cells([16, 18, 16, 10]), untilBattle: true, talk: true },
  { map: 23, to: 22, cells: cells([16, 13, 16, 17]) },
  { map: 22, to: 21, cells: cells([15, 18, 15, 17, 45, 17, 45, 9, 47, 9, 47, 8, 48, 8]) },
  { map: 21, to: 18, cells: cells([33, 8, 33, 10, 27, 10, 27, 16, 29, 16, 29, 17, 47, 17, 47, 8, 48, 8]) },
  { map: 18, to: 17, cells: cells([19, 12, 19, 14, 13, 14, 13, 20, 14, 20, 14, 21]) },
  { map: 17, to: 19, cells: cells([30, 7, 30, 10, 29, 10, 29, 16, 24, 16, 24, 17, 17, 17]) },
  { map: 19, to: 20, cells: cells([17, 18, 17, 15, 27, 15, 27, 11, 31, 11, 31, 9]) },
  { map: 20, cells: cells([15, 19, 15, 15]), talk: true },
  { map: 20, to: 19, cells: cells([15, 15, 15, 20]) },
  { map: 19, to: 17, cells: cells([31, 10, 31, 16, 24, 16, 24, 18, 17, 18]) },
  { map: 17, to: 16, cells: cells([16, 18, 16, 16, 31, 16, 31, 19]) },
  { map: 16, to: 0, cells: cells([31, 6, 31, 28, 29, 28, 29, 44, 30, 44, 30, 45, 31, 45, 31, 47]) },
  { map: 0, cells: cells([46, 142, 44, 142, 44, 141, 33, 141, 33, 135, 31, 135, 31, 134, 13, 134]), untilBattle: true },
  // Step 14. The last cell is the one that loads map 29.
  // A fight on the previous segment can end anywhere on its line, so the corners rejoin
  // that line and then go south of column 44. Entering column 44 from the west at rows
  // 141 and 142 loads map 16. Row 143 stays on map 0 through to the gap.
  {
    map: 0,
    to: 29,
    step: 14,
    cells: cells([
      13, 134, 31, 134, 31, 135, 33, 135, 33, 141, 33, 143, 50, 143, 50, 142, 50, 132, 54, 132, 54, 109, 55, 109, 55, 108, 58, 108, 58, 107,
      59, 107, 59, 106, 60, 106, 60, 99,
    ]),
  },
  // Step 15. The map has one exit. The last cell is the one that loads map 0.
  { map: 29, to: 0, step: 15, cells: cells([20, 48, 20, 50]) },
  // Step 16. Stepping up from cell 98,83 or 99,83 loads map 36.
  {
    map: 0,
    to: 36,
    step: 16,
    cells: cells([
      61, 100, 67, 100, 67, 101, 79, 101, 79, 100, 81, 100, 81, 98, 83, 98, 83, 96, 85, 96, 85, 94, 87, 94, 87, 92, 89, 92, 89, 91, 91, 91,
      91, 89, 95, 89, 95, 86, 98, 86, 98, 83, 98, 82,
    ]),
  },
  // Step 17. Stepping up from cell 30,11 or 31,11 loads map 43.
  { map: 36, to: 43, step: 17, cells: cells([31, 48, 31, 10]) },
  // Step 18, upper floor. Stepping up from cell 32,15 (or onto 31..34,14) loads map 44.
  { map: 43, to: 44, step: 18, cells: cells([17, 51, 17, 48, 18, 48, 18, 32, 17, 32, 17, 26, 42, 26, 42, 15, 32, 15, 32, 14]) },
  // Step 18, lower floor. Two figures stand at cells 22,15 and 23,15 by the opening at the top.
  { map: 44, step: 18, talk: true, cells: cells([24, 48, 24, 39, 22, 39, 22, 38, 21, 38, 21, 32, 22, 32, 22, 16]) },
  // Step 19, leaving map 36 by the way in: stepping down from cell 31,48 loads map 0.
  { map: 36, to: 0, step: 19, cells: cells([30, 11, 31, 11, 31, 48, 31, 49]) },
  // Step 19, map 0. There are entrances to maps 29, 57, 64 and 216 round the landing. Map 64 is the
  // one south then south-west: stepping down from cell 82,156 or 83,156 loads it.
  {
    map: 0,
    to: 64,
    step: 19,
    cells: cells([
      99, 82, 98, 82, 98, 83, 95, 83, 95, 89, 96, 89, 96, 93, 94, 93, 94, 98, 92, 98, 92, 100, 90, 100, 90, 102, 88, 102, 88, 105, 86, 105,
      86, 109, 84, 109, 84, 112, 79, 112, 79, 149, 81, 149, 81, 153, 82, 153, 82, 156, 82, 157,
    ]),
  },
  // Step 19, map 64. One person stands at cell 30,20; the talk is from the cell below it.
  { map: 64, step: 19, talk: true, cells: cells([30, 49, 30, 27, 29, 27, 29, 21, 30, 21]) },
  // Step 20, leaving map 64: every edge cell leads out; the south edge is row 54.
  { map: 64, to: 0, step: 20, cells: cells([30, 21, 29, 21, 29, 27, 30, 27, 30, 54, 30, 55]) },
  // Step 20, map 0. Stepping right from cell 107,152 (or onto 108..109,151..152) loads map 57.
  { map: 0, to: 57, step: 20, cells: cells([83, 158, 105, 158, 105, 156, 107, 156, 107, 152, 108, 152]) },
  // The rest, still step 20, before leaving. The building just north of the entrance:
  // stepping up from cell 38,44 loads map 62, landing at cell 38,42. One step up from
  // there warps to cell 23,40. The counter is cell 23,35, facing up. The first choice
  // is the stay; B closes the window. Stepping down from cell 23,40 loads map 57 at 23,41.
  { map: 57, to: 62, step: 20, cells: cells([38, 54, 38, 43, 38, 42]) },
  { map: 62, step: 20, arrive: [23, 40], cells: cells([38, 42, 38, 41]) },
  { map: 62, step: 20, rest: true, talk: true, cells: cells([23, 40, 23, 35]) },
  { map: 62, to: 57, step: 20, cells: cells([23, 35, 23, 41]) },
  // The way out of the building lands at cell 38,42. South from there crosses the door
  // without loading it and reaches the cell the step 21 line starts on.
  { map: 57, step: 20, cells: cells([38, 42, 38, 54]) },
  // Step 21, leaving map 57 by its north edge: stepping up from row 7 loads map 0.
  // Cell 38,43 is a door (map 62), so the line turns before it.
  { map: 57, to: 0, step: 21, cells: cells([38, 54, 38, 44, 35, 44, 35, 21, 33, 21, 33, 10, 35, 10, 35, 8, 38, 8, 38, 7, 42, 7, 42, 6]) },
  // Step 21, map 0. The line goes round the cells that load map 57, then north; stepping up
  // from cell 128,121 or 129,121 loads map 216.
  {
    map: 0,
    to: 216,
    step: 21,
    cells: cells([
      109, 152, 109, 153, 107, 153, 107, 150, 109, 150, 109, 145, 110, 145, 110, 144, 111, 144, 111, 143, 112, 143, 112, 142, 113, 142, 113,
      139, 114, 139, 114, 138, 115, 138, 115, 132, 117, 132, 117, 130, 128, 130, 128, 121, 128, 120,
    ]),
  },
  // Step 21, map 216: a small area in front of the cave. Stepping up from cell 31,31 or 32,31
  // loads map 155.
  { map: 216, to: 155, step: 21, cells: cells([31, 34, 31, 30]) },
  // Step 22. The room straight north (map 156, up from cell 41,17) is a side room:
  // 95 cells, and the only walked exit returns to map 155. The way on is west, then
  // north. Stepping up from cell 17,13 loads map 157. The entrance then places the
  // party at cell 46,47. Corners are the turns of a walked shortest path.
  {
    map: 155,
    to: 157,
    step: 22,
    cells: cells([32, 51, 32, 43, 35, 43, 35, 31, 39, 31, 40, 28, 44, 28, 45, 28, 45, 24, 46, 24, 45, 21, 17, 21, 17, 13, 17, 10]),
  },
  // Step 22, map 157. Up from cell 30,18 loads map 158, whose only walked exit
  // returns here. Up from cell 17,17 loads map 159. The entrance places the party
  // at cell 30,47.
  {
    map: 157,
    to: 159,
    step: 22,
    cells: cells([46, 47, 46, 35, 34, 35, 32, 33, 29, 32, 27, 34, 27, 31, 19, 31, 17, 29, 17, 17, 17, 14]),
  },
  // Step 22, map 159. Up from cell 44,17 loads map 160, a side room whose only
  // walked exit returns here. Up from cell 19,18 loads map 161. The entrance
  // places the party at cell 33,47.
  {
    map: 159,
    to: 161,
    step: 22,
    cells: cells([30, 47, 30, 31, 26, 31, 23, 30, 23, 26, 19, 26, 19, 18, 19, 14]),
  },
  // Step 22, map 161. Up from cell 33,18 loads map 217 at cell 31,30.
  { map: 161, to: 217, step: 22, cells: cells([33, 47, 33, 39, 36, 39, 33, 30, 33, 18, 33, 14]) },
  // Step 22, leaving. Down from cell 28,31 loads map 0. The entrance places the
  // party at cell 148,93. Stepping up from that cell re-enters map 217.
  { map: 217, to: 0, step: 22, cells: cells([31, 30, 28, 31, 28, 35]) },
  // Step 23. The town is map 65, east then north of the landing. Stepping up
  // from cell 151,88 loads it, and the entrance places the party at cell 22,53.
  { map: 0, to: 65, step: 23, cells: cells([148, 93, 151, 93, 151, 88, 151, 87]) },
  // Step 23, the inn. Up from cell 20,43 loads map 70 at cell 22,38. The counter
  // is cell 20,31 facing up; C there is routine 24, the stay.
  { map: 65, to: 70, step: 23, cells: cells([22, 53, 22, 47, 20, 46, 20, 43, 20, 40]) },
  { map: 70, step: 23, rest: true, talk: true, cells: cells([22, 38, 22, 31, 20, 31]) },
  // Step 24. The shops east of the inn are maps 68 and 69; facing their counters
  // opens a shop window and the talk never starts. The seated person is in map 67,
  // entered by stepping up from cell 45,21. Down from 22,38 leaves the inn.
  { map: 70, to: 65, step: 24, cells: cells([20, 31, 22, 31, 22, 38, 22, 39]) },
  {
    map: 65,
    to: 67,
    step: 24,
    cells: cells([
      19, 40, 20, 40, 20, 41, 26, 41, 26, 36, 27, 36, 27, 21, 29, 21, 29, 32, 34, 32, 34, 28, 36, 28, 36, 26, 40, 26, 40, 24, 42, 24, 42,
      23, 43, 23, 43, 21, 45, 21, 45, 20,
    ]),
  },
  // The second listed choice on pages 10 and 16; the other pages, including the
  // third question, stay on the first. The party list then changes.
  { map: 67, step: 24, talk: true, choose: [10, 16], cells: cells([30, 38, 30, 31]) },
  // Step 25. Down from inside map 67 returns to map 65 at cell 45,20. The other
  // tent is map 66, up from cell 32,11, landing at cell 30,38. C at cell 30,27
  // plays the scene; up from there then loads map 71.
  { map: 67, to: 65, step: 25, cells: cells([32, 30, 32, 45]) },
  // Step 26, before the warehouse. The stands open a window rather than a sale, so the
  // strength comes from fights on the road outside the south gate, with a rest whenever
  // someone is under half hit points. Segment 56 fights and the rest path starts at 57. The
  // walk back to the hatch starts at 62, once the lowest level word is at least 9. A member at
  // 0 hit points rests before the next fight.
  {
    map: 65,
    to: 0,
    step: 26,
    cells: cells([
      45, 20, 45, 21, 43, 21, 43, 23, 42, 23, 42, 24, 40, 24, 40, 26, 36, 26, 36, 28, 34, 28, 34, 32, 29, 32, 29, 21, 27, 21, 27, 36, 26,
      36, 26, 41, 22, 41, 22, 53, 22, 56,
    ]),
  },
  {
    map: 0,
    step: 26,
    untilLevel: 9,
    hurtBreak: true,
    // biome-ignore lint/suspicious/noThenProperty: a plain data field named for what came before, never awaited
    then: 62,
    restNext: 57,
    cells: cells([151, 89, 151, 92]),
  },
  { map: 0, to: 65, step: 26, cells: cells([151, 92, 151, 88, 151, 87]) },
  { map: 65, to: 70, step: 26, cells: cells([22, 53, 22, 47, 20, 46, 20, 43, 20, 40]) },
  { map: 70, step: 26, rest: true, talk: true, cells: cells([22, 38, 22, 31, 20, 31]) },
  { map: 70, to: 65, step: 26, cells: cells([20, 31, 22, 31, 22, 38, 22, 39]) },
  { map: 65, to: 0, step: 26, backTo: 56, cells: cells([19, 40, 22, 41, 22, 53, 22, 56]) },
  // The gate has just placed the party on cell 151,88. Step south before the entrance
  // segment, or the nearest-cell join walks north and the entrance does not load.
  { map: 0, step: 26, cells: cells([151, 93]) },
  { map: 0, to: 65, step: 26, cells: cells([151, 92, 151, 88, 151, 87]) },
  {
    map: 65,
    step: 26,
    arrive: [45, 21],
    cells: cells([
      22, 53, 22, 41, 26, 41, 26, 36, 27, 36, 27, 21, 29, 21, 29, 32, 34, 32, 34, 28, 36, 28, 36, 26, 40, 26, 40, 24, 42, 24, 42, 23, 43,
      23, 43, 21, 45, 21,
    ]),
  },
  {
    map: 65,
    to: 66,
    step: 25,
    cells: cells([45, 21, 43, 21, 43, 16, 44, 16, 44, 13, 43, 13, 43, 12, 39, 12, 39, 11, 32, 11, 32, 10]),
  },
  { map: 66, step: 25, talk: true, cells: cells([30, 38, 30, 27]) },
  { map: 66, to: 71, step: 25, cells: cells([30, 27, 30, 26]) },
  // Step 26. Up from cell 32,15 of map 71 loads map 72; the party is then at cell 30,12.
  { map: 71, to: 72, step: 26, cells: cells([32, 46, 32, 15, 32, 14]) },
  // The way to map 73 walks around to the west, then south, then east. Up from cell
  // 31,49 loads map 73 at cell 28,52.
  { map: 72, to: 73, step: 26, cells: cells([30, 12, 30, 14, 16, 14, 15, 15, 15, 49, 31, 49, 31, 48]) },
  // Down from cell 48,51 of map 73 loads map 74 at cell 50,48.
  { map: 73, to: 74, step: 26, cells: cells([28, 52, 29, 52, 29, 50, 47, 50, 48, 51, 48, 52]) },
];
