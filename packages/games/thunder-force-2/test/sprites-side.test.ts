// Thunder Force II, side view: the boss and the long missiles stay whole past the console's edges,
// and the margins stay lit while the camera is above the map's first row.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Genesis } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { wideView } from "../wideview.ts";
import { compare, copies, demoAt } from "./uncut.ts";

const found = copies();
const skip = found.length === 0 && "Thunder Force II ROM not present locally";

test("both releases are checked", { skip }, () => assert.equal(found.length, 2));

for (const { version, rom } of found) {
  test(`${version}: the demo's side view past both edges`, () => {
    const m = demoAt(rom, 9560);

    // The camera is above the map's first row here: the plane's scroll is just under 512.
    const wide = new Genesis(rom, { sound: true, render: drawWide });
    const view = wideView(wide);
    view.viewWidth = 480;
    wide.restore(m.snapshot());
    for (let f = 0; f < 40; f++) {
      view.beforeFrame();
      wide.runFrame();
      const where = `${version} frame ${wide.frame}`;
      assert.ok((wide.vdp.vsram[0] & 0x3ff) > 256, `${where}: the camera is above the map`);
      const r = wideRenderer(wide)!;
      let lit = 0;
      for (let y = 24; y < 224; y++) for (let x = 400; x < 480; x++) if (r.pixels[y * 480 + x] & 0xffffff) lit++;
      assert.ok(lit > 1000, `${where}: ${lit} lit pixels in the right margin`);
    }

    const missiles = compare(rom, m.snapshot(), 140, 480, 224, version);
    assert.ok(missiles.pastRight > 5 && missiles.compared > 100, JSON.stringify(missiles));
    while (m.frame < 11600) m.runFrame();
    const boss = compare(rom, m.snapshot(), 160, 640, 224, version);
    assert.ok(boss.pastRight > 30 && boss.compared > 130, JSON.stringify(boss));
  });
}
