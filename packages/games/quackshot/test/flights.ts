// For tests: play from power-on by buttons alone, to the first landing of a place. Four of the places
// are on the plane's map from the start only with the player's own Tweak for it.
import { readFileSync } from "node:fs";
import { drawWide } from "../../../wideview/render.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { writePatch } from "../../../machine/src/patch.ts";
import { cartridgeImage } from "../../romfile.ts";
import { findGames } from "../../library.ts";
import { ALL_PLACES } from "../houserules.ts";

export const file = findGames().find((g) => g.known.game.id === "quackshot" && g.identity.support === "supported");

/** The presses on the plane's map that lead to each place, and whether its Tweak is on. */
const ROUTES = {
  Duckburg: { tweak: false, keys: [] },
  Mexico: { tweak: false, keys: ["Right"] },
  Transylvania: { tweak: false, keys: ["Right", "Right"] },
  "Viking Ship": { tweak: true, keys: ["Up"] },
  "South Pole": { tweak: true, keys: ["Down", "Down"] },
  Egypt: { tweak: true, keys: ["Down", "Right", "Down"] },
  Maharajah: { tweak: true, keys: ["Down", "Right", "Down", "Right"] },
} as const;
export type Place = keyof typeof ROUTES;

const run = (m: Genesis, frames: number, key?: string) => {
  m.setButtons(0, key ? buttonMask(key) : 0);
  for (let i = 0; i < frames; i++) m.runFrame();
};

/** The console's version register for a European console at 50 Hz. */
export const FIFTY = 0xe0;

const maps = new Map<string, { rom: Uint8Array; state: ReturnType<Genesis["snapshot"]> }>();

/** The cartridge and the machine's state at the plane's map, played from power-on once. */
function planeMap(tweak: boolean, version?: number) {
  const key = `${tweak} ${version}`;
  let map = maps.get(key);
  if (!map) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(file!.path)));
    if (tweak) writePatch(rom, ALL_PLACES, true);
    const m = new Genesis(rom, { render: drawWide, version });
    run(m, 600);
    for (let i = 0; i < 4; i++) run(m, 5, "Start"), run(m, 150);
    run(m, 250);
    map = { rom, state: m.snapshot() };
    maps.set(key, map);
  }
  return map;
}

/** A machine leaving the plane's map for a place. */
export function depart(place: Place, version?: number): Genesis {
  const { tweak, keys } = ROUTES[place];
  const { rom, state } = planeMap(tweak, version);
  const m = new Genesis(rom, { render: drawWide, version });
  m.restore(state);
  for (const key of keys) run(m, 5, key), run(m, 65);
  run(m, 5, "Start");
  return m;
}

/** A machine in play at the first landing of a place. */
export function flyTo(place: Place, version?: number): Genesis {
  const m = depart(place, version);
  run(m, 420);
  return m;
}
