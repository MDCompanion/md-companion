// Shining in the Darkness companion logic, shared by the Node host beside the game on the PC
// (host.ts) and the page host (companion/pagepanels.ts). Work RAM in, views out; the only kept
// setting is whether unexplored dungeon squares are Shown (default) or Hidden. The visited-squares
// record is read directly from the game's own bitmap at $FF1900, so it follows game saves, saved
// states and rewind automatically. Pure apart from `keep`.

import type { PanelLogic, PanelSetup } from "../../companion-kit/src/pagepanels.ts";
import { readAutomap, readParty } from "./panels.ts";
import type { SitdViews, UnexploredMode } from "./panels.ts";
import { gameStyleFromEvent } from "../shared/gamestyle.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";

export const SETTINGS_FILE = "settings.json";

export function keptUnexplored(value: unknown): UnexploredMode {
  const v = value as { unexplored?: unknown } | null | undefined;
  return v?.unexplored === "hidden" ? "hidden" : "shown";
}

export function openCompanion(setup: PanelSetup): PanelLogic<SitdViews> {
  let unexplored: UnexploredMode = keptUnexplored(setup.kept[SETTINGS_FILE]);
  let gameStyle: GameStyleView | null = null;
  return {
    event(ev) {
      gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
    },
    observe(ram) {
      const automap = readAutomap(ram, unexplored);
      const party = readParty(ram);
      return { on: automap.on || party.on, automap, party, unexplored, ...(gameStyle ? { gameStyle } : {}) };
    },
    act(action) {
      const a = action as { unexplored?: unknown } | null;
      if (a?.unexplored !== "shown" && a?.unexplored !== "hidden") return;
      unexplored = a.unexplored;
      setup.keep(SETTINGS_FILE, { unexplored });
    },
  };
}
