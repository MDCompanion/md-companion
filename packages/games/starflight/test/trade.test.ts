// What the hold is worth at the Trade Depot (core/ram/trade.ts) and the lines the Ship panel
// shows for it (companion/html/ship.ts holdHtml). The rule for the fuel's price is tested on its dates;
// with local game files (skipped without them): the price table in both revisions' ROMs, and a
// snapshot of the running game in the depot, whose own list the numbers were checked against.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { SessionTracker } from "../core/session/tracker.ts";
import { ELEMENT_NAMES, fuelPrice, holdValue, tablePrices } from "../core/ram/trade.ts";
import { holdHtml } from "../companion/html/ship.ts";
import { game } from "../module.ts";
import { ownRom00, ownRomFile } from "./ownfiles.ts";

test("the fuel's price follows the game's date as its routine picks it", () => {
  assert.equal(fuelPrice(null, 1), null);
  assert.equal(fuelPrice(1, 1), 1000);
  assert.equal(fuelPrice(2, 19), 1000);
  assert.equal(fuelPrice(2, 20), 1500);
  assert.equal(fuelPrice(3, 1), 1500);
  assert.equal(fuelPrice(4, 30), 1500);
  assert.equal(fuelPrice(5, 14), 1500);
  assert.equal(fuelPrice(5, 15), 2000);
  assert.equal(fuelPrice(6, 1), 2000);
  assert.equal(fuelPrice(12, 30), 2000);
});

test("a ROM that is not Starflight has no price table, so nothing is worked out", () => {
  assert.equal(tablePrices(new Uint8Array(0x100000)), null);
  assert.equal(holdValue(new Uint8Array(0x100000), { hold: new Array(22).fill(0), month: 1, day: 1 }), null);
});

test("the panel lines: a hold's rows and worth, and the depot's prices only inside the depot", () => {
  const hold = new Array(22).fill(0);
  hold[0] = 125;
  hold[21] = 200;
  const prices = Array.from({ length: 22 }, (_, i) => (i < 21 ? 40 + 20 * i : 1000));
  const trade = { hold, prices, value: 12.5 * 40 + 20 * 1000, complete: true };
  const outside = holdHtml({ state: { trade, location: { screen: "starport.room" } } } as never);
  assert.match(outside, /<td>Lead<\/td><td>12\.5<\/td><td>40<\/td><td>500<\/td>/);
  assert.match(outside, /<td>Endurium<\/td><td>20\.0<\/td><td>1,000<\/td><td>20,000<\/td>/);
  assert.match(outside, /sells for 20,500 MU/);
  assert.doesNotMatch(outside, /Trade Depot prices/);
  const inside = holdHtml({ state: { trade, location: { screen: "starport.tradeDepot" } } } as never);
  assert.match(inside, /Trade Depot prices/);
  assert.match(inside, /<span>Gold<\/span><b>380<\/b>/);
  const empty = holdHtml({
    state: { trade: { ...trade, hold: new Array(22).fill(0), value: 0 }, location: { screen: "starport" } },
  } as never);
  assert.match(empty, /hold is empty/);
  assert.equal(holdHtml({ state: { trade: null } } as never), "");
});

// ---- local game files

const file = ownRomFile();
const rom = file ? cartridgeImage(file) : null;
const rom00 = ownRom00();
const depot = localPath("states/starflight/trade_depot.state");

test("on the ROMs: the same 21 rising prices in both revisions, and the 22 element names", {
  skip: rom && rom00 ? false : "needs both ROMs",
}, () => {
  const a = tablePrices(rom!)!;
  const b = tablePrices(rom00!)!;
  assert.ok(a && b);
  assert.deepEqual(a, b);
  assert.equal(a.length, 21);
  assert.equal(a[0], 40);
  assert.equal(a[20], 440);
  assert.equal(ELEMENT_NAMES.length, 22);
});

test("in the Trade Depot: the depot is recognised, and the hold's worth is the amount times the price its own list shows", {
  skip: !rom ? "needs a ROM in the library" : !existsSync(depot) ? "needs local/states/starflight/trade_depot.state" : false,
}, () => {
  const m = new Genesis(rom!, { cartridge: readCartridge(rom!, game.cartridge), battery: true });
  m.restore(decodeState(new Uint8Array(readFileSync(depot))) as MachineState);
  // The app tells the tracker which room's layout the game drew; the screen is then the depot's.
  const tracker = new SessionTracker(m.rom);
  tracker.onSnapshot(1, m.ram);
  tracker.onHook({ frame: 2, kind: "layout", fields: { script: "0", caller: "14076" }, data: new Uint8Array() });
  const s = tracker.onSnapshot(3, m.ram).state;
  assert.equal(s.location.screen, "starport.tradeDepot");
  assert.equal(s.stardate?.month, 1);
  assert.equal(s.trade?.prices[0], 40); // the list's first row, Lead, shows 40
  assert.equal(s.trade?.prices[21], 1000); // and the fuel 1,000 on the first of the first month
  assert.equal(s.trade?.hold[21], 200); // 20.0 of the fuel to start with
  assert.equal(s.trade?.value, 20000); // selling it raised the balance by exactly 20,000
  assert.equal(s.trade?.complete, true);
});
