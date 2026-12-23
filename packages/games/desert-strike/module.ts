// Desert Strike: Return to the Gulf (Sega Genesis): the catalogue line with Tweaks, a status
// panel and a wide view of the level added. Pure.
//
// Tweaks (houserules.ts) are ROM patches, off by default. The companion panels (host.ts, panels.ts)
// show fuel, armour, lives, load and the campaign, a map of the level with marks for what the
// game's object records hold (objects.ts), and the campaign's missions. The wide view (wideview.ts)
// draws the level's terrain past the console's picture from the ROM's level tables, the structures
// from those records and the moving things the game keeps alive past the picture (sprites.ts), in
// flight only.

import type { GameModule } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { desertStrike } from "../catalogue/games.ts";
import { gameStyleWatch } from "../shared/gamestyle.ts";
import { DESERT_STYLE } from "./gamestyle.ts";
import { HOUSE_RULES } from "./houserules.ts";
import type { StrikeFacts } from "./level.ts";
import { DESERT_OBJECTS } from "./objects.ts";
import { DESERT_PAUSE } from "./pause.ts";
import { pauseShotsWatch } from "./pauseshots.ts";
import { DESERT_SPRITES } from "./sprites.ts";
import { StrikeWideView } from "./wideview.ts";

/** The game's state word ($FF1A20, a jump table at $661A): 0 before the first flight starts, 6 on the frigate before take-off. */
const STATE = 0x1a20;

/**
 * Measured on the running game. The four campaigns' level headers are listed at
 * $97360 (read by the code at $7920); the campaign word is $FF109A; word cells plus $333; the
 * camera words $FF1A92 (x) and $FF1A90 (y); terrain on plane B.
 */
export const DESERT_LEVEL: StrikeFacts = {
  levelList: 0x97360,
  layout: "table",
  byteZero: 0x34,
  byteAdd: 0x34,
  campaigns: 4,
  campaign: 0x109a,
  wordBase: 0x333,
  cameraX: 0x1a92,
  cameraY: 0x1a90,
  offsetX: 64,
  offsetY: 64,
  layer: 1,
  objects: DESERT_OBJECTS,
  // The sea's tile set is loaded on demand and comes back at another place after a flight inland
  // ($330 seen for $333): the wide view reads each piece's base from the game's list of sets, as
  // the structures' are. `wordBase` and `byteAdd` above are the places at a campaign's start.
  sets: { list: DESERT_OBJECTS.tileSets, fixed: DESERT_OBJECTS.fixedBase },
  // The object's pointer is set as the flight begins (written at $864E); the pad moves the record
  // (x and y added to at $8B54 and $8B68, the facing at $8BD4). 16 facing units a turn. Before
  // take-off (state 6, $6744 -> $E40C), the game scrolls the sea under the parked helicopter by
  // shifting its x and y by (-0.5, -0.25) each tick as $FF2684 counts down from $400, then wraps
  // them back by (+512, +256). After take-off (state 10) the ship sails on under the same scroll
  // until its next wrap, which moves the helicopter too.
  helicopter: {
    pointer: 0x251c,
    record: 0x28,
    turn: 16,
    parked: { stateAt: STATE, state: 6, sailing: 10, timer: 0x2684, period: 0x400, dx: 0.5, dy: 0.25 },
  },
  sprites: DESERT_SPRITES,
  // The level's colours: the four lines from the list at $8212, the first then from the list at
  // $81FE, both by the word at $FF1B10 (the code at $7B5A, which copies them to $FF1D06).
  paletteLists: { full: 0x8212, first: 0x81fe, index: 0x1b10 },
  pause: DESERT_PAUSE,
};

export function wideView(machine: Genesis): StrikeWideView {
  return new StrikeWideView(machine, DESERT_LEVEL, (ram) => ((ram[STATE] << 8) | ram[STATE + 1]) !== 0);
}

export const game: GameModule = {
  ...desertStrike,
  houseRules: HOUSE_RULES,
  wideView,
  // The pause screen's font, colours and box for "Second screen theme: Game" (shared/gamestyle.ts),
  // and, while a pause panel is on show, the pause screen's own pages from a hidden copy (pauseshots.ts).
  watch(machine, feed) {
    const watchers = [gameStyleWatch(DESERT_STYLE)(machine, feed), pauseShotsWatch()(machine, feed)];
    return {
      afterFrame() {
        for (const w of watchers) w.afterFrame();
      },
      reset() {
        for (const w of watchers) w.reset();
      },
    };
  },
};
