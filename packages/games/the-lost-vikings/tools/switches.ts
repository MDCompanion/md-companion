// Check alternate copies with the pad and console the player would supply.
// node packages/games/the-lost-vikings/tools/switches.ts <ROM files...>
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { resolveConsole, versionRegister } from "../../../machine/src/game.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { classify } from "../../copies.ts";
import { cartridgeImage } from "../../romfile.ts";
import { enterRoom } from "../bot/opening.ts";

for (const path of process.argv.slice(2)) {
  const rom = cartridgeImage(new Uint8Array(readFileSync(path)));
  const result = classify(rom);
  if (!result.ok) {
    console.log(basename(path), result.reason);
    continue;
  }
  const game = result.copy.known.game;
  const region = resolveConsole(game.region?.(rom), readCartridge(rom).regions, undefined);
  const machine = new Genesis(rom, { sound: true, sixButton: game.sixButton, version: versionRegister(region) });
  enterRoom(machine);
  const selections = [machine.ram[0x839f]];
  const presses = game.sixButton ? ["Z", "X"] : ["Start+Right", "Start+Left"];
  for (const press of presses) {
    machine.setButtons(0, buttonMask(press));
    for (let i = 0; i < 4; i++) machine.runFrame();
    machine.setButtons(0, 0);
    for (let i = 0; i < 116; i++) machine.runFrame();
    selections.push(machine.ram[0x839f]);
  }
  console.log(basename(path), presses.join(" "), selections.join(" -> "));
}
