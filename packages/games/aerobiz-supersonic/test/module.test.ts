// Aerobiz Supersonic: the module is the catalogue line; the screen reader turns the game's two
// fonts into text; and, with a local game file and saved state (skipped without them), the first
// turn's command screen reads the same date as work RAM.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { GAMES } from "../../index.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { commandDate } from "../bot/play.ts";
import { game } from "../module.ts";
import {
  AIRCRAFT,
  AIRLINES,
  RANKS,
  ROUTES,
  aircraftNames,
  airline,
  money,
  readAircraft,
  readCityNames,
  readDate,
  readViews,
} from "../panels.ts";
import { screenLines } from "../screen.ts";

test("the module is listed, has no wide view and knows only the verified file", () => {
  assert.ok(GAMES.some((k) => k.game.id === "aerobiz-supersonic"));
  assert.equal(game.title, "Aerobiz Supersonic");
  assert.equal(game.wideView, undefined);
  const rom = new Uint8Array(0x100000);
  rom.set(new TextEncoder().encode("SEGA GENESIS    "), 0x100);
  rom.set(new TextEncoder().encode("GM T-76136 -00"), 0x180);
  assert.equal(game.identify(rom).support, "not-this-game");
});

test("the screen reader reads the small font and the tall one", () => {
  const vram = new Uint8Array(0x10000);
  const put = (x: number, y: number, t: number) => {
    const a = 0xc000 + (y * 32 + x) * 2;
    vram[a] = t >> 8;
    vram[a + 1] = t & 0xff;
  };
  for (const [x, c] of [..." APR.1955"].entries()) put(x, 3, c.charCodeAt(0) + 0x3e4);
  for (const [x, c] of [..."AirRoma"].entries()) {
    put(10 + x, 25, 2 * c.charCodeAt(0) + 0x41d);
    put(10 + x, 26, 2 * c.charCodeAt(0) + 0x41e);
  }
  const reg = new Uint8Array(32);
  reg[2] = 0x30; // plane A at $C000
  const lines = screenLines({ reg, vram, vsram: new Uint16Array(64) });
  assert.equal(lines[3], " APR.1955");
  assert.equal(lines[25], "          AirRoma");
  assert.equal(lines[26], "");
  assert.equal(commandDate(lines.join("\n")), "APR.1955");
});

const romFile = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported")?.path;
const firstTurn = localPath("states/aerobiz-supersonic/first-turn.state");

test("the first turn: the screen's date and cash are work RAM's", {
  skip: !romFile ? "no Aerobiz Supersonic ROM" : !existsSync(firstTurn) ? "no saved state first-turn" : false,
}, () => {
  const m = new Genesis(cartridgeImage(new Uint8Array(readFileSync(romFile!))), { sound: true, battery: true });
  m.restore(decodeState(new Uint8Array(readFileSync(firstTurn))) as never);
  m.runFrame();
  const text = screenLines(m.vdp).join("\n");
  const date = readDate(m.ram);
  assert.equal(commandDate(text), `${date.month}.${date.year}`);
  const cash = airline(m.ram, 0).cash;
  assert.ok(text.includes(`$${cash}0K`), `cash ${cash} on screen`);
});

test("route slots, airline figures and money read from work RAM", () => {
  const ram = new Uint8Array(0x10000);
  ram.fill(0xff, ROUTES, ROUTES + 4 * 40 * 0x14);
  ram.set([1, 4, 1, 1, 0, 1, 0, 1, 0x92, 0x1c, 0, 0, 0, 0x1f], AIRLINES);
  ram.set([...new TextEncoder().encode("AirRoma"), 0], 0xa8);
  ram.set([4, 36, 2, 3, 0, 180, 0, 2, 0, 0x93, 0, 0x0e, 0, 0, 0, 31, 0, 49, 0, 0], ROUTES);
  ram.set([0, 1], RANKS);
  // The scenario's first aircraft as the game holds it: a DC6, 80 seats, 4000 miles, $14000K, built from 1947.
  ram.set([0, 8, 0x0f, 0xa0, 0x05, 0x78, 47, 200, 14, 15, 4, 0], AIRCRAFT);
  const names = new Map([["0,8,5,120,47,200", "DC6"]]);
  const [dc6] = readAircraft(ram, names);
  assert.deepEqual(dc6, { name: "DC6", seats: 80, range: 4000, price: 1400, first: 1947, last: null });
  const a = airline(ram, 0, [dc6]);
  assert.deepEqual(
    { name: a.name, human: a.human, cash: a.cash, sales: a.sales, cities: a.cities, planes: a.planes, first: a.ranks[0] },
    { name: "AirRoma", human: true, cash: 102940, sales: 31, cities: 2, planes: 2, first: 1 },
  );
  assert.deepEqual(a.routes, [{ from: 4, to: 36, planes: 2, model: "DC6", flights: 3, fare: 180, sales: 31, load: 61 }]);
  assert.equal(money(31), "$310K");
  assert.equal(money(102940), "$1,029M");
  assert.equal(money(-7), "-$70K");
  assert.equal(money(0), "$0");
});

const routeOpen = localPath("states/aerobiz-supersonic/route-open.state");

test("a quarter with a route: the panels' figures are the game's own", {
  skip: !romFile ? "no Aerobiz Supersonic ROM" : !existsSync(routeOpen) ? "no saved state route-open" : false,
}, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(romFile!)));
  const m = new Genesis(rom, { sound: true, battery: true });
  m.restore(decodeState(new Uint8Array(readFileSync(routeOpen))) as never);
  m.runFrame();
  const views = readViews(m.ram, readCityNames(rom), [], aircraftNames(rom));
  const me = views.airlines.find((a) => a.human)!;
  assert.equal(me.name, "AirRoma");
  assert.equal(views.cities![me.home], "Rome");
  // As the game's own route screen shows it: Rome to Milan, 2 DC6s, 3 flights, $180, sales $310K, load 61%.
  assert.deepEqual(
    me.routes.map((r) => [views.cities![r.from], views.cities![r.to], r.planes, r.model, r.flights, r.fare, money(r.sales), r.load]),
    [["Rome", "Milan", 2, "DC6", 3, 180, "$310K", 61]],
  );
  // The finance screen's Airline Costs, $20K; the dealers' screens: DC6 80 seats, 4000 miles, 1947; L1049 90, 4750, 1951, $22000K.
  assert.equal(me.costs, 2);
  const byName = new Map(views.aircraft.map((p) => [p.name, p]));
  assert.equal(views.aircraft.length, 16);
  assert.deepEqual([byName.get("DC6")!.seats, byName.get("DC6")!.range, byName.get("DC6")!.first], [80, 4000, 1947]);
  assert.deepEqual(byName.get("L1049"), { name: "L1049", seats: 90, range: 4750, price: 2200, first: 1951, last: null });
  // The Regional Rankings showed AirRoma first in Europe with 1764 passengers.
  assert.equal(me.passengers, 1764);
  assert.deepEqual(
    { firsts: views.goal!.firsts, needed: views.goal!.needed, left: views.goal!.quartersLeft, date: views.goal!.date },
    { firsts: 1, needed: 4, left: 77, date: "OCT 1955" },
  );
});
