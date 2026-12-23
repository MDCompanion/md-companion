import { buttons, press } from "../bot/controls.ts";
import { screen } from "../menus.ts";
import { nextQuestion, query } from "../bot/later.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { drawWide } from "../../../wideview/render.ts";
import { CATALOGUE, GAMES } from "../../index.ts";
import { u16, u32 } from "../../shared/bytes.ts";
import { faults, runFrom } from "../../../../tools/dev/tweakcheck.ts";
import { game } from "../module.ts";
import { cartridge, startPark } from "../bot/play.ts";
import { Buildings } from "../objects.ts";
import { camera, cell, object, park } from "../park.ts";
import { bankRows, figures, rideRows, pagePanels } from "../pagepanels.ts";
import { layout, wideView } from "../wideview.ts";
import { fades } from "../houserules.ts";
import { Scroll } from "../touch.ts";

const rom = cartridge();
const states = new Map<string, MachineState>();
function load(name: string, wide = false) {
  if (!states.size) {
    const m = new Genesis(rom!, { sound: true });
    startPark(m, (key) => states.set(key, m.snapshot()));
  }
  const m = new Genesis(rom!, { sound: true, render: wide ? drawWide : true });
  m.restore(states.get(name)!);
  return m;
}
test("one module with Park, Rides and Bank, no extras for another dump with the same serial", () => {
  assert.equal(GAMES.find((g) => g.game === game)?.pagePanels, pagePanels);
  assert.ok(!CATALOGUE.some((g) => g.game.id === game.id));
  assert.deepEqual(
    pagePanels.panels.map((p) => p.id),
    ["park", "rides", "bank"],
  );
  assert.equal(pagePanels.margin?.id, "dashboard");
  assert.deepEqual(pagePanels.views!()(new Uint8Array(65536), 0), { park: null });
  const different = new Uint8Array(0x200000);
  different.set(new TextEncoder().encode("SEGA GENESIS"), 0x100);
  different.set(new TextEncoder().encode("GM T-50986 -00"), 0x180);
  assert.equal(game.identify(different).support, "not-this-game");
});
test("buttons from power-on extend a path, buy the first ride and admit three guests", { skip: !rom }, () => {
  assert.equal(game.identify(rom!).support, "supported");
  const start = load("entrance");
  assert.ok(layout(start));
  const p = park(start.ram)!;
  assert.equal(p.open, false);
  assert.equal(p.cash, 200000);
  assert.equal(p.visitors, 0);
  assert.equal(p.mood, null);
  assert.equal(p.ticket, 50);
  const path = load("path");
  for (let y = 34; y <= 37; y++) {
    assert.equal(u32(start.ram, cell(23, y)), 0);
    assert.ok(u32(path.ram, cell(23, y)) > 0);
  }
  const built = park(load("first-ride").ram)!;
  assert.deepEqual(built.rides, [{ kind: 14, x: 24, y: 32, cost: 2000, entrance: true }]);
  assert.equal(built.pending, built.rides[0].cost);
  assert.deepEqual(rideRows(built), [["1. Bouncy castle · 24, 32", "2,000 · Entrance linked"]]);
  const guests = load("guests");
  const status = park(guests.ram)!;
  assert.equal(status.open, true);
  assert.equal(status.visitors, 3);
  assert.equal(status.visitors, u16(guests.ram, 0xe5c));
  assert.equal(status.pending, 0);
  assert.equal(status.cash, 197810);
  assert.equal(status.mood, 71);
  assert.deepEqual(figures(status).slice(0, 3), [
    ["Cash", "197,810"],
    ["Visitors", "3"],
    ["Ticket", "50"],
  ]);
  const receipts: number[] = [];
  guests.onExec(0x48eb6, () => receipts.push(guests.cpu.r[1]));
  for (let i = 0; i < 150; i++) guests.runFrame();
  assert.deepEqual(receipts, [200, 200, 200]);
  assert.equal(park(guests.ram)!.visitors, 5);
});

test("the five figures agree with the game's own bank before and after the gate opens", { skip: !rom }, () => {
  for (const name of ["first-ride", "guests"]) {
    const m = load(name);
    const before = park(m.ram)!;
    for (const [key, frames, rest] of [
      ["Start", 8, 60],
      ["Down", 4, 40],
      ["Down", 4, 40],
      ["A", 8, 100],
    ] as const) {
      m.setButtons(0, buttonMask(key));
      for (let j = 0; j < frames; j++) m.runFrame();
      m.setButtons(0, 0);
      for (let j = 0; j < rest; j++) m.runFrame();
    }
    assert.ok(!layout(m));
    assert.equal(u16(m.ram, 0x26), 0x38);
    const amounts = [17, 19, 21, 23, 25].map((y) => {
      let digits = "";
      for (let x = 0; x < 40; x++) {
        const tile = u16(m.vdp.vram, 0xc000 + 128 * y + 2 * x) & 2047;
        if (tile >= 2000 && tile < 2010) digits += tile - 2000;
      }
      assert.ok(digits);
      return Number(digits).toLocaleString("en-US");
    });
    assert.deepEqual(
      bankRows(before).map((row) => row[1]),
      amounts,
    );
    assert.deepEqual(bankRows(park(m.ram)!), bankRows(before));
  }
});
test("the Quick Tweak keeps the boot sum and shortens palette ramps", { skip: !rom }, () => {
  const plain = runFrom(game, rom!, null),
    quick = runFrom(game, rom!, fades.patch);
  assert.ok(typeof plain !== "string" && typeof quick !== "string");
  assert.deepEqual(faults(plain, quick), []);
  function ramps(on: boolean) {
    const m = new Genesis(rom!, { sound: true });
    if (on) assert.equal(m.applyPatch(fades.patch), "done");
    const steps: number[] = [];
    m.onExec(0x21ee, () => steps.push(0));
    m.onExec(0x21f2, () => steps[steps.length - 1]++);
    while (m.frame < 400) {
      m.setButtons(0, (m.frame >= 180 && m.frame < 190) || (m.frame >= 330 && m.frame < 340) ? buttonMask("Start") : 0);
      m.runFrame();
    }
    assert.equal(park(m.ram), null);
    return steps;
  }
  assert.deepEqual(ramps(false), [15, 7]);
  assert.deepEqual(ramps(true), [2, 2]);
});

test("a tap scrolls by the pad or highlights an icon, the player can interrupt", { skip: !rom }, () => {
  const m = load("entrance"),
    s = new Scroll();
  const picture = { left: 80, top: 0, moving: false, cellGroup: [], groupDx: [], groupDy: [] };
  function tap(x: number, y: number) {
    assert.ok(s.tap(m, x, y, picture));
    for (let i = 0; i < 140; i++) {
      const buttons = s.pad(m, { any: false, buttons: 0 });
      assert.equal(buttons & ~15, 0);
      m.setButtons(0, buttons);
      m.runFrame();
    }
  }
  assert.ok(s.tap(m, 40, 56, picture));
  assert.equal(s.pad(m, { any: true, buttons: 1 }), 0);
  assert.equal(s.pad(m, { any: false, buttons: 0 }), 0);
  tap(40, 56);
  assert.deepEqual(camera(m.ram), { x: 16, y: 38 });
  tap(396, 120);
  assert.deepEqual(camera(m.ram), { x: 23, y: 39 });
  for (let i = 0; i < 58; i++) {
    m.setButtons(0, i < 8 ? buttonMask("Start") : 0);
    m.runFrame();
  }
  tap(248, 69);
  assert.equal(u16(m.vdp.vram, 0xf006) - 128, 168);
  tap(200, 93);
  assert.equal(u16(m.vdp.vram, 0xf000) - 128, 93);
  assert.equal(u16(m.vdp.vram, 0xf006) - 128, 120);
  assert.equal(s.tap(load("rides-menu"), 200, 93, picture), false);
});

function running(name: string) {
  const m = load(name, true);
  const view = wideView(m);
  view.viewWidth = 512;
  const draw = (key: string, n: number, check = true) => {
    m.setButtons(0, buttonMask(key));
    for (let i = 0; i < n; i++) {
      view.beforeFrame();
      m.runFrame();
      if (check) assert.ok(view.drawn, `${name} at ${m.frame}`);
    }
  };
  draw("", 70, false);
  assert.equal(m.renderer!.outWidth, 512);
  assert.ok(view.drawn);
  return { m, view, draw };
}

for (const side of ["left", "right"]) {
  test(`the gate and first ride in the ${side} margin match the same pixels before scrolling`, { skip: !rom }, () => {
    for (const name of ["entrance", "first-ride"]) {
      const { m, view, draw } = running(name);
      const r = m.renderer!,
        before = r.pixels.slice(),
        p = camera(m.ram);
      const left = side === "left";
      draw(left ? "Right" : "Left", 35);
      draw("", 26);
      assert.equal(camera(m.ram).x - p.x, left ? 8 : -8);
      let checked = 0;
      for (let y = 0; y < 150; y++)
        for (let x = 0; x < 96; x++) {
          // The pointer covers this part of the first picture.
          const offset = left ? x : 416 + x;
          const source = offset + (left ? 8 : -8) * 24;
          if (source >= 248 && source < 264 && y >= 104 && y < 120) continue;
          assert.equal(r.pixels[512 * y + offset], before[512 * y + source], `${name} at ${offset},${y}`);
          checked++;
        }
      assert.equal(checked, 14144);
      view.forceConsole = true;
      view.beforeFrame();
      assert.equal(r.outWidth, 320);
    }
  });
}
test("the console stays intact in the middle, including the icon menu", { skip: !rom }, () => {
  for (const name of ["path", "rides-menu"]) {
    const plain = load(name),
      { m, draw } = running(name);
    plain.setButtons(0, 0);
    for (let i = 0; i < 70; i++) plain.runFrame();
    for (let i = 0; i < 12; i++) {
      plain.runFrame();
      draw("", 1);
      assert.deepEqual(m.ram, plain.ram);
      const wide = m.renderer!,
        normal = plain.renderer!;
      for (let j = 0; j < 224; j++) {
        const start = j * 512 + 96;
        assert.deepEqual(wide.pixels.subarray(start, start + 320), normal.pixels.subarray(320 * j, 320 * j + 320));
      }
    }
  }
});
test("the arriving bus crosses the right margin and matches both halves on the road", { skip: !rom }, () => {
  // Load while already wide. On a fresh boot the bus reaches the
  // console window before the shared size chooser widens the picture.
  const { m, view } = running("guests");
  m.restore(states.get("guests")!);
  let approaching = false,
    stopped = false;
  const ready = view.ready.bind(view);
  view.ready = () => {
    if (!ready()) return false;
    for (let i = 0; i < view.extraCount; i++) {
      const [x, y, size, attr, right, row, otherSize, otherAttr] = view.extraEntry.subarray(i * 4, i * 4 + 8);
      if (attr !== 0x638c) continue;
      assert.deepEqual([y, size, right, row, otherSize, otherAttr], [108, 15, x + 32, 108, 15, 0x63a4]);
      if (x >= 320 && x < 380) approaching = true;
      if (x < 260 && x >= 0) {
        const v = m.vdp.vram;
        for (let j = 0; j < 2; j++) {
          const a = 0xf010 + 8 * j;
          assert.deepEqual([u16(v, a + 6) - 128, u16(v, a) - 128, v[a + 2], u16(v, a + 4)], [x + j * 32, y, size, j ? otherAttr : attr]);
        }
        if (x === 116) stopped = true;
      }
    }
    return true;
  };
  for (let f = 0; f < 110; f++) {
    view.beforeFrame();
    m.runFrame();
  }
  assert.ok(approaching && stopped);
});

test("walkers projected inside the picture match the chip, others continue into the margins", { skip: !rom }, () => {
  const { m, view, draw } = running("guests");
  draw("", 15);
  let walkers = 0,
    walkingOutside = 0;
  let inside = 0,
    far = 0;
  // Compare at line zero. The next sprite transfer can begin late in the frame.
  const ready = view.ready.bind(view);
  view.ready = () => {
    if (!ready()) return false;
    const v = m.vdp.vram;
    for (let i = 0; i < view.extraCount; i++) {
      const [x, y, size, attr] = view.extraEntry.subarray(i * 4, i * 4 + 4);
      if (y < 8 || y > 174) continue;
      const walker = attr !== 0x638c && attr !== 0x63a4;
      if ((x >= -88 && x <= -8) || (x >= 320 && x < 400)) {
        far++;
        if (walker) walkingOutside++;
      }
      if (x < 8 || x > 300) continue;
      let seen = false;
      for (let k = 0xf000; k < 0xf280; k += 8) {
        if (u16(v, k + 6) === x + 128 && u16(v, k) === y + 128 && v[k + 2] === size && u16(v, k + 4) === (attr & 65535)) seen = true;
      }
      assert.ok(seen, `missing at ${x},${y} on ${m.frame}`);
      inside++;
      if (walker) walkers++;
    }
    return true;
  };
  for (const key of ["Left", "Right", "Up", "Down"]) draw(key, 65);
  assert.ok(inside > 0 && far > 0);
  assert.ok(walkers > 0 && walkingOutside > 0);
  console.log({ inside, far, walkers, walkingOutside });
});

function playTouch(m: Genesis) {
  const session = game.menuInput!.open(rom!)!;
  const picture = { left: 80, top: 0, moving: false, cellGroup: [], groupDx: [], groupDy: [] };
  const held = { buttons: 0, any: false };
  const point = (x: number, y: number) => ({ x: x + 80, y });
  function run(frames: number) {
    let last = 0,
      select = 0;
    for (let i = 0; i < frames; i++) {
      const pad = session.pad(m, held, picture);
      if (pad === buttonMask("A") && pad !== last) select++;
      m.setButtons(0, pad);
      m.runFrame();
      last = pad;
    }
    return select;
  }
  function tap(x: number, y: number, n = 145) {
    assert.ok(session.tap(m, x + 80, y, picture), `${screen(m)} tap ${x},${y}`);
    return run(n);
  }
  function hold(x: number, y: number) {
    assert.ok(session.gesture!(m, [point(x, y)], picture, true));
    assert.equal(run(108), 0);
  }
  function drag(x: number, y: number, endX: number, endY: number) {
    assert.ok(session.gesture!(m, [point(x, y), point(endX, endY)], picture, false));
    return run(240);
  }
  return { session, tap, hold, drag, picture, run };
}

test("touch opens the icons, chooses each available row and exits Bank", { skip: !rom }, () => {
  const m = load("entrance"),
    s = playTouch(m);
  assert.equal(s.tap(150, 208), 0);
  assert.equal(screen(m), "icons");
  assert.equal(s.tap(168, 117), 1);
  assert.equal(screen(m), "bank");
  assert.equal(s.tap(296, 200), 1);
  assert.equal(screen(m), "park");
  s.hold(152, 104);
  assert.equal(screen(m), "icons");
  assert.equal(s.tap(192, 93), 1);
  assert.equal(u16(m.ram, 0x2046), 8);
});
test("paths and queues stop on refusal and never lay the square beyond", { skip: !rom }, () => {
  for (const [x, tool] of [
    [120, 2],
    [144, 3],
  ]) {
    const m = load("path"),
      s = playTouch(m);
    s.hold(152, 104);
    assert.equal(s.tap(x, 69), 1);
    assert.equal(u16(m.ram, 0x2046), tool);
    assert.equal(s.tap(152, 104), 1);
    assert.ok(u16(m.ram, cell(23, 33) + 2));
    assert.equal(s.drag(176, 104, 224, 104), 3);
    for (let col = 24; col <= 26; col++) assert.ok(u16(m.ram, cell(col, 33) + 2));
    assert.equal(s.drag(152, 104, 200, 104), 1);
    assert.equal(u16(m.ram, cell(27, 33) + 2), 0);
    assert.match(s.session.takeNotes().join(" "), /26, 33/);
  }
});
test("a tap in progress is dropped when a saved position is loaded", { skip: !rom }, () => {
  const m = load("path"),
    s = playTouch(m);
  s.hold(152, 104);
  assert.equal(s.tap(120, 69), 1);
  assert.equal(u16(m.ram, 0x2046), 2);
  const saved = m.snapshot(),
    before = camera(m.ram);
  assert.equal(s.tap(248, 56, 20), 0);
  m.restore(saved);
  assert.equal(s.run(400), 0);
  assert.deepEqual(camera(m.ram), before);
});
test("a ride, its entrance and its exit take separate taps, and the removal question obeys either answer", { skip: !rom }, () => {
  const m = load("rides-menu"),
    s = playTouch(m);
  assert.equal(s.tap(124, 132), 1);
  assert.equal(u16(m.ram, 0x2046), 5);
  for (const [x, y, mode] of [
    [224, 104, 11],
    [160, 120, 17],
    [128, 104, 0],
  ]) {
    assert.equal(s.tap(x, y), 1);
    assert.equal(u16(m.ram, 0x2046), mode);
  }
  assert.deepEqual(park(m.ram)?.rides, park(load("first-ride").ram)?.rides);
  for (const [x, count] of [
    [84, 0],
    [240, 1],
  ]) {
    const a = load("first-ride");
    buttons(a, "Right B");
    assert.equal(screen(a), "question");
    assert.equal(playTouch(a).tap(x, 135), 1);
    assert.equal(park(a.ram)?.rides.length, count);
  }
});
test("quick choices and purchaser selection use the same tools as the pad", { skip: !rom }, () => {
  for (const [x, y, keys, mode] of [
    [168, 69, "Right Right", 5],
    [192, 69, "Right Right Right", 6],
    [120, 93, "Down", 1],
    [144, 93, "Down Right", 9],
  ] as const) {
    const m = load("path"),
      s = playTouch(m);
    buttons(m, "Start");
    s.hold(x, y);
    assert.equal(s.tap(124, y === 93 && x === 120 ? 124 : 132), 1);
    assert.equal(u16(m.ram, 0x2046), mode);
    const a = load("path");
    buttons(a, "Start " + keys + " A");
    const b = new Genesis(rom!, { sound: true });
    b.restore(a.snapshot());
    press(b, "A", 6, 120);
    assert.equal(playTouch(a).tap(156, 92), 1);
    assert.equal(u16(a.ram, 0x2046), u16(b.ram, 0x2046));
    assert.equal(screen(a), screen(b));
  }
});
test("shop and feature taps change the selected square, empty-hand drags only pan", { skip: !rom }, () => {
  for (const [keys, word] of [
    ["Right Right Right B", 0x9e00],
    ["Down B", 0x600],
    ["Down B Right", 0xfffc],
  ] as const) {
    const m = load("path");
    buttons(m, "Start " + keys + " A");
    assert.equal(playTouch(m).tap(224, 104), 1);
    assert.equal(u16(m.ram, cell(26, 33) + (word === 0xfffc ? 0 : 2)), word);
  }
  const m = load("entrance"),
    s = playTouch(m);
  assert.equal(s.drag(152, 104, 224, 104), 0);
  assert.deepEqual(camera(m.ram), { x: 20, y: 41 });
  assert.ok(s.session.tap(m, 240, 208, s.picture));
  assert.equal(s.session.pad(m, { buttons: 1, any: true }, s.picture), 0);
  assert.equal(s.run(40), 0);
  assert.equal(screen(m), "park");
});

test("the Park map reads the ground and a map tap moves only the empty pointer", { skip: !rom }, () => {
  const m = load("first-ride");
  const logic = pagePanels.open!({ rom: rom!, kept: {}, keep() {} });
  const view = logic.observe(m.ram, m.frame).park!;
  const mark = (x: number, y: number) => view.plan[y * 48 + x];
  assert.equal(view.plan.length, 48 * 48);
  assert.equal(mark(24, 42), "G");
  assert.equal(mark(23, 35), "P");
  assert.equal(mark(24, 32), "R");
  assert.equal(mark(26, 34), "E");
  const idle = { buttons: 0, any: false };
  const tap = (x: number, y: number) => logic.act!({ square: y * 48 + x });
  const destination = { x: 8, y: 11 };
  tap(destination.x, destination.y);
  for (let i = 0; i < 450; i++) {
    const pad = logic.pad!(m.ram, idle);
    assert.equal(pad & ~15, 0);
    m.setButtons(0, pad);
    m.runFrame();
  }
  assert.deepEqual(camera(m.ram), destination);
  tap(11, 15);
  assert.equal(logic.pad!(m.ram, { buttons: 1, any: true }), 0);
  assert.equal(logic.pad!(m.ram, idle), 0);
  for (const name of ["path", "rides-menu"]) {
    const a = load(name);
    tap(11, 15);
    assert.equal(logic.pad!(a.ram, idle), 0);
  }
  for (const [keys, id] of [
    ["Right A", "Q"],
    ["Right Right Right B A", "S"],
  ]) {
    const a = load("path");
    buttons(a, "Start " + keys);
    playTouch(a).tap(224, 104);
    assert.equal(logic.observe(a.ram).park!.plan[33 * 48 + 26], id);
  }
});

test("the follow-up route counts admissions, checks the later Bank display and leaves the offer alone", { skip: !rom }, () => {
  const m = load("guests");
  let admitted = 0;
  m.onExec(0x48e4c, () => admitted++);
  press(m, "", 0, 900);
  const status = park(m.ram)!;
  assert.equal(status.visitors, 5);
  assert.equal(status.admissions, 10);
  assert.equal(admitted, 7);
  assert.equal(status.cash, 197630);
  buttons(m, "Start Down Down A");
  assert.equal(screen(m), "bank");
  const amounts = [17, 19, 21, 23, 25].map((y) => {
    let digits = "";
    for (let x = 0; x < 40; x++) {
      const tile = u16(m.vdp.vram, 0xc000 + 128 * y + 2 * x) & 2047;
      if (tile >= 2000 && tile < 2010) digits += tile - 2000;
    }
    assert.ok(digits);
    return Number(digits).toLocaleString("en-US");
  });
  assert.deepEqual(
    bankRows(status).map((row) => row[1]),
    amounts,
  );
  const a = load("guests");
  assert.equal(nextQuestion(a), 2298);
  assert.equal(screen(a), "offer");
  assert.equal(u16(a.ram, 0x1db2), 16);
  const b = new Genesis(rom!, { sound: true });
  b.restore(a.snapshot());
  press(b, "A", 6, 130);
  assert.equal(playTouch(a).tap(240, 135), 1);
  assert.equal(u16(a.ram, 0x26), u16(b.ram, 0x26));
  assert.notEqual(screen(a), "offer");
});
test("hiring shows staff, and Query leads to the visitor page and back", { skip: !rom }, () => {
  const a = load("path");
  buttons(a, "Start Down Right B A");
  assert.equal(park(a.ram)!.staff, 0);
  assert.equal(playTouch(a).tap(184, 120), 1);
  assert.equal(park(a.ram)!.staff, 1);
  const m = load("guests");
  query(m);
  assert.equal(screen(m), "tune");
  const s = playTouch(m);
  assert.equal(s.tap(148, 141), 1);
  assert.equal(screen(m), "guest");
  assert.equal(s.tap(296, 204), 1);
  assert.equal(screen(m), "park");
});

test("each initial shop stamp matches the console tiles and follows the shop into both margins", { skip: !rom }, () => {
  for (const [index, kind] of [6, 0, 8, 14].entries()) {
    const m = load("path", true);
    buttons(m, "Start Right Right Right B" + " Right".repeat(index) + " A");
    const s = playTouch(m);
    assert.equal(s.tap(224, 104), 1);
    const a = object(5);
    assert.equal(m.ram[a + 4], 10);
    assert.equal(u16(m.ram, a + 118), kind);
    const b = new Buildings();
    const p = camera(m.ram);
    b.draw(m.ram, m.rom, p);
    const stamp: { x: number; y: number; entry: number }[] = [];
    const v = m.vdp.vram;
    for (let y = 0; y < 22; y++)
      for (let x = 0; x < 40; x++) {
        const t = b.read(x, y);
        if (!t) continue;
        const gameTile = u16(v, 0xc000 + 128 * y + 2 * x);
        assert.equal(t & 0x7800, gameTile & 0x7800, `${kind} at ${x},${y}`);
        const src = (gameTile & 2047) * 32;
        const pos = (t & 2047) * 32;
        assert.deepEqual(b.tiles.subarray(pos, pos + 32), v.subarray(src, src + 32), `shop ${kind} at ${x},${y}`);
        stamp.push({ x, y, entry: t });
      }
    assert.ok(stamp.length > 0);
    for (const shift of [-8, 8]) {
      b.draw(m.ram, m.rom, { x: p.x + shift, y: p.y });
      let count = 0;
      for (const { x, y, entry } of stamp) {
        const col = x - 3 * shift;
        if ((col >= -12 && col < 0) || (col >= 40 && col < 52)) {
          assert.equal(b.read(col, y), entry);
          count++;
        }
      }
      assert.ok(count > 0);
    }
  }
});
test("different guest score averages share the same status face", { skip: !rom }, () => {
  const m = load("guests");
  const faces: Uint8Array[] = [];
  for (const score of [71, 61, 48]) {
    const state = m.snapshot();
    assert.equal(park(m.ram)!.mood, score);
    assert.equal(u16(m.ram, 0xe5c), park(m.ram)!.visitors);
    press(m, "Start", 8, 64);
    const v = m.vdp.vram;
    for (const [i, at] of [0xc69a, 0xc69c, 0xc71a, 0xc71c].entries()) {
      const start = (u16(v, at) & 2047) * 32;
      const tile = v.slice(start, start + 32);
      if (!faces[i]) faces.push(tile);
      else assert.deepEqual(tile, faces[i]);
    }
    m.restore(state);
    press(m, "", 0, 300);
  }
});

test("quick path, feature and shop entries move the highlight before selecting, and a hold backs out", { skip: !rom }, () => {
  for (const [keys, x, y, expected] of [
    ["B", 148, 132, "Right"],
    ["Down B", 124, 148, "Down"],
    ["Right Right Right B", 196, 132, "Right Right Right"],
  ] as const) {
    const a = load("path");
    buttons(a, "Start " + keys);
    const b = new Genesis(rom!, { sound: true });
    b.restore(a.snapshot());
    buttons(b, expected + " A");
    const s = playTouch(a);
    assert.equal(s.tap(x, y), 1);
    assert.equal(screen(a), "park");
    assert.equal(u16(a.ram, 0x2046), u16(b.ram, 0x2046));
    assert.equal(u16(a.ram, 0xcdae), u16(b.ram, 0xcdae));
  }
  const a = load("rides-menu");
  playTouch(a).hold(124, 132);
  assert.equal(screen(a), "park");
});
test("the main menu from the park selects only the requested row", { skip: !rom }, () => {
  const a = load("path");
  buttons(a, "Start Down Right Right A");
  assert.equal(screen(a), "main");
  const b = new Genesis(rom!, { sound: true });
  b.restore(a.snapshot());
  buttons(b, "Down A");
  const s = playTouch(a);
  assert.equal(s.session.tap(a, 80, 40, s.picture), false);
  assert.equal(s.tap(166, 100), 1);
  assert.equal(u16(a.ram, 0x26), u16(b.ram, 0x26));
  assert.equal(u16(a.ram, 0xcdb0), u16(b.ram, 0xcdb0));
});
