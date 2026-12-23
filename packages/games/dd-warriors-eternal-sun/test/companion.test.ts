import { toBridge } from "../bot/bridge.ts";
import { u16 } from "../../shared/bytes.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { localPath } from "../../shared/localdata.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
const found = findGames().find((f) => f.known.game.id === game.id);
const path = (name: string) => localPath("states/" + game.id + "/" + name + ".state");
function machine(name?: string) {
  const m = new Genesis(new Uint8Array(readFileSync(found!.path)), { render: drawWide, sound: false });
  if (name) m.restore(decodeState(new Uint8Array(readFileSync(path(name)))) as MachineState);
  return m;
}
function press(m: Genesis, frames: number, b = "") {
  m.setButtons(0, b ? buttonMask(b) : 0);
  for (let i = 0; i < frames; i++) m.runFrame();
}

import { observe, pagePanels, drawMap } from "../companion/pagepanels.ts";
import { wideView } from "../wideview.ts";
import { GAMES } from "../../index.ts";

test("the page starts empty and registers Party, Map and the quick map", () => {
  assert.deepEqual(observe(new Uint8Array(65536)), { party: [], map: null });
  assert.equal(GAMES.find((g) => g.game === game)?.pagePanels, pagePanels);
  assert.deepEqual(
    pagePanels.panels.map((p) => p.id),
    ["party", "map"],
  );
  assert.equal(pagePanels.quick?.panel, "map");
});

function check(m: Genesis) {
  const view = wideView(m),
    renderer = wideRenderer(m)!;
  view.viewWidth = 480;
  view.viewHeight = 240;
  const plain = machine();
  plain.restore(m.snapshot());
  for (let i = 0; i < 100; i++) {
    view.panelAtRight = i < 95;
    view.beforeFrame();
    press(plain, 1, "Left");
    press(m, 1, "Left");
    assert.deepEqual(m.ram, plain.ram);
    if (i < 50) continue;
    assert.equal(renderer.outWidth, 480);
    assert.equal(renderer.mapMismatches(view, 0), 0);
    assert.equal(renderer.mapMismatches(view, 1), 0);
    assert.ok(view.ready(renderer));
    const start = (8 + 32) * 480 + (view.panelAtRight ? 384 : 304);
    for (let y = 0; y < 16; y++)
      assert.deepEqual(
        renderer.pixels.slice(start + y * 480, start + y * 480 + 96),
        plain.renderer!.pixels.slice((32 + y) * 320 + 224, (33 + y) * 320),
      );
  }
  // A row of lake can be one solid blue. Check the whole strip on both sides.
  for (const start of [0, 400]) {
    const colours = new Set<number>();
    for (let y = 0; y < 240; y++) {
      const row = renderer.pixels.slice(y * 480 + start, y * 480 + start + 80);
      assert.ok(row.some((pixel) => (pixel & 0xffffff) !== 0));
      for (const pixel of row) colours.add(pixel);
    }
    assert.ok(colours.size > 1);
  }
  view.forceConsole = true;
  view.beforeFrame();
  press(m, 1);
  assert.equal(renderer.outWidth, 320);
}
test("the default party in the hall, both layers and status strip during a walk", { skip: !found }, () => {
  const m = machine();
  for (const [n, b] of toBridge.slice(0, 9)) press(m, n, b);
  const { party, map } = pagePanels.open!({ rom: null, kept: {}, keep() {} }).observe(m.ram, 0);
  assert.equal(party.length, 4);
  assert.equal(map?.width, 27);
  assert.equal(map?.cells[map.y * 27 + map.x], 16);
  assert.ok(map?.cells.includes(0));
  check(m);
});
for (const name of ["west-of-bridge", "after-first-fight"])
  test(name + " matches both planes with the status panel at either place", { skip: !found || !existsSync(path(name)) }, () => {
    const m = machine(name);
    const { party, map } = observe(m.ram);
    assert.equal(party[0].hp, name === "west-of-bridge" ? 10 : 7);
    assert.equal(party[0].experience, name === "west-of-bridge" ? 0 : 120);
    assert.equal(map?.facing, -1);
    check(m);
  });
test("the dungeon keeps console size, walls and facing follow a step, a turn and a load", {
  skip: !found || !existsSync(path("castle-dungeon")),
}, () => {
  const m = machine("castle-dungeon"),
    state = m.snapshot(),
    v = wideView(m);
  v.viewWidth = 480;
  const first = observe(m.ram).map!;
  assert.deepEqual([first.width, first.height, first.x, first.y, first.facing], [16, 16, 10, 7, 0]);
  assert.equal(first.cells[5 * 16 + 10], 0x14);
  assert.equal(first.cells[5 * 16 + 12], 0);
  for (let i = 0; i < 55; i++) {
    v.beforeFrame();
    press(m, 1, i < 10 ? "Up" : "");
  }
  assert.equal(m.renderer!.outWidth, 320);
  press(m, 8, "Right");
  press(m, 40);
  const next = observe(m.ram).map!;
  assert.deepEqual([next.x, next.y, next.facing], [10, 6, 1]);
  assert.equal(next.cells[5 * 16 + 12], 6);
  const turns: number[] = [],
    fills: string[] = [];
  drawMap(
    {
      fillStyle: "",
      fillRect(this: { fillStyle: string }) {
        fills.push(this.fillStyle);
      },
      save() {},
      restore() {},
      rotate(n: number) {
        turns.push(n);
      },
      translate() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      fill() {},
    } as unknown as CanvasRenderingContext2D,
    next,
    12,
  );
  assert.deepEqual(turns, [Math.PI / 2]);
  assert.ok(fills.includes("#efe4c7"));
  m.restore(state);
  assert.deepEqual(observe(m.ram).map, first);
});
test("the route leaves the keep through the graveyard and reaches the west bank with Tweaks off", { skip: !found }, () => {
  const m = new Genesis(new Uint8Array(readFileSync(found!.path)), { render: false, sound: false });
  for (const [i, [n, b]] of toBridge.entries()) {
    press(m, n, b);
    if (i === 10) assert.deepEqual([u16(m.ram, 0x914c), u16(m.ram, 0x914e)], [3331, 4048]);
  }
  assert.deepEqual([u16(m.ram, 0x914c), u16(m.ram, 0x914e)], [1872, 4472]);
  assert.equal(observe(m.ram).party[0].hp, 10);
});
