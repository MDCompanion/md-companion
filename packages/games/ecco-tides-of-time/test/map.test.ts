// Ecco: The Tides of Time's Map panel. With a local game file (skipped without it), in four levels
// reached by typing public passwords on the game's own password screen: the picture is the level's
// size, Ecco's mark is inside the console's picture (the box the map draws) on every frame of a
// swim, and the arrow points the way he travels. No rock rule (map.ts): nothing is classed as rock.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { createViewport, gameToScreen, sampleViewport, syncViewport, zoomViewportAt } from "../../shared/artmappanel.ts";
import { EccoMapObserver } from "../../shared/eccomap.ts";
import { TIDES_MAP, facingDegrees, watch } from "../map.ts";
import { game } from "../module.ts";
import { drawWide } from "../../../wideview/render.ts";

test("the module keeps its wide view and adds the map's watcher; the facing byte in degrees", () => {
  assert.equal(typeof game.wideView, "function");
  assert.equal(typeof game.watch, "function");
  assert.equal(facingDegrees(0), 0);
  assert.equal(facingDegrees(64), 90);
  assert.equal(facingDegrees(160), 225);
  assert.equal(TIDES_MAP.rockLines, 0);
});

const found = findGames().find((g) => g.known.game.id === "ecco-tides-of-time");

const apart = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

/** Public passwords (Almar's Guides), typed on the password screen by buttons. */
const LEVELS: [string, string][] = [
  ["Crystal Springs", "UEPMCVEB"],
  ["Fault Zone", "OZUNSKZA"],
  ["Two Tides", "KDKINTYA"],
  ["Asterite's Cave", "AOJRDZWA"],
];

for (const [name, password] of LEVELS) {
  test(`${name}: the map is the level's size, Ecco's mark is on the screen and the arrow points the way he swims`, {
    skip: found ? false : "no Ecco: The Tides of Time ROM found",
  }, () => {
    const m = new Genesis(cartridgeImage(new Uint8Array(readFileSync(found!.path))), { render: drawWide });
    const events: HookEvent[] = [];
    const w = watch(m, { push: (kind, fields, data) => events.push({ frame: m.frame, kind, fields, data: Uint8Array.from(data ?? []) }) });
    const o = new EccoMapObserver(TIDES_MAP);
    const frame = (mask: number) => {
      m.setButtons(0, mask);
      m.runFrame();
      w.afterFrame();
      o.take(m.frame, m.ram, events.splice(0));
    };
    const hold = (n: number, b: string[] = []) => {
      for (let i = 0; i < n; i++) frame(b.length ? buttonMask(b) : 0);
    };
    // A press held 6 frames moves this grid's cursor two letters: 3 frames, then a gap.
    const tap = (b: string, gap: number) => {
      hold(3, [b]);
      hold(gap);
    };
    // Past the opening and the title, then left out of the first bay to the password screen.
    hold(700);
    hold(8, ["Start"]);
    hold(200);
    hold(8, ["Start"]);
    hold(300);
    hold(300, ["Left"]);
    hold(300);
    let row = 0;
    let col = 0;
    for (const ch of password) {
      const n = ch.charCodeAt(0) - 65;
      for (; row < Math.floor(n / 13); row++) tap("Down", 14);
      for (; row > Math.floor(n / 13); row--) tap("Up", 14);
      for (; col < n % 13; col++) tap("Right", 14);
      for (; col > n % 13; col--) tap("Left", 14);
      tap("C", 34);
    }
    tap("Start", 20);
    hold(300);
    tap("A", 200);
    let marked = 0;
    let onScreen = 0;
    for (let f = 0; f < 2400; f++) {
      const way = [["Right"], ["Right", "Down"], ["Left"], ["Left", "Up"]][Math.floor(f / 150) % 4];
      frame(buttonMask(f % 90 < 6 ? [...way, "B"] : way));
      const v = o.views();
      if (!v.on || !v.at || !v.screen) continue;
      assert.deepEqual([v.levelWidth, v.levelHeight], TIDES_MAP.levelSize(m.ram));
      assert.equal(v.width, Math.ceil(v.levelWidth / v.square));
      assert.equal(v.height, Math.ceil(v.levelHeight / v.square));
      assert.equal(v.rock.includes("1"), false);
      marked++;
      const dx = v.at.x - v.screen.x;
      const dy = v.at.y - v.screen.y;
      if (dx >= 0 && dx < 320 && dy >= 0 && dy < 224) onScreen++;
    }
    assert.ok(marked > 2000, `the map was on with Ecco marked for ${marked} frames`);
    assert.ok(onScreen >= marked * 0.99, `Ecco's mark was inside the screen's box on ${onScreen} of ${marked} frames`);
    const compared = new Map<string, [number, number]>();
    let last: { x: number; y: number } | null = null;
    for (let f = 0; f < 1800; f++) {
      const way = [["Right"], ["Down"], ["Left"], ["Up"]][Math.floor(f / 150) % 4];
      frame(buttonMask(way));
      const v = o.views();
      if (!v.on || !v.at || f % 10 !== 0) continue;
      if (last && f % 150 >= 60 && Math.hypot(v.at.x - last.x, v.at.y - last.y) >= 8) {
        const travel = (Math.atan2(v.at.y - last.y, v.at.x - last.x) * 180) / Math.PI;
        const c = compared.get(way[0]) ?? [0, 0];
        c[0]++;
        if (apart(v.at.angle, travel) <= 45) c[1]++;
        compared.set(way[0], c);
      }
      last = { x: v.at.x, y: v.at.y };
    }
    let all = 0;
    let agreed = 0;
    for (const [way, [n, ok]] of compared) {
      all += n;
      agreed += ok;
      if (process.env.ECCO_FACING) console.log(name, way, ok, "of", n);
    }
    assert.ok(all >= 20, `${all} stretches of travel compared`);
    assert.ok(agreed >= all * 0.85, `the arrow was within 45 degrees of the travel on ${agreed} of ${all} stretches`);
  });
}

test("the map's view: the whole level fits and is centred, a tall level too; zooming in is undone when Ecco swims", () => {
  // The panel's own arithmetic (shared/artmappanel.ts with "fit", as eccomappanel.ts asks for it).
  for (const [w, h] of [
    [168, 80],
    [64, 192],
  ] as const) {
    const v = createViewport("level", w, h, 1280, 744, { x: 3, y: 3 }, "fit");
    const s = sampleViewport(v, 0);
    assert.equal(s.scale, Math.min(1280 / w, 744 / h), "the scale that fits");
    const topLeft = gameToScreen(0, 0, s.cx, s.cy, s.scale, 1280, 744);
    const bottomRight = gameToScreen(w, h, s.cx, s.cy, s.scale, 1280, 744);
    assert.ok(
      topLeft.x >= -1e-9 && topLeft.y >= -1e-9 && bottomRight.x <= 1280 + 1e-9 && bottomRight.y <= 744 + 1e-9,
      "the whole level is in view",
    );
    assert.ok(Math.abs(topLeft.x - (1280 - bottomRight.x)) < 1e-6 && Math.abs(topLeft.y - (744 - bottomRight.y)) < 1e-6, "centred");
    // Ecco elsewhere: the same frame.
    const later = sampleViewport(syncViewport(v, "level", w, h, 1280, 744, { x: w - 3, y: h - 3 }, 100), 100);
    assert.deepEqual([later.cx, later.cy, later.scale], [s.cx, s.cy, s.scale]);
    // Zoomed in by hand, it stays while Ecco is still and goes back to the fit once he moves.
    const zoomed = zoomViewportAt(v, s.scale * 2, 640, 372);
    assert.equal(zoomed.following, false);
    const still = syncViewport(zoomed, "level", w, h, 1280, 744, { x: 3, y: 3 }, 200);
    assert.equal(still.scale, s.scale * 2);
    const moved = syncViewport(still, "level", w, h, 1280, 744, { x: 5, y: 3 }, 300, 180);
    assert.equal(sampleViewport(moved, 300 + 180).scale, s.scale);
  }
});
