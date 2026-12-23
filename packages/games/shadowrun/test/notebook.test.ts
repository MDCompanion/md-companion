// The notebook of people (notebook.ts) and the names beside the map's gold squares (draw.ts,
// labelPlan): first from made-up memory and a made-up ROM; then, with a ROM in the library and the
// saved position sr_o2, the game's own debug menu (the Tweak) gives contacts by buttons only and
// the notebook names them. Skipped without them.

import { test } from "node:test";
import assert from "node:assert/strict";
import { buttonMask } from "../../../machine/src/genesis.ts";
import { DEBUG_MENU } from "../houserules.ts";
import {
  CLUES,
  CLUE_COUNT,
  CLUE_TEXTS,
  CONTACTS,
  CONTACT_CARDS,
  CONTACT_COUNT,
  CONTACT_NAMES,
  Notebook,
  clueNumbers,
  clues,
  contactBits,
  contactCards,
} from "../notebook.ts";
import { AreaTracker, NAME, RECORD, panelViews } from "../panels.ts";
import { shadowrunRom, startAt, stateFile } from "../bot/run.ts";
import { labelPlan } from "../companion/draw.ts";
import type { MapMark } from "../panels.ts";

/**
 * A made-up ROM with 13 contacts: "Person n" with a card "Person n / Role n / Sells a thing / for n$";
 * and 96 clues: "Clue n / line two", a blank line, "Second free- / spirit".
 */
function madeUpRom(): Uint8Array {
  const rom = new Uint8Array(0xd0000);
  let text = 0xc0000;
  const put = (s: number[]) => {
    const at = text;
    rom.set([...s, 0xff], at);
    text += s.length + 1;
    return at;
  };
  const bytes = (s: string) => [...s].map((c) => (c === "|" ? 0x80 : c.charCodeAt(0)));
  for (let n = 0; n < CONTACT_COUNT; n++) {
    const name = put(bytes(`Person ${n}`));
    const card = put(bytes(`Person ${n}||Role ${n}||Sells a thing|  for ${n}$|Knows a place`));
    for (const [table, at] of [
      [CONTACT_NAMES, name],
      [CONTACT_CARDS, card],
    ])
      rom.set([at >>> 24, (at >> 16) & 0xff, (at >> 8) & 0xff, at & 0xff], table + n * 4);
  }
  for (let n = 0; n < CLUE_COUNT; n++) {
    const at = put(bytes(`Clue ${n}|  line two||Second free-|spirit`));
    rom.set([at >>> 24, (at >> 16) & 0xff, (at >> 8) & 0xff, at & 0xff], CLUE_TEXTS + n * 4);
  }
  return rom;
}

function ram(bits: number): Uint8Array {
  const r = new Uint8Array(0x10000);
  r.set(
    [..."RUNNER    "].map((c) => c.charCodeAt(0)),
    RECORD + NAME,
  );
  r.set([0x80, 0, bits >> 8, bits & 0xff], CONTACTS); // a story flag in bit 31 is left out
  return r;
}

test("the contacts: bits 0 to 12 of $FFFC2C; the cards read from the ROM, a line that goes on joined", () => {
  const rom = madeUpRom();
  assert.equal(contactBits(ram(0x1c7f)), 0x1c7f);
  const cards = contactCards(rom);
  assert.equal(cards.length, 13);
  assert.deepEqual(cards[4], { n: 4, name: "Person 4", role: "Role 4", offers: ["Sells a thing for 4$", "Knows a place"] });
  assert.deepEqual(contactCards(new Uint8Array(0x100)), [], "no cards in a ROM that does not hold them");
});

test("Tips & Clues: 96 flags in three longs from $FFFC30; texts from the ROM in paragraphs", () => {
  const rom = madeUpRom();
  assert.deepEqual(clues(rom)[5], ["Clue 5 line two", "Second free-spirit"]);
  const r = ram(0);
  r.set([0, 0, 0, 2], CLUES); // clue 1
  r.set([0, 0, 0, 1], CLUES + 4); // clue 32
  r.set([0x80, 0, 0, 0], CLUES + 8); // clue 95
  assert.deepEqual(clueNumbers(r), [1, 32, 95]);
  assert.deepEqual(
    new Notebook().view(r, rom).clues.map((c) => c[0]),
    ["Clue 1 line two", "Clue 32 line two", "Clue 95 line two"],
  );
  assert.deepEqual(clues(new Uint8Array(0xd0000)), [], "no texts: none shown");
});

test("the notebook: held at the first look have no place; one gained later notes the place (the made-up ROM names no district); kept and read back", () => {
  const rom = madeUpRom();
  let t = 5000;
  const book = new Notebook(null, () => t++);
  const r = ram(0b1);
  book.observe(r, rom, 2, "Redmond Barrens");
  assert.deepEqual(
    book.view(r, rom).contacts.map((c) => [c.name, c.where, c.at]),
    [["Person 0", "", 0]],
  );
  r[CONTACTS + 3] = 0b101;
  book.observe(r, rom, 13, "Jump House");
  const v = book.view(r, rom);
  assert.deepEqual(
    v.contacts.map((c) => [c.name, c.where]),
    [
      ["Person 0", ""],
      ["Person 2", "Jump House"],
    ],
  );
  assert.equal(v.contacts[1].at, 5000);
  // Kept and read back: the note stays; a contact no longer held is not shown, and comes back with its note.
  const again = new Notebook(JSON.parse(JSON.stringify(book.record())));
  const fewer = ram(0b100);
  again.observe(fewer, rom, 2, "Redmond Barrens");
  assert.deepEqual(
    again.view(fewer, rom).contacts.map((c) => [c.name, c.where]),
    [["Person 2", "Jump House"]],
  );
  assert.equal(again.version, 0, "nothing new to keep");
});

test("the notebook: two or more at once, or any after a jump in time, are a load: no place, no time", () => {
  const rom = madeUpRom();
  const book = new Notebook(null, () => 7000);
  const r = ram(0b1);
  book.observe(r, rom, 2, "Redmond Barrens", 100);
  r[CONTACTS + 3] = 0b1111;
  book.observe(r, rom, 2, "Redmond Barrens", 104);
  assert.deepEqual(
    book.view(r, rom).contacts.map((c) => [c.name, c.where, c.at]),
    [
      ["Person 0", "", 0],
      ["Person 1", "", 0],
      ["Person 2", "", 0],
      ["Person 3", "", 0],
    ],
  );
  // One at a time, as the game gives them, notes place and time.
  r[CONTACTS + 3] = 0b11111;
  book.observe(r, rom, 13, "Jump House", 108);
  assert.deepEqual(
    book
      .view(r, rom)
      .contacts.slice(-1)
      .map((c) => [c.name, c.where, c.at]),
    [["Person 4", "Jump House", 7000]],
  );
  // A saved state loaded (the frame goes back, or skips far ahead): one new contact in it has no place.
  for (const frame of [50, 5000]) {
    const b = new Notebook(null, () => 7000);
    const q = ram(0b1);
    b.observe(q, rom, 2, "Redmond Barrens", 100);
    q[CONTACTS + 3] = 0b11;
    b.observe(q, rom, 2, "Redmond Barrens", frame);
    assert.deepEqual(
      b.view(q, rom).contacts.map((c) => [c.name, c.where]),
      [
        ["Person 0", ""],
        ["Person 1", ""],
      ],
    );
  }
});

test("the panels carry the notebook: off before a game, on with one", () => {
  const rom = madeUpRom();
  const book = new Notebook();
  assert.equal(panelViews(new AreaTracker(rom), new Uint8Array(0x10000), undefined, book).notebook.on, false);
  const v = panelViews(new AreaTracker(rom), ram(0b11), undefined, book);
  assert.equal(v.notebook.on, true);
  assert.deepEqual(
    v.notebook.contacts.map((c) => c.role),
    ["Role 0", "Role 1"],
  );
  assert.deepEqual(v.notebook.clues, []);
});

test("names beside the gold squares: right of the square, else left; never over another name or past the edge; the run's place first", () => {
  const mark = (x: number, y: number, name: string, goal = false): MapMark => ({ x, y, kind: "door", name, ...(goal ? { goal } : {}) });
  const at = (m: MapMark) => ({ x: m.x, y: m.y });
  const measure = (t: string) => t.length * 6;
  // 10-pixel squares, 12-pixel text, a canvas 200 x 100.
  const plan = (marks: MapMark[]) => labelPlan(marks, at, measure, 10, 12, 200, 100);
  assert.deepEqual(
    plan([mark(20, 50, "Bar")]).map((l) => [l.text, l.x]),
    [["Bar", 27.5]],
  );
  // At the right edge the name goes left.
  const left = plan([mark(190, 50, "Shop")]);
  assert.ok(left[0].x + left[0].width < 185);
  // Two marks side by side on one row: the second's name has no room right (the first's name is there) and goes left past the edge: left out.
  assert.equal(plan([mark(20, 50, "Long name here"), mark(40, 52, "Other")]).length, 1);
  // The run's next place wins the room.
  const two = plan([mark(20, 50, "Long name here"), mark(40, 52, "Run place", true)]);
  assert.equal(two[0].text, "Run place");
  // A terminal or a way with no name gets no label; a long name ends in an ellipsis.
  assert.equal(plan([{ x: 20, y: 50, kind: "terminal", name: "" }, mark(60, 20, "")]).length, 0);
  assert.equal(plan([mark(5, 50, "Stoker's Coffin Motel and Bar")])[0].text, "Stoker's Coffin Motel…");
});

const rom = shadowrunRom();
const from = stateFile("sr_o2.state");

test("on the running game: the debug menu's Contacts gives ten, named by the notebook (buttons only)", {
  skip: !rom || !from ? "no ROM or saved position" : false,
  timeout: 120000,
}, () => {
  const m = startAt(rom!, from!);
  assert.equal(m.applyPatch(DEBUG_MENU), "done");
  const tracker = new AreaTracker(rom!);
  const book = new Notebook();
  const press = (b: string, n = 1) => {
    for (let k = 0; k < n; k++) {
      for (let i = 0; i < 4; i++) {
        m.setButtons(0, buttonMask(b as never));
        m.runFrame();
      }
      for (let i = 0; i < 40; i++) {
        m.setButtons(0, 0);
        m.runFrame();
        panelViews(tracker, m.ram, undefined, book);
      }
    }
  };
  for (let i = 0; i < 30; i++) {
    m.runFrame();
    panelViews(tracker, m.ram, undefined, book);
  }
  assert.equal(contactBits(m.ram), 0, "the opening holds none");
  // Start, the Pocket Secretary, five Downs to the blank entry, the debug menu, six Downs to Contacts.
  press("Start");
  press("A");
  press("Down", 5);
  press("A");
  press("Down", 6);
  press("A");
  for (let i = 0; i < 60; i++) m.runFrame();
  const v = panelViews(tracker, m.ram, undefined, book).notebook;
  assert.equal(contactBits(m.ram), 0x1c7f);
  assert.equal(v.contacts.length, 10);
  const max = v.contacts.find((c) => c.role === "Fixer");
  assert.ok(max, "a fixer among them");
  assert.ok(max.offers.length >= 3);
  assert.ok(
    v.contacts.every((c) => c.name && c.where === "" && c.at === 0),
    "ten at once are a load: no place",
  );
});

const hired = stateFile("runner-hired.state");

test("on the running game: the opening's Tips & Clues held on the People tab (buttons only)", {
  skip: !rom || !hired ? "no ROM or saved position" : false,
  timeout: 120000,
}, () => {
  const m = startAt(rom!, hired!);
  const tracker = new AreaTracker(rom!);
  const book = new Notebook();
  // A few steps right on the street, then the panels read the flags the opening set.
  for (let i = 0; i < 30; i++) {
    m.setButtons(0, buttonMask("Right" as never));
    m.runFrame();
  }
  m.setButtons(0, 0);
  for (let i = 0; i < 30; i++) m.runFrame();
  const v = panelViews(tracker, m.ram, undefined, book).notebook;
  // Clues 0 and 1 (the credstick, the money owed) are cleared by the game once the lockbox is open.
  assert.deepEqual(clueNumbers(m.ram), [2, 3, 4]);
  assert.equal(v.clues.length, 3);
  assert.ok(
    v.clues.every((c) => c.length && c.every((p) => p.length > 3)),
    "each read as text",
  );
  assert.ok(v.clues[0][0].includes("Michael"), "the first is the letter to Michael");
});
