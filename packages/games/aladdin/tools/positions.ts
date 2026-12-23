// Plays Aladdin by buttons (buttons.ts) and saves test positions for ?dev=<name>.
//
//   node packages/games/aladdin/tools/positions.ts
//
// Output (gitignored, game data): local/runtime/dev/aladdin_market.state (the start of the
// Market), aladdin_market_walk.state (walked right a while there) and aladdin_desert.state (the
// start of the Desert, two level skips on).

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Genesis } from "../../../machine/src/genesis.ts";
import { encodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { LEVEL_SKIP, TO_PLAY, frames, walkRight } from "../buttons.ts";
import { GAME_STATE } from "../wideview.ts";
import { drawWide } from "../../../wideview/render.ts";

const ROOT = resolve(import.meta.dirname, "../../../..");

if (import.meta.main) {
  const found = findGames().find((g) => g.known.game.id === "aladdin");
  if (!found) {
    console.log("no Aladdin ROM found");
    process.exit(1);
  }
  // With sound, as the player makes the machine, so the positions load there.
  const m = new Genesis(cartridgeImage(new Uint8Array(readFileSync(found.path))), { render: drawWide, sound: true });
  const out = resolve(ROOT, "local/runtime/dev");
  mkdirSync(out, { recursive: true });
  const play = (presses: number[]) => {
    for (const b of presses) {
      m.setButtons(0, b);
      m.runFrame();
    }
  };
  const save = (name: string) => {
    writeFileSync(join(out, `${name}.state`), encodeState(m.snapshot()));
    console.log(name, "state", ((m.ram[GAME_STATE] << 8) | m.ram[GAME_STATE + 1]).toString(16));
  };
  play(frames(TO_PLAY));
  save("aladdin_market");
  play(walkRight(400));
  save("aladdin_market_walk");
  play(frames([...LEVEL_SKIP, ...LEVEL_SKIP]));
  save("aladdin_desert");
}
