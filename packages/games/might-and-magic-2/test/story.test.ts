// Might and Magic II: the journal, the Last time card, the quest log, following the fight on the page
// host, and the Tweaks. Made-up work RAM and made-up text, except the last tests, which (with a ROM in
// the library, found by library.ts, and the saved states in local/states/might-and-magic-2 or
// $MM2_STATES; skipped without them) play the game by buttons.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { patchFits, patchValid } from "../../../machine/src/patch.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { FASTER_MESSAGES, FREE_CARTOGRAPHER, HOUSE_RULES, NO_NATURAL_AGING, SUM_END, SUM_WANTED, balanced } from "../houserules.ts";
import { PARTY, RECORD_BYTES, partySkills, partyView, routeTo, skillsIn } from "../panels.ts";
import {
  AWAY_MS,
  JOURNAL_FILE,
  JOURNAL_MOST,
  Journal,
  LAST_TIME_FILE,
  awayText,
  journalView,
  lastTimeFrom,
  messageOf,
  recapView,
} from "../story.ts";
import { QUEST_GROUPS, QUEST_STEPS, questLevel, questView, stepDone, stepState } from "../quests.ts";
import { EAGLE_EYE, HIRELING_FLAGS, TEMPLE_DONATIONS, WIZARD_EYE, flagSet } from "../flags.ts";
import { HIRELINGS } from "../town.ts";
import type { QuestFacts } from "../quests.ts";
import { Companion, ORIGINAL, settingsFrom } from "../views.ts";
import { SCENE_PANEL, followScene, inFight } from "../companion/pagepanels.ts";
import type { SceneFollow } from "../companion/pagepanels.ts";
import type { PageViews } from "../views.ts";
import { localPath } from "../../shared/localdata.ts";

/** A made-up snapshot: one member on a square of an area, day 5 of the year 900, and a message. */
function ram(area: number, x: number, y: number, message = "", member: { hp?: number; age?: number; item?: number } = {}): Uint8Array {
  const r = new Uint8Array(0x10000);
  r[0xf3a2] = area;
  r[0xf3a4] = x;
  r[0xf3a6] = y;
  r[0xf3b4] = "N".charCodeAt(0);
  r.fill(0x55, 0xf422, 0xf422 + 256);
  const name = "Tester";
  r[PARTY] = name.length;
  for (let i = 0; i < name.length; i++) r[PARTY + 1 + i] = name.charCodeAt(i);
  r[PARTY + 0x26] = member.age ?? 18;
  r[PARTY + 0x3f] = member.item ?? 0;
  r[PARTY + 0x63] = member.hp ?? 12;
  r[PARTY + 0x65] = 12;
  r[PARTY + RECORD_BYTES] = 0;
  r[0xfea5] = 9;
  r[0xfe7c + 19] = 5;
  r[0xfe90 + 18] = 0x03;
  r[0xfe90 + 19] = 0x84;
  const bytes = [...message].map((c) => (c === "\n" ? 10 : c === "<" ? 0xd2 : c === ">" ? 0xd3 : c.charCodeAt(0)));
  r[0xf19e] = bytes.length;
  r.set(bytes, 0xf19f);
  return r;
}

test("the message is read from its length and letters; quote marks and the signpost's arrow become ours", () => {
  assert.equal(messageOf(ram(0, 0, 0, "")), "");
  assert.equal(messageOf(ram(0, 0, 0, "<Made up words\nover two lines.>")), '"Made up words over two lines."');
  assert.equal(messageOf(ram(0, 0, 0, "] A made-up place")), "← A made-up place");
  // The letters past the length are an older message: not read.
  const r = ram(0, 0, 0, "Longer old text");
  r[0xf19e] = 6;
  assert.equal(messageOf(r), "Longer");
});

test("the journal keeps each message once, with its square and day; a search and this area find it", () => {
  const j = new Journal();
  j.observe(ram(11, 7, 4, "First made-up line"), 1000);
  j.observe(ram(11, 7, 4, "First made-up line"), 1100);
  assert.equal(j.entries.length, 1, "the same message on the next snapshot is the same line");
  j.observe(ram(11, 7, 5, ""), 1200);
  j.observe(ram(11, 7, 7, "A second line"), 1300);
  j.observe(ram(0, 3, 3, "A town line"), 1400);
  assert.deepEqual(
    j.entries.map((e) => [e.text, e.area, e.x, e.y, e.day, e.year]),
    [
      ["First made-up line", 11, 7, 4, 5, 900],
      ["A second line", 11, 7, 7, 5, 900],
      ["A town line", 0, 3, 3, 5, 900],
    ],
  );
  assert.ok(j.shownAt(11, 7, 7) && !j.shownAt(11, 7, 6));
  assert.ok(j.centuries.has(9));
  const all = journalView(j, "all", "", 11);
  assert.deepEqual(
    all.lines.map((l) => l.text),
    ["A town line", "A second line", "First made-up line"],
    "newest first",
  );
  assert.equal(all.lines[1].where, "Sector C2, 7,7");
  assert.equal(all.lines[1].when, "Day 5, 900");
  assert.deepEqual(
    journalView(j, "area", "", 11).lines.map((l) => l.text),
    ["A second line", "First made-up line"],
  );
  assert.deepEqual(
    journalView(j, "all", "second", null).lines.map((l) => l.text),
    ["A second line"],
  );
  assert.deepEqual(
    journalView(j, "all", "middlegate", null).lines.map((l) => l.text),
    ["A town line"],
    "the place's name is searched too",
  );
  // Kept and read back; a page opened again finds the last message still in the buffer and does not keep it twice.
  const again = new Journal();
  again.load(JSON.parse(JSON.stringify(j.save())));
  again.observe(ram(0, 3, 3, "A town line"), 2000);
  assert.equal(again.entries.length, 3);
  again.load({ entries: [{ text: 5 }], centuries: ["x"] });
  assert.equal(again.entries.length, 0, "a record of the wrong shape is left out");
});

test("the journal keeps at most its limit, the oldest going first", () => {
  const j = new Journal();
  for (let i = 0; i < JOURNAL_MOST + 3; i++) j.observe(ram(0, i % 16, 0, `Line ${i}`), i);
  assert.equal(j.entries.length, JOURNAL_MOST);
  assert.equal(j.entries[0].text, "Line 3");
});

test("Last time: nothing within the hour; after it, where, when, who is hurt or old, and the last lines", () => {
  const j = new Journal();
  j.observe(ram(11, 7, 4, "One"), 10);
  j.observe(ram(11, 7, 7, "Two"), 20);
  const last = lastTimeFrom({
    at: 1000,
    area: 11,
    x: 7,
    y: 7,
    day: 5,
    year: 900,
    party: [
      { name: "Ann", hp: 3, hpMax: 12, condition: "Good", age: 18 },
      { name: "Bob", hp: 0, hpMax: 9, condition: "Unconscious", age: 72 },
    ],
  });
  assert.equal(recapView(last, j, 1000 + AWAY_MS - 1).on, false);
  const card = recapView(last, j, 1000 + 3 * AWAY_MS);
  assert.equal(card.on, true);
  assert.equal(card.away, "3 hours");
  assert.equal(card.where, "Sector C2, square 7, 7");
  assert.equal(card.when, "Day 5, year 900");
  assert.deepEqual(card.hurt, ["Ann: 3 of 12 hit points", "Bob: Unconscious, 0 of 9 hit points"]);
  assert.deepEqual(card.old, ["Bob is 72"]);
  assert.deepEqual(
    card.lines.map((l) => l.text),
    ["One", "Two"],
  );
  assert.equal(lastTimeFrom({ at: "x" }), null);
  assert.equal(recapView(null, j, 1e15).on, false);
  assert.deepEqual(
    [awayText(AWAY_MS), awayText(30 * AWAY_MS), awayText(24 * 5 * AWAY_MS), awayText(24 * 30 * AWAY_MS)],
    ["about an hour", "30 hours", "5 days", "4 weeks"],
  );
});

test("the companion keeps the journal and where the party was, and draws the card in the next session after an hour", () => {
  let clock = 1_000_000;
  const kept: Record<string, unknown> = {};
  const keep = (name: string, value: unknown) => (kept[name] = JSON.parse(JSON.stringify(value)));
  const c = new Companion(null, {}, () => clock);
  assert.equal(c.views(ORIGINAL).recap.on, false, "no record of last time: no card");
  c.observe(ram(11, 7, 4, "A made-up greeting", { hp: 5 }));
  c.flush(keep);
  assert.ok(kept[JOURNAL_FILE], "the journal is kept when it gains a line");
  assert.equal(kept[LAST_TIME_FILE], undefined, "where the party is waits a minute into play");
  clock += 61_000;
  c.observe(ram(11, 7, 5, "A made-up greeting", { hp: 5 }));
  c.flush(keep);
  assert.equal((kept[LAST_TIME_FILE] as { y: number } | undefined)?.y, 5);
  const v = c.views(ORIGINAL);
  assert.equal(v.journal.total, 1);
  const next = new Companion(null, kept, () => clock + 2 * AWAY_MS);
  const card = next.views(ORIGINAL).recap;
  assert.equal(card.on, true);
  assert.deepEqual(card.hurt, ["Tester: 5 of 12 hit points"]);
  assert.deepEqual(
    card.lines.map((l) => l.text),
    ["A made-up greeting"],
  );
});

test("the settings for the journal and the quest log start as asked (quests at Seen) and take only known values", () => {
  assert.deepEqual([ORIGINAL.quests, ORIGINAL.journal, ORIGINAL.search], ["seen", "all", ""]);
  assert.deepEqual(settingsFrom({ quests: "full", journal: "area", search: "  two   words " }), {
    ...ORIGINAL,
    quests: "full",
    journal: "area",
    search: "two words",
  });
  assert.deepEqual(settingsFrom({ quests: "off", journal: 3, search: 7 }), ORIGINAL);
  assert.equal(questLevel("hints"), "hints");
  assert.equal(settingsFrom({ search: "x".repeat(99) }).search.length, 40);
});

test("the quest log: every step is in a group and well formed; Seen, Hints and Full show what they should", () => {
  for (const s of QUEST_STEPS) {
    assert.ok(QUEST_GROUPS.includes(s.group), s.what);
    assert.ok(s.area >= 0 && s.area < 60, s.what);
    assert.ok(s.what.length > 10 && s.hint.length > 5, s.what);
    if (s.tick.kind === "square") assert.ok(s.x !== undefined && s.y !== undefined, s.what);
    if (s.x !== undefined) assert.ok(s.x >= 0 && s.x < 16 && s.y! >= 0 && s.y! < 16, s.what);
  }
  for (const g of QUEST_GROUPS)
    assert.ok(
      QUEST_STEPS.some((s) => s.group === g),
      g,
    );
  const nothing: QuestFacts = { shownAt: () => false, near: () => false, visited: () => false, century: () => false, carries: () => false };
  assert.equal(questView("seen", nothing).groups.length, 0, "Seen shows nothing before anything is met");
  const hints = questView("hints", nothing);
  assert.equal(
    hints.groups.reduce((n, g) => n + g.lines.length, 0),
    QUEST_STEPS.length,
  );
  assert.ok(
    hints.groups.every((g) => g.lines.every((l) => l.hint && l.where === "")),
    "hints name no square",
  );
  const full = questView("full", nothing);
  assert.ok(full.groups.flatMap((g) => g.lines).every((l) => !l.hint && !l.done));
  assert.equal(full.done, 0);
});

test("a quest step is ticked by the journal on its square, an item carried, an area entered or a century visited", () => {
  const step = (pred: (s: (typeof QUEST_STEPS)[number]) => boolean) => QUEST_STEPS.find(pred)!;
  const peabody = step((s) => s.what.includes("Lord Peabody asks"));
  const disc = step((s) => s.tick.kind === "item" && s.tick.name === "Fire Disc");
  const air = step((s) => s.tick.kind === "area" && s.area === 41);
  const past = step((s) => s.tick.kind === "century" && s.tick.hundreds === 6);
  const sheltem = step((s) => s.tick.kind === "none");
  const facts: QuestFacts = {
    shownAt: (a, x, y) => a === peabody.area && x === peabody.x && y === peabody.y,
    near: () => false,
    visited: (a) => a === 41,
    century: (h) => h === 6,
    carries: (name) => name === "Fire Disc",
  };
  for (const s of [peabody, disc, air, past]) assert.equal(stepDone(s, facts), true, s.what);
  assert.equal(stepDone(sheltem, facts), null, "a step the companion cannot see is never ticked");
  const seen = questView("seen", facts);
  assert.equal(seen.done, 4);
  assert.deepEqual(seen.groups.flatMap((g) => g.lines).filter((l) => l.done).length, 4, "Seen shows the steps done");
  assert.equal(stepDone(disc, { ...facts, carries: () => null }), null, "no item names (no ROM): cannot tell");
});

test('the game\'s own flags tick steps "from the game"; a clear flag leaves the step to its sign', () => {
  // The hireling flags follow the roster order: Nakazawa 15, Sherman 16.
  assert.deepEqual([HIRELINGS[15].name, HIRELINGS[16].name], ["Nakazawa", "Sherman"]);
  const r = new Uint8Array(0x10000);
  assert.equal(flagSet(r, { kind: "temple", town: 1 }), false);
  r[TEMPLE_DONATIONS] = 2;
  r[HIRELING_FLAGS + 16] = 1;
  assert.deepEqual(
    [
      flagSet(r, { kind: "temple", town: 1 }),
      flagSet(r, { kind: "temple", town: 0 }),
      flagSet(r, { kind: "hireling", index: 16 }),
      flagSet(r, { kind: "hireling", index: 15 }),
    ],
    [true, false, true, false],
  );
  const donation = QUEST_STEPS.find((s) => s.flag?.kind === "temple")!;
  const sherman = QUEST_STEPS.find((s) => s.flag?.kind === "hireling")!;
  assert.deepEqual([donation.area, donation.flag], [1, { kind: "temple", town: 1 }]);
  assert.deepEqual([sherman.area, sherman.x, sherman.y, sherman.flag], [16, 10, 1, { kind: "hireling", index: 16 }]);
  const base: QuestFacts = { shownAt: () => false, near: () => false, visited: () => false, century: () => false, carries: () => false };
  const fromRam = (ram: Uint8Array | null): QuestFacts => ({ ...base, flag: (f) => (ram ? flagSet(ram, f) : null) });
  assert.deepEqual(stepState(donation, fromRam(r)), { done: true, source: "game" });
  assert.deepEqual(stepState(sherman, fromRam(r)), { done: true, source: "game" });
  assert.deepEqual(
    stepState(donation, fromRam(new Uint8Array(0x10000))),
    { done: false, source: "" },
    "flag clear, no sign: not done (but tracked)",
  );
  assert.deepEqual(stepState(donation, fromRam(null)), { done: null, source: "" }, "no party on screen: cannot tell");
  const journalOnly = {
    ...fromRam(new Uint8Array(0x10000)),
    shownAt: (a: number, x: number, y: number) => a === 16 && x === 10 && y === 1,
  };
  assert.deepEqual(stepState(sherman, journalOnly), { done: true, source: "signs" }, "the journal still ticks it when the flag is clear");
  const v = questView("full", fromRam(r));
  assert.deepEqual([v.done, v.fromGame], [2, 2]);
  const lines = v.groups.flatMap((g) => g.lines).filter((l) => l.done);
  assert.deepEqual(
    lines.map((l) => l.source),
    ["game", "game"],
  );
});

test("the quest log finds an item by the ROM's name in what a member carries", () => {
  const c = new Companion(null, {});
  c.observe(ram(0, 0, 0, "", { item: 5 }));
  assert.equal(c.carries("Anything"), null, "without the ROM's tables the names are not known");
});

test("on the page host the surface follows the game: Fight in a fight, then back to the panel the player had", () => {
  const s: SceneFollow = { scene: "walking", pending: null, back: null, moved: false };
  assert.equal(followScene(s, "walking", false, "map"), null, "no change, nothing asked");
  assert.equal(followScene(s, "battle", true, "map"), "fight", "a fight starts: Fight is asked for");
  s.pending = null; // drawn
  assert.equal(followScene(s, "battle", true, "fight"), null, "and nothing more while it lasts");
  assert.equal(followScene(s, "walking", false, "fight"), "map", "it ends: back to the panel the player had");
  s.pending = null;
  // On Party when a fight starts: Party comes back afterwards.
  assert.equal(followScene(s, "battle", true, "party"), "fight");
  s.pending = null;
  assert.equal(followScene(s, "walking", false, "fight"), "party");
  s.pending = null;
  // The player picks another panel during the fight: it is left alone afterwards.
  assert.equal(followScene(s, "battle", true, "map"), "fight");
  s.pending = null;
  assert.equal(followScene(s, "walking", false, "world"), null);
  // Foe details off: the fight does not move the surface, nor does its end.
  assert.equal(followScene(s, "battle", false, "world"), null);
  assert.equal(followScene(s, "walking", false, "world"), null);
  // A town's service, a rest, and walking again.
  assert.equal(followScene(s, "town", false, "world"), "place");
  s.pending = null;
  assert.equal(followScene(s, "rest", false, "place"), "party");
  s.pending = null;
  assert.equal(followScene(s, "walking", false, "party"), "map");
  assert.equal(followScene(s, "walking", false, "party"), "map", "asked for until it is drawn");
  assert.equal(followScene(s, "none", false, "party"), null, "a menu or the title asks for nothing");
  assert.deepEqual(SCENE_PANEL, { none: null, walking: "map", town: "place", battle: "fight", rest: "party" });
  const views = (on: boolean, state: string) => ({ battle: { on, state } }) as unknown as PageViews;
  assert.equal(inFight(views(true, "fight")), true);
  assert.equal(inFight(views(true, "meeting")), true);
  assert.equal(inFight(views(true, "none")), false);
  assert.equal(inFight(views(false, "fight")), false, "Foe details off: the panel does not move (as on the Node host)");
});

test("a member's two skills are the halves of one byte, in the game's own order of names", () => {
  assert.deepEqual(skillsIn(0x00), []);
  assert.deepEqual(skillsIn(0x03), [3]);
  assert.deepEqual(skillsIn(0xd3), [3, 13]);
  const r = ram(0, 0, 0);
  r[PARTY + 0x55] = 0xd3;
  assert.deepEqual(partyView(r)[0].skills, ["Cartographer", "Pathfinder"]);
  assert.deepEqual(partySkills(r)[0].skills, [3, 13]);
});

const found = findGames().find((g) => g.known.game.id === "might-and-magic-2");
const STATES = process.env.MM2_STATES ?? localPath("states/might-and-magic-2");
const state = (name: string) => (existsSync(join(STATES, name)) ? join(STATES, name) : null);

/** The game's own start-up check: longs from 0 to $BFC27, leaving out the long at $18C. */
function romSum(rom: Uint8Array): number {
  let s = 0;
  for (let a = 0; a < SUM_END; a += 4)
    if (a !== 0x18c) s = (s + ((rom[a] << 24) | (rom[a + 1] << 16) | (rom[a + 2] << 8) | rom[a + 3])) >>> 0;
  return s;
}

test("the module has three Tweaks, each off by default and well formed, each balancing its own long", () => {
  assert.deepEqual(
    game.houseRules!.map((r) => r.id),
    ["free-cartographer", "no-natural-aging", "faster-messages"],
  );
  assert.equal(game.houseRules, HOUSE_RULES);
  for (const r of HOUSE_RULES) assert.ok(patchValid(r.patch, 0xc0000), r.id);
  assert.deepEqual(
    [FREE_CARTOGRAPHER, NO_NATURAL_AGING, FASTER_MESSAGES].map((p) => p.edits.at(-1)!.at),
    [0xc0, 0xc4, 0xc8],
  );
  const rom = new Uint8Array(0xc0000);
  rom.set([1, 2, 3], 0x1001);
  const before = romSum(rom);
  const p = balanced("t", [{ at: 0x1001, expect: [1, 2, 3], put: [9, 8, 7] }], 0xcc);
  for (const e of p.edits) rom.set(e.put, e.at);
  assert.equal(romSum(rom), before);
});

test("the Tweaks fit a ROM in the library and keep its start-up sum, alone and together", {
  skip: found ? false : "no Might and Magic ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  assert.equal(romSum(rom), SUM_WANTED);
  for (const r of HOUSE_RULES) {
    assert.ok(patchFits(rom, r.patch), r.id);
    const one = rom.slice();
    for (const e of r.patch.edits) one.set(e.put, e.at);
    assert.equal(romSum(one), SUM_WANTED, r.id);
  }
  for (const r of HOUSE_RULES) for (const e of r.patch.edits) rom.set(e.put, e.at);
  assert.equal(romSum(rom), SUM_WANTED);
});

function machine(rom: Uint8Array, statePath: string | null): Genesis {
  const m = new Genesis(rom, { render: false, sound: false, cartridge: readCartridge(rom, game.cartridge) });
  if (statePath) m.restore(decodeState(new Uint8Array(readFileSync(statePath))) as MachineState);
  return m;
}
const press = (m: Genesis, button: string, hold = 4, after = 30, each?: () => void) => {
  for (let f = 0; f < hold + after; f++) {
    m.setButtons(0, f < hold ? buttonMask(button) : 0);
    m.runFrame();
    each?.();
  }
};

test("buttons only: a step onto C2 7,4 puts the greeting in the journal, with its square", {
  skip: found && state("c2-outside-middlegate.state") ? false : "no ROM or no saved state",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = machine(rom, state("c2-outside-middlegate.state"));
  const c = new Companion(rom, {}, () => 0);
  const look = () => m.frame % 4 === 0 && c.observe(m.ram.slice());
  press(m, "Up", 4, 40, look);
  press(m, "C", 4, 40, look);
  press(m, "C", 4, 40, look);
  for (let i = 0; i < 3; i++) press(m, "Up", 4, 40, look);
  const lines = c.journal.entries;
  assert.equal(lines.length, 2);
  assert.deepEqual([lines[0].area, lines[0].x, lines[0].y, lines[0].day, lines[0].year], [11, 7, 4, 1, 900]);
  assert.ok(lines[0].text.length > 100, "the whole greeting, every line of the box");
  assert.deepEqual([lines[1].area, lines[1].x, lines[1].y], [11, 7, 7], "the signpost three squares on");
  assert.match(lines[1].text, /^← /);
});

test("faster messages: the game's Delay 1 keeps a message 45 frames, and 22 with the Tweak", {
  skip: found && state("c2-pit-fight.state") ? false : "no ROM or no saved state",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const delays: number[] = [];
  for (const tweak of [false, true]) {
    const m = machine(rom, state("c2-pit-fight.state"));
    if (tweak) assert.equal(m.applyPatch(FASTER_MESSAGES), "done");
    press(m, "", 0, 10);
    // The fight's menu: Controls (six below Cast), then Delay (two down), then 1.
    for (let i = 0; i < 6; i++) press(m, "Down", 4, 12);
    press(m, "C");
    press(m, "Down", 4, 12);
    press(m, "Down", 4, 12);
    press(m, "C");
    press(m, "C");
    delays.push(m.ram[0xfe45]);
  }
  assert.deepEqual(delays, [45, 22]);
});

test("free Cartographer from power-on: a new party with no skill fills the game's own Auto-Map only with the Tweak", {
  skip: found ? false : "no Might and Magic ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const marked: number[] = [];
  for (const tweak of [false, true]) {
    const m = machine(rom, null);
    // On before power-on, so the game's start-up check runs over the changed ROM.
    if (tweak) assert.equal(m.applyPatch(FREE_CARTOGRAPHER), "done");
    press(m, "", 0, 900);
    for (let i = 0; i < 12; i++) press(m, i % 2 ? "C" : "Start", 4, 120);
    for (let i = 0; i < 20; i++) {
      press(m, "", 0, 120);
      press(m, "C", 4, 60);
    }
    // The inn: tick the other five members, then Leave the Inn.
    for (let i = 0; i < 5; i++) {
      press(m, "Down", 4, 20);
      press(m, "C", 4, 40);
    }
    press(m, "B", 4, 40);
    for (let i = 0; i < 4; i++) press(m, "Down", 4, 20);
    press(m, "C", 4, 120);
    const party = partyView(m.ram);
    assert.equal(party.length, 6);
    assert.ok(
      party.every((p) => p.skills.length === 0),
      "nobody has a skill",
    );
    assert.deepEqual([m.ram[0xf3a2], m.ram[0xf3a4], m.ram[0xf3a6]], [0, 7, 3], "in Middlegate at the inn's door");
    // North along the street: 7,4 (a greeting to close) and on to 7,6.
    press(m, "", 0, 120);
    press(m, "Up", 4, 40);
    press(m, "C", 4, 40);
    press(m, "C", 4, 40);
    press(m, "Up", 4, 40);
    press(m, "Up", 4, 40);
    marked.push(Array.from(m.ram.subarray(0xf642, 0xf662)).reduce((n, b) => n + [...b.toString(2)].filter((c) => c === "1").length, 0));
  }
  assert.equal(marked[0], 0, "the original game records nothing without the skill");
  assert.ok(marked[1] >= 3, `with the Tweak the squares walked are recorded (${marked[1]})`);
});

test("buttons only: a donation at Middlegate's temple sets the game's own temple flag; its fountain the Eagle and Wizard Eye counts", {
  skip: found && state("middlegate-cartographer.state") ? false : "no ROM or no saved state",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const walk = (m: Genesis, x: number, y: number) => {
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
    press(m, "", 0, 60);
  };
  // The temple at 7,7: Yes, Gather Gold (left column), then Donation (100 gold) on the right.
  const m = machine(rom, state("middlegate-cartographer.state"));
  press(m, "", 0, 5);
  const block = () => Array.from(m.ram.subarray(0xfe20, 0xfe40));
  const before = block();
  assert.equal(flagSet(m.ram, { kind: "temple", town: 0 }), false);
  walk(m, 7, 7);
  for (const b of ["C", "Left", "C", "Right"]) press(m, b, 4, b === "C" ? 90 : 60);
  const gold = partyView(m.ram)[0].gold;
  press(m, "C", 4, 90);
  assert.equal(partyView(m.ram)[0].gold, gold - 100, "the donation was taken");
  assert.equal(m.ram[TEMPLE_DONATIONS], 1, "Middlegate's bit");
  assert.ok(flagSet(m.ram, { kind: "temple", town: 0 }) && !flagSet(m.ram, { kind: "temple", town: 1 }));
  const after = block();
  assert.deepEqual(
    after.map((b, i) => (b !== before[i] ? 0xfe20 + i : -1)).filter((a) => a >= 0),
    [TEMPLE_DONATIONS],
    "nothing else in the flag block moved",
  );
  // The fountain at 8,4 (facing south): Yes sets both counts to 50.
  const f = machine(rom, state("middlegate-cartographer.state"));
  press(f, "", 0, 5);
  walk(f, 8, 4);
  assert.equal(String.fromCharCode(f.ram[0xf3b4]), "S");
  press(f, "C", 4, 90);
  assert.deepEqual([f.ram[EAGLE_EYE], f.ram[WIZARD_EYE]], [50, 50]);
});
