// Spoilers. Reaches game positions only for checks.
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { u16, u32 } from "../../shared/bytes.ts";
import { drawWide } from "../../../wideview/render.ts";
import { wideView, contradictions } from "../wideview.ts";
import { ground, status } from "../companion/pagepanels.ts";
import assert from "node:assert/strict";
export function islands(rom: Uint8Array) {
  const m = new Genesis(rom);
  const r = m.ram;
  function hold(n: number, k = "") {
    m.setButtons(0, buttonMask(k));
    while (n-- > 0) m.runFrame();
  }
  function tap(b: string, n = 30) {
    hold(6, b);
    hold(n);
  }
  hold(500, "Up+Left+A+C");
  hold(350);
  tap("B", 200);
  tap("Down");
  tap("Down");
  tap("Right");
  tap("Start", 180);
  tap("Start", 200);
  hold(250);
  assert.equal(r[0xc48a], 0x65);
  assert.equal(r[0xc5cc], 255);
  assert.equal(u32(r, 0xc444), 0x1a6e);
  const path = "URRRUURRRDDRDRRRDDDD";
  const stages = [2, 4, 8, 11, 10, 29, 18, 19, 20, 23, 28, 33, 36, 37, 54, 55, 56, 58, 51, 60];
  for (const [i, key] of [...path].entries()) {
    tap(["Up", "Down", "Left", "Right"]["UDLR".indexOf(key)], 100);
    const a = u16(r, 0xc4e2),
      x = u16(r, a + 12) >> 6,
      y = (u16(r, a + 16) >> 6) - 4;
    const p = 0x4baaa + (y >> 2) * 8;
    const id = rom[u32(rom, p) + (y & 3) * u16(rom, p + 4) + x - u16(rom, p + 6)];

    assert.equal(id, stages[i], "step 7 turn " + (i + 1));

    const node = m.snapshot();
    tap("A", 250);
    const g = new Genesis(rom, { render: drawWide });
    g.restore(m.snapshot());
    assert.equal(u16(g.ram, 0xf2f6), id);
    assert.equal(u32(g.ram, 0xf30a), 0xffff0000);
    assert.equal(u16(g.ram, 0xf312), 0x1f80);
    const rules = wideView(g);
    rules.viewWidth = 640;
    rules.viewHeight = 360;
    let wide = 0,
      extra = 0,
      info = 0,
      map = 0,
      bad = 0;
    for (let f = 0; f < 240; f++) {
      g.setButtons(0, buttonMask(f % 70 < 22 ? "Right+B" : "Right"));
      rules.beforeFrame();
      if (rules.scene === "level") assert.equal(contradictions(g), 0);
      g.runFrame();
      if (status(g.ram)) {
        info++;
        if (ground(g.ram)?.rows.some(Boolean)) map++;
      }
      if (rules.scene !== "level") continue;
      wide++;
      if (contradictions(g)) bad++;
      if (rules.extraCount) extra++;
    }
    assert.ok(wide > 0 && extra > 0 && map > 0, "terrain or pieces missing at node " + id);
    assert.equal(info, 240);
    assert.equal(bad, 0);
    console.log("stage", id, u16(g.ram, 0xf2f6), wide, extra, info, map, bad);
    m.restore(node);
  }
}
