// Shining Force (Sega Genesis, 1992): the catalogue line with a wide view,
// Tweaks and second-screen panels. Pure.
//
// The catalogue line knows the verified US dump by its hash only: the panels read addresses checked
// on that file. The panels (companion/pagepanels.ts, registered in ../index.ts) read the Force's
// records from work RAM and the item, class and spell names from the ROM (panels.ts). Headless
// tools run the sound processor (`sound: true`), as the player does.

import { forceGrid, nameMenu } from "../shared/nameentry.ts";
import type { GameModule, GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { bytes } from "../shared/relocate.ts";
import { shiningForce } from "../catalogue/games.ts";
import { townWatch } from "./townmap.ts";
import { LAND_FIX } from "./panels.ts";
import { ForceView } from "./wideview.ts";
import { gameStyleWatch } from "../shared/gamestyle.ts";
import { SF_STYLE } from "./gamestyle.ts";

// ApplyLandEffect ($211A8, SF1DISASM battleactionsengine.asm) reads the land effect for the slot
// numbered as the target's defence: `move.b d1,d0` takes d1 after GetModifiedDefense overwrote it.
// The target's slot is still on the stack (CalculateDamage at $210F0 saved d0-d1 first), 27 bytes up
// past this routine's saved registers and return address: `move.b 27(sp),d0`. `moveq #100,d2` in
// place of `move.w #100,d2` frees the two bytes.
const LAND_AT = 0x211ac,
  LAND_FIXED = bytes("102f 001b 4eb9 0002 0324 7464 9441");
// Experience is one byte read signed (GetExperience $2242C: move.b, ext.w), capped at 100 when it is
// added (IncreaseExperience $22C00) and cleared on a level-up (IncreaseStatsOnLevelUp, $24722). Read it
// unsigned, let it pass 100 (the most is 99 + 48, the game's cap for one action), and take 100 off
// at the level-up instead of clearing it. The level cap keeps its limit of 99.
const CARRY_HOME = 0x13f000;

function landWatch(m: Genesis, feed: WatchFeed, rest: GameWatch): GameWatch {
  let sent = "";
  return {
    reset() {
      sent = "";
      rest.reset();
    },
    afterFrame() {
      rest.afterFrame();
      const on = m.rom[LAND_AT + 1] === LAND_FIXED[1] ? "1" : "0";
      if (on !== sent) feed.push(LAND_FIX, { on });
      sent = on;
    },
  };
}

export const game: GameModule = {
  ...shiningForce,
  menuInput: nameMenu(
    (rom) => shiningForce.identify(rom).sha1 === "7CBB3ED31C982750D70A273B9561A9E1B2C04EEA",
    forceGrid(0x9c4a, 0x3001, 8, 0xfff0, 0x16461a),
  ),
  wideView: (machine) => new ForceView(machine),
  // The window look for the second screen (gamestyle.ts), sent once palette line 2 holds still.
  watch: (machine, feed) => landWatch(machine, feed, townWatch(machine, feed, gameStyleWatch(SF_STYLE)(machine, feed))),
  houseRules: [
    {
      id: "letters",
      label: "Dialogue",
      normal: "Normal",
      changed: "Quick",
      hint: "Show dialogue faster at speeds 1 and 2. Speed zero keeps the opening delay. Press the usual button to turn the page.",
      // Keeps the intro's four-frame delay at speed zero, clears the letter delay at the other
      // speeds, and leaves the page wait and the saved speed alone:
      // moveq #4,d0 / tst.b MESSAGE_SPEED / beq.s end / clr.w d0 / nop.
      patch: {
        id: "quick-letters",
        edits: [{ at: 0x19b8, expect: bytes("7403 9438 9c05 6704 5342 05c0"), put: bytes("7004 4a38 9c05 6704 4240 4e71") }],
      },
    },
    {
      id: "walking",
      label: "Walking speed",
      normal: "Normal",
      changed: "Fast",
      hint: "Fast: Max walks twice as fast in towns and on the roads and still stops on whole squares. Battles keep their speed, and a scene that sets the walking pace keeps it until the next area.",
      // The exploration engine walks 2 or 4 pixels a frame ($FFF8E2; $106F6 times a square at
      // 12 or 6 frames). The game's own script command at $149B8 sets 4. Start each area at 4
      // instead of 2: game start $10150 and map entry $11936.
      patch: {
        id: "fast-walking",
        edits: [
          { at: 0x10150, expect: bytes("33fc 0002 00ff f8e2"), put: bytes("33fc 0004 00ff f8e2") },
          { at: 0x11936, expect: bytes("33fc 0002 00ff f8e2"), put: bytes("33fc 0004 00ff f8e2") },
        ],
      },
    },
    {
      id: "land",
      label: "Land effect",
      normal: "Original",
      changed: "Fixed",
      hint: "Fixed: a unit takes less damage by the land effect of the square it stands on. The original reads another unit's square by mistake. The damage forecast follows this setting.",
      patch: {
        id: "land-effect-fix",
        edits: [{ at: LAND_AT, expect: bytes("1001 4eb9 0002 0324 343c 0064 9441"), put: LAND_FIXED }],
      },
    },
    {
      id: "experience",
      label: "Experience",
      normal: "Original",
      changed: "Carry over",
      hint: "Carry over: experience past 100 stays after a level-up, as in Shining Force II. The original starts each level at 0.",
      patch: {
        id: "experience-carry",
        edits: [
          { at: 0x22c04, expect: bytes("7664"), put: bytes("76ff") }, // moveq #-1,d3: no cap below the level cap
          { at: 0x22c20, expect: bytes("6f02"), put: bytes("6302") }, // bls.s: compare unsigned
          { at: 0x22434, expect: bytes("1228 0011 4881"), put: bytes("7200 1228 0011") }, // moveq #0,d1 / move.b 17(a0),d1
          { at: 0x24722, expect: bytes("4241 4eb9 0002 0144"), put: bytes("4eb9 0013 f000 4e71") }, // jsr CARRY_HOME / nop
          {
            // jsr GetExperience / subi.w #100,d1 / bcc.s +2 / clr.w d1 / jmp j_SetExperience ($20144)
            at: CARRY_HOME,
            expect: new Array(20).fill(0xff),
            put: bytes("4eb9 0002 242c 0441 0064 6402 4241 4ef9 0002 0144"),
          },
        ],
      },
    },
  ],
};
