// Spoilers. Buttons from power-on to a first park with guests, for the tests.
import { readFileSync } from "node:fs";
import { type Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { themePark } from "../../catalogue/games.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { park } from "../park.ts";

export function cartridge() {
  const file = findGames().find((g) => g.known.game.id === themePark.id && g.identity.support === "supported");
  return file && cartridgeImage(new Uint8Array(readFileSync(file.path)));
}

export function startPark(m: Genesis, save: (name: string) => void = () => {}) {
  function press(key: string, frames: number, after: number) {
    m.setButtons(0, buttonMask(key));
    for (let i = 0; i < frames; i++) m.runFrame();
    m.setButtons(0, 0);
    for (let i = 0; i < after; i++) m.runFrame();
  }
  const shortcut = (key: string) => {
    press("Start", 6, 0);
    press("Start+" + key, 8, 60);
  };
  press("", 0, 180);
  press("Start", 10, 140);
  press("Start", 10, 140);
  press("A", 10, 100);
  press("A", 10, 60);
  press("Start", 10, 160);
  press("A", 10, 90);
  press("A", 10, 300);
  press("A", 10, 180);
  press("Start", 10, 240);
  if (park(m.ram)?.cash !== 200000) throw new Error("Step 3: no starting balance");
  save("entrance");
  press("Start", 8, 50);
  press("A", 8, 60);
  press("Up+A", 35, 61);
  if (park(m.ram)?.cursor.y !== 33) throw new Error("Step 4: path north");
  save("path");
  press("Start", 8, 55);
  press("Right", 4, 30);
  press("Right", 4, 30);
  press("B", 8, 60);
  save("rides-menu");
  press("A", 8, 80);
  press("Right", 15, 40);
  press("A", 8, 71);
  press("Down", 5, 45);
  press("A", 8, 55);
  press("Left", 5, 45);
  press("A", 8, 56);
  if (!park(m.ram)?.rides[0]?.entrance) throw new Error("Step 5: no ride entrance");
  save("first-ride");
  shortcut("C");
  shortcut("B");
  shortcut("B");
  press("Down", 40, 420);
  if (!park(m.ram)?.visitors) throw new Error("Step 6: no guests inside");
  save("guests");
}
