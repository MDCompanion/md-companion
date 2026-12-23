// Read only the values the game shows in the current scene. The route
// checkpoints are optional, and all comparisons use the player's own ROM.
import { test } from "node:test";
import assert from "node:assert/strict";
import { base64ToBytes } from "../../shared/artmap.ts";
import { u16, u32 } from "../../shared/bytes.ts";
import { startAt, stateFile, shadowrunRom } from "../bot/run.ts";
import { Follower, WAY_IN, TALK } from "../bot/follow.ts";
import { enterJumpHouse, enterJackalsLantern } from "../bot/route.ts";
import { areaLayout } from "../wideview.ts";
import { Walker } from "../bot/walk.ts";
import { fieldGuide, readCounter, currentScreen, portrait, RUNNER_TEMPLATES } from "../fieldguide.ts";
import { readDisplay } from "../screen.ts";
import { mapPlan, neighbourhood, labelPlan } from "../companion/draw.ts";
import { panelViews, AreaTracker, seenCells } from "../panels.ts";
import { taxiView } from "../runs.ts";
import { pagePanels } from "../companion/pagepanels.ts";

const rom = shadowrunRom(),
  start = stateFile("sr_o2.state"),
  hired = stateFile("runner-hired.state");
const skip = !rom || !start;
const show = (fw: Follower) => pagePanels.follow!(panelViews(new AreaTracker(rom!), fw.ram));

test("the shop cursor and price stay out of the street after a return", () => {
  const ram = new Uint8Array(65536),
    v = new DataView(ram.buffer);
  v.setUint32(0xffe8, 0x56c5a);
  v.setUint32(0xfff4, 0x9ac);
  ram[0xf0b6] = 1;
  ram[0xf0b7] = 255;
  ram[0xf0d0] = 2;
  ram[0xf0d1] = 1;
  v.setUint32(0xf0be, 222);
  assert.deepEqual(readCounter(ram), { shop: 1, section: 0, row: 2, quote: 222 });
  v.setUint32(0xfff4, 0x958);
  assert.equal(readCounter(ram), null);
  assert.equal(currentScreen(ram), "field");
  assert.equal(portrait(ram, 0), "");
});

test("the character screen draws the same 80 tiles in the same palette for both members", { skip: !rom || !hired }, () => {
  for (const slot of [0, 1]) {
    const fw = new Follower(startAt(rom!, hired!));
    fw.wait(10);
    if (slot) fw.tap("C", 30);
    fw.tap("Start", 60);
    const guide = fieldGuide(rom!, fw.ram);
    const bytes = base64ToBytes(guide.crew[slot].face)!;
    const vdp = fw.machine.vdp;
    const at = u16(vdp.vram, 0xe000 + 2 * 128 + 4);
    const palette = (at >> 13) & 3;
    for (let i = 0; i < 16; i++) assert.equal(u16(bytes, 2 * i), vdp.cram[palette * 16 + i]);
    for (let t = 0; t < 80; t++) {
      const tile = u16(vdp.vram, 0xe000 + (2 + (t >> 3)) * 128 + (2 + (t & 7)) * 2) & 2047;
      assert.deepEqual(bytes.subarray((t + 1) * 32, (t + 2) * 32), vdp.vram.slice(tile * 32, (tile + 1) * 32));
    }
  }
  for (let i = 0; i < 10; i++) assert.ok(portrait(rom!, u32(rom!, RUNNER_TEMPLATES + i * 256 + 0x50)));
});

test("at the weapon counter the picture, price and selection follow Right", { skip }, () => {
  const fw = new Follower(startAt(rom!, start!));
  assert.equal(fw.walk(WAY_IN + 11), "in");
  fw.wait(60);
  fw.tap("A");
  fw.tap("A");
  fw.tap("Down");
  assert.equal(show(fw), "shops");
  const first = readDisplay(fw.machine)!;
  assert.ok(first.image);
  assert.deepEqual(readCounter(fw.ram), { shop: 1, section: 0, row: 0, quote: 350 });
  fw.tap("Right");
  const second = readDisplay(fw.machine)!;
  assert.notEqual(first.image, second.image);
  assert.notEqual(first.lines[0], second.lines[0]);
  assert.deepEqual(readCounter(fw.ram), { shop: 1, section: 0, row: 1, quote: 300 });
});

test("the fixer shows a conversation, then a priced offer for the run log", { skip }, () => {
  const fw = new Follower(startAt(rom!, start!));
  assert.ok(enterJumpHouse(fw));
  assert.equal(fw.walk(TALK, 1), "in");
  fw.wait(60);
  assert.equal(show(fw), "notebook");
  assert.ok(readDisplay(fw.machine)?.image);
  fw.tap("B");
  fw.tap("A");
  fw.tap("A");
  assert.equal(show(fw), "log");
  assert.equal(panelViews(new AreaTracker(rom!), fw.ram).run.pay, 45);
});

test("Ricky's two prices appear at the point of hiring", { skip }, () => {
  const fw = new Follower(startAt(rom!, start!));
  assert.ok(enterJackalsLantern(fw));
  const x = u16(fw.ram, 0x400) >> 4,
    y = u16(fw.ram, 0x404) >> 4;
  const walk = new Walker(rom!, { left: x - 16, right: x, top: y, bottom: y + 20, kind: TALK });
  for (let f = 0; f < 1000 && areaLayout(fw.machine); f++) fw.frame(walk.buttons(fw.ram)!);
  fw.wait(60);
  assert.equal(show(fw), "runners");
  assert.equal(fieldGuide(rom!, fw.ram).candidate?.fees, null);
  fw.tap("B");
  fw.tap("A");
  assert.deepEqual(fieldGuide(rom!, fw.ram).candidate?.fees, [155, 1550]);
});
test("the opening bearing uses the real door without uncovering a street or copying an old taxi unlock", { skip }, () => {
  const fw = new Follower(startAt(rom!, start!));
  const tracker = new AreaTracker(rom!);
  const opening = panelViews(tracker, fw.ram);
  assert.equal(opening.destination?.direction, "Northwest");
  assert.equal(opening.destination?.octant, 7);
  assert.ok(!opening.map.marks.some((m) => m.name === opening.destination?.name));
  assert.ok(taxiView(rom!, 2, () => true, fw.ram).waiting);
  assert.equal(taxiView(rom!, 2, () => true, fw.ram).stops.find((s) => s.area === 6)?.ride, "visa");
  // A disconnected discovery must not shrink the neighbourhood around us.
  const seen = seenCells(opening.map.seen, opening.map.width * opening.map.height);
  seen[0] = 1;
  const fit = mapPlan(opening.map, seen, 740, 622, null);
  const around = mapPlan(opening.map, seen, 740, 622, neighbourhood(740, 622));
  const cell = around.scale * around.samples;
  assert.ok(cell > fit.scale * fit.samples);
  assert.ok(around.w * cell > 705 && around.h * cell > 588);
  const me = opening.map.party[0];
  assert.ok(me.x / 8 >= around.x0 && me.x / 8 < around.x0 + around.w);
  assert.ok(me.y / 8 >= around.y0 && me.y / 8 < around.y0 + around.h);
  const label = labelPlan(
    [{ kind: "door", x: 100, y: 40, name: "Door" }],
    (m) => m,
    () => 40,
    16,
    12,
    200,
    80,
    [{ x: 124, y: 40 }],
  );
  assert.equal(label.length, 1);
  assert.ok(label[0].x < 100);
  const before = tracker.record();
  assert.equal(tracker.destination(opening.map, "start-02", 250, false)?.direction, "Walk up");
  assert.equal(tracker.record(), before);
  assert.ok(enterJumpHouse(fw));
  const room = panelViews(new AreaTracker(rom!), fw.ram);
  assert.equal(room.map.name, opening.destination?.name);
  assert.equal(room.destination, undefined);
});
test("a fresh map still gives a taxi route and a terminal bearing after the lockbox", { skip: !rom || !hired }, () => {
  const fw = new Follower(startAt(rom!, hired!));
  const v = panelViews(new AreaTracker(rom!), fw.ram);
  assert.equal(v.taxi.waiting, false);
  assert.equal(v.taxi.stops.find((s) => s.area === 5)?.ride, "yes");
  assert.equal(v.guide?.crew[1].capacity, 6);
  assert.equal(v.destination?.octant, 6);
});
test("Matrix screen detection needs both the terminal caller and the inner loop", () => {
  const ram = new Uint8Array(65536),
    d = new DataView(ram.buffer);
  d.setUint32(0xfff4, 0xb44);
  d.setUint32(0xfff0, 0xdbc2);
  d.setUint32(0xffe8, 0xdff4);
  d.setUint32(0xffe0, 0xe494);
  assert.equal(currentScreen(ram), "programs");
  d.setUint32(0xffe0, 0xe4a4);
  assert.equal(currentScreen(ram), "matrix");
  d.setUint32(0xffe8, 0);
  assert.equal(currentScreen(ram), "cyberspace");
  d.setUint32(0xfff0, 0xdb6c);
  assert.equal(currentScreen(ram), "terminal");
  d.setUint32(0xfff4, 0);
  assert.equal(currentScreen(ram), "field");
});
