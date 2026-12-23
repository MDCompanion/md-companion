// The map shows the squares of the area the party is in and no other's; the title's demonstration
// leaves nothing behind; records made before that are mended once, beside the original. By buttons
// from power-on with the player's own pacer, feed and page host (play.ts), and on made-up files.
// They name places of the game.

import { before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCompanionHost } from "../host.ts";
import { wayFor } from "../walk.ts";
import { Play, found } from "./play.ts";
import type { Files, Saved } from "./play.ts";

const skip = found ? false : "needs the ROM";
const AUTOMAP = "automap.json";
const AUTOMAP_2 = "automap-2.json";
const HIRELINGS = "hirelings.json";
const HIRELINGS_2 = "hirelings-2.json";
/** The demonstration's walk in Middlegate, in its order, as seen on the running game. */
const demo = "7,3 7,4 7,5 7,6 7,7 6,6 5,6 4,6 5,7 5,8 5,9 5,10 5,11 5,12 5,13 6,13 7,13 7,14 5,14 5,15".split(" ");

const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
const line = (squares: string[]) => {
  const at = new Set(squares.map((s) => Number(s.split(",")[1]) * 16 + Number(s.split(",")[0])));
  return Array.from({ length: 256 }, (_, i) => (at.has(i) ? "1" : "0")).join("");
};
const squares = (s: string) => [...s].flatMap((c, i) => (c === "1" ? [`${i % 16},${i >> 4}`] : [])).sort();
const area = (stood: string[], game: string[] = [], notes: unknown[] = []) => ({
  stood: line(stood),
  game: line(game),
  walls: "00".repeat(256),
  notes,
});

/** By buttons from power-on: a new party that walks to the teacher at 0,15 and learns Cartographer. */
async function cartographer(): Promise<{ state: Saved; files: Files; battery: Uint8Array }> {
  const p = await Play.open("start");
  await p.newGame();
  await p.learnCartographer();
  await p.settle();
  return { state: p.save(), files: { ...p.files }, battery: p.machine.battery!.slice() };
}
let start: Awaited<ReturnType<typeof cartographer>>;
before(async () => {
  if (!skip) start = await cartographer();
});

/** The squares of an area among all that were walked up to a state. */
const walked = (s: Saved, area: number) =>
  [...s.trod].flatMap((q) => (q.startsWith(`${area}:`) ? [q.slice(q.indexOf(":") + 1)] : [])).sort();

test("with a Cartographer: every area shows its own squares: Sandsobar, the cavern under Middlegate and outdoors", { skip }, async () => {
  const from = () => ({ from: start.state, battery: start.battery });
  for (const [what, area, go] of [
    ["Sandsobar", 4, (p: Play) => p.portal()],
    ["the cavern", 17, (p: Play) => p.stairsDown()],
    ["outdoors", 11, (p: Play) => p.gate()],
  ] as [string, number, (p: Play) => Promise<void>][]) {
    const p = await Play.open("rows", { ...start.files }, from());
    await p.walkTo(5, 6);
    const town = p.save();
    await go(p);
    assert.equal(p.area, area, what);
    // The game marks a square with a step onto it or a turn on it, so the one of an arrival may stay out of its map.
    const arrival = `${p.at.x},${p.at.y}`;
    const early = p.shown().filter((s) => !p.own().includes(s));
    assert.deepEqual(early, [], `${what}: nothing on arrival that was not walked there`);
    assert.ok((await p.wander(8)) >= 4, `${what}: walked on`);
    for (const automap of ["with", "always"] as const) {
      p.set({ automap });
      await p.run(12);
      const shown = automap === "with" ? [...new Set([...p.shown(), arrival])].sort() : p.shown();
      assert.deepEqual(shown, p.own(), `${what}, Automap: ${automap}`);
    }
    const there = p.save();
    for (const speed of [1, 8]) {
      p.load(town);
      await p.run(40, "", speed);
      assert.deepEqual(p.shown(), walked(there, 0), `a state in Middlegate loaded from ${what}, ${speed}x`);
      p.load(there);
      await p.run(40, "", speed);
      assert.deepEqual(p.shown(), p.own(), `and back, ${speed}x`);
      await p.run(300, "", speed);
      p.rewind(200);
      await p.run(12, "", speed);
      assert.deepEqual(p.shown(), walked(there, area), `${what} after a Rewind, ${speed}x`);
    }
    const q = await p.again("rows-2", there);
    await q.run(12);
    assert.deepEqual(q.shown(), q.own(), `${what} after a restart`);
    const { game } = q.kept(AUTOMAP)![area] as { game: string };
    assert.deepEqual([...new Set([...squares(game), arrival])].sort(), q.own(), `${what} in the file`);
  }
});

test("Tap to walk offers ways over squares of this town only, and walks them", { skip }, async () => {
  const p = await Play.open("walk", {}, { from: start.state, battery: start.battery });
  p.set({ walk: true });
  await p.walkTo(5, 6);
  await p.portal();
  await p.wander(10);
  const own = new Set(p.own());
  for (const automap of ["always", "with"] as const) {
    p.set({ automap });
    await p.run(12);
    const map = p.views.automap;
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) {
        const way = wayFor(map, { x, y }) ?? [];
        // All but the square asked for were walked here.
        assert.deepEqual(
          way.slice(0, -1).filter((s) => !own.has(`${s.x},${s.y}`)),
          [],
          `the way to ${x},${y}, Automap: ${automap}`,
        );
      }
  }
  const map = p.views.automap;
  const from = `${p.at.x},${p.at.y}`;
  const target = [...own].find((s) => s !== from && wayFor(map, { x: Number(s.split(",")[0]), y: Number(s.split(",")[1]) }));
  assert.ok(target);
  const [x, y] = target.split(",").map(Number);
  p.act({ kind: "walk", area: 4, x, y });
  for (let i = 0; i < 60 && p.views.walk.state === "walking"; i++) await p.run(30);
  assert.deepEqual([p.at.x, p.at.y], [x, y], "it walked there");
  assert.deepEqual(new Set(p.own()), own, "over squares known before");
});

test("the title's demonstration leaves nothing on the panels or in a file, from power-on and after play", { skip }, async () => {
  const p = await Play.open("demo");
  let walked = 0;
  p.set({ automap: "always", hirelings: "met" });
  const nothing = () => {
    assert.equal(p.views.automap.on, false, "no map");
    if (p.machine.ram[0xf3a4] < 16) assert.deepEqual(p.views.party, [], "no party");
    assert.deepEqual(p.kept(AUTOMAP), null);
    assert.deepEqual(p.kept(HIRELINGS), null);
  };
  for (let i = 0; i < 110; i++) {
    await p.run(100, "", 8);
    if (p.machine.ram[0xf3a4] < 16) walked++;
    await p.settle();
    nothing();
  }
  assert.ok(walked > 20, "it was seen walking");
  // Straight from the demonstration into a new game.
  await p.newGame(2, false);
  await p.walkTo(7, 5);
  assert.deepEqual(p.shown(), p.own());
  assert.ok(p.own().length < 6);
  await p.signOut();
  await p.settle();
  const before = [p.kept(AUTOMAP), p.kept(HIRELINGS)];
  walked = 0;
  for (let i = 0; i < 110; i++) {
    await p.run(100, "", 8);
    if (p.machine.ram[0xf3a4] < 16) walked++;
  }
  assert.ok(walked > 20, "it was seen walking after play");
  await p.settle();
  assert.deepEqual([p.kept(AUTOMAP), p.kept(HIRELINGS)], before);
});

/** Records as the app wrote them before: Middlegate's squares in Sandsobar, the demonstration's walk and hirelings. */
const affected = (met: object | null, stood: string[] = [...demo, "9,5", "0,15"]): Files => ({
  [AUTOMAP]: bytes({
    0: area(stood, ["7,3", "7,4", "9,5"], [{ x: 7, y: 5, text: "shop" }]),
    4: area(["8,1", "9,1"], ["7,3", "7,4", "9,5"]),
    11: area(["7,3"], ["7,4"]),
  }),
  ...(met ? { [HIRELINGS]: bytes(met) } : {}),
  "settings.json": bytes({ automap: "always", hirelings: "met" }),
});
const both = (day: number, year: number) => ({ sirhyron: { level: 1, area: 0, day, year }, drog: { level: 1, area: 0, day, year } });

test("a record from before is mended once beside the original", { skip }, async () => {
  const files = affected(both(0, 0));
  const was = { ...files };
  const p = await Play.open("mend", files, { from: start.state, battery: start.battery });
  await p.run(12);
  await p.settle();
  assert.deepEqual([files[AUTOMAP], files[HIRELINGS]], [was[AUTOMAP], was[HIRELINGS]], "the originals are as they were");
  const mended = p.kept(AUTOMAP_2)! as unknown as Record<number, ReturnType<typeof area>>;
  assert.deepEqual(squares(mended[4].game), [], "Middlegate's squares are out of Sandsobar");
  assert.deepEqual(squares(mended[4].stood), ["8,1", "9,1"], "what was walked there stays");
  assert.deepEqual(squares(mended[11].game), []);
  assert.deepEqual(mended[0].notes, [{ x: 7, y: 5, text: "shop" }], "a pin stays");
  const left = squares(mended[0].stood);
  assert.ok(left.includes("9,5") && left.includes("0,15"), "walked, and not on the demonstration's way");
  assert.deepEqual(
    demo.filter((s) => left.includes(s)),
    ["7,3", "7,4"],
    "the demonstration's are gone, but for those the game's own map has: they were walked",
  );
  assert.ok(
    ["7,3", "7,4"].every((s) => mended[0].game[Number(s[2]) * 16 + 7] === "1"),
    "the ones the game's own map has stay",
  );
  assert.deepEqual(
    Object.keys(p.kept(HIRELINGS_2) ?? {}).filter((k) => k === "sirhyron" || k === "drog"),
    [],
  );
  assert.equal(p.views.settings.automap, "always", "the settings stay");
  // Again, from any point it can have stopped at: the same result.
  for (const lost of [[AUTOMAP_2], [HIRELINGS_2], [AUTOMAP_2, HIRELINGS_2]]) {
    const half = Object.fromEntries(Object.entries(files).filter(([name]) => !lost.includes(name)));
    const q = await Play.open("mend-2", half, { from: start.state, battery: start.battery });
    await q.run(12);
    await q.settle();
    for (const name of [AUTOMAP, AUTOMAP_2, HIRELINGS, HIRELINGS_2])
      assert.deepEqual(q.kept(name), p.kept(name), `${name} without ${lost}`);
  }
  // What is walked from now on goes to the new file, and is not mended away at the next start.
  await p.walkTo(5, 13);
  p.act({ kind: "note", area: 0, x: 5, y: 13, text: "danger" });
  const q = await p.again("mend-3", p.save());
  await q.run(12);
  assert.ok(q.shown().includes("5,13"));
  assert.equal(q.views.automap.notes.length, 2, "both pins");
  assert.deepEqual([files[AUTOMAP], files[HIRELINGS]], [was[AUTOMAP], was[HIRELINGS]]);
});

test("what is mended only where it can be the demonstration's", { skip }, async () => {
  const stood = async (files: Files) => {
    const p = await Play.open("which", files, { from: start.state, battery: start.battery });
    await p.run(12);
    await p.settle();
    return {
      stood: squares((p.kept(AUTOMAP_2)![0] as { stood: string }).stood),
      met: Object.keys(p.kept(HIRELINGS_2) ?? p.kept(HIRELINGS) ?? {}),
    };
  };
  const has = (all: string[], some: string[]) => some.every((s) => all.includes(s));
  // Only one of its two hirelings on record: it was never seen, so all of it was walked.
  assert.ok(has((await stood(affected({ drog: { level: 1, area: 17, day: 3, year: 900 } }))).stood, demo));
  // Its way ends where a square of it is missing: what lies behind was walked.
  const gap = await stood(
    affected(
      both(0, 0),
      demo.filter((s) => s !== "5,8"),
    ),
  );
  assert.ok(has(gap.stood, demo.slice(demo.indexOf("5,8") + 1)));
  assert.ok(!gap.stood.includes("5,7"));
  // Seen after play, its hirelings have a real day: they may have been met, and stay; the squares cannot be told apart, and go.
  const later = await stood(affected(both(3, 900)));
  assert.ok(has(later.met, ["sirhyron", "drog"]));
  assert.ok(!later.stood.includes("5,8"));
  // No record of hirelings: nothing to go by, so they go; and so again when a new one landed before the mended map did.
  const none = await stood(affected(null));
  assert.ok(!none.stood.includes("5,8"));
  assert.deepEqual((await stood({ ...affected(null), [HIRELINGS]: bytes({ checked: 1 }) })).stood, none.stood);
  // Met by the demonstration and later for real, at another level.
  const real = await stood(affected({ ...both(0, 0), drog: { level: 4, area: 0, day: 0, year: 0 } }));
  assert.deepEqual(
    real.met.filter((k) => k !== "checked"),
    ["drog"],
  );
});

test("the same on the PC host's files, and a file that cannot be read stays as it is", () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    for (const bad of ["", AUTOMAP, AUTOMAP_2, HIRELINGS]) {
      const dir = mkdtempSync(join(tmpdir(), "mm2-rows-"));
      try {
        for (const [name, b] of Object.entries(affected(both(0, 0)))) writeFileSync(join(dir, name), b);
        if (bad) writeFileSync(join(dir, bad), '{"0": cut');
        const was = Object.fromEntries(readdirSync(dir).map((n) => [n, readFileSync(join(dir, n), "utf8")]));
        const host = createCompanionHost({ rom: new Uint8Array(0x100), dataDir: dir });
        host.sink.deliver({ frame: 1, ram: new Uint8Array(0x10000), events: [] } as never);
        host.close();
        for (const [name, text] of Object.entries(was))
          assert.equal(readFileSync(join(dir, name), "utf8"), text, `${name} with ${bad} damaged`);
        assert.equal(readdirSync(dir).includes(AUTOMAP_2), bad !== AUTOMAP, `mended, ${bad}`);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  } finally {
    console.warn = warn;
  }
});
