// BattleTech's status display at a zoom that cuts the picture (wideview.ts, hudInPlace): at Zoom 6x on
// a 1920 x 1080 screen the margins (15 game pixels) are too narrow to take the halves to the edges,
// and the screen shows only 180 of the 224 lines. Each pair (the damage bar over the number and the
// weapon) stays where the console has it across, but comes down inside what is shown, whole and as
// one. With the player's ROM and the saved position on Comstar; skipped without them.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { HUD_SPRITES, wideView } from "../wideview.ts";

const found = findGames().find((g) => g.known.game.id === "battletech");
const comstar = localPath("states/battletech/mission5_far.state");

test("at 6x on 1920 x 1080 the status display is whole inside the shown lines", {
  skip: (!found && "no ROM") || (!existsSync(comstar) && "no saved position"),
}, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  const state = decodeState(new Uint8Array(readFileSync(comstar))) as MachineState;
  const make = () => {
    const m = new Genesis(rom, { render: drawWide, sound: true, battery: true });
    m.restore(state);
    m.renderer!.spriteLimit = false;
    return m;
  };
  const plain = make();
  const wide = make();
  const rules = wideView(wide);
  const r = wideRenderer(wide)!;
  const p = wideRenderer(plain)!;
  const aspect = 32 / 35;
  rules.viewWidth = Math.floor(1920 / (6 * aspect) + 1e-6);
  rules.viewHeight = 224;
  r.seenWidth = 1920 / (6 * aspect);
  r.seenHeight = 1080 / 6;
  let checked = 0;
  for (let f = 0; f < 60; f++) {
    rules.beforeFrame();
    // The game redraws the bar's tiles between frames: a pixel counts where it is set before and after.
    const before = wide.vdp.vram.slice();
    plain.runFrame();
    wide.runFrame();
    if (!r.mapDrawn || f % 6) continue;
    assert.deepEqual([...rules.spriteSet.subarray(0, HUD_SPRITES)], [2, 2, 2, 2]);
    const cutY = Math.ceil((r.outHeight - r.seenHeight) / 2);
    const { vram } = wide.vdp;
    // The first pair; the second shows nothing here (no second player on this saved position).
    for (const first of [0]) {
      // The pair's own pixels (where its tiles are not clear), as the console drew them, found again
      // the same distance down for both sprites, whole within the shown lines.
      const pieces = [first, first + 1].map((i) => rules.spriteEntry.subarray(i * 4, i * 4 + 4));
      const fits = (d: number) => {
        let shown = 0;
        for (const [x, y, size, attr] of pieces) {
          const w = (((size >> 2) & 3) + 1) * 8;
          const h = ((size & 3) + 1) * 8;
          for (let row = 0; row < h; row++)
            for (let col = 0; col < w; col++) {
              const at = ((((attr & 0x7ff) + (col >> 3) * (h >> 3) + (row >> 3)) & 0x7ff) << 5) + ((row & 7) << 2) + ((col & 7) >> 1);
              if (((vram[at] >> (col & 1 ? 0 : 4)) & 15) === 0 || ((before[at] >> (col & 1 ? 0 : 4)) & 15) === 0) continue;
              shown++;
              if (r.pixels[(r.top + y + row + d) * r.outWidth + r.left + x + col] !== p.pixels[(y + row) * 320 + x + col]) return false;
            }
        }
        return shown > 0;
      };
      let down = -1;
      for (let d = 0; d <= 2 * cutY && down < 0; d++) if (fits(d)) down = d;
      assert.ok(down >= 0, `pair ${first / 2} found whole`);
      for (const [, y, size] of pieces) {
        const h = ((size & 3) + 1) * 8;
        assert.ok(r.top + y + down >= cutY && r.top + y + down + h <= r.outHeight - cutY, `pair ${first / 2} inside the shown lines`);
      }
    }
    checked++;
  }
  assert.ok(checked > 3, `checked ${checked} frames`);
  assert.deepEqual(wide.ram, plain.ram);
});
