// Ecco the Dolphin's Map panel: the frame depends only on the level's size and the room; the
// observer stays off without a picture, in a scene the guard turns off, and for another level's
// picture; and (with a local game file, skipped without it) in four levels reached by typing public
// passwords on the game's own password screen, the picture is the level's size and Ecco's head is
// on rock (plane A, palette line 3) on under 1% of a swim's frames.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { EccoMapObserver, MAP_OFF, pictureOf, rockAt, squareFor } from "../../shared/eccomap.ts";
import { mapScale, paintMap } from "../../shared/eccomappanel.ts";
import { fakeCanvas, withFakeDocument } from "../../shared/test/fakecanvas.ts";
import { ECCO_MAP, watch } from "../map.ts";
import { CTX_A } from "../wideview.ts";
import { game } from "../module.ts";
import { drawWide } from "../../../wideview/render.ts";

const event = (kind: string, fields: Record<string, string>, data: number[] = []): HookEvent => ({
  frame: 0,
  kind,
  fields,
  data: Uint8Array.from(data),
});

test("the module keeps its wide view and adds the map's watcher", () => {
  assert.equal(typeof game.wideView, "function");
  assert.equal(typeof game.watch, "function");
});

test("the frame comes from the level's size and the room alone", () => {
  assert.equal(mapScale(5376, 2560, 1280, 800), 1280 / 5376);
  assert.equal(mapScale(2048, 6144, 1280, 800), 800 / 6144);
  assert.equal(mapScale(0, 100, 10, 10), 0);
  assert.equal(squareFor(5376, 2560), 32);
  assert.equal(squareFor(2048, 1024), 16);
});

test("a picture event becomes colours and classes", () => {
  const p = pictureOf(
    event(
      "ecco_map",
      { key: "k1", width: "2", height: "1", square: "16", levelWidth: "32", levelHeight: "16" },
      [0x0f, 0x00, 1, 0x00, 0x2a, 2],
    ),
  );
  assert.deepEqual(p, {
    key: "k1",
    levelWidth: 32,
    levelHeight: 16,
    width: 2,
    height: 1,
    square: 16,
    colours: "f0002a",
    rock: "12",
    rockLines: 0,
  });
  assert.equal(pictureOf(event("ecco_map", { width: "2", height: "2" }, [1, 2, 3])), null);
});

test("the observer is off without a picture, when the guard is off, and for another level's picture", () => {
  const ram = new Uint8Array(0x10000);
  // A level of 2 by 1 blocks (256 by 128 pixels) in plane A's context.
  ram[CTX_A + 0x1d] = 2;
  ram[CTX_A + 0x1f] = 2;
  const o = new EccoMapObserver(ECCO_MAP);
  o.take(0, ram, []);
  assert.deepEqual(o.views(), MAP_OFF);
  const picture = event(
    "ecco_map",
    { key: ECCO_MAP.levelKey(ram), width: "16", height: "8", square: "16", levelWidth: "256", levelHeight: "128" },
    new Array(16 * 8 * 3).fill(0),
  );
  o.take(1, ram, [picture]);
  assert.equal(o.views().on, false, "no scene yet");
  o.take(2, ram, [event("ecco_scene", { on: "1" })]);
  const v = o.views();
  assert.equal(v.on, true);
  assert.equal(v.width, 16);
  assert.deepEqual(v.screen, { x: 0, y: 0, width: 320, height: 224 });
  o.take(3, ram, [event("ecco_scene", { on: "0" })]);
  assert.equal(o.views().on, false, "the guard is off");
  o.take(4, ram, [event("ecco_scene", { on: "1" })]);
  ram[CTX_A + 0x1d] = 4;
  ram[CTX_A + 0x1f] = 4;
  o.take(5, ram, []);
  assert.equal(o.views().on, false, "the picture is of another level");
});

test("a picture of another level of the same size is not shown under the new level", () => {
  const ram = new Uint8Array(0x10000);
  ram[CTX_A + 0x1d] = 2;
  ram[CTX_A + 0x1f] = 2;
  const o = new EccoMapObserver(ECCO_MAP);
  o.take(0, ram, [
    event("ecco_scene", { on: "1" }),
    event(
      "ecco_map",
      { key: ECCO_MAP.levelKey(ram), width: "16", height: "8", square: "16", levelWidth: "256", levelHeight: "128" },
      new Array(16 * 8 * 3).fill(0),
    ),
  ]);
  assert.equal(o.views().on, true);
  ram[CTX_A + 0x19] = 7; // another level's map, same size
  o.take(1, ram, []);
  assert.equal(o.views().on, false, "the old picture waits for the new one");
});

const found = findGames().find((g) => g.known.game.id === "ecco-the-dolphin");

/** The smaller angle between two directions in degrees, 0 to 180. */
const apart = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

test("the arrow points the way Ecco swims: right, left, up, down and the diagonals, in the cave after Start", {
  skip: found ? false : "no Ecco the Dolphin ROM found",
}, () => {
  const m = new Genesis(cartridgeImage(new Uint8Array(readFileSync(found!.path))), { render: drawWide });
  const hold = (n: number, b: string[] = []) => {
    for (let i = 0; i < n; i++) {
      m.setButtons(0, b.length ? buttonMask(b) : 0);
      m.runFrame();
    }
  };
  hold(700);
  hold(6, ["Start"]);
  hold(288);
  hold(40, ["Start"]);
  hold(60);
  const ways: [string[], number][] = [
    [["Right"], 0],
    [["Down"], 90],
    [["Left"], 180],
    [["Up"], 270],
    [["Right", "Down"], 45],
    [["Left", "Up"], 225],
    [["Right", "Up"], 315],
    [["Left", "Down"], 135],
    [["Right"], 0],
  ];
  let checked = 0;
  for (const [buttons, expected] of ways) {
    // Time to turn and carry way the new direction, then 4 stretches of 10 frames each.
    hold(90, buttons);
    for (let k = 0; k < 4; k++) {
      const a = ECCO_MAP.ecco(m.ram)!;
      hold(10, buttons);
      const b = ECCO_MAP.ecco(m.ram)!;
      assert.ok(apart(b.angle, expected) <= 45, `holding ${buttons.join("+")}: the arrow points ${b.angle}`);
      if (Math.hypot(b.x - a.x, b.y - a.y) < 2) continue;
      const travel = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      assert.ok(
        apart(b.angle, travel) <= 45,
        `holding ${buttons.join("+")}: the arrow points ${b.angle}, Ecco travels ${Math.round(travel)}`,
      );
      checked++;
    }
  }
  assert.ok(checked >= 20, `${checked} stretches of travel compared`);
  // At rest he keeps the way he last faced (east here).
  hold(120);
  assert.ok(apart(ECCO_MAP.ecco(m.ram)!.angle, 0) <= 45);
});

/** Public passwords (Almar's Guides), typed on the password screen by buttons. */
const LEVELS: [string, string][] = [
  ["The Vents", "FKWLACCA"],
  ["The Lagoon", "NDRBRIKR"],
  ["Ridge Water", "HYAUGFLV"],
  ["Island Zone", "UWXIOQLK"],
  ["Deep Water", "EILQOQLC"],
];

for (const [name, password] of LEVELS) {
  test(`${name}: the map is the level's size, Ecco is not in rock and the arrow points the way he swims`, {
    skip: found ? false : "no Ecco the Dolphin ROM found",
  }, () => {
    const m = new Genesis(cartridgeImage(new Uint8Array(readFileSync(found!.path))), { render: drawWide });
    const events: HookEvent[] = [];
    const w = watch(m, { push: (kind, fields, data) => events.push({ frame: m.frame, kind, fields, data: Uint8Array.from(data ?? []) }) });
    const o = new EccoMapObserver(ECCO_MAP);
    const frame = (mask: number) => {
      m.setButtons(0, mask);
      m.runFrame();
      w.afterFrame();
      o.take(m.frame, m.ram, events.splice(0));
    };
    const hold = (n: number, b?: string) => {
      for (let i = 0; i < n; i++) frame(b ? buttonMask(b) : 0);
    };
    const tap = (b: string, gap = 10) => {
      hold(6, b);
      hold(gap);
    };
    // Past the opening, Start held on the title, then left out of the first cave to the password screen.
    hold(700);
    tap("Start");
    hold(284);
    hold(40, "Start");
    hold(60);
    hold(200, "Left");
    hold(300);
    // The grid: A to M on the first row, N to Z on the second; after this hold of Left (200 frames,
    // then 300 of waiting) the cursor starts on A.
    let row = 0;
    let col = 0;
    for (const ch of password) {
      const n = ch.charCodeAt(0) - 65;
      for (; row < Math.floor(n / 13); row++) tap("Down");
      for (; row > Math.floor(n / 13); row--) tap("Up");
      for (; col < n % 13; col++) tap("Right");
      for (; col > n % 13; col--) tap("Left");
      tap("C", 20);
    }
    // Start to accept it, then a short A press on the level's card.
    tap("Start", 20);
    hold(300);
    tap("A", 200);
    let marked = 0;
    let rock = 0;
    for (let f = 0; f < 2400; f++) {
      const way = [["Right"], ["Right", "Down"], ["Left"], ["Left", "Up"]][Math.floor(f / 150) % 4];
      frame(buttonMask(f % 90 < 6 ? [...way, "B"] : way));
      const v = o.views();
      if (!v.on || !v.at) continue;
      assert.deepEqual([v.levelWidth, v.levelHeight], ECCO_MAP.levelSize(m.ram));
      assert.equal(v.width, Math.ceil(v.levelWidth / v.square));
      assert.equal(v.height, Math.ceil(v.levelHeight / v.square));
      marked++;
      if (rockAt(m, ECCO_MAP, v.at.x, v.at.y)) rock++;
    }
    assert.ok(marked > 2000, `the map was on with Ecco marked for ${marked} frames`);
    assert.ok(rock < marked * 0.01, `Ecco's head was on rock on ${rock} of ${marked} frames`);
    // Then the arrow against the way Ecco's head travelled over each 10 frames, holding each of
    // right, down, left and up for 150 frames (the first 60 to turn and get going).
    const compared = new Map<string, [number, number]>();
    let last: { x: number; y: number } | null = null;
    for (let f = 0; f < 1800; f++) {
      const way = [["Right"], ["Down"], ["Left"], ["Up"]][Math.floor(f / 150) % 4];
      frame(buttonMask(way));
      const v = o.views();
      if (!v.on || !v.at || f % 10 !== 0) continue;
      // Not at the surface, where he cannot swim higher and a held Up moves him along or out of the water.
      if (last && f % 150 >= 60 && v.at.y > 320 && last.y > 320 && Math.hypot(v.at.x - last.x, v.at.y - last.y) >= 8) {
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
    const v = o.views();
    assert.ok(v.rock.includes("1") && v.rock.includes("0"), "the picture holds rock and water");
  });
}

test("the panel paints the whole level, centred, at the fit, and the frame stays put as Ecco swims", () => {
  // A level 5376 x 2560 as 168 x 80 squares of 32, in a panel of 1280 x 800 with 8 pixels a layout
  // unit.
  const view = {
    ...MAP_OFF,
    on: true,
    levelWidth: 5376,
    levelHeight: 2560,
    width: 168,
    height: 80,
    square: 32,
    colours: "08f".repeat(168 * 80),
    rock: "0".repeat(168 * 80),
  };
  const size = { width: 1280, height: 800, mm: 8 };
  const roomHeight = 800 - 7 * 8; // less the note's line
  const box = {} as HTMLElement;
  const { canvas, calls } = fakeCanvas();
  const pictureDrawn = () => {
    const call = calls.filter((c) => c.name === "drawImage").at(-1)!;
    const [, sx, sy, sw, sh, dx, dy, dw, dh] = call.args as [unknown, number, number, number, number, number, number, number, number];
    return { sx, sy, sw, sh, dx, dy, dw, dh };
  };
  withFakeDocument(() =>
    paintMap(box, canvas, { ...view, at: { x: 100, y: 100, angle: 0 }, screen: { x: 0, y: 0, width: 320, height: 224 } }, size),
  );
  const first = pictureDrawn();
  // The whole picture is the source, and it lands inside the canvas with equal room either side.
  assert.deepEqual([first.sx, first.sy, first.sw, first.sh], [0, 0, 168, 80]);
  assert.equal(canvas.width, 1280);
  assert.equal(canvas.height, roomHeight);
  const fit = mapScale(168, 80, 1280, roomHeight);
  assert.equal(Number(canvas.dataset.scale), Number(fit.toFixed(4)), "drawn at the scale that fits the whole level");
  assert.equal(first.dw, Math.round(168 * fit));
  assert.equal(first.dh, Math.round(80 * fit));
  assert.ok(
    first.dx >= 0 && first.dx + first.dw <= 1280 && first.dy >= 0 && first.dy + first.dh <= roomHeight,
    "the whole level is on the canvas",
  );
  assert.ok(Math.abs(first.dx - (1280 - first.dw - first.dx)) <= 1, "centred left to right");
  assert.ok(Math.abs(first.dy - (roomHeight - first.dh - first.dy)) <= 1, "centred top to bottom");
  // The console's picture is outlined where it lies in the level: 320 x 224 level pixels at the fit.
  const outline = calls.filter((c) => c.name === "strokeRect").at(-1)!.args as number[];
  assert.equal(outline[2], Math.round((320 / 32) * fit));
  assert.equal(outline[3], Math.round((224 / 32) * fit));
  // Ecco at the far corner: the picture is drawn at the same place and size.
  withFakeDocument(() =>
    paintMap(box, canvas, { ...view, at: { x: 5300, y: 2500, angle: 180 }, screen: { x: 5056, y: 2336, width: 320, height: 224 } }, size),
  );
  assert.deepEqual(pictureDrawn(), first);
});
