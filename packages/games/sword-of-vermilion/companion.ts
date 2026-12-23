// Sword of Vermilion's companion logic, for the page host (companion/pagepanels.ts): work RAM in,
// the automap and party out. The squares the hero has seen are kept between sessions as
// "seen.json" (cell numbers only, shared/explored.ts): one record for this copy of the app, not one
// per save slot. Pure apart from `keep`.

import type { PanelLogic, PanelSetup } from "../../companion-kit/src/pagepanels.ts";
import { gameStyleFromEvent, type GameStyleView } from "../shared/gamestyle.ts";
import { Explored } from "../shared/explored.ts";
import { OFF, markSeen, readMap, readParty, travel } from "./panels.ts";
import type { SovViews } from "./panels.ts";
import { readWorld } from "./world.ts";
import type { World } from "./world.ts";

export const SEEN_FILE = "seen.json";

/** The world, or null when this ROM's tables are not where the (UE) copy has them. */
export function worldOf(rom: Uint8Array | null): World | null {
  if (!rom) return null;
  const world = readWorld(rom);
  return [...world.items, ...world.spells, ...world.equipment].some((n) => n.startsWith("#")) ? null : world;
}

export function openCompanion(setup: PanelSetup): PanelLogic<SovViews> {
  const world = worldOf(setup.rom);
  const kept = setup.kept[SEEN_FILE];
  const seen = Explored.decode(typeof kept === "string" ? kept : null);
  let gameStyle: GameStyleView | null = null;
  return {
    event(ev) {
      gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
    },
    observe(ram) {
      if (!world) return OFF;
      if (markSeen(ram, seen) > 0) setup.keep(SEEN_FILE, seen.encode());
      const map = readMap(ram, world, seen);
      const party = readParty(ram, world);
      return { on: map.on || party.on, map, party, travel: travel(ram, map, party), ...(gameStyle ? { gameStyle } : {}) };
    },
  };
}
