// Beyond Oasis (Sega Genesis): the catalogue line with a companion, a wide view and Tweaks added.
//
// The catalogue line asks for the six-button pad, as the cartridge header does (the machine's pad
// starts its count again after 1.5 ms, as a real one does). Added:
// - Companion panels (companion.ts, host.ts, companion/): a status card and a map of the room Ali
//   is in, read from work RAM; on the PC beside the game and in the page host (second screen).
// - A wide view (wideview.ts): the room past the console's picture from the room's name table in
//   work RAM, and the sprite pieces the game drops at the picture's edge.
// - The second screen in the game's own letters and colours (gamestyle.ts, companion/panelstyle.ts).
// - Two Tweaks, each off by default (houserules.ts).
// All of it on each of the six builds (builds.ts).

import { u32 } from "../shared/bytes.ts";
import { letters, nameMenu } from "../shared/nameentry.ts";
import type { GameModule } from "../../machine/src/game.ts";
import { beyondOasis } from "../catalogue/games.ts";
import { BUILDS, buildOf } from "./builds.ts";
import type { Build } from "./builds.ts";
import { inventoryWatch } from "./inventory.ts";
import { oasisStyleWatch } from "./gamestyle.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { wideView } from "./wideview.ts";

/** The name screen of the builds whose menus choose with `confirm`. */
const nameScreen = (confirm: Build["confirm"]) =>
  nameMenu((rom) => BUILDS.some((b) => b.confirm === confirm && b.sha1 === beyondOasis.identify(rom).sha1), {
    rows: ["ABCDEFGH", "IJKLMNOP", "QRSTUVWX", "YZ?!-."],
    limit: 3,
    accept: confirm,
    erase: confirm === "A" ? "B" : "C",
    end: { x: 6, y: 3 },
    read({ cpu, ram, rom }) {
      // The stack is right on few frames, so the ROM is seldom looked at.
      if ((cpu.r[15] & 0xffff) !== 0xbe6) return null;
      const build = buildOf(rom);
      if (!build || u32(ram, 0xbe6) !== build.nameWait || (cpu.r[10] & 0xffffff) !== build.nameText || (cpu.r[9] & 0xffffff) !== 0xff3fac)
        return null;
      return { x: ram[0x3fad], y: ram[0x3faf], text: letters(ram, 0xd7b, 3) };
    },
  });
const western = nameScreen("B");
const japanese = nameScreen("A");

export const game: GameModule = {
  ...beyondOasis,
  menuInput: { ...western, open: (rom) => western.open(rom) ?? japanese.open(rom) },
  wideView,
  houseRules: HOUSE_RULES,
  watch(machine, feed) {
    const theme = oasisStyleWatch(machine, feed);
    const inventory = inventoryWatch(machine, feed);
    return {
      afterFrame() {
        theme.afterFrame();
        inventory.afterFrame();
      },
      reset() {
        theme.reset();
        inventory.reset();
      },
    };
  },
};
