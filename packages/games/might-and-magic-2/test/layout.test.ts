// Full layout (layout.ts): off by default and then nothing on the panel differs; on, the whole area
// is drawn with the squares this party walked apart, and nothing else changes: not the automap's own
// cells, the ways, Tap to walk, the notes, the journal, the quests or the world map. Who walked where
// follows the line of play. Made-up layouts and work RAM; the last tests play the game by buttons with
// a ROM in the library and a saved state (skipped without them). Never writes the game's memory.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { findGames } from "../../library.ts";
import { localPath } from "../../shared/localdata.ts";
import { El, installDom } from "../../shining-force-2/test/minidom.ts";
import { game } from "../module.ts";
import { AUTOMAP_MODES, PARTY } from "../panels.ts";
import type { Side } from "../panels.ts";
import { NOTES_LEVELS } from "../places.ts";
import { AUTOMAP_FILE, ORIGINAL, openCompanion, settingsFrom } from "../views.ts";
import type { PageViews, Settings } from "../views.ts";
import { LAYOUT_OFF, LAYOUT_UNKNOWN } from "../layout.ts";
import { VISITS_FILE } from "../visits.ts";
import { LAST_TIME_FILE } from "../story.ts";
import { drawMap, layoutLine } from "../companion/panels/map.ts";
import { frameWalk } from "./walkhelp.ts";

const TABLE = 0x9514e;
const cell = (w: number, s: number, e: number, n: number) => w | (s << 2) | (e << 4) | (n << 6);
const SEALED = cell(1, 1, 3, 1);

/** A made-up ROM: town 0 and cavern 17 are a corridor along y 0 (x 0 to 5, a door 2|3), all else walled in; sector 11 is grass and water; plane 41 is one ground. */
const ROM = new Uint8Array(TABLE + 60 * 256);
for (const area of [0, 17]) {
  ROM.fill(SEALED, TABLE + area * 256, TABLE + area * 256 + 256);
  const row = [cell(1, 1, 0, 1), cell(0, 1, 0, 1), cell(0, 1, 2, 1), cell(2, 1, 0, 1), cell(0, 1, 0, 3), cell(0, 1, 1, 1)];
  ROM.set(row, TABLE + area * 256);
}
// The two are told apart by a corner of the cavern that the town lacks.
ROM.fill(cell(0, 0, 0, 0), TABLE + 17 * 256 + 128, TABLE + 17 * 256 + 256);
for (let i = 0; i < 256; i++) ROM[TABLE + 11 * 256 + i] = i % 16 < 8 ? 0x00 : 0x8a;
ROM.fill(0x28, TABLE + 41 * 256, TABLE + 42 * 256);

interface At {
  x: number;
  y?: number;
  area?: number;
  time?: number;
  day?: number;
  names?: string[];
  skill?: number;
  /** A message box is open (the innkeeper asks in one). */
  box?: boolean;
  facing?: Side;
}

/** Work RAM with the party in one of the made-up areas. */
function ram({ x, y = 0, area = 0, time = 10, day = 5, names = ["Anna"], skill = 0, box = false, facing = "E" }: At): Uint8Array {
  const r = new Uint8Array(0x10000);
  r[0xf3a2] = area;
  r[0xf3a4] = x;
  r[0xf3a6] = y;
  r[0xf3b4] = facing.charCodeAt(0);
  r[0x3d04] = box ? 0x80 : 0;
  r.set(ROM.subarray(TABLE + area * 256, TABLE + area * 256 + 256), 0xf422);
  r[0xfdcf] = time;
  r[0xfea5] = 9;
  r[0xfe7c + 19] = day;
  r[0xfe90 + 18] = 900 >> 8;
  r[0xfe90 + 19] = 900 & 255;
  names.forEach((name, i) => {
    const at = PARTY + i * 0x86;
    r[at] = name.length;
    for (let k = 0; k < name.length; k++) r[at + 1 + k] = name.charCodeAt(k);
    r[at + 0x55] = skill;
    r[at + 0x63] = 9;
    r[at + 0x65] = 9;
  });
  return r;
}

type Kept = Record<string, unknown>;
/** The page's companion on what was kept, under a session's name. */
function session(kept: Kept, tag: string, settings: Kept = { layout: true }, rom: Uint8Array | null = ROM) {
  const logic = openCompanion({ rom, kept: structuredClone(kept), keep: (name, value) => (kept[name] = structuredClone(value)) }, () => 0);
  const event = (kind: string, id = "") => logic.event({ frame: 0, kind, fields: { id }, data: new Uint8Array(0) });
  event("campaign", tag);
  logic.act({ kind: "set", settings });
  let views!: PageViews;
  return {
    logic,
    event,
    look: (at: At) => (views = logic.observe(ram(at))),
    set: (s: Kept, at: At) => (logic.act({ kind: "set", settings: s }), (views = logic.observe(ram(at)))),
    walked: () => [...views.layout.visited].flatMap((c, i) => (c === "1" ? [i] : [])),
  };
}
const without = (v: PageViews) => ({ ...v, layout: null, settings: null });

test("off by default, and off again brings back exactly the earlier view", () => {
  assert.equal(ORIGINAL.layout, false);
  assert.equal(settingsFrom({}).layout, false);
  assert.equal(settingsFrom({ layout: "everything" }).layout, false);
  assert.equal(settingsFrom({ layout: "on" }).layout, true);
  const s = session({}, "a", {});
  const before = s.look({ x: 1 });
  assert.deepEqual(before.layout, LAYOUT_OFF, "the page is sent no layout");
  assert.equal(s.set({ layout: true }, { x: 1 }).layout.cells.length, 256);
  assert.deepEqual(s.set({ layout: false }, { x: 1 }), before);
});

test("every pairing of the settings: Full layout changes no other view and keeps nothing new", () => {
  for (const skill of [0, 3])
    for (const { value: automap } of AUTOMAP_MODES)
      for (const { value: notes } of NOTES_LEVELS)
        for (const area of [0, 11]) {
          const kept: Kept = {};
          const set = { automap, notes, quests: notes === "off" ? "seen" : notes, walk: true } as Partial<Settings>;
          const s = session(kept, "a", set);
          s.look({ x: 1, area, skill });
          s.logic.act({ kind: "note", area, x: 4, y: 0, text: "danger" });
          const off = s.look({ x: 2, area, skill, time: 11 });
          const held = JSON.stringify([kept[AUTOMAP_FILE], kept[VISITS_FILE]]);
          const on = s.set({ layout: true }, { x: 2, area, skill, time: 11 });
          assert.deepEqual(without(on), without(off), `${automap} ${notes} ${skill} ${area}`);
          assert.equal(JSON.stringify([kept[AUTOMAP_FILE], kept[VISITS_FILE]]), held, "no square, pin or visit was recorded");
          assert.equal(on.layout.why, "");
          assert.deepEqual(s.walked(), [1, 2], "walked squares are marked whatever the Automap setting is");
          assert.equal(s.set({ layout: false }, { x: 2, area, skill, time: 11 }).layout, LAYOUT_OFF);
        }
});

test("the layout is the game's own, and squares walled in on every side are left out", () => {
  const s = session({}, "a");
  const { layout } = s.look({ x: 1 });
  assert.deepEqual(layout.cells.slice(0, 6), Array.from(ROM.subarray(TABLE, TABLE + 6)));
  assert.ok(layout.cells.slice(6).every((c) => c === -1));
  assert.deepEqual(layout.party, { x: 1, y: 0, facing: "E" });
  assert.equal(s.look({ x: 1, area: 11 }).layout.outdoor, true);
  assert.deepEqual(s.look({ x: 9, area: 11 }).layout.cells, Array.from(ROM.subarray(TABLE + 11 * 256, TABLE + 12 * 256)));
});

test("a layout that cannot be checked is not shown, and the automap stays as it is", () => {
  const plane = session({}, "a", { layout: true, automap: "always" }).look({ x: 1, area: 41 });
  assert.equal(plane.layout.why, LAYOUT_UNKNOWN);
  assert.deepEqual(plane.layout.cells, []);
  assert.equal(plane.automap.on, true);
  assert.equal(session({}, "a", { layout: true }, null).look({ x: 1 }).layout.why, LAYOUT_UNKNOWN, "no ROM to check against");
  const s = session({}, "a");
  const half = ram({ x: 1 });
  half.copyWithin(0xf422, 0xf422 + 200, 0xf422 + 256);
  half.fill(0, 0xf422 + 56, 0xf422 + 256);
  assert.equal(s.logic.observe(half).layout.why, LAYOUT_UNKNOWN, "another area's squares under this one's number");
  assert.equal(layoutLine(plane.layout, true, "Tap."), `${LAYOUT_UNKNOWN} Tap.`);
});

test("Tap to walk: the same offers, ways and presses before, during and after Full layout", () => {
  const far = { kind: "walk", area: 0, x: 5, y: 0 };
  const near = { kind: "walk", area: 0, x: 0, y: 0 };
  for (const skill of [0, 3])
    for (const { value: automap } of AUTOMAP_MODES) {
      const s = session({}, "a", { automap, walk: true });
      s.look({ x: 0, skill });
      s.look({ x: 1, skill, time: 11 });
      const results: string[] = [];
      for (const layout of [false, true, false]) {
        s.set({ layout }, { x: 2, skill, time: 12 });
        for (const act of [far, near]) {
          s.logic.act(act);
          const { walk } = s.look({ x: 2, skill, time: 12 });
          results.push(JSON.stringify([act.x, walk, frameWalk(s.logic, ram({ x: 2, skill, time: 12 }))]));
          s.logic.act({ kind: "stopwalk" });
        }
      }
      assert.deepEqual(results.slice(2, 4), results.slice(0, 2), `${automap} ${skill}: during`);
      assert.deepEqual(results.slice(4), results.slice(0, 2), `${automap} ${skill}: after`);
      if (automap === "always") {
        assert.match(results[0], /No way known yet/, "the far square is drawn, but no way to it is offered");
        assert.match(results[1], /"walking".*"Right"/, "the walked square is still walked to");
      }
    }
});

test("walking on with Full layout on, then off: the same record as an ordinary walk", () => {
  const path: At[] = [1, 2, 2, 3, 2].map((x, i) => ({ x, time: 10 + i, facing: i === 2 ? "N" : "E" }));
  const plain: Kept = {};
  const full: Kept = {};
  const a = session(plain, "a", {});
  const b = session(full, "a", {});
  for (const [i, at] of path.entries()) {
    a.look(at);
    b.set({ layout: i % 2 === 0 }, at);
  }
  assert.deepEqual(full[AUTOMAP_FILE], plain[AUTOMAP_FILE]);
  assert.deepEqual(full[VISITS_FILE], plain[VISITS_FILE]);
  b.set({ layout: true }, path[4]);
  assert.deepEqual(b.walked(), [1, 2, 3]);
});

test("another area and back: each keeps its own squares", () => {
  const s = session({}, "a");
  s.look({ x: 1, time: 1 });
  s.look({ x: 9, area: 11, time: 2 });
  assert.deepEqual(s.walked(), [9]);
  s.look({ x: 3, area: 17, time: 3 });
  assert.deepEqual(s.walked(), [3]);
  s.look({ x: 2, time: 4 });
  assert.deepEqual(s.walked(), [1, 2]);
});

test("with a Cartographer the game's own Auto-Map counts, read at this area's place in its table", () => {
  const s = session({}, "a");
  const r = ram({ x: 1, area: 17, skill: 3 });
  r[0xf642] = 0xff; // the first town's row, which is not this cavern's
  r[0xf642 + 17 * 32] = 0x18;
  const seen = [...s.logic.observe(r).layout.visited].flatMap((c, i) => (c === "1" ? [i] : []));
  assert.deepEqual(seen, [1, 3, 4]);
  r[PARTY + 0x55] = 0;
  assert.equal([...s.logic.observe(r).layout.visited].filter((c) => c === "1").length, 1, "without the skill, our own record only");
});

test("saved at the inn, power off, and on: the squares come back; what came after the save does not", () => {
  const kept: Kept = {};
  const first = session(kept, "a");
  first.look({ x: 1, time: 1 });
  first.look({ x: 2, time: 2 });
  first.look({ x: 2, time: 2, box: true });
  first.look({ x: 3, time: 3 });
  assert.deepEqual(first.walked(), [1, 2, 3]);
  const again = session(kept, "b");
  again.look({ x: 2, time: 2 });
  assert.deepEqual(again.walked(), [1, 2], "square 3 was walked after the save");
  again.look({ x: 1, time: 3 });
  const third = session(kept, "c");
  third.look({ x: 2, time: 9 });
  assert.deepEqual(third.walked(), [2], "a save never seen here belongs to no known playthrough");
});

test("an older saved state, a rewind, and the game loading its own save after a defeat", () => {
  const s = session({}, "a");
  for (const x of [0, 1, 2, 3]) s.look({ x, time: 1 + x, box: x === 1 });
  s.event("jump");
  s.event("campaign", "a");
  s.look({ x: 2, time: 3 });
  assert.deepEqual(s.walked(), [0, 1, 2]);
  s.look({ x: 5, area: 17, time: 4 });
  s.event("jump");
  s.event("campaign", "a");
  s.look({ x: 0, time: 1 });
  assert.deepEqual(s.walked(), [0]);
  s.event("jump");
  s.event("campaign", "a");
  s.look({ x: 3, time: 4 });
  assert.deepEqual(s.walked(), [0, 1, 2, 3], "the later moment again, with what was walked by then");
  s.look({ x: 1, time: 2 });
  assert.deepEqual(s.walked(), [0, 1], "back to the inn's save with no word from the player");
});

test("a later saved state loaded again after an older save, in a later session", () => {
  const kept: Kept = {};
  const s = session(kept, "a");
  for (const x of [0, 1, 2, 3]) s.look({ x, time: 1 + x, box: x === 1 });
  s.look({ x: 2, time: 5 });
  const next = session(kept, "b");
  next.look({ x: 1, time: 2 });
  assert.deepEqual(next.walked(), [0, 1]);
  next.look({ x: 5, time: 3 });
  next.event("jump");
  next.event("campaign", "b");
  next.look({ x: 1, time: 2 });
  next.event("jump");
  next.event("campaign", "a");
  next.look({ x: 2, time: 5 });
  assert.deepEqual(next.walked(), [0, 1, 2, 3]);
});

test("another party and a new game never see the first one's squares", () => {
  const kept: Kept = {};
  const s = session(kept, "a");
  s.look({ x: 0, time: 0, day: 1, box: true });
  for (const x of [1, 2, 3]) s.look({ x, time: x, day: 1 });
  s.look({ x: 0, time: 4, day: 1, names: ["Boris"] });
  assert.deepEqual(s.walked(), [0], "none of its members walked there");
  s.look({ x: 0, time: 4, day: 1, names: ["Boris", "Anna"] });
  assert.deepEqual(s.walked(), [0, 1, 2, 3], "a member who did walk there knows");
  // A new game in the same session starts at the same first moment with the same names.
  s.look({ x: 0, time: 0, day: 1, box: true });
  assert.deepEqual(s.walked(), [0]);
  const next = session(kept, "b");
  next.look({ x: 0, time: 0, day: 1, box: true });
  assert.deepEqual(next.walked(), [0], "nor in a later session");
  next.look({ x: 5, time: 1, day: 1 });
  // A state of the first game, whose session has since held two games: nothing is claimed.
  next.event("jump");
  next.event("campaign", "a");
  next.look({ x: 3, time: 3, day: 1 });
  assert.deepEqual(next.walked(), [3]);
});

test("squares from before this record go to the party that played last, and to nobody else", () => {
  const stood = "0110".padEnd(256, "0");
  const old = (): Kept => ({
    [AUTOMAP_FILE]: { 0: { stood, game: "0".repeat(256), walls: "00".repeat(256), notes: [] } },
    [LAST_TIME_FILE]: {
      at: 1,
      area: 0,
      x: 1,
      y: 0,
      day: 4,
      year: 900,
      party: [{ name: "Anna", hp: 1, hpMax: 1, condition: "Good", age: 18 }],
    },
  });
  const mine = session(old(), "a");
  mine.look({ x: 0 });
  assert.deepEqual(mine.walked(), [0, 1, 2]);
  for (const [at, why] of [
    [{ x: 0, names: ["Boris"] }, "another party"],
    [{ x: 0, day: 3 }, "an earlier day"],
    [{ x: 0, day: 1, time: 1 }, "a new game"],
  ] as [At, string][]) {
    const kept = old();
    if (why === "a new game") (kept[LAST_TIME_FILE] as { day: number }).day = 1;
    const other = session(kept, "a");
    other.look(at);
    assert.deepEqual(other.walked(), [0], why);
  }
});

test("played on from an old save and not saved: the next session from that save still knows", () => {
  const stood = "0110".padEnd(256, "0");
  const kept: Kept = {
    [AUTOMAP_FILE]: { 0: { stood, game: "0".repeat(256), walls: "00".repeat(256), notes: [] } },
    [LAST_TIME_FILE]: {
      at: 1,
      area: 0,
      x: 1,
      y: 0,
      day: 4,
      year: 900,
      party: [{ name: "Anna", hp: 1, hpMax: 1, condition: "Good", age: 18 }],
    },
  };
  const first = session(kept, "a");
  first.look({ x: 0, time: 10 });
  first.look({ x: 4, time: 11 });
  assert.deepEqual(first.walked(), [0, 1, 2, 4]);
  const next = session(kept, "b");
  next.look({ x: 0, time: 10 });
  assert.deepEqual(next.walked(), [0, 1, 2]);
});

test("a record that is not the right shape is left out", () => {
  for (const bad of [
    7,
    { lines: 3 },
    { lines: [{ tags: [], groups: [["Anna/0"]], marks: [1, 2], last: 2, left: [], saves: [] }], mixed: 1 },
  ]) {
    const s = session({ [VISITS_FILE]: bad }, "a");
    s.look({ x: 1 });
    assert.deepEqual(s.walked(), [1]);
  }
});

/** The Map panel drawn on a small stand-in page: its words, its buttons, and every call and colour on the canvas. */
function panel(v: PageViews, width = 620, height = 460) {
  const { document } = installDom();
  assert.ok(document);
  const root = new El("div");
  const calls: string[] = [];
  const make = El.prototype.getContext;
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k) => (k in t ? t[k as string] : (...a: unknown[]) => void calls.push(`${String(k)} ${a.join(",")}`)),
    set: (t, k, value) => ((t[k as string] = value), calls.push(`${String(k)}=${value}`), true),
  });
  const acts: unknown[] = [];
  El.prototype.getContext = () => ctx;
  try {
    drawMap(root as unknown as HTMLElement, v, { width, height, mm: 4 }, (a) => acts.push(a));
  } finally {
    El.prototype.getContext = make;
  }
  const canvas = root.querySelector("canvas")!;
  const button = (start: string) => root.querySelectorAll("button").find((b) => b.textContent.startsWith(start))!;
  return { root, calls, acts, canvas, button, words: root.textContent };
}

test("the panel's button, and the picture: walked squares bright, the rest dim", () => {
  const s = session({}, "a", {});
  const off = panel(s.look({ x: 1 }));
  assert.equal(off.canvas.hidden, true, "as today: no Cartographer, no map");
  assert.equal(off.button("Full layout").textContent, "Full layout: Off");
  assert.equal(off.button("Full layout").hidden, false);
  off.button("Full layout").click();
  assert.deepEqual(off.acts, [{ kind: "set", settings: { layout: true } }]);
  const on = panel(s.set({ layout: true }, { x: 1 }));
  assert.equal(on.canvas.hidden, false);
  assert.match(on.words, /Bright: walked\. Dim: not yet\. Ways and pins need the Automap\./);
  assert.match(on.words, /Full layout: On/);
  assert.doesNotMatch(on.words, /Middlegate/, "the automap's own title does not appear");
  const floors = (p: { calls: string[] }, colour: string) =>
    p.calls.filter((c, i) => c.startsWith("fillRect") && p.calls[i - 1] === `fillStyle=${colour}`).length;
  assert.equal(floors(on, "#27304a"), 1, "the one square walked");
  assert.equal(floors(on, "#121722"), 5, "the rest of the corridor, and no square that is walled in");
  assert.ok(on.calls.includes("strokeStyle=#4c82a6"), "a door not yet reached is dim");
  assert.ok(!on.calls.includes("strokeStyle=#6fb3e0"));
});

const found = findGames().find((g) => g.known.game.id === "might-and-magic-2");
const TOWN = join(process.env.MM2_STATES ?? localPath("states/might-and-magic-2"), "middlegate-cartographer.state");
const rom = found ? new Uint8Array(readFileSync(found.path)) : null;
const skip = rom && existsSync(TOWN) ? false : "no ROM or no saved state";

test("buttons only: Middlegate's whole layout, matched with every wall the party meets", { skip }, () => {
  const m = new Genesis(rom!, { render: false, sound: false, cartridge: readCartridge(rom!, game.cartridge) });
  m.restore(decodeState(new Uint8Array(readFileSync(TOWN))) as MachineState);
  const logic = openCompanion({ rom, kept: {}, keep: () => {} }, () => 0);
  logic.act({ kind: "set", settings: { layout: true, automap: "off" } });
  const press = (button: string) => {
    for (let f = 0; f < 40; f++) {
      m.setButtons(0, f < 4 ? buttonMask(button) : 0);
      m.runFrame();
    }
    return logic.observe(m.ram.slice());
  };
  let v = press("Left");
  assert.equal(v.layout.why, "");
  assert.ok(
    v.layout.cells.every((c) => c >= 0),
    "no square of this town is walled in on every side",
  );
  let steps = 0;
  let stopped = 0;
  for (const turn of ["", "Right", "Right", "Left", "", "Right", "Right", "", "Left", "Left"]) {
    if (turn) v = press(turn);
    const { x, y, facing } = v.layout.party!;
    const open = ((v.layout.cells[y * 16 + x] >> { W: 0, S: 2, E: 4, N: 6 }[facing]) & 1) === 0;
    const after = press("Up").layout.party!;
    const [dx, dy] = { N: [0, 1], E: [1, 0], S: [0, -1], W: [-1, 0] }[facing];
    assert.deepEqual(after, open ? { x: x + dx, y: y + dy, facing } : { x, y, facing }, `at ${x},${y} facing ${facing}`);
    if (open) steps++;
    else stopped++;
    v = logic.observe(m.ram.slice());
  }
  assert.ok(steps > 1 && stopped > 0, `${steps} steps and ${stopped} walls`);
  assert.equal(v.automap.on, false, "the Automap setting is still obeyed");
});
