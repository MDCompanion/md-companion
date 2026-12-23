// Shining in the Darkness (Sega Genesis): the catalogue line with an automatic labyrinth map, party
// companion, Tweaks and its own look on the second screen. Pure.
//
// No wide view (the first-person dungeon window is a fixed viewport).

import { u32 } from "../shared/bytes.ts";
import { decodeName, NAME_ADDR } from "./panels.ts";
import { nameMenu } from "../shared/nameentry.ts";
import type { GameModule } from "../../machine/src/game.ts";
import { shiningDarkness } from "../catalogue/games.ts";
import { gameStyleWatch } from "../shared/gamestyle.ts";
import { SITD_STYLE } from "./gamestyle.ts";
import { HOUSE_RULES } from "./houserules.ts";

export const game: GameModule = {
  ...shiningDarkness,
  menuInput: nameMenu((rom) => shiningDarkness.identify(rom).sha1 === "4E10C90199D6EDD2030A4BA1C42C7C166BF309EC", {
    rows: ["ABCDEFGHI", "JKLMNOPQR", "STUVWXYZ"],
    limit: 5,
    accept: "C",
    erase: "B",
    end: { x: 2, y: 3 },
    read({ cpu, ram }) {
      if ((cpu.r[15] & 0xffff) !== 0xffd8 || u32(ram, 0xffe0) !== 0x9c94c || u32(ram, 0xffd8) !== 0x637e) return null;
      const y = ram[0x3a10];
      return { x: ram[y === 3 ? 0x3a14 : 0x3a0c], y, text: decodeName(ram, NAME_ADDR) };
    },
  }),
  houseRules: HOUSE_RULES,
  // The game's letters, colours and frame for the second screen, read while a window shows (gamestyle.ts).
  watch: gameStyleWatch(SITD_STYLE),
};
