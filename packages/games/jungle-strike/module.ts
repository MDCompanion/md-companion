// Jungle Strike (Sega Genesis): the catalogue line with Tweaks, a status panel and a wide view of
// the level added, by Desert Strike's method and code (../desert-strike). Pure.
//
// Tweaks (houserules.ts) are ROM patches, off by default. The companion panels (host.ts, panels.ts)
// show fuel, armour, lives, load and the campaign, a map of the level in its own colours with marks
// for what the game's object records hold, and the campaign's missions. The wide view draws the
// level's terrain and the structures past the console's picture from the ROM's level tables and
// those records, and the moving things the game keeps alive past the picture (JUNGLE_SPRITES,
// Desert Strike's sprites.ts), in flight only.

import type { GameModule } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { jungleStrike } from "../catalogue/games.ts";
import { HOUSE_RULES } from "./houserules.ts";
import type { StrikeFacts } from "../desert-strike/level.ts";
import type { ObjectFacts } from "../desert-strike/objects.ts";
import { StrikeWideView } from "../desert-strike/wideview.ts";
import type { SpriteFacts } from "../desert-strike/sprites.ts";
import { JUNGLE_PAUSE } from "../desert-strike/pause.ts";
import { jungleStyleWatch } from "./gamestyle.ts";

/**
 * Where Jungle Strike keeps its objects:
 * Desert Strike's two tables with other sizes. Structures: 30 bytes each from $FF391E up to the
 * long at $FF3916; +8 the placement in force, +$C the first, whose +$1E points back; +$14 armour;
 * the middle is in the placement (+$10 y, +$12 x); the placement's +$1A names the type record
 * (+$A the armour it starts with, +$C the kind number, the one the map list gives a mission's
 * targets). Things: 14 bytes each from the long at $FF391A; +0 the placement (+8 back, +$C y, +$E
 * x), +8 flags (bit 9: inside a structure), +$B 2 once the winch has taken it, +$C armour; a
 * record is cleared to zeros once its thing is gone, and more things follow past other data (the
 * ammo trucks, the people inside buildings), each still pointing back. Tile sets: the list at the long $FF2982. Map lists: nine longs at $EBF84 (read at $3A9A0).
 */
export const JUNGLE_OBJECTS: ObjectFacts = {
  structuresEnd: 0x3916,
  thingsStart: 0x391a,
  structures: 0x391e,
  tileSets: 0x2982,
  mapLists: 0xebf84,
  fixedBase: 0x34,
  campaigns: 9,
  records: {
    structure: 0x1e,
    placement: 8,
    first: 0xc,
    back: 0x1e,
    armour: 0x14,
    present: null,
    middle: { in: "placement", y: 0x10, x: 0x12 },
    type: 0x1a,
    kind: { in: "type", at: 0xc },
    attribute: 0x12,
    typed: null,
    thing: 0xe,
    thingFlags: 8,
    thingTie: null,
    thingArmour: 0xc,
    thingLive: 4,
    thingAt: { in: "placement", x: 0xe, y: 0xc },
    thingGaps: true,
    pickupType: 0xf,
    thingTaken: 0xb,
    // Bit 11: woken near the camera (on a flight by buttons the ones without it stayed asleep beside the picture).
    thingWakes: [0x800, 0x800],
    // Bit 7: it moves; where it is now is at +$E and +$12 (a block after its record).
    thingMoved: { flag: 0x80, x: 0xe, y: 0x12 },
  },
  // Ammo, fuel and armour as the map lists name them, and the landing zones (two kinds). People
  // have no kind number (kind 8 is an enemy, armour 25, in the enemy kinds' range): they are the
  // things whose kind record's byte +$F has 5 or 11 in its low four bits, the two cases of the
  // winch's switch at $45256 that add one to the load ($FF10CA) and keep the kind record in a
  // list of those on board ($FF30BA, counted at $FF30F0; $FF30D2, counted at $FF30EE).
  kinds: { ammo: [0x12], fuel: [0x13], armour: [0x14], people: [], landing: [0x17, 0x18] },
  peopleTypes: [5, 11],
  // Campaign 1's first mission: the monuments are to be kept standing.
  protect: [[0, 1]],
  // The mission words are set at $3F6FC from the level header's +$2A; campaigns 8 and 9 (header
  // byte +$22, bit 1) name their missions one by one.
  reveal: { progress: 0x10da, oneByOne: [7, 8] },
};

/**
 * The live objects and the game's draw loop, read for Desert Strike's
 * reader (../desert-strike/sprites.ts): the same routines at other places, the object's fields 6 bytes
 * earlier. The list is the long at $FF29DC; an object's +$20 bit 2 says "drawn this frame" (set or
 * cleared by the cull at $42430 against the box at $FF137C: top, left, bottom, right, the camera words
 * $FF1324/$FF1326 to 352 pixels down and 448 right: the picture and 64 pixels round it), +$22 its
 * position record (x +0, y +4, height +8), +$4C its sprite objects less one, from +$4E a long to each,
 * and +$C bit 0 draws only the first. The draw loop is $3DD36 to $3DDB0 and writes through $42E66; the
 * place routine ($4259C, then $42FD2) takes the position less the words $FF1386 and $FF1384 (the
 * camera words plus 64), which also make the priority test's world point ($42F70, $42EFE: no further
 * nudge). That test has a rule of its own: while the long at $FF12AC is -1,000 or more, a point 200
 * pixels or more down the picture goes behind. No rectangle of the planes was found: the cull box
 * stands for it (inside it the game's height map is trusted, outside it only where a structure
 * stands).
 */
export const JUNGLE_SPRITES: SpriteFacts = {
  list: 0x29dc,
  drawStart: 0x3dd36,
  drawEnd: 0x3ddb0,
  cameraX: 0x1386,
  cameraY: 0x1384,
  heights: 0x0004,
  window: 0x137c,
  nudge: null,
  points: 0x4343a,
  object: { flags: 0x20, position: 0x22, subs: 0x4c, subsFrom: 0x4e },
  picture: false,
  firstOnly: 0x0c,
  wholeLift: "points",
  lowBehind: { long: 0x12ac, min: -1000, line: 200 },
  // An object made from its "things" record as the camera nears keeps a default frame, and no
  // tiles of its own, until the game first draws it (and so until it first comes near the picture).
  unseen: true,
  // movem.l at $3DD36; movea.l #$FF29DC,a0; the draw call bsr $42E66; the end's bclr; the writer's
  // movem.l; the rule's cmpi.l #-1000,($FF12AC).
  expect: [
    [0x3dd36, 0x48e7],
    [0x3dd3a, 0x207c],
    [0x3dd3c, 0x00ff],
    [0x3dd3e, 0x29dc],
    [0x3dd94, 0x6100],
    [0x3ddb0, 0x08b9],
    [0x42e66, 0x48e7],
    [0x42f50, 0x0cb9],
    [0x42f54, 0xfc18],
  ],
};

/**
 * Measured on the running game: the nine campaigns' level headers are listed at $19292E
 * (read by the code at $3D8E4, indexed by the campaign word $FF10B2); pieces 32 by 16 cells in a
 * grid; the camera words $FF1326 (x) and $FF1324 (y); terrain on plane B (at $E000 in this game).
 * Each piece's tiles are at its tile set's place in video memory, as for the structures (`sets`;
 * the copy loop at $3F902); the palette is at the header's +$46.
 */
export const JUNGLE_LEVEL: StrikeFacts = {
  levelList: 0x19292e,
  layout: "grid",
  byteZero: 0x0001,
  byteAdd: null,
  campaigns: 9,
  campaign: 0x10b2,
  wordBase: 0,
  cameraX: 0x1326,
  cameraY: 0x1324,
  offsetX: 64,
  offsetY: 64,
  layer: 1,
  objects: JUNGLE_OBJECTS,
  sets: { list: JUNGLE_OBJECTS.tileSets, fixed: JUNGLE_OBJECTS.fixedBase },
  palette: 0x46,
  // The record the pad moves (x and y written at $436AC and $436AE, the facing at $4370C). 256
  // facing units a turn.
  helicopter: { pointer: 0x29e8, record: 0x22, turn: 256 },
  sprites: JUNGLE_SPRITES,
  pause: JUNGLE_PAUSE,
};

/** The helicopter object's pointer ($FF29E8): 0 before the first flight starts. */
const HELICOPTER = 0x29e8;

export function wideView(machine: Genesis): StrikeWideView {
  return new StrikeWideView(
    machine,
    JUNGLE_LEVEL,
    (ram) => ((ram[HELICOPTER + 1] << 16) | (ram[HELICOPTER + 2] << 8) | ram[HELICOPTER + 3]) !== 0,
  );
}

export const game: GameModule = {
  ...jungleStrike,
  houseRules: HOUSE_RULES,
  wideView,
  watch: jungleStyleWatch(),
};
