import { buttonMask, type Genesis } from "../../../machine/src/genesis.ts";
import { inControl, leaderX, leaderY, mapOf } from "../bot/read.ts";
import { nextCell, useRom } from "../bot/walk.ts";
import { NO_RANDOM_BATTLES } from "../houserules.ts";

// Spoilers: Shure's outside passage to the central chute, after
// fantasyanime.com/phantasystar2/walkthrough. Only the first chute, no route search across floors.
export function climb(m: Genesis, rom: Uint8Array, after: () => void) {
  if (m.applyPatch(NO_RANDOM_BATTLES) !== "done") throw Error("Could not enable quiet walk");
  useRom(rom);
  let settled = 0;
  for (let i = 0; i < 5000; i++) {
    const r = m.ram;
    let dir = "";
    if (mapOf(r) === 23 && inControl(r)) {
      const x = leaderX(r) >> 4,
        y = leaderY(r) >> 4;
      const next = nextCell(r, x, y, 49, 25);
      if (!next && (x !== 49 || y !== 25)) throw Error("Central chute unreachable");
      if (next) dir = next.x > x ? "Right" : next.x < x ? "Left" : next.y > y ? "Down" : "Up";
    }
    m.setButtons(0, dir ? buttonMask(dir) : 0);
    m.runFrame();
    after();
    if (mapOf(r) === 24 && inControl(r) && ++settled > 90) return;
  }
  throw Error("Did not arrive on the second floor");
}
