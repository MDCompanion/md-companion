// Beyond Oasis's companion logic is shared by the page host and the Node host.
import type { PanelLogic, PanelSetup } from "../../companion-kit/src/pagepanels.ts";
import { OFF, ROOM, HP_MAX, inPlay, itemNames, readRoom, readStatus } from "./panels.ts";
import type { OasisViews } from "./panels.ts";
import { gameStyleFromEvent } from "../shared/gamestyle.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";
import { u16 } from "../shared/bytes.ts";
import { buildOf } from "./builds.ts";
import { inventorySupported, readInventory, type InventoryMenu } from "./inventory.ts";

export function openCompanion(setup: PanelSetup): PanelLogic<OasisViews> {
  const names = itemNames(setup.rom);
  const inventoryLayout = !!names.length && inventorySupported(setup.rom);
  const build = buildOf(setup.rom);
  const rows = (build?.lines ?? 224) / 8;
  const kept = setup.kept["visited.json"];
  const visited: number[] = Array.isArray(kept) ? kept.filter((n): n is number => typeof n === "number") : [];
  // The pause menu and a room's change clear Ali's object for a moment.
  // Keep the room and status while the live inventory cursor follows the menu.
  let last: OasisViews | null = null;
  let gameStyle: GameStyleView | null = null;
  let inventoryMenu: InventoryMenu | null = null;
  const withLook = (views: OasisViews): OasisViews => (gameStyle ? { ...views, gameStyle } : views);
  return {
    event(ev) {
      if (ev.kind === "jump") {
        last = null;
        inventoryMenu = null;
      }
      gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
      if (ev.kind === "panel_refresh" && "inventory" in ev.fields) {
        inventoryMenu = ev.fields.inventory === "items" || ev.fields.inventory === "weapons" ? ev.fields.inventory : null;
      }
    },
    observe(ram) {
      const playing = inPlay(ram);
      if (!playing && !(inventoryLayout && inventoryMenu && u16(ram, HP_MAX) > 0 && u16(ram, ROOM))) {
        if (last && last.room && u16(ram, ROOM) === last.room.room) {
          // Closing a submenu into the main pause menu clears the selected row,
          // even though Ali's object is still hidden.
          if (inventoryLayout && last.inventory?.menu) {
            last = { ...last, inventory: readInventory(ram, names, null, build?.confirm) };
          }
          return withLook(last);
        }
        last = null;
        return withLook({ ...OFF, visited: visited.slice() });
      }
      const room = readRoom(ram, rows);
      if (room && !visited.includes(room.room)) {
        visited.push(room.room);
        setup.keep("visited.json", visited);
      }
      last = {
        on: true,
        status: readStatus(ram, names),
        room,
        visited: visited.slice(),
        ...(inventoryLayout ? { inventory: readInventory(ram, names, playing ? null : inventoryMenu, build?.confirm) } : {}),
      };
      return withLook(last);
    },
  };
}
