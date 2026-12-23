// Shining Force's companion logic, for the page host (companion/pagepanels.ts): work RAM in, the
// Force's members and coins out, with the item, class and spell tables read from the ROM once.
// Map pictures arrive masked. The marker follows the leader independently.

import type { PanelLogic, PanelSetup } from "../../companion-kit/src/pagepanels.ts";
import { bytesToBase64 } from "../shared/artmap.ts";
import { TOWN_MAP } from "./townmap.ts";
import { areaKey, LAND_FIX, fieldLayout, CURSOR_POSITION, MAP_SPRITE_POSITION, readTables, readViews } from "./panels.ts";
import type { SfViews } from "./panels.ts";
import { gameStyleFromEvent } from "../shared/gamestyle.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";

export function openCompanion(setup: PanelSetup): PanelLogic<SfViews> {
  let key = "",
    art = "";
  const tables = readTables(setup.rom);
  // The window look the watcher sends (gamestyle.ts), sent with every view, for the Game theme.
  let gameStyle: GameStyleView | null = null;
  // Whether the Land effect Tweak is on, from the watcher (module.ts), for the damage forecast.
  let landFixed = false;
  return {
    event(ev) {
      if (ev.kind === "jump" || ev.kind === "campaign") {
        key = "";
        art = "";
      }
      if (ev.kind === TOWN_MAP) {
        key = ev.fields.key;
        art = bytesToBase64(ev.data);
      }
      if (ev.kind === LAND_FIX) landFixed = ev.fields.on === "1";
      gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
    },
    observe: (ram) => {
      const views = readViews(ram, tables, landFixed);
      if (views.on && !views.field && key === String(areaKey(ram)) && art) {
        const pos = fieldLayout(ram) ? CURSOR_POSITION : MAP_SPRITE_POSITION;
        views.town = { key, art, x: ram[pos], y: ram[pos + 1] };
      }
      return gameStyle ? { ...views, gameStyle } : views;
    },
  };
}
