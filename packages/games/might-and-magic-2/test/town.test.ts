// Might and Magic II: the spell book, the hireling roster, the town board with the
// blacksmith's lists, the scene and the panel surface following it. Made-up work RAM for the
// rules; a ROM in the library and saved states (local/states/might-and-magic-2 or $MM2_STATES; skipped
// without them) for what was measured, with buttons only.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { PARTY, RECORD_BYTES, partyView, routeTo, spellBits } from "../panels.ts";
import { SERVICES, bansOf, isTown, serviceAt } from "../places.ts";
import { CLERIC, SORCERER, casterOf, highestLevel, notHere, spCost, spellBookView, spellLevel, spellNames } from "../spells.ts";
import { HIRELINGS, HireRecord, hireLevel, hireView, nameKey, sceneOf, shopLists, townView } from "../town.ts";
import { Companion, ORIGINAL, settingsFrom } from "../views.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import type { PageViews } from "../views.ts";
import { localPath } from "../../shared/localdata.ts";

/** A made-up snapshot: one member of a class and level, knowing some spells, on a square of an area. */
function ram(
  area: number,
  x: number,
  y: number,
  member: { job?: number; level?: number; spells?: number[]; sp?: number; gems?: number; name?: string } = {},
): Uint8Array {
  const r = new Uint8Array(0x10000);
  r[0xf3a2] = area;
  r[0xf3a4] = x;
  r[0xf3a6] = y;
  r[0xf3b4] = "N".charCodeAt(0);
  r.fill(0x55, 0xf422, 0xf422 + 256);
  r[0xcb91] = 3;
  const name = member.name ?? "Tester";
  r[PARTY] = name.length;
  for (let i = 0; i < name.length; i++) r[PARTY + 1 + i] = name.charCodeAt(i);
  r[PARTY + 0x14] = member.job ?? 4;
  r[PARTY + 0x10] = 1;
  r[PARTY + 0x25] = member.level ?? 1;
  for (const s of member.spells ?? []) r[PARTY + 0x56 + (s >> 3)] |= 0x80 >> (s & 7);
  r[PARTY + 0x5d] = member.sp ?? 5;
  r[PARTY + 0x61] = member.gems ?? 0;
  r[PARTY + 0x63] = 10;
  r[PARTY + 0x65] = 10;
  r[PARTY + RECORD_BYTES] = 0;
  return r;
}

test("the party record: class at +$14, inn at +$10, gems at +$60, 48 spell bits from +$56", () => {
  const r = ram(0, 1, 1, { job: 3, level: 5, spells: [0, 7, 47], gems: 30 });
  const [m] = partyView(r);
  assert.deepEqual([m.job, m.jobNumber, m.inn, m.gems, m.spells], ["Cleric", 3, 0, 30, [0, 7, 47]]);
  assert.deepEqual(spellBits(new Uint8Array([0x5c, 0, 0, 0, 0, 1])), [1, 3, 4, 5, 47]);
});

test("the spell lists: 48 a class, as many a level as the game's menu, and the levels each class may cast", () => {
  for (const list of [SORCERER, CLERIC]) {
    assert.equal(list.length, 48);
    const perLevel = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => list.filter((s) => s.level === n).length);
    assert.deepEqual(perLevel, [7, 7, 6, 6, 5, 5, 4, 4, 4]);
    for (let i = 1; i < list.length; i++) assert.ok(list[i].level >= list[i - 1].level, "in level order");
  }
  assert.deepEqual(
    [casterOf(4)?.list, casterOf(3)?.list, casterOf(1)?.list, casterOf(2)?.list, casterOf(0), casterOf(5)],
    ["sorcerer", "cleric", "cleric", "sorcerer", null, null],
  );
  assert.deepEqual(
    [1, 2, 3, 9, 17, 30].map((l) => highestLevel(4, l)),
    [1, 1, 2, 5, 9, 9],
  );
  assert.deepEqual(
    [1, 6, 7, 9, 19, 30].map((l) => highestLevel(1, l)),
    [0, 0, 1, 2, 7, 7],
    "a paladin from level 7, never above spell level 7",
  );
  assert.deepEqual(spCost(SORCERER[2], 6), { points: 6, text: "6" }, "one point a level");
  assert.equal(spCost(SORCERER[42], 20).text, "8 + 1 a foe");
  assert.equal(spellLevel("where"), "where");
  assert.equal(spellLevel("everything"), "off");
});

test("usable here: in or out of a fight, indoors or out, and the map's bans", () => {
  const here = (area: number, fighting: boolean) => ({ area, fighting, bans: bansOf(area) });
  assert.equal(notHere(SORCERER[3], here(0, false)), "only in a fight");
  assert.equal(notHere(SORCERER[3], here(0, true)), "");
  assert.equal(notHere(SORCERER[1], here(0, true)), "not in a fight");
  assert.equal(notHere(SORCERER[7], here(0, false)), "only outdoors", "a spell for outdoors in a town");
  assert.equal(notHere(SORCERER[7], here(11, false)), "");
  assert.equal(notHere(SORCERER[19], here(11, false)), "only indoors");
  assert.equal(notHere(SORCERER[30], here(17, false)), "", "Teleport in the cavern under Middlegate");
  assert.equal(notHere(SORCERER[30], here(23, false)), "this place forbids it");
  assert.equal(notHere(CLERIC[24], here(53, false)), "this place forbids it", "Surface");
  assert.deepEqual(bansOf(0), { teleport: false, etherealize: false, surface: false });
});

test("the spell book: off as the original game; the spells known; and where the others are sold", () => {
  const names = Array.from({ length: 96 }, (_, i) => `S${i}`);
  const party = partyView(ram(0, 1, 1, { job: 4, level: 3, spells: [1, 3, 14], sp: 2 }));
  const here = { area: 0, fighting: false, bans: bansOf(0) };
  assert.equal(spellBookView(names, party, here, "off").on, false);
  const v = spellBookView(names, party, here, "known");
  assert.equal(v.casters.length, 1);
  const c = v.casters[0];
  assert.equal(c.highest, 2);
  assert.deepEqual(
    c.known.map((l) => [l.name, l.level, l.number, l.usable, l.levelOk]),
    [
      ["S1", 1, 2, true, true],
      ["S3", 1, 4, false, true],
      ["S14", 3, 1, false, false],
    ],
  );
  assert.equal(c.known[2].note, "needs level 5");
  assert.deepEqual(c.unknown, [], "no list of the others unless asked");
  const where = spellBookView(names, party, here, "where").casters[0].unknown;
  assert.ok(where.length > 0 && where.every((u) => u.level <= 3), "up to one level above what the member casts now");
  assert.ok(where.some((u) => u.name === "S0" && /Middlegate/.test(u.sold)));
  // A cleric's names are the second 48; nobody who casts: a line that says so.
  const cleric = spellBookView(names, partyView(ram(0, 1, 1, { job: 3, spells: [0] })), here, "known");
  assert.equal(cleric.casters[0].known[0].name, "S48");
  assert.equal(spellBookView(names, partyView(ram(0, 1, 1, { job: 0 })), here, "known").why, "Nobody in the party casts spells.");
});

test("the hireling roster: 24, met when in the party or named by the game; off, Met and All", () => {
  assert.equal(HIRELINGS.length, 24);
  assert.equal(new Set(HIRELINGS.map((h) => nameKey(h.name))).size, 24);
  assert.ok(HIRELINGS.every((h) => isTown(h.inn) && h.job >= 0 && h.job < 8 && h.level >= 1));
  const record = new HireRecord();
  record.seeText("Two prisoners: Drog and Sir Hyron.", 17, { day: 3, year: 900 });
  record.see("Mr Wizard", 22, 4, null);
  record.see("Nobody Special", 3, 0, null);
  assert.deepEqual([...record.met.keys()].sort(), ["drog", "mrwizard", "sirhyron"]);
  assert.equal(record.changed, true);
  const again = new HireRecord();
  again.load(JSON.parse(JSON.stringify(record.save())));
  assert.equal(again.met.size, 3);
  assert.equal(hireView(again, [], "off").on, false);
  const met = hireView(
    again,
    [
      { name: "Drog", level: 2, gold: 50 },
      { name: "Tester", level: 1, gold: 70 },
    ],
    "met",
  );
  assert.deepEqual(
    met.lines.map((l) => [l.name, l.level, l.inParty]),
    [
      ["Sir Hyron", 1, false],
      ["Drog", 2, true],
      ["Mr. Wizard", 22, false],
    ],
  );
  assert.deepEqual([met.hired, met.gold], [["Drog"], 120]);
  assert.match(met.pay, /not known/);
  const all = hireView(again, [], "all");
  assert.equal(all.lines.length, 24);
  assert.ok(
    all.lines.filter((l) => !l.met).every((l) => l.where.length > 0),
    "the ones not met say where they are found",
  );
  assert.equal(hireLevel("all"), "all");
  assert.equal(hireLevel("x"), "off");
});

test("the town board: off, Seen, Hints and Full, the party's square marked", () => {
  assert.ok(SERVICES.every((s) => isTown(s.area)));
  for (let t = 0; t < 5; t++)
    assert.ok(
      SERVICES.some((s) => s.area === t && s.kind === "inn"),
      `an inn in town ${t}`,
    );
  assert.equal(serviceAt(0, 4, 4)?.kind, "blacksmith");
  const near = (x: number, y: number) => x === 4 && y === 4; // the automap says "stood on or next to"
  const at = { x: 4, y: 4 };
  assert.equal(townView(-1, false, null, "full", near, null, null, [], false).on, false);
  assert.equal(townView(0, true, at, "off", near, null, null, [], false).on, false);
  const seen = townView(0, true, at, "seen", near, null, null, [], false);
  assert.deepEqual(
    seen.lines.map((l) => [l.kind, l.here]),
    [["blacksmith", true]],
    "only what the party stood next to",
  );
  const hints = townView(0, true, at, "hints", near, null, null, [], false);
  assert.ok(
    hints.lines.length > 5 && hints.lines.filter((l) => !l.seen).every((l) => l.x === undefined),
    "a nudge with no square for the rest",
  );
  const full = townView(0, true, at, "full", near, null, null, [], false);
  assert.equal(full.lines.length, SERVICES.filter((s) => s.area === 0).length);
  assert.match(full.shopWhy, /Item compare/, "the blacksmith's lists come with the Item compare");
});

test("the scene: a fight, a rest, a town's service, walking, or nothing", () => {
  assert.equal(sceneOf(null), "none");
  assert.equal(sceneOf(ram(11, 3, 3)), "walking");
  assert.equal(sceneOf(ram(0, 3, 3)), "walking", "a town square with no service");
  assert.equal(sceneOf(ram(0, 4, 4)), "town");
  const resting = ram(0, 3, 3);
  resting[0xcb91] = 0;
  assert.equal(sceneOf(resting), "rest");
  const fight = ram(11, 4, 4);
  fight[0xfe4a] = 1;
  fight[0xfdc2] = 24;
  fight[0xfe40] = 2;
  assert.equal(sceneOf(fight), "battle");
  const menu = ram(11, 3, 3);
  menu[0xf3b4] = 0;
  assert.equal(sceneOf(menu), "none");
  const c = new Companion(null, {}, () => 0);
  c.observe(ram(0, 4, 4));
  const v = c.views(ORIGINAL);
  assert.deepEqual(
    [v.scene, v.spells.on, v.hirelings.on, v.town.on, v.town.title],
    ["town", false, false, false, "Middlegate"],
    "every new view starts off, as the original game",
  );
  assert.deepEqual(settingsFrom({ spells: "known", hirelings: "met" }), { ...ORIGINAL, spells: "known", hirelings: "met" });
});

const found = findGames().find((g) => g.known.game.id === "might-and-magic-2");
const STATES = process.env.MM2_STATES ?? localPath("states/might-and-magic-2");
const state = (name: string) => (existsSync(join(STATES, name)) ? join(STATES, name) : null);
const rom = found ? new Uint8Array(readFileSync(found.path)) : null;

function machine(statePath: string): Genesis {
  const m = new Genesis(rom!, { render: false, sound: false, cartridge: readCartridge(rom!, game.cartridge) });
  m.restore(decodeState(new Uint8Array(readFileSync(statePath))) as MachineState);
  return m;
}
const press = (m: Genesis, button: string, hold = 4, after = 30) => {
  for (let f = 0; f < hold + after; f++) {
    m.setButtons(0, f < hold ? buttonMask(button) : 0);
    m.runFrame();
  }
};
/** Walks by the walls in work RAM to a square: turn, then forward. */
function walkTo(m: Genesis, x: number, y: number): void {
  const way = routeTo(Array.from(m.ram.subarray(0xf422, 0xf422 + 256)), { x: m.ram[0xf3a4], y: m.ram[0xf3a6] }, { x, y });
  assert.ok(way, "a way through the walls");
  let at = { x: m.ram[0xf3a4], y: m.ram[0xf3a6] };
  for (const s of way!) {
    const dir = s.y > at.y ? "N" : s.y < at.y ? "S" : s.x > at.x ? "E" : "W";
    for (let k = 0; k < 4 && String.fromCharCode(m.ram[0xf3b4]) !== dir; k++) {
      const d = ("NESW".indexOf(dir) - "NESW".indexOf(String.fromCharCode(m.ram[0xf3b4])) + 4) % 4;
      press(m, d === 3 ? "Left" : "Right", 4, 20);
    }
    press(m, "Up", 4, 30);
    at = s;
  }
}
const ALL = settingsFrom({ spells: "where", hirelings: "all", notes: "full", compare: "on", foes: "seen" });

test("from the ROM: the 96 spell names and the blacksmiths' lists", { skip: rom ? false : "no Might and Magic ROM found" }, () => {
  const names = spellNames(rom!);
  assert.equal(names?.length, 96);
  const c = new Companion(rom, {}, () => 0);
  assert.ok(c.tables && c.shop);
  // Middlegate's blacksmith showed six weapons at 8, 10, 15, 20, 15 and 30 gold.
  assert.deepEqual(c.shop![0][0], [4, 6, 7, 10, 12, 13]);
  assert.deepEqual(
    c.shop![0][0].map((i) => c.tables!.items[i].value),
    [8, 10, 15, 20, 15, 30],
  );
  assert.deepEqual(
    c.shop![0][1].map((i) => c.tables!.items[i].kind),
    ["shield", "armour", "armour", "armour", "armour", "helm"],
  );
  assert.equal(shopLists(new Uint8Array(0xc0000), c.tables), null, "another ROM: no lists");
});

test("buttons only: the starting party's classes, and the spells its two casters know", {
  skip: rom && state("middlegate-cartographer.state") ? false : "no ROM or no saved state",
}, () => {
  const m = machine(state("middlegate-cartographer.state")!);
  press(m, "", 0, 5);
  const party = partyView(m.ram);
  assert.deepEqual(
    party.map((p) => p.jobNumber),
    [0, 1, 2, 3, 4, 5],
  );
  assert.ok(
    party.every((p) => p.inn === 0),
    "every member waits at Middlegate's inn",
  );
  // The sorcerer lacks exactly the three level-1 spells Middlegate's guild sells.
  const sorcerer = party.find((p) => p.jobNumber === 4)!;
  const missing = [0, 1, 2, 3, 4, 5, 6].filter((i) => !sorcerer.spells.includes(i));
  assert.deepEqual(
    missing.map((i) => /Middlegate mage guild/.test(SORCERER[i].sold)),
    [true, true, true],
  );
  const c = new Companion(rom, {}, () => 0);
  c.observe(m.ram.slice());
  const book = c.views(ALL).spells;
  assert.deepEqual(
    book.casters.map((k) => [k.job, k.highest, k.known.length]),
    [
      ["Paladin", 0, 0],
      ["Archer", 0, 0],
      ["Cleric", 1, 6],
      ["Sorcerer", 1, 4],
    ],
  );
});

test("buttons only: the scene is walking, then the town at the blacksmith (its lists marked), then a rest", {
  skip: rom && state("middlegate-cartographer.state") ? false : "no ROM or no saved state",
}, () => {
  const m = machine(state("middlegate-cartographer.state")!);
  press(m, "", 0, 5);
  const c = new Companion(rom, {}, () => 0);
  const look = () => (c.observe(m.ram.slice()), c.views(ALL));
  assert.equal(look().scene, "walking");
  walkTo(m, 4, 4);
  press(m, "", 0, 30);
  const v = look();
  assert.equal(v.scene, "town");
  assert.equal(v.town.inside, true);
  assert.equal(v.town.shop?.at, true);
  assert.ok(v.town.lines.some((l) => l.here && l.kind === "blacksmith"));
  // Back out of the offer, then Rest from the menu: the rest is seen until its box is closed.
  press(m, "B", 4, 40);
  const fresh = machine(state("middlegate-cartographer.state")!);
  press(fresh, "", 0, 5);
  press(fresh, "C", 4, 60);
  press(fresh, "C", 4, 120);
  c.observe(fresh.ram.slice());
  assert.equal(c.views(ALL).scene, "rest");
  press(fresh, "C", 4, 60);
  press(fresh, "", 0, 60);
  c.observe(fresh.ram.slice());
  assert.equal(c.views(ALL).scene, "walking");
});

test("buttons only: the panel surface follows a walking state to the map and a fight to Fight", {
  skip: rom && state("c2-outside-middlegate.state") && state("c2-pit-fight.state") ? false : "no ROM or no saved state",
}, () => {
  const viewsOf = (name: string) => {
    const m = machine(state(name)!);
    press(m, "", 0, 5);
    const c = new Companion(rom, {}, () => 0);
    c.observe(m.ram.slice());
    return { ...c.views(ALL), settings: ALL } as PageViews;
  };
  const walking = viewsOf("c2-outside-middlegate.state");
  const fight = viewsOf("c2-pit-fight.state");
  assert.equal(walking.scene, "walking");
  assert.equal(fight.scene, "battle");
  assert.equal(pagePanels.follow!(walking), "map");
  assert.equal(pagePanels.follow!(fight), "fight");
  // In the fight the spell book marks the fight spells usable and the others not.
  assert.ok(
    fight.spells.casters.some((k) => k.known.some((l) => l.usable)) &&
      fight.spells.casters.some((k) => k.known.some((l) => !l.usable && l.note === "not in a fight")),
  );
});
