// The game list: categories and counts, letters, search, order, what is remembered, and the line at
// the foot, whose every control is pressed on the page it stands on. Invented games.

import assert from "node:assert/strict";
import { test } from "node:test";
import { byTitle } from "../../player/chooser.ts";
import { GameList, letterOf } from "../gamelist.ts";
import type { ListEntry } from "../gamelist.ts";
import { mountGameList } from "../listpage.ts";
import { PadReader, PadsMet } from "../nav.ts";
import { folderRoms } from "../desktop.ts";
import { picker } from "../picker.ts";
import { MemoryStore } from "../routes.ts";
import { shownCopy, titleCase } from "../../games/shown.ts";
import { type FakeElement, frame, key, openPage, page, press, settled } from "./fakepage.ts";
import type { Place } from "./fakepage.ts";

const game = (title: string, level: ListEntry["level"] = null, more: Partial<ListEntry> = {}): ListEntry => ({
  id: title.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
  title,
  tag: level ? "Widescreen + Tweaks" : "",
  note: "",
  level,
  time: "",
  ...more,
});
const inOrder = (games: ListEntry[]) =>
  byTitle(
    games,
    (g) => g.title,
    (g) => g.id,
  );
const GAMES = inOrder([
  game("The Addams Family"),
  game("688 Attack Sub"),
  game("3 Ninjas Kick Back"),
  game("Aladdin", "Supported"),
  game("BattleTech", "Enhanced"),
  game("X-Men 2: Clone Wars", "Supported"),
  game("Shining Force", "Supported"),
  game("Shining Force II", "Enhanced"),
  game("Shining in the Darkness", "Enhanced"),
  game("Shinobi III", "Supported"),
  game("The Revenge of Shinobi"),
  game("Ristar"),
]);
const titles = (list: GameList) => list.rows.map((e) => e.title);
const start = (more: Partial<ConstructorParameters<typeof GameList>[0]> = {}) => new GameList({ entries: GAMES, last: null, ...more });

test("the categories have counts, one with no games is not shown, and the choice is remembered", () => {
  const kept: Record<string, string> = {};
  const list = start({
    keep: (k, v) => {
      kept[k] = v;
    },
  });
  assert.equal(list.category, "All", "at the first opening");
  assert.deepEqual(list.categories(), [
    { name: "All", count: 12 },
    { name: "Enhanced", count: 3 },
    { name: "Supported", count: 4 },
  ]);
  list.press("nextTab");
  assert.deepEqual(titles(list), ["BattleTech", "Shining Force II", "Shining in the Darkness"]);
  list.press("prevTab");
  list.press("prevTab");
  assert.equal(list.category, "Supported", "round the end");
  list.setSort("recent");
  const again = start({ category: kept["psc.list.category"], sort: kept["psc.list.sort"], last: "shinobi-iii" });
  assert.deepEqual([again.category, again.sort, again.marked()?.title], ["Supported", "recent", "Shinobi III"]);
  const other = start({ category: "Supported", last: "ristar" });
  assert.deepEqual([other.category, other.marked()?.title], ["All", "Ristar"], "the game played last is not in the category");
  assert.equal(start({ category: "Preliminary" }).category, "All", "a category that has no games now");
});

test("a letter's jump looks past The and takes digits as one letter", () => {
  assert.deepEqual(["The Addams Family", "688 Attack Sub", "Élan", "'Tis"].map(letterOf), ["A", "#", "E", "#"]);
  const list = start();
  assert.deepEqual(list.letters(), ["#", "A", "B", "R", "S", "X"]);
  const stops: (string | undefined)[] = [];
  for (let i = 0; i < 6; i++) {
    list.press("nextLetter");
    stops.push(list.marked()?.title);
  }
  const x = "X-Men 2: Clone Wars";
  assert.deepEqual(stops, ["The Addams Family", "BattleTech", "The Revenge of Shinobi", "Shining Force", x, x], "it stops at the last");
  list.press("prevLetter");
  assert.equal(list.marked()?.title, "Shining Force", "the first game of the letter before");
  for (let i = 0; i < 6; i++) list.press("prevLetter");
  assert.equal(list.at, 0);
});

test("the search looks through every game: names that start with the text first, then words that do", () => {
  const list = start({ category: "Enhanced" });
  list.press("search");
  for (const letter of "SHI") list.typeKey(letter);
  assert.deepEqual(titles(list), ["Shining Force", "Shining Force II", "Shining in the Darkness", "Shinobi III", "The Revenge of Shinobi"]);
  list.find("XMEN");
  assert.deepEqual(titles(list), ["X-Men 2: Clone Wars"], "signs do not matter");
  list.find("the add");
  assert.deepEqual(titles(list), ["The Addams Family"]);
  list.close();
  assert.deepEqual([list.category, list.rows.length], ["Enhanced", 3]);
});

test("Recently played: the last first, the games never played after them from A to Z", () => {
  const list = start({ sort: "recent", playedAt: { ristar: 5, aladdin: 9 } });
  assert.deepEqual(titles(list).slice(0, 4), ["Aladdin", "Ristar", "3 Ninjas Kick Back", "688 Attack Sub"]);
});

test("a direction that is held moves on steadily and stops at the end", () => {
  const reader = new PadReader();
  const pad = (down: boolean) => ({
    index: 0,
    axes: [0, 0],
    buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: down && i === 13 })),
  });
  const read = (down: boolean, at: number) => reader.read([pad(down)] as never, at).map((p) => p.again);
  const seen = [read(false, 0), read(true, 10), read(true, 300), read(true, 361), read(true, 400), read(true, 432)];
  assert.deepEqual(seen, [[], [false], [], [true], [], [true]]);
  const list = start();
  for (let i = 0; i < 40; i++) list.press("down", true);
  assert.equal(list.at, GAMES.length - 1);
});

test("the first press after the page opens counts, but not the A that opened it", () => {
  const held = (...down: number[]) => [
    { index: 0, axes: [0, 0], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: down.includes(i) })) },
  ];
  const presses = (reader: PadReader, at: number, ...down: number[]) => reader.read(held(...down) as never, at).map((p) => p.press);
  // The browser shows a new page no controller until a button is down.
  const page1 = new PadReader(new PadsMet());
  page1.read([null], 0);
  assert.deepEqual(presses(page1, 300, 5), ["r1"], "R1, even at once");
  const page2 = new PadReader(new PadsMet());
  page2.read([null], 0);
  assert.deepEqual(presses(page2, 100, 0), [], "A held from the page before");
  assert.deepEqual([presses(page2, 900, 0), presses(page2, 950), presses(page2, 990, 0)], [[], [], ["a"]]);
  const pads = new PadsMet();
  const page3 = new PadReader(pads);
  page3.read([null], 0);
  assert.deepEqual(presses(page3, 2000, 0), ["a"], "the first A, later");
  assert.deepEqual(presses(new PadReader(pads), 2100, 0), [], "a question opened by it does not take it again");
});

test("a first press too quick for the web view is handed over by the app, and never counts twice", () => {
  const held = (...down: number[]) => [
    { index: 0, axes: [0, 0], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: down.includes(i) })) },
  ];
  /** Each step is a time and the buttons down, or null while the page sees no controller; the press is handed over at `at`. */
  const run = (press: "select" | "a" | "r1", at: number, ...steps: [number, number[] | null][]) => {
    const pads = new PadsMet();
    const reader = new PadReader(pads);
    reader.read([null], 0);
    let due = true;
    return steps.flatMap(([now, down]) => {
      if (due && now >= at) {
        due = false;
        pads.hand(press, at);
      }
      return reader.read((down ? held(...down) : [null]) as never, now).map((p) => p.press);
    });
  };
  assert.deepEqual(run("select", 300, [300, null], [350, []], [400, []], [900, []]), ["select"], "up before the controller shows");
  assert.deepEqual(run("select", 300, [300, null], [400, null], [900, null]), ["select"], "no controller shows at all");
  assert.deepEqual(run("select", 300, [300, null], [330, [8]], [400, [8]], [500, []]), ["select"], "still down: read, not handed");
  assert.deepEqual(run("select", 340, [330, [8]], [350, [8]], [500, []]), ["select"], "read first, handed after");
  assert.deepEqual(
    run("select", 300, [300, null], [400, null], [450, [8]], [500, []], [600, [8]]),
    ["select", "select"],
    "shown late, then pressed again",
  );
  assert.deepEqual(run("r1", 900, [300, []], [900, []], [916, [5]], [990, []], [1100, []]), ["r1"], "a controller known before any press");
  assert.deepEqual(run("a", 300, [300, null], [400, []], [900, []]), [], "A just after the page opened");
  assert.deepEqual(run("a", 900, [900, null], [990, []]), ["a"]);
});

test("a game nobody here worked on: its name out of capitals, and a note only where it tells something", () => {
  const words = [
    "AEROBIZ",
    "ECCO JUNIOR",
    "JAMES POND II",
    "X-MEN",
    "THE LEGEND OF GALAHAD",
    "NBA JAM",
    "DRAGON'S FURY",
    "WORLD CUP '90",
    "Ristar",
  ];
  assert.deepEqual(words.map(titleCase), [
    "Aerobiz",
    "Ecco Junior",
    "James Pond II",
    "X-Men",
    "The Legend of Galahad",
    "NBA Jam",
    "Dragon's Fury",
    "World Cup '90",
    "Ristar",
  ]);
  const note = "Plays without widescreen or Tweaks";
  assert.deepEqual(shownCopy({ title: "NOBODY'S GAME", note, plain: true }), { title: "Nobody's Game", note: "" });
  assert.deepEqual(shownCopy({ title: "ALIEN 3", note, plain: true }), { title: "Alien 3", note });
});

// The page itself.

const RETROID: Place = { builtIn: true, coarse: true };
const PC: Place = { desktop: true };
const DECK: Place = { desktop: true, handheld: true, handScreen: true };

function show(on: Place, entries = GAMES, keep = false) {
  const host = openPage(on, keep);
  const dropped: string[] = [];
  let added = 0;
  const list = mountGameList(host as unknown as HTMLElement, {
    entries,
    last: "shining-force-ii",
    dropWord: () => "Remove",
    drop: async (e) => {
      dropped.push(e.title);
    },
    menu: () => [
      {
        label: "Add games",
        run: () => {
          added++;
        },
      },
      "sort",
    ],
  });
  const all: FakeElement[] = [];
  const walk = (e: FakeElement) => {
    all.push(e);
    e.children.forEach(walk);
  };
  walk(host);
  const by = (cls: string) => all.find((e) => e.classList.contains(cls))!;
  const rows = () => by("gl-space").children;
  const words = (html: string) => html.replace(/<[^>]*>/g, "");
  return {
    list,
    by,
    rows,
    dropped,
    added: () => added,
    foot: () => by("gl-foot").innerHTML.split("</span>").slice(0, -1).map(words).join(" | "),
    marked: () => /<span>([^<]*)/.exec(rows().find((r) => !r.hidden && r.classList.contains("gl-is"))?.innerHTML ?? "")?.[1] ?? "",
    tab: () => /gl-is"[^>]*>(\w+)/.exec(by("gl-tabs").innerHTML)?.[1],
    said: () => words(by("gl-said").innerHTML),
    count: () => by("gl-count").textContent,
  };
}

/** Every control the foot names for a controller, on each page of the list. */
async function pressAll(on: Place, opened?: (p: ReturnType<typeof show>) => Promise<void>) {
  const p = show(on);
  await opened?.(p);
  const onList = "A Play | Y Search | L2 R2 Letter | X Remove | Select Menu";
  assert.equal(p.foot(), onList);
  assert.equal(p.marked(), "Shining Force II", "on the game played last");
  await press("L2");
  assert.equal(p.marked(), "The Revenge of Shinobi");
  await press("R2");
  assert.equal(p.marked(), "Shining Force");
  await press("X");
  assert.deepEqual(p.dropped, ["Shining Force"]);
  // L1 and R1 stand at the ends of the categories.
  assert.deepEqual(
    p
      .by("gl-top")
      .children.filter((e) => e.tag === "kbd" && !e.hidden)
      .map((e) => e.textContent),
    ["L1", "R1"],
  );
  await press("R1");
  assert.equal(p.tab(), "Enhanced");
  await press("L1");
  assert.equal(p.tab(), "All");

  const onQuestion = "D-pad Move | A Choose | B Back";
  await press("Select");
  assert.match(page.dialogs.at(-1)!.innerHTML, /<h2>Menu<\/h2>/);
  assert.equal(p.foot(), onQuestion);
  await press("B");
  assert.equal(page.dialogs.length, 0);
  assert.equal(p.foot(), onList);
  await press("Select");
  await press("D-pad down");
  await press("A");
  assert.equal(page.dialogs.length, 0);
  assert.equal(p.foot(), "A Play | Y Search | L2 R2 Page | X Remove | Select Menu", "the menu's second row: Recently played");
  await press("R2");
  assert.equal(p.marked(), GAMES[9].title, "nine rows on: past the game played last, the rest are A to Z");
  await press("Select");
  await press("D-pad down");
  await press("A");

  const onLetters = "D-pad Move | A Type | Start To the games | B Close";
  await press("R1"); // Enhanced: three games
  await press("Y");
  assert.equal(p.count(), "12 of 12 games", "an empty box shows every game, whichever category is chosen");
  await press("B");
  await press("L1");
  await press("Y");
  assert.equal(p.foot(), onLetters);
  await press("D-pad down"); // K
  await press("D-pad left"); // T, round the end
  await press("D-pad left"); // S
  await press("A");
  assert.equal(p.said(), "S");
  assert.equal(p.count(), "10 of 12 games");
  await press("D-pad down"); // Delete, under S
  assert.equal(p.foot(), "D-pad Move | A Delete | Start To the games | B Close");
  await press("A");
  assert.equal(p.said(), "");
  await press("D-pad up");
  await press("A");
  await press("Start");
  assert.equal(p.foot(), "A Play | X Remove | B Letters");
  assert.equal(p.marked(), "Shining Force");
  await press("X");
  assert.equal(p.dropped.length, 2);
  await press("B");
  assert.equal(p.foot(), onLetters);
  await press("B");
  assert.equal(p.foot(), onList);
  await press("D-pad down");
  await press("A");
  assert.match(page.went, /^\/\?play=/);
  return p;
}

test("a Retroid: the foot names the controller's buttons whatever the finger did, and each one named works", async () => {
  const p = await pressAll(RETROID, async (p) => {
    p.by("gl").fire("pointerdown", { pointerType: "touch" });
  });
  // By finger: the magnifier opens the box and gives it the focus, which Android's keyboard comes up for.
  p.by("gl-top")
    .children.find((e) => e.dataset.do === "search")!
    .click();
  assert.equal(page.active, p.by("gl-box"));
  const typing = "A Play | Y Letters | X Remove | B Close";
  assert.equal(p.foot(), typing);
  for (const letter of "ris") await key(letter);
  assert.equal(p.marked(), "Ristar");
  assert.equal(p.foot(), typing, "the system's own keyboard is not a keyboard in the hands");
  await press("X");
  assert.equal(p.dropped.at(-1), "Ristar");
  await press("Y");
  assert.equal(page.active, null, "the keyboard goes");
  assert.equal(p.said(), "RIS");
  await press("B");
  assert.equal(p.tab(), "All");
});

test("a Steam Deck on its own screen, and a PC once its controller is used: the same foot", async () => {
  await pressAll(DECK);
  await pressAll(PC, async (p) => {
    assert.match(p.foot(), /^Type to search/);
    await press("D-pad down");
    await press("D-pad up");
  });
  // The next page starts with what was used last, before any button is pressed; a key changes it.
  const p = show(PC, GAMES, true);
  assert.match(p.foot(), /^A Play/);
  await key("ArrowDown");
  assert.match(p.foot(), /^Type to search/);
});

test("a PC: the foot names the keys and the mouse, and each one named works", async () => {
  const p = show(PC);
  assert.equal(
    p.foot(),
    "Type to search | Enter plays | Delete or right-click removes | Esc opens the menu | Left and Right change category | Page Up and Page Down jump a page",
  );
  await key("PageUp");
  assert.equal(p.marked(), GAMES[0].title);
  await key("PageDown");
  assert.equal(p.marked(), GAMES[9].title);
  await key("Delete");
  p.rows()
    .find((r) => r.classList.contains("gl-is"))!
    .fire("contextmenu");
  assert.deepEqual(p.dropped, [GAMES[9].title, GAMES[9].title]);
  await key("ArrowRight");
  assert.equal(p.tab(), "Enhanced");
  assert.ok(!p.foot().includes("Page Up"), "three games: there is no page to jump");
  await key("ArrowLeft");
  assert.equal(p.tab(), "All");
  await key("Escape");
  assert.equal(p.foot(), "Up and Down move | Enter chooses | Esc goes back");
  await key("ArrowDown");
  await key("ArrowUp");
  await key("Enter");
  assert.equal(p.added(), 1);
  await key("Escape");
  await key("Escape");
  assert.equal(page.dialogs.length, 0);
  for (const letter of "ris") await key(letter);
  assert.equal(p.marked(), "Ristar");
  assert.equal(p.foot(), "Enter plays | Right-click removes | Esc closes the search");
  await key("Escape");
  assert.equal(p.tab(), "All");
  for (const letter of "x m") await key(letter);
  await key("Enter");
  assert.equal(page.went, "/?play=x-men-2-clone-wars");
});

test("a phone with no controller: tap and hold", async () => {
  const p = show({ coarse: true });
  assert.equal(p.foot(), "Tap a game to play | Hold a game to remove it");
  p.rows()[0].fire("contextmenu");
  assert.equal(p.dropped.length, 1);
  p.rows()[0].click();
  await settled();
  assert.match(page.went, /^\/\?play=/);
});

test("a game with two copies asks which; a list left empty offers only the menu", async () => {
  const two = game("Two", null, { copies: [0, 1].map((i) => ({ label: `Copy ${i}`, href: `/?play=two&copy=${i}` })) });
  const p = show(RETROID, [two]);
  assert.equal(p.foot(), "A Play | Y Search | X Remove | Select Menu", "one letter: nowhere to jump");
  assert.equal(p.by("gl-top").children[0].hidden, true, "one category: no L1");
  await press("A");
  assert.match(page.dialogs.at(-1)!.innerHTML, /<h2>Choose a copy of Two<\/h2>/);
  await press("D-pad down");
  await press("A");
  assert.equal(page.went, "/?play=two&copy=1");
  p.list.update([]);
  assert.equal(p.foot(), "Select Menu");
  await press("Select");
  assert.equal(page.dialogs.length, 1);
});

test("of a thousand games only the rows in view are made, and a move touches two of them", async () => {
  const letter = (i: number) => String.fromCharCode(65 + (i % 26));
  const many = inOrder(Array.from({ length: 1000 }, (_, i) => game(`${letter(i)} game ${i}`, i % 20 ? null : "Supported")));
  const p = show(RETROID, many);
  assert.equal(p.rows().length, 11, "nine in view, two for a glide");
  await press("D-pad down");
  const before = p.rows().map((r) => r.touched);
  await press("D-pad down");
  assert.equal(p.rows().filter((r, i) => r.touched !== before[i]).length, 2);
  // Past the edge the list glides after the mark, which stays in view.
  for (let i = 0; i < 20; i++) await press("D-pad down");
  frame(40);
  assert.equal(p.marked(), many[22].title);
  // What a check behind the list finds leaves the mark on its game.
  p.list.say("Checking your games: 11 of 64");
  p.list.refresh(inOrder([...many.slice(1), game("A game before", "Enhanced")]).map((e) => ({ ...e, note: "new" })));
  assert.equal(p.marked(), many[22].title);
  assert.equal(p.by("gl-line").textContent, "Checking your games: 11 of 64");
});

test("Add games: every control the foot names works, on the page and in the tick list", async () => {
  const host = openPage(RETROID);
  const names = Array.from({ length: 12 }, (_, i) => `Game ${String(i).padStart(2, "0")}.gen`);
  const reads: string[] = [];
  const api = {
    folders: () => ({ roms: "genesis" }),
    listRoms: async () => names.map((name) => ({ name, size: 9 })),
    readRom: async (name: string) => {
      reads.push(name);
      return new Uint8Array(9); // no cartridge: read, and refused
    },
    chooseRomFolder: async () => null,
  };
  const disk = new MemoryStore();
  const store = folderRoms(disk, api);
  picker(host as unknown as HTMLElement, store, "", true, api, store);
  await settled();
  const bar = (globalThis as unknown as { document: { body: FakeElement } }).document.body.children.find((e) => e.tag === "footer")!;
  const foot = () =>
    bar.innerHTML
      .split("</span>")
      .slice(0, -1)
      .map((h) => h.replace(/<[^>]*>/g, ""))
      .join(" | ");
  const row = () => host.querySelector(".sel")?.querySelector(".t")?.textContent;
  assert.equal(row(), "Add games", "never on Add all by itself");
  assert.equal(foot(), "D-pad Move | A Choose | B Back");
  await press("D-pad up");
  assert.equal(row(), "Add all 12");
  await press("B");
  assert.equal(page.went, "/?choose=1");
  await press("D-pad down");
  await press("A");
  const list = page.dialogs[0];
  const marked = () => list.querySelector(".sel")?.querySelector(".t")?.textContent;
  const plain = "D-pad Move | A Tick | L1 R1 10 rows | B Cancel";
  assert.deepEqual([marked(), foot()], ["Game 00.gen", plain], "nothing ticked: Start is not named");
  await press("Start");
  assert.equal(page.dialogs.length, 1, "and does nothing");
  await press("A");
  assert.equal(foot(), "D-pad Move | A Untick | L1 R1 10 rows | Start Add 1 | B Cancel");
  await press("R1");
  assert.equal(marked(), "Game 10.gen");
  await press("L1");
  assert.equal(marked(), "Game 00.gen");
  await press("D-pad down");
  await press("A");
  assert.match(foot(), /Start Add 2/);
  await press("B");
  assert.deepEqual([page.dialogs.length, reads.length], [0, 0], "Cancel adds nothing");
  await press("A");
  await press("A");
  await press("Start");
  for (let i = 0; i < 5; i++) await new Promise((done) => setTimeout(done, 5)), await settled();
  assert.deepEqual(reads, ["Game 00.gen"], "Start adds what is ticked, from any row");
  assert.equal(
    host.querySelector('[data-id="every"]')?.querySelector(".t")?.textContent,
    "Add all 11",
    "a file once read is not offered again",
  );
  // While files are added there is one row to press, and one mark.
  const every = host.querySelector('[data-id="every"]')!;
  host.querySelector(".sel")!.classList.remove("sel");
  every.classList.add("sel");
  every.click();
  assert.deepEqual([host.querySelectorAll(".sel").map((e) => e.dataset.id), foot()], [["stop"], "A Stop adding"]);
  await press("A");
  for (let i = 0; i < 5; i++) await new Promise((done) => setTimeout(done, 5));
  assert.ok(reads.length < 12, "stopped before the last file");
  assert.match(host.querySelector('[data-id="report"]')!.innerHTML, /Stopped: \d+ files? not looked at/);
});
