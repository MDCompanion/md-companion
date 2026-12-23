// On a European console at 50 Hz the game asks for a picture of 240 lines: its status bar stays at lines
// 192 to 223 with 16 dark lines under it. The wide view keeps its size and moves the whole of that to the corners.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { wideView } from "../wideview.ts";
import { FIFTY, file, flyTo } from "./flights.ts";

test("at 50 Hz: the picture's size, the bar whole in both corners, the console's middle and the same work RAM", {
  skip: file ? false : "no QuackShot ROM found",
}, () => {
  const wide = flyTo("Duckburg", FIFTY);
  const plain = new Genesis(wide.rom, { render: drawWide, version: FIFTY });
  plain.restore(wide.snapshot());
  const rules = wideView(wide);
  [rules.viewWidth, rules.viewHeight] = [480, 270];
  rules.panelsAtEdges = true;
  let checked = 0;
  for (let f = 0; f < 200; f++) {
    rules.beforeFrame();
    for (const m of [wide, plain]) {
      m.setButtons(0, buttonMask(["Right"]));
      m.runFrame();
    }
    if (f < 60 || f % 20) continue;
    const r = wideRenderer(wide)!;
    const p = wideRenderer(plain)!;
    assert.deepEqual([p.pixels.length / 320, r.outWidth, r.pixels.length / r.outWidth], [240, 480, 270]);
    let differs = 0;
    for (let y = 0; y < 192; y++)
      for (let x = 0; x < 320; x++) if (r.pixels[(y + r.top) * 480 + r.left + x] !== p.pixels[y * 320 + x]) differs++;
    assert.equal(differs, 0, `the middle at frame ${f}`);
    for (let y = 192; y < 240; y++) {
      for (let x = 0; x < 320; x++) {
        // The right half's first column closes the lives box and shows the plate instead.
        if (x !== 160 && r.pixels[(y + 30) * 480 + x + (x < 160 ? 0 : 160)] !== p.pixels[y * 320 + x]) differs++;
      }
    }
    assert.equal(differs, 0, `the bar at frame ${f}`);
    checked++;
  }
  assert.ok(checked > 5);
  let ram = 0;
  for (let a = 0; a < 0x10000; a++) if (wide.ram[a] !== plain.ram[a]) ram++;
  assert.equal(ram, 0, "work RAM");
});
