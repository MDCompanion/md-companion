// Plays Beyond Oasis's opening by buttons (opening.ts) and saves test positions for ?dev=<name>.
//
//   node packages/games/beyond-oasis/tools/positions.ts
//
// Output (gitignored, game data): local/runtime/dev/bo_beach.state (Ali walking on the first
// beach), bo_menu.state (the pause menu open there) and bo_shore.state (walked up the beach).

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { resolveConsole, versionRegister } from "../../../machine/src/game.ts";
import { encodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { OPENING } from "../opening.ts";
import type { Step } from "../opening.ts";
import { inPlay, readRoom } from "../panels.ts";
import { drawWide } from "../../../wideview/render.ts";

const ROOT = resolve(import.meta.dirname, "../../../..");

/** The console the player makes for this cartridge (player.ts, build), with sound so the sound CPU runs. */
export function machineFor(rom: Uint8Array): Genesis {
  const cartridge = readCartridge(rom, game.cartridge);
  const version = versionRegister(resolveConsole(game.region?.(rom), cartridge.regions, undefined));
  return new Genesis(rom, { render: drawWide, sound: true, battery: true, cartridge, sixButton: game.sixButton, version });
}

export function play(machine: Genesis, steps: Step[]): void {
  for (const [frames, button] of steps) {
    const mask = button ? buttonMask(button) : 0;
    for (let i = 0; i < frames; i++) {
      machine.setButtons(0, mask);
      machine.runFrame();
    }
  }
}

if (import.meta.main) {
  const found = findGames().find((g) => g.known.game.id === "beyond-oasis");
  if (!found) {
    console.log("no Beyond Oasis ROM found");
    process.exit(1);
  }
  const m = machineFor(cartridgeImage(new Uint8Array(readFileSync(found.path))));
  const out = resolve(ROOT, "local/runtime/dev");
  mkdirSync(out, { recursive: true });
  const save = (name: string) => {
    writeFileSync(join(out, `${name}.state`), encodeState(m.snapshot()));
    const r = readRoom(m.ram);
    console.log(name, "in play", inPlay(m.ram), "room", r?.room.toString(16), "Ali", r?.ali);
  };
  play(m, OPENING);
  save("bo_beach");
  play(m, [
    [8, "Start"],
    [60, ""],
  ]);
  save("bo_menu");
  play(m, [
    [8, "Start"],
    [60, ""],
    [40, "Left"],
    [80, "Up"],
    [240, ""],
  ]);
  save("bo_shore");
}
