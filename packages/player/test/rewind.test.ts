// Rewind and autosave, as far as they are plain logic (rewind.ts, autosave.ts), and the
// server routes that keep autosaves.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AUTOSAVE_CHOICES,
  AUTOSAVE_DEFAULT,
  AUTOSAVE_MIN_PLAY_MS,
  autosNewestFirst,
  autosaveAllowed,
  autosaveDue,
  debugAddress,
  nextAutoFile,
} from "../autosave.ts";
import type { AutosaveMoment } from "../autosave.ts";
import {
  REWIND_CHOICES,
  REWIND_DEFAULT,
  REWIND_EVERY,
  RewindHistory,
  applyDelta,
  flatten,
  layoutOf,
  rewindCapacity,
  rewindStored,
  rewindLabel,
  rewindSpeed,
  unflatten,
  xorDelta,
} from "../rewind.ts";
import { createPlayRoutes } from "../routes.ts";
import { saveGames } from "./savegames.ts";
import { Genesis, buttonMask, encodeState } from "../../machine/src/index.ts";
import type { MachineState } from "../../machine/src/index.ts";
import { localPath } from "../../games/shared/localdata.ts";
import { drawWide } from "../../wideview/render.ts";

const same = (a: MachineState, b: MachineState) => assert.deepEqual(encodeState(a), encodeState(b));

test("a snapshot laid out flat comes back the same, numbers, flags and arrays alike", () => {
  const value = {
    a: new Uint8Array([1, 2, 3]),
    b: { c: -0.5, d: true, e: [1, 2 ** 40, NaN], f: new Int32Array([-7, 9]) },
    g: null,
    h: Infinity,
    s: "kept",
  };
  const layout = layoutOf(value);
  assert.equal(layout.size % 8, 0);
  const flat = new Uint8Array(layout.size);
  assert.equal(flatten(value, layout, flat), true);
  const back = unflatten(layout, flat) as typeof value;
  assert.deepEqual(back, value);
  assert.ok(back.b.f instanceof Int32Array);
  assert.equal(typeof back.b.d, "boolean");
  // Another shape is refused, so that a new layout is made for it.
  assert.equal(flatten({ ...value, a: new Uint8Array(4) }, layout, new Uint8Array(layout.size)), false);
  assert.equal(flatten({ ...value, extra: 1 }, layout, new Uint8Array(layout.size)), false);
  assert.equal(flatten({ ...value, s: "other" }, layout, new Uint8Array(layout.size)), false);
});

test("a difference keeps only the changed words and turns either array into the other", () => {
  const a = new Uint32Array(1000);
  const b = new Uint32Array(1000);
  for (let i = 0; i < 1000; i++) a[i] = b[i] = i * 2654435761;
  b[3] ^= 1;
  b[5] ^= 2; // one unchanged word between: kept in the same run
  b[900] = 0;
  const delta = xorDelta(a, b, new Uint32Array(1002));
  assert.ok(delta.length <= 2 + 3 + 2 + 1, `${delta.length} words`);
  const c = a.slice();
  applyDelta(c, delta);
  assert.deepEqual(c, b);
  applyDelta(c, delta);
  assert.deepEqual(c, a);
  assert.equal(xorDelta(a, a.slice(), new Uint32Array(1002)).length, 0, "no change, no bytes");
});

/** A cartridge of our own that counts in work RAM every instruction, with the buttons it reads stored too. */
function counter(): Uint8Array {
  const rom = new Uint8Array(0x10000);
  const words = [
    0x5279,
    0x00ff,
    0x0000, // addq.w #1,$FF0000
    0x13f9,
    0x00a1,
    0x0003,
    0x00ff,
    0x0010, // move.b $A10003,$FF0010 (the controller port)
    0x60ee, // bra.s back to the start
  ];
  rom.set([0x00, 0xff, 0xff, 0x00, 0x00, 0x00, 0x02, 0x00]);
  words.forEach((w, i) => {
    rom.set([w >> 8, w & 0xff], 0x200 + i * 2);
  });
  return rom;
}

test("rewinding N snapshots gives exactly the machine state captured then", () => {
  const m = new Genesis(counter(), { battery: true, sound: true });
  const history = new RewindHistory(1000);
  const kept = new Map<number, MachineState>();
  for (let f = 0; f < 200; f++) {
    m.setButtons(0, f % 7 === 0 ? buttonMask("A") : 0);
    if (m.battery) m.battery[f % 64] = f; // the cartridge's memory changes too
    m.runFrame();
    if (m.frame % REWIND_EVERY === 0) {
      const s = m.snapshot();
      kept.set(m.frame, s);
      history.push(s, m.frame, `tag${m.frame >> 6}`);
    }
  }
  assert.equal(history.size, 100);
  assert.equal(history.frame, 200);
  for (const n of [1, 5, 30]) {
    for (let i = 0; i < n; i++) assert.equal(history.stepBack(), true);
    const frame: number = history.frame!;
    m.restore(history.restore() as MachineState);
    same(m.snapshot(), kept.get(frame)!);
    assert.equal(history.tag, `tag${frame >> 6}`);
    m.restore(kept.get(200)!); // the machine itself plays no part in the history
  }
  assert.equal(history.frame, 200 - REWIND_EVERY * 36);
  // Play carries on from there: the newer snapshots are gone, and new ones follow on.
  m.restore(history.restore() as MachineState);
  for (let f = 0; f < 10; f++) {
    m.runFrame();
    if (m.frame % REWIND_EVERY === 0) history.push(m.snapshot(), m.frame, "after");
  }
  assert.equal(history.size, 100 - 36 + 5);
  for (let i = 0; i < 5; i++) history.stepBack();
  m.restore(history.restore() as MachineState);
  same(m.snapshot(), kept.get(200 - REWIND_EVERY * 36)!);
});

test("the history keeps no more than asked for, and stops at its oldest snapshot", () => {
  const m = new Genesis(counter());
  const history = new RewindHistory(10);
  const kept: MachineState[] = [];
  for (let f = 0; f < 40; f++) {
    m.runFrame();
    kept.push(m.snapshot());
    history.push(kept[kept.length - 1], m.frame, "");
  }
  assert.equal(history.size, 10);
  let steps = 0;
  while (history.stepBack()) {
    assert.ok(steps < 9, "rewind continued past the oldest of ten snapshots");
    steps++;
  }
  assert.equal(steps, 9);
  same(history.restore() as MachineState, kept[30]);
  assert.deepEqual(history.stats().oldestFrame, 31);
  // Shortened when the setting is.
  history.capacity = 1;
  history.trim();
  assert.equal(history.size, 1);
  history.capacity = 0;
  history.trim();
  assert.equal(history.size, 0);
  assert.equal(history.restore(), null);
  assert.equal(history.stepBack(), false);
});

test("a snapshot of another shape is kept whole, and rewinding across it still gives it back", () => {
  const quiet = new Genesis(counter());
  const loud = new Genesis(counter(), { sound: true }); // a snapshot with sound has another shape
  const history = new RewindHistory(100);
  quiet.runFrame();
  const a = quiet.snapshot();
  history.push(a, 1, "a");
  loud.runFrame();
  loud.runFrame();
  const b = loud.snapshot();
  history.push(b, 2, "b");
  loud.runFrame();
  history.push(loud.snapshot(), 3, "c");
  history.stepBack();
  same(history.restore() as MachineState, b);
  history.stepBack();
  same(history.restore() as MachineState, a);
  assert.equal(history.tag, "a");
});

test("a ceiling on bytes shortens the history instead of growing without end", () => {
  const history = new RewindHistory(1000, 4000);
  for (let f = 0; f < 50; f++) {
    const big = new Uint8Array(4096);
    for (let i = 0; i < big.length; i++) big[i] = (i * 31 + f * 17) & 0xff; // nearly every byte changes
    history.push({ big }, f, "");
  }
  assert.ok(history.size < 5, `${history.size} snapshots`);
  assert.ok(history.stats().bytes < 4000 + 3 * 4096 + 64);
});

test("on the real game, a rewind restores the machine exactly", (t) => {
  const cfgPath = localPath("config.json");
  const cfg = existsSync(cfgPath) ? JSON.parse(readFileSync(cfgPath, "utf8")) : {};
  if (!cfg.romPath || !existsSync(cfg.romPath)) {
    t.skip("no local ROM");
    return;
  }
  const m = new Genesis(new Uint8Array(readFileSync(cfg.romPath)), { battery: true, sound: true, render: drawWide });
  const history = new RewindHistory(rewindCapacity(1));
  const kept = new Map<number, Uint8Array>();
  for (let f = 0; f < 600; f++) {
    m.runFrame();
    if (m.frame % REWIND_EVERY === 0) {
      const s = m.snapshot();
      if (m.frame % 50 === 0) kept.set(m.frame, encodeState(s));
      history.push(s, m.frame, "");
    }
  }
  while (history.frame! > 300) {
    const before = history.frame!;
    assert.ok(history.stepBack() && history.frame! < before, `rewind stalled at frame ${before}`);
  }
  assert.equal(history.frame, 300);
  m.restore(history.restore() as MachineState);
  assert.deepEqual(encodeState(m.snapshot()), kept.get(300));
  // and the game goes on from there as it did the first time
  const ahead = new Genesis(m.rom, { battery: true, sound: true, render: drawWide });
  ahead.restore(m.snapshot());
  for (let f = 0; f < 50; f++) {
    m.runFrame();
    ahead.runFrame();
  }
  assert.deepEqual(m.ram, ahead.ram);
});

test("rewind is on at 30 seconds unless chosen, a stored 15 minutes becomes 5, and it runs backwards faster the longer it is held", () => {
  assert.equal(REWIND_DEFAULT, "0.5");
  assert.deepEqual(
    REWIND_CHOICES.map((c) => c.label),
    ["Off", "15 seconds", "30 seconds", "1 minute", "2 minutes", "5 minutes"],
  );
  assert.deepEqual(["0", "1", "5", "0.25", "15", null].map(rewindStored), ["0", "1", "5", "0.25", "5", null]);
  assert.ok(Math.abs(rewindCapacity(0.5) * REWIND_EVERY - 1798) <= REWIND_EVERY, "30 seconds is about 1,798 frames");
  assert.equal(rewindCapacity(0), 0);
  assert.ok(Math.abs(rewindCapacity(1) * REWIND_EVERY - 3595) <= REWIND_EVERY, "a minute is about 3,595 frames");
  assert.equal(rewindSpeed(0), 2);
  assert.equal(rewindSpeed(3000), 4);
  assert.equal(rewindSpeed(6000), 8);
  assert.equal(rewindSpeed(60000), 16);
  assert.equal(rewindLabel(0), "-0:00");
  assert.equal(rewindLabel(42 * 59.92), "-0:42");
  assert.equal(rewindLabel(725 * 59.92), "-12:05");
});

test("autosave is on by default, every five minutes, and off in test modes unless asked for", () => {
  assert.equal(AUTOSAVE_DEFAULT, "5");
  assert.ok(AUTOSAVE_CHOICES.some((c) => c.value === AUTOSAVE_DEFAULT));
  assert.equal(AUTOSAVE_CHOICES[0].label, "Off");
  assert.equal(autosaveAllowed(new URLSearchParams("")), true);
  assert.equal(autosaveAllowed(new URLSearchParams("bg=1")), false);
  assert.equal(autosaveAllowed(new URLSearchParams("dev=flight")), false);
  assert.equal(autosaveAllowed(new URLSearchParams("bg=1&dev=flight&autosave=1")), true);
  assert.equal(autosaveAllowed(new URLSearchParams("view=fill")), true);
});

test("an autosave is made on the timer, or on menu and hiding after a few seconds of play, and never when it should not be", () => {
  const base: AutosaveMoment = {
    everyMinutes: 5,
    playMs: 0,
    frames: 100,
    reason: "timer",
    atTitle: false,
    settling: false,
    rewinding: false,
    stopped: false,
    allowed: true,
  };
  const due = (change: Partial<AutosaveMoment>) => autosaveDue({ ...base, ...change });
  assert.equal(due({ playMs: 299000 }), false);
  assert.equal(due({ playMs: 300000 }), true);
  assert.equal(due({ everyMinutes: 1, playMs: 60000 }), true);
  assert.equal(due({ reason: "menu", playMs: AUTOSAVE_MIN_PLAY_MS - 1 }), false);
  assert.equal(due({ reason: "menu", playMs: AUTOSAVE_MIN_PLAY_MS }), true);
  assert.equal(due({ reason: "hidden", playMs: 20000 }), true);
  const always = { playMs: 1e9 };
  assert.equal(due({ ...always, everyMinutes: 0 }), false, "off");
  assert.equal(due({ ...always, atTitle: true }), false, "title screen");
  assert.equal(due({ ...always, untouched: true }), false, "no button given to the game since the last one");
  assert.equal(due({ ...always, untouched: false }), true);
  assert.equal(due({ ...always, settling: true }), false, "a game just starting, playthrough not yet known");
  assert.equal(due({ ...always, rewinding: true }), false, "rewinding");
  assert.equal(due({ ...always, stopped: true }), false, "another page has the game");
  assert.equal(due({ ...always, frames: 0 }), false, "nothing ran since the last one");
  assert.equal(due({ ...always, allowed: false }), false, "?dev= or ?bg=1");
});

test("autosaves go into an unused file, else over the oldest, and are listed newest first", () => {
  assert.equal(nextAutoFile([null, null, null]), 0);
  assert.equal(nextAutoFile([10, null, null]), 1);
  assert.equal(nextAutoFile([10, 20, 30]), 0);
  assert.equal(nextAutoFile([40, 20, 30]), 1);
  assert.deepEqual(
    autosNewestFirst([
      { auto: 0, savedAt: 5, thumb: true },
      { auto: 1, savedAt: null, thumb: false },
      { auto: 2, savedAt: 9, thumb: false },
    ]).map((a) => a.auto),
    [2, 0],
  );
});

test("the server keeps the last three autosaves apart from the twelve slots", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sfc-auto-"));
  const routes = createPlayRoutes(null, dir, saveGames);
  const server = createServer(async (req, res) => {
    if (!(await routes(req, res, new URL(req.url ?? "/", "http://127.0.0.1")))) {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  type Auto = { auto: number; savedAt: number | null; thumb: boolean };
  const autos = async () => (await (await fetch(`${base}/save/autos`)).json()) as Auto[];
  const put = async (n: number) =>
    ((await (await fetch(`${base}/save/auto`, { method: "PUT", body: new Uint8Array([n]) })).json()) as { auto: number }).auto;
  try {
    assert.deepEqual(
      (await autos()).map((a) => a.savedAt),
      [null, null, null],
    );
    assert.equal((await fetch(`${base}/save/auto0`)).status, 204);
    const written: number[] = [];
    for (let n = 1; n <= 4; n++) {
      written.push(await put(n));
      assert.equal(
        (await fetch(`${base}/save/autothumb${written[written.length - 1]}`, { method: "PUT", body: new Uint8Array([0x89, n]) })).status,
        200,
      );
      await new Promise((done) => setTimeout(done, 15)); // so that the files' times differ
    }
    assert.deepEqual(written, [0, 1, 2, 0], "three files in turn: the fourth replaces the first");
    const list = await autos();
    assert.ok(list.every((a) => a.savedAt !== null && a.thumb));
    assert.deepEqual(new Uint8Array(await (await fetch(`${base}/save/auto0`)).arrayBuffer()), new Uint8Array([4]));
    assert.deepEqual(new Uint8Array(await (await fetch(`${base}/save/autothumb0`)).arrayBuffer()), new Uint8Array([0x89, 4]));
    // A new autosave removes the old picture of its file before the new one comes.
    assert.equal(await put(5), 1);
    assert.equal((await autos())[1].thumb, false);
    // The twelve slots are not touched, and an autosave cannot be written as a slot or the other way round.
    const slots = (await (await fetch(`${base}/save/slots`)).json()) as { savedAt: number | null }[];
    assert.equal(slots.length, 12);
    assert.ok(slots.every((s) => s.savedAt === null));
    assert.equal((await fetch(`${base}/save/auto2`, { method: "PUT", body: new Uint8Array([9]) })).status, 405);
    assert.equal((await fetch(`${base}/save/autothumb3`, { method: "PUT", body: new Uint8Array([9]) })).status, 404, "only three");
    assert.deepEqual(readdirSync(dir).sort(), ["auto0.bin", "auto1.bin", "auto2.bin", "autothumb0.png", "autothumb2.png"]);
    for (const name of ["rewind", "autosave"]) assert.equal((await fetch(`${base}/packages/player/${name}.ts`)).status, 200, name);
  } finally {
    await new Promise((done) => server.close(done));
  }
});

test("the page's parts are on window only at a test address", () => {
  assert.equal(debugAddress(new URLSearchParams("")), false);
  assert.equal(debugAddress(new URLSearchParams("play=starflight&copy=1&view=fill")), false);
  assert.equal(debugAddress(new URLSearchParams("bg=0")), false);
  assert.equal(debugAddress(new URLSearchParams("bg=1")), true);
  assert.equal(debugAddress(new URLSearchParams("dev=flight")), true);
  assert.equal(debugAddress(new URLSearchParams("play=starflight&debug=1")), true);
});
