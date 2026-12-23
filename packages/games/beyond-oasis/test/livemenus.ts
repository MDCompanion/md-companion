// For the tests: a machine in play with the companion listening, as the player runs them.
import assert from "node:assert/strict";
import { buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { openCompanion } from "../companion.ts";
import { inventorySupported } from "../inventory.ts";
import { game } from "../module.ts";
import { machineFor } from "../tools/positions.ts";

export function liveMenus(rom: Uint8Array, state: MachineState) {
  assert.ok(inventorySupported(rom));
  const m = machineFor(rom);
  m.restore(state);
  const logic = openCompanion({ rom, kept: {}, keep() {} });
  const menuEvents: string[] = [];
  const watch = game.watch!(m, {
    push(kind, fields, data) {
      if (kind === "panel_refresh" && "inventory" in fields && menuEvents.at(-1) !== fields.inventory) menuEvents.push(fields.inventory);
      logic.event?.({ kind, fields, frame: m.frame, data: Uint8Array.from(data ?? []) });
    },
  });
  function step(frames: number, buttons = "") {
    m.setButtons(0, buttonMask(buttons));
    for (let i = 0; i < frames; i++) {
      m.runFrame();
      watch.afterFrame();
    }
  }
  const tap = (buttons: string) => {
    step(3, buttons);
    step(18);
  };
  const view = () => logic.observe(m.ram, m.frame);
  return { m, rom, logic, watch, view, step, tap, menuEvents };
}
