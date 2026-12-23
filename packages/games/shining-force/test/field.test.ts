import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { game } from "../module.ts";
import { readViews } from "../panels.ts";
import { Driver, startGame } from "../bot/play.ts";
import { pagePanels, byCursor } from "../companion/pagepanels.ts";

const path = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported")?.path;
const file = (name: string) => localPath("states/shining-force/" + name + ".state");
const load = (name: string) => {
  const m = new Genesis(cartridgeImage(readFileSync(path!)), { sound: true, battery: true });
  m.restore(decodeState(readFileSync(file(name))) as never);
  return new Driver(m);
};
const view = (d: Driver) => readViews(d.m.ram, null);
test("opening goals follow the save, including the return for permission", {
  skip: !path || !["start", "throne", "recruits", "gate"].every((n) => existsSync(file(n))),
}, () => {
  for (const [state, hint] of [
    ["start", "Lowe"],
    ["throne", "north road"],
    ["recruits", "Return"],
    ["gate", "south gate"],
  ]) {
    const d = load(state);
    assert.ok(view(d).goal?.includes(hint), state);
    assert.equal(view(d).field, null);
  }
});
test("dialogue finishes sooner with the same audience result and saved speed", { skip: !path || !existsSync(file("throne")) }, () => {
  const times = [false, true].map((quick) => {
    const d = load("throne");
    if (quick) assert.equal(d.m.applyPatch(game.houseRules![0].patch), "done");
    const start = d.m.frame;
    assert.ok(d.talkUp() > 0);
    assert.equal(d.m.ram[0x9c05], 2);
    assert.ok(view(d).goal?.includes("south into town"));
    return d.m.frame - start;
  });
  console.log("Audience frames", times);
  assert.ok(times[1] < times[0]);
});
test("Walking speed: Fast takes a square in 6 frames instead of 12 and stops on whole squares", { skip: !path }, () => {
  for (const [fast, frames] of [
    [false, 12],
    [true, 6],
  ] as const) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(path!)));
    const m = new Genesis(rom, { sound: true, battery: true, cartridge: readCartridge(rom, game.cartridge) });
    if (fast) assert.equal(m.applyPatch(game.houseRules!.find((h) => h.id === "walking")!.patch), "done");
    const d = new Driver(m);
    startGame(d);
    m.setButtons(0, buttonMask("Right"));
    while (d.square()[0] !== 7 && m.frame < 1e6) m.runFrame();
    m.setButtons(0, buttonMask("Up"));
    for (let y = 8; y >= 5; y--) {
      const start = m.frame;
      while (d.square()[1] !== y && m.frame - start < 60) m.runFrame();
      if (y < 8) assert.equal(m.frame - start, frames);
    }
    assert.deepEqual(d.square(), [7, 5]);
  }
});
test("battle grid names the nearest unit, tracks the cursor and leaves town goals behind", {
  skip: !path || !existsSync(file("battle1")),
}, () => {
  const d = load("battle1"),
    v = view(d);
  assert.ok(pagePanels.margin);
  assert.equal(pagePanels.follow!(v), "roster");
  assert.equal(v.goal, null);
  const list = byCursor(v.field!, v);
  assert.equal(list.length, 14);
  assert.equal(list.filter((u) => u.enemy).length, 8);
  assert.deepEqual([list[0].name, list[0].distance, list[0].attack], ["Max", 0, 14]);
  assert.deepEqual([v.field?.x, v.field?.y], [8, 17]);
  // Exercise both drawing paths with a recording canvas, without a browser.
  let allies = 0,
    enemies = 0,
    cursors = 0;
  const ctx = {
    fillStyle: "",
    beginPath() {},
    arc() {
      allies++;
    },
    fill() {},
    fillRect() {
      if (this.fillStyle === "#ff937b") enemies++;
    },
    strokeRect() {
      cursors++;
    },
  };
  // closest and querySelectorAll for the theme wrapper (Standard here: no look in the views).
  const element = () => ({
    style: {},
    dataset: {},
    getContext: () => ctx,
    querySelector: () => null,
    querySelectorAll: () => [],
    closest: () => null,
    append() {},
    replaceChildren() {},
  });
  Object.defineProperty(globalThis, "document", { value: { createElement: element }, configurable: true });
  try {
    for (const panel of [pagePanels.panels[0], pagePanels.margin]) {
      panel.draw(element() as unknown as HTMLElement, v, { width: 1280, height: 960, mm: 10 });
    }
    assert.deepEqual([allies, enemies, cursors], [12, 16, 2]);
  } finally {
    Reflect.deleteProperty(globalThis, "document");
  }
  d.idle(200);
  const next = view(d).field!;
  assert.equal(byCursor(next, v)[0].name, "Lowe");
  assert.deepEqual([next.x, next.y], [9, 18]);
});
