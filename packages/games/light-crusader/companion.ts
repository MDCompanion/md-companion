// Light Crusader's companion logic, shared by the Node host beside the game on the PC (host.ts)
// and the page host (companion/pagepanels.ts): work RAM in, jump and status views out, with the
// look the watcher sends (gamestyle.ts) carried for the Game theme. Pure.

import type { PanelLogic, PanelSetup } from "../../companion-kit/src/pagepanels.ts";
import { gameStyleFromEvent } from "../shared/gamestyle.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";
import { GAME_STATE, MAX_HP_TENS, OFF, roomMap, openingGoal, inPlay, readJump, readNames, readStatus } from "./panels.ts";
import type { LcViews } from "./panels.ts";

export function openCompanion(setup: PanelSetup): PanelLogic<LcViews> {
  const names = readNames(setup.rom);
  // Keep the last views across a brief room-transition fade, but clear them on title/reset ($0004).
  let last: LcViews | null = null;
  let gameStyle: GameStyleView | null = null;
  const styled = (views: LcViews): LcViews => (gameStyle ? { ...views, gameStyle } : views);
  return {
    event(ev) {
      gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
    },
    observe(ram) {
      if (!inPlay(ram)) {
        const state = ram.length >= GAME_STATE + 2 ? (ram[GAME_STATE] << 8) | ram[GAME_STATE + 1] : 0;
        if (last && state !== 0x0004 && ram[MAX_HP_TENS] > 0) return styled(last);
        last = null;
        return styled(OFF);
      }
      last = { on: true, map: roomMap(ram), goal: openingGoal(ram), jump: readJump(ram), status: readStatus(ram, names) };
      return styled(last);
    },
  };
}
