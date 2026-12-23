// Herzog Zwei by touch and the wide view: the Buy panel's rows on made-up views, a tap's place in
// the world; and, with a local game file and saved states (skipped without them), the jet flown,
// a unit put down and lifted again, units bought through the game's menu by the pad alone, and
// the wide view growing in a battle with the console's own picture in the middle and the status
// strip in the top corners.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { drawWide } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { u16 } from "../../shared/bytes.ts";
import type { HzPageViews } from "../artmap.ts";
import { HzPanelObserver } from "../artmap.ts";
import { buyLayout } from "../companion/buypanel.ts";
import { HzTapSession } from "../menuinput.ts";
import { CAMERA, MECHS, OFF, readViews } from "../panels.ts";
import { Buyer, Pilot, liftPlace, mapNumber, mech, shop, toward } from "../touch.ts";
import type { HzWideView } from "../wideview.ts";
import { STRIP_LINES, wideView } from "../wideview.ts";
import { farPieces, pieceHeight, pieceWidth } from "../sprites.ts";

test("toward: eight ways, nothing once near", () => {
  const b = (n: string) => buttonMask(n);
  assert.equal(toward(300, 0), b("Right"));
  assert.equal(toward(-300, -280), b("Left") | b("Up"));
  assert.equal(toward(10, 300), b("Down"));
  assert.equal(toward(20, -20), 0);
});

test("the Buy panel: units with prices, the chosen unit's orders with the whole cost, and why not now", () => {
  const shopItems = [
    { type: 0, name: "AMR-51D", price: 1300, orders: [{ order: 1, name: "Stand and aim", fee: 100 }] },
    { type: 4, name: "SUPPLY", price: 1500, orders: [{ order: 15, name: "Supply", fee: 580 }] },
  ];
  const art = { on: false, key: "", storeKey: "", storeReady: false };
  assert.equal(buyLayout({ ...OFF, art, touch: { shop: [], busy: false, note: "" } }, -1).note, "Shown during a battle.");
  const view = { ...OFF, on: true, art, touch: { shop: shopItems, busy: false, note: "" } } as HzPageViews;
  const l = buyLayout(view, 4);
  assert.deepEqual(
    l.units.map((u) => [u.name, u.lit]),
    [
      ["AMR-51D", false],
      ["SUPPLY", true],
    ],
  );
  assert.deepEqual(l.orders, [{ order: 15, name: "Supply", cost: 2080 }]);
  assert.match(buyLayout({ ...view, carried: { type: "AMR-51D", order: "Guard" } }, 0).note, /Put down/);
});

const romFile = findGames().find((g) => g.known.game.id === "herzog-zwei" && g.identity.support === "supported")?.path;
const rom = romFile ? cartridgeImage(new Uint8Array(readFileSync(romFile))) : null;
const state = (name: string) => localPath(`states/herzog-zwei/${name}.state`);
const loaded = (name: string, wide = false) => {
  const m = new Genesis(rom!, { sound: true, render: wide ? drawWide : true });
  m.restore(decodeState(new Uint8Array(readFileSync(state(name)))) as never);
  return m;
};
const needs = (name: string) => (!rom ? "no Herzog Zwei ROM" : !existsSync(state(name)) ? `no saved state ${name}` : false);

/** Runs an errand's presses until it is done (or `limit` frames); returns the frames it took. */
function play(m: Genesis, who: Pilot | Buyer, limit = 2000): number {
  let n = 0;
  while (who.busy && n < limit) {
    m.setButtons(0, who.pad(m.ram, { any: false }));
    m.runFrame();
    n++;
  }
  m.setButtons(0, 0);
  for (let i = 0; i < 20; i++) m.runFrame();
  return n;
}

test("the jet flies to a place, puts its unit down and lifts it again, by the pad alone", { skip: needs("carrying") }, () => {
  const m = loaded("carrying");
  const p = new Pilot();
  const start = mech(m.ram);
  assert.equal(start.form, 2, "the state's jet carries a unit");
  p.ask("fly", start.x - 400, start.y - 250);
  assert.ok(play(m, p) < 600);
  let me = mech(m.ram);
  assert.ok(Math.abs(me.x - p.goal.x) < 40 && Math.abs(me.y - p.goal.y) < 40, `at ${me.x},${me.y}`);
  p.ask("drop", start.x - 300, start.y - 300);
  play(m, p);
  assert.equal(p.note, "Put down.");
  assert.equal(readViews(m.ram).carried, null);
  p.ask("fly", start.x - 100, start.y - 100);
  play(m, p);
  // The unit's place, as a tap on the Map panel would give it, through the observer.
  const unit = readViews(m.ram).units.find((u) => u.side === 1 && !u.carried)!;
  const at = liftPlace(m.ram, unit.x + 8, unit.y + 8);
  assert.ok(at);
  p.ask("lift", at.x, at.y);
  play(m, p);
  assert.equal(p.note, "Lifted.");
  assert.ok(readViews(m.ram).carried);
  me = mech(m.ram);
  // Any press of the player's stops an errand at once.
  p.ask("fly", me.x + 500, me.y);
  assert.equal(p.pad(m.ram, { any: true }), 0);
  assert.equal(p.busy, false);
});

test("the observer turns panel taps into errands, and refuses a lift where none of yours is", { skip: needs("carrying") }, () => {
  const m = loaded("carrying");
  const o = new HzPanelObserver(null, m.rom);
  o.take(m.frame, m.ram, []);
  o.act({ errand: "lift", x: 10, y: 10 });
  assert.match(o.views().touch.note, /Nothing of yours/);
  o.act({ errand: "fly", x: 1500, y: 1700 });
  assert.equal(o.views().touch.busy, true);
  assert.notEqual(o.pad(m.ram, { buttons: 0, any: false }), 0);
  assert.equal(o.views().touch.shop.length, 7);
});

test("units are bought through the game's own menu by the pad, at the menu's own cost", { skip: needs("battle-start") }, () => {
  const m = loaded("battle-start");
  const items = shop(m.rom, mapNumber(m.ram));
  // The first battlefield sells seven units, not the ST-57U (UnitAvailByMap); a TAX-52 on Patrol costs 3200G + 500G.
  assert.deepEqual(
    items.map((i) => i.name),
    ["AMR-51D", "TAX-52", "SAM-42", "SUPPLY", "GRM-34A", "INFANTRY", "FWA"],
  );
  const tax = items.find((i) => i.type === 1)!;
  assert.equal(tax.price + tax.orders.find((o) => o.order === 2)!.fee, 3700);
  const b = new Buyer();
  const money = readViews(m.ram).sides![0].money;
  assert.equal(readViews(m.ram).sides![0].last, null, "nothing ordered yet");
  b.ask(1, 2);
  let cost = -1;
  for (let n = 0; b.busy && n < 600; n++) {
    m.setButtons(0, b.pad(m.ram, { any: false }));
    m.runFrame();
    const at = MECHS[0];
    if (m.ram[at] & 0x40 && m.ram[at + 0x4a] === 1 && m.ram[at + 0x4c] === 2) cost = u16(m.ram, at + 0x5c) * 10;
  }
  m.setButtons(0, 0);
  m.runFrame();
  assert.equal(b.note, "Bought: TAX-52 (Patrol).");
  assert.equal(cost, 3700, "the menu's own cost word");
  const me = readViews(m.ram).sides![0];
  assert.deepEqual(me.building, { type: "TAX-52", order: "Patrol" });
  assert.ok(money - me.money >= 3700 - 50, "the money went (less a little income)");
  assert.equal(m.ram[MECHS[0]] & 0x40, 0, "the menu is shut again");
  // The game keeps the last order: the Buy panel offers it again with one tap, at the same cost.
  assert.deepEqual(me.last, { type: 1, order: 2 });
  const art = { on: false, key: "", storeKey: "", storeReady: false };
  const again = buyLayout({ ...readViews(m.ram), art, touch: { shop: items, busy: false, note: "" } }, -1).again;
  assert.deepEqual(again, { type: 1, order: 2, name: "TAX-52, Patrol", cost: 3700 });
  b.ask(3, 1);
  play(m, b);
  assert.match(b.note, /does not sell the ST-57U/);
  b.ask(0, 15);
  play(m, b);
  assert.match(b.note, /does not take that order/);
});

test("a tap on the picture flies the jet to that place in the world", { skip: needs("carrying") }, () => {
  const m = loaded("carrying");
  const s = new HzTapSession();
  // Console-sized picture: the strip is not the battlefield.
  assert.equal(s.tap(m, 100, 10, null), false);
  assert.equal(s.tap(m, 40, 120, null), true);
  assert.deepEqual(s.pilot.goal, { x: u16(m.ram, CAMERA) + 40, y: u16(m.ram, CAMERA + 2) - STRIP_LINES + 120 });
  // In a wide picture with the console's at (160, 68): a tap in the left margin is left of the screen.
  const picture = { left: 160, top: 68, moving: false, cellGroup: [], groupDx: [], groupDy: [] };
  assert.equal(s.tap(m, 10, 68, picture), true);
  assert.equal(s.pilot.goal.x, u16(m.ram, CAMERA) - 150);
  assert.notEqual(s.pad(m, { buttons: 0, any: false }, picture), 0);
});

test("the wide view grows in a battle, keeps the console's picture in the middle and the strip in the corners, and changes nothing", {
  skip: needs("carrying"),
}, () => {
  const plain = loaded("carrying");
  const wide = loaded("carrying", true);
  const view = wideView(wide) as HzWideView;
  view.viewWidth = 640;
  view.viewHeight = 360;
  let on = 0;
  const script: [string, number][] = [
    ["", 70],
    ["Left", 120],
    ["Up", 120],
  ];
  for (const [button, frames] of script)
    for (let i = 0; i < frames; i++) {
      view.beforeFrame();
      const mask = button ? buttonMask(button) : 0;
      plain.setButtons(0, mask);
      wide.setButtons(0, mask);
      plain.runFrame();
      wide.runFrame();
      assert.deepEqual(wide.ram, plain.ram);
      if (view.scene !== "battlefield") continue;
      on++;
      const r = wide.renderer!;
      const p = plain.renderer!;
      assert.equal(r.outWidth, 640);
      assert.ok(view.mismatches <= 16);
      // The middle below the strip is the console's; the strip's halves are in the top corners.
      for (let y = 0; y < 224; y++)
        for (let x = 0; x < 320; x += 3) {
          const shown = p.pixels[y * 320 + x];
          if (y >= STRIP_LINES) assert.equal(r.pixels[(y + r.top) * r.outWidth + x + r.left], shown);
          else assert.equal(r.pixels[y * r.outWidth + (x < 160 ? x : 640 - 320 + x)], shown);
        }
    }
  assert.ok(on > 150, `wide in ${on} frames`);
  // The order menu draws over the battlefield: the size stays, the margins go black.
  wide.setButtons(0, buttonMask("C"));
  for (let i = 0; i < 30; i++) {
    view.beforeFrame();
    wide.runFrame();
    if (i === 4) wide.setButtons(0, 0);
  }
  assert.equal(wide.renderer!.outWidth, 640);
});

test("units, the other mech, the outposts' bars and shots past the picture sit where the game's own builder would put them", {
  skip: needs("enemy-base"),
}, () => {
  const m = loaded("enemy-base", true);
  const view = wideView(m) as HzWideView;
  view.viewWidth = 640;
  view.viewHeight = 360;
  let before = farPieces(m.ram);
  let checked = 0,
    far = 0;
  const moves = ["Left", "Up", "Right", "Down"];
  for (let f = 0; f < 400; f++) {
    m.setButtons(0, buttonMask(moves[(f / 100) | 0]));
    view.beforeFrame();
    if (view.scene === "battlefield") {
      // The chip's table this frame against the pieces read a frame before, inside the picture.
      const vram = m.vdp.vram;
      const table = (m.vdp.reg[5] & 0x7f) << 9;
      const sprites: string[] = [];
      for (let i = 0; i < 80; i++) {
        const a = table + i * 8;
        sprites.push(`${(u16(vram, a + 6) & 0x1ff) - 128},${(u16(vram, a) & 0x3ff) - 128},${vram[a + 2] & 15},${u16(vram, a + 4)}`);
      }
      for (const p of before) {
        const x = p.x - view.originX[0],
          y = p.y - view.originY[0];
        if (x < 0 || y < STRIP_LINES || x + pieceWidth(p.size) > 320 || y + pieceHeight(p.size) > 224) continue;
        checked++;
        assert.ok(sprites.includes(`${x},${y},${p.size},${p.attr}`), `frame ${f}: ${JSON.stringify(p)} at ${x},${y}`);
      }
      far += view.extraCount;
    }
    before = farPieces(m.ram);
    m.runFrame();
  }
  assert.ok(checked > 100, `${checked} pieces checked`);
  assert.ok(far > 100, `${far} pieces in the margins`);
});
