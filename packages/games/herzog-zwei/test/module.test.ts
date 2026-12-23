// Herzog Zwei: the module is the catalogue line with a map watch; the RAM readers and the Status
// panel's rows on made-up memory; and, with a local game file and saved states (skipped without
// them), the bot reaches a battle from power-on, the readers agree with the game's own counts,
// and the whole battlefield's picture is built and reaches the panels' views.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { GAMES } from "../../index.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { ART_MAP_EVENT, decodeArtMap, artPictureFromEvent } from "../../shared/artmap.ts";
import { Driver, startBattle } from "../bot/play.ts";
import { HzPanelObserver, watch } from "../artmap.ts";
import type { HzPageViews } from "../artmap.ts";
import { statusLayout } from "../companion/pagepanels.ts";
import { game } from "../module.ts";
import { MORE_INCOME, MORE_MONEY } from "../houserules.ts";
import { writePatch } from "../../../machine/src/patch.ts";
import { u16 } from "../../shared/bytes.ts";
import { BLOCKS, LAYOUT, MECHS, OFF, POSTS, UNIT_COUNT, WORLD, inBattle, mapCell, readViews } from "../panels.ts";

test("the module is listed, has a watch, a wide view and taps, and knows only the verified file", () => {
  const k = GAMES.find((g) => g.game.id === "herzog-zwei");
  assert.ok(k?.pagePanels);
  assert.deepEqual(
    k.pagePanels.panels.map((p) => p.id),
    ["map", "buy", "status"],
  );
  assert.equal(game.title, "Herzog Zwei");
  assert.equal(typeof game.wideView, "function");
  assert.equal(game.menuInput?.onWithTouch, true);
  assert.equal(typeof game.watch, "function");
  const rom = new Uint8Array(0x80000);
  rom.set(new TextEncoder().encode("SEGA GENESIS    "), 0x100);
  rom.set(new TextEncoder().encode("GM MK-1400 -00"), 0x180);
  assert.notEqual(game.identify(rom).support, "supported");
});

/** Made-up work RAM: player 1's mech in use and outpost 0 at square (3, 2), named in the layout. */
function fakeBattle(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  ram[MECHS[0]] = 0x80;
  ram[POSTS] = 0x82; // player 1's outpost
  ram[POSTS + 5] = 3 * 32 + 16;
  ram[POSTS + 7] = 2 * 32 + 16;
  ram[LAYOUT + (2 * 64 + 3) * 2 + 1] = 0xa5;
  return ram;
}

test("a battle is told by the outposts' squares in the layout", () => {
  assert.equal(inBattle(new Uint8Array(0x10000)), false);
  const ram = fakeBattle();
  assert.equal(inBattle(ram), true);
  ram[LAYOUT + (2 * 64 + 3) * 2] = 0x04; // index 1 in bits 10-13: another outpost's square
  assert.equal(inBattle(ram), false);
  assert.deepEqual(readViews(new Uint8Array(0x10000)), OFF);
  const v = readViews(fakeBattle());
  assert.equal(v.sides![0].bases, 1);
  assert.equal(v.posts[0].owner, 1);
});

test("a map cell is its block's name-table word, palette line 0 and no priority", () => {
  const ram = new Uint8Array(0x10000);
  // Square (1, 0) is block 2; its cell (2, 3) holds $E123 (priority, line 3, bit 13 and a flip).
  ram[LAYOUT + 2 + 1] = 2;
  ram[BLOCKS + 2 * 32 + (3 * 4 + 2) * 2] = 0xf9;
  ram[BLOCKS + 2 * 32 + (3 * 4 + 2) * 2 + 1] = 0x23;
  assert.equal(mapCell(ram, 4 + 2, 3), 0x1923);
  assert.equal(mapCell(ram, 0, 0), 0);
});

const NO_TOUCH = { shop: [], busy: false, note: "" };

test("the Status panel's rows: both sides, low bars marked, the carried unit", () => {
  assert.deepEqual(statusLayout({ ...OFF, art: { on: false, key: "", storeKey: "", storeReady: false }, touch: NO_TOUCH }), {
    rows: [],
    notes: ["Shown during a battle."],
  });
  const side = {
    armour: 256,
    ammo: 10,
    fuel: 1556,
    money: 10440,
    form: "jet" as const,
    destroyed: false,
    hq: 1024,
    bases: 2,
    units: 3,
    production: "building" as const,
    building: { type: "TAX-52", order: "Patrol" },
    last: null,
    x: 0,
    y: 0,
  };
  const view: HzPageViews = {
    ...OFF,
    touch: NO_TOUCH,
    on: true,
    sides: [side, { ...side, destroyed: true, armour: 0, production: "none", building: null }],
    carried: { type: "AMR-51D", order: "Stand and aim" },
    art: { on: false, key: "", storeKey: "", storeReady: false },
  };
  const l = statusLayout(view);
  const row = (label: string) => l.rows.find((r) => r.label === label)!;
  assert.deepEqual(row("Mech").cells, ["Jet", "Destroyed"]);
  assert.deepEqual(row("Armour").low, [false, true]);
  assert.deepEqual(row("Ammo").low, [true, true]);
  assert.deepEqual(row("Money").cells, ["10440G", "10440G"]);
  assert.deepEqual(row("Building").cells, ["TAX-52", "Nothing"]);
  assert.deepEqual(l.notes, ["Carrying: AMR-51D (Stand and aim)"]);
});

const romFile = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported")?.path;
const rom = romFile ? cartridgeImage(new Uint8Array(readFileSync(romFile))) : null;
const state = (name: string) => localPath(`states/herzog-zwei/${name}.state`);
const loaded = (name: string) => {
  const m = new Genesis(rom!, { sound: true });
  m.restore(decodeState(new Uint8Array(readFileSync(state(name)))) as never);
  return m;
};
const needs = (name: string) => (!rom ? "no Herzog Zwei ROM" : !existsSync(state(name)) ? `no saved state ${name}` : false);

test("the bot reaches a one-player battle from power-on by buttons", { skip: !rom ? "no Herzog Zwei ROM" : false }, () => {
  const m = new Genesis(rom!, { sound: true });
  startBattle(new Driver(m));
  const v = readViews(m.ram);
  assert.ok(v.on && v.sides);
  assert.equal(v.sides[0].armour, 256);
  assert.equal(v.sides[1].hq, 1024);
  assert.equal(v.posts.filter((p) => p.hq).length, 2);
});

test("the readers agree with the game's own counts two minutes into a battle", { skip: needs("mid-battle") }, () => {
  const m = loaded("mid-battle");
  const v = readViews(m.ram);
  assert.ok(v.on && v.sides);
  assert.equal(v.sides[0].units, m.ram[UNIT_COUNT]);
  assert.equal(v.sides[1].units, m.ram[UNIT_COUNT + 1]);
  assert.ok(v.sides[1].bases >= 1, "the computer has taken an outpost");
  assert.equal(v.units.length, v.sides[0].units + v.sides[1].units);
  for (const u of v.units) assert.ok(u.x < WORLD && u.y < WORLD);
});

test("the jet's carried unit is read", { skip: needs("carrying") }, () => {
  const v = readViews(loaded("carrying").ram);
  assert.deepEqual(v.carried, { type: "AMR-51D", order: "Stand and aim" });
});

test("the whole battlefield is built in the game's art and reaches the panels' views", { skip: needs("battle-start") }, () => {
  const m = loaded("battle-start");
  const events: HookEvent[] = [];
  const w = watch(m, { push: (kind, fields, bytes) => events.push({ frame: m.frame, kind, fields, data: Uint8Array.from(bytes ?? []) }) });
  const page = new HzPanelObserver();
  for (let i = 0; i < 120 && !events.some((e) => e.kind === ART_MAP_EVENT); i++) {
    m.runFrame();
    w.afterFrame();
  }
  const pic = events.map(artPictureFromEvent).find((p) => p);
  assert.ok(pic, "a picture within two seconds");
  const decoded = decodeArtMap(pic.bytes)!;
  assert.equal(decoded.width, WORLD);
  assert.equal(decoded.height, WORLD);
  // More than one tile: a real map, not a blank screen.
  assert.ok(decoded.tileCount > 100, `${decoded.tileCount} tiles`);
  page.take(m.frame, m.ram, events);
  const v = page.views();
  assert.equal(v.art.on, true);
  assert.equal(v.art.key, pic.key);
});

test("the Tweaks, by buttons from power-on: player one starts with twice the money and earns twice as fast; the other side is unchanged", {
  skip: !rom ? "no Herzog Zwei ROM" : false,
}, () => {
  const money = (m: Genesis, side: 0 | 1) => u16(m.ram, MECHS[side] + 0x54);
  const run = (tweaked: boolean) => {
    const copy = rom!.slice();
    if (tweaked) for (const p of [MORE_MONEY, MORE_INCOME]) writePatch(copy, p, true);
    const m = new Genesis(copy, { sound: true });
    startBattle(new Driver(m));
    const start = [money(m, 0), money(m, 1)];
    new Driver(m).idle(600);
    return { start, gained: [money(m, 0) - start[0], money(m, 1) - start[1]] };
  };
  const plain = run(false);
  const tweaked = run(true);
  assert.deepEqual(plain.start, [1000, 1000]);
  assert.deepEqual(tweaked.start, [2000, 1000]);
  assert.ok(plain.gained[0] > 0);
  assert.equal(tweaked.gained[0], plain.gained[0] * 2);
});
