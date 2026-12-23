// The margins above the console's picture: the area's own rows there have the sky behind them, as on
// the console when the camera is at its highest, and not the black of nothing. And an area
// comes up from black at its full width. Buttons only, from power-on.

import { test } from "node:test";
import assert from "node:assert/strict";
import { u16 } from "../../shared/bytes.ts";
import { wideRenderer } from "../../../wideview/render.ts";
import { MAIN_STATE, wideView } from "../wideview.ts";
import { depart, file, flyTo } from "./flights.ts";

test("the sky goes on to the area's top edge in a picture taller than the console's", {
  skip: file ? false : "no QuackShot ROM found",
}, () => {
  for (const place of ["Mexico", "Egypt", "Maharajah", "Transylvania"] as const) {
    const m = flyTo(place);
    const rules = wideView(m);
    [rules.viewWidth, rules.viewHeight] = [480, 270];
    for (let f = 0; f < 60; f++) {
      rules.beforeFrame();
      m.setButtons(0, 0);
      m.runFrame();
    }
    const renderer = wideRenderer(m)!;
    assert.ok(renderer.mapDrawn, place);
    // The first picture row that belongs to the area.
    const first = Math.max(0, 23 - u16(m.ram, 0x8520));
    for (let y = first; y < 23; y++) {
      let black = 0;
      for (let x = 120; x < 480; x++) if ((renderer.pixels[y * 480 + x] & 0xffffff) === 0) black++;
      assert.ok(black < 180, `${place}: row ${y} has ${black} black dots of 360`);
    }
  }
});

test("an area comes up from black at the full width, with what stands in its margins", {
  skip: file ? false : "no QuackShot ROM found",
}, () => {
  for (const place of ["Mexico", "Viking Ship"] as const) {
    const m = depart(place);
    const rules = wideView(m);
    [rules.viewWidth, rules.viewHeight] = [640, 360];
    const renderer = wideRenderer(m)!;
    let loading = false;
    let lit = 0;
    let play = 0;
    let first = 0;
    for (let f = 0; f < 480 && play < 60; f++) {
      rules.beforeFrame();
      m.setButtons(0, 0);
      m.runFrame();
      const state = u16(m.ram, MAIN_STATE) & 0x7fff;
      if (state === 4 && (m.vdp.reg[1] & 0x40) === 0) loading = true;
      if (!loading || (state !== 4 && state !== 5)) continue;
      if (state === 5) play++;
      if (!renderer.pixels.some((v) => (v & 0xffffff) !== 0)) continue;
      lit++;
      assert.equal(renderer.outWidth, 640, `${place}: frame ${f}`);
      if (lit === 1) first = rules.extraCount;
      if (lit === 20) assert.equal(rules.extraCount, first, `${place}: the same far pieces all the while`);
    }
    assert.ok(play === 60 && lit > 80, `${place}: ${lit} lit frames`);
    assert.ok(first > 0, `${place}: far pieces from the first`);
  }
});
