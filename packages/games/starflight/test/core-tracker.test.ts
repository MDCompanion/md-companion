import { test } from "node:test";
import assert from "node:assert/strict";
import { REV01, SessionTracker, type HookEvent } from "../core/index.ts";

function ram(opts: {
  cls: number;
  hours?: [number, number, number, number];
  balance?: number;
  captain?: string;
  x?: number;
  y?: number;
  sys?: [number, number];
}): Uint8Array {
  const r = new Uint8Array(0x10000);
  const put = (addr: number, bytes: number[]) => r.set(bytes, addr & 0xffff);
  put(REV01.locationClass.addr, [0, opts.cls]);
  put(REV01.dateHourBcd.addr, opts.hours ?? [0, 1, 1, 0x20]);
  const b = opts.balance ?? 50000;
  put(REV01.balance.addr, [b >>> 24, (b >> 16) & 255, (b >> 8) & 255, b & 255]);
  put(
    REV01.captainName.addr,
    [...(opts.captain ?? "CAPT")].map((c) => c.charCodeAt(0)),
  );
  put(REV01.coordX.addr, [0, opts.x ?? 0, 0, opts.y ?? 0]);
  put(REV01.systemX.addr, [0, opts.sys?.[0] ?? 125, 0, opts.sys?.[1] ?? 100]);
  return r;
}
const types = (evs: { type: string }[]) => evs.map((e) => e.type);
const wrap = (frame: number, start: number, next: number, text: string, stack = "169FA"): HookEvent => ({
  frame,
  kind: "wrap",
  fields: { start: start.toString(16), next: next.toString(16), flags: "0", stack },
  data: new TextEncoder().encode(text),
});

test("location transitions produce launch, jump and arrival events", () => {
  const t = new SessionTracker();
  assert.deepEqual(types(t.onSnapshot(1, ram({ cls: 1 })).events), ["state_discontinuity"]);
  assert.deepEqual(types(t.onSnapshot(2, ram({ cls: 2 })).events), ["launched"]);
  const jump = t.onSnapshot(3, ram({ cls: 3, x: 126, y: 100, hours: [1, 1, 1, 0x20] })).events;
  assert.deepEqual(types(jump), ["jumped"]);
  assert.deepEqual((jump[0] as { from: unknown }).from, { x: 125, y: 100 });
  const arrive = t.onSnapshot(4, ram({ cls: 2, sys: [140, 101], hours: [2, 1, 1, 0x20] })).events;
  assert.deepEqual(types(arrive), ["entered_system"]);
  assert.deepEqual(arrive[0].galaxy, { x: 140, y: 101 });
  assert.equal(arrive[0].stardate, "02:01-01-4620");
});

test("a spend is reported once, with its amount", () => {
  const t = new SessionTracker();
  t.onSnapshot(1, ram({ cls: 1, balance: 50000 }));
  const e = t.onSnapshot(2, ram({ cls: 1, balance: 49700 })).events;
  assert.deepEqual(
    e.map((x) => [x.type, (x as { delta?: number }).delta]),
    [["balance_changed", -300]],
  );
  assert.deepEqual(t.onSnapshot(3, ram({ cls: 1, balance: 49700 })).events, []);
});

test("loading an earlier state is a discontinuity and fabricates nothing", () => {
  const t = new SessionTracker();
  t.onSnapshot(1, ram({ cls: 3, x: 140, y: 101, hours: [9, 2, 1, 0x20], balance: 42000 }));
  // Earlier time, different place, different money: all explained by the reload.
  const e = t.onSnapshot(2, ram({ cls: 1, hours: [0, 1, 1, 0x20], balance: 50000 })).events;
  assert.deepEqual(
    e.map((x) => [x.type, (x as { reason?: string }).reason]),
    [["state_discontinuity", "time_went_back"]],
  );
  assert.equal(e[0].galaxy, null);
  // A different captain is a different campaign.
  const c = t.onSnapshot(3, ram({ cls: 1, captain: "OTHER" })).events;
  assert.equal((c[0] as { reason?: string }).reason, "campaign_changed");
});

test("a jump the source reports is a discontinuity even when game time did not move", () => {
  const t = new SessionTracker();
  t.onSnapshot(1, ram({ cls: 1, balance: 50000 }));
  t.onSnapshot(2, ram({ cls: 2, balance: 49000 })); // launched, and spent
  // Rewound a few seconds: same game hour, back in the starport with the money unspent.
  assert.deepEqual(t.onHook({ frame: 3, kind: "jump", fields: {}, data: new Uint8Array(0) }), []);
  const e = t.onSnapshot(3, ram({ cls: 1, balance: 50000 })).events;
  assert.deepEqual(
    e.map((x) => [x.type, (x as { reason?: string }).reason]),
    [["state_discontinuity", "state_restored"]],
  );
  // Only the next snapshot: play then goes on as usual.
  assert.deepEqual(types(t.onSnapshot(4, ram({ cls: 2, balance: 50000 })).events), ["launched"]);
});

test("wrapped lines are grouped into messages and identified by address", () => {
  const t = new SessionTracker();
  t.onSnapshot(10, ram({ cls: 1 }));
  const a = t.onHook(wrap(11, 0x30382, 0x30399, "FIRST LINE"))[0] as { id: string; message: number; source: string; text: string };
  const b = t.onHook(wrap(11, 0x30399, 0x303bc, "SECOND LINE"))[0] as typeof a;
  const c = t.onHook(wrap(40, 0x226fc, 0x22712, "ANOTHER MESSAGE", "2434"))[0] as typeof a;
  assert.equal(a.id, "rom:030382");
  assert.equal(a.message, 0x30382);
  assert.equal(b.message, 0x30382, "second line continues the first message");
  assert.equal(a.source, "notice");
  assert.equal(c.message, 0x226fc);
  assert.equal(c.source, "message");
  assert.deepEqual(t.onHook(wrap(41, 0x22712, 0x22713, "   ")), [], "blank lines are dropped");
});

test("a starport room is named after the layout it drew", () => {
  const t = new SessionTracker();
  t.onHook({ frame: 1, kind: "layout", fields: { script: "7993C", caller: "13EDC" }, data: new Uint8Array() });
  // Without a ROM the stack cannot be read, so the screen stays null; the room is applied only to "starport.room".
  const s = t.onSnapshot(2, ram({ cls: 1 })).state;
  assert.equal(s.location.class, "starport");
  assert.equal(s.campaign, "CAPT");
});

test("an orbit counts only after the ship has sat still with the flag set", () => {
  const t = new SessionTracker();
  const orbit = (x: number, y: number) => {
    const r = ram({ cls: 2 });
    r.set([1], REV01.inOrbit.addr & 0xffff);
    r.set([x >> 8, x & 255, y >> 8, y & 255], REV01.inSystemX.addr & 0xffff);
    return r;
  };
  t.onSnapshot(0, ram({ cls: 1 }));
  // Launch sequence: flag set while the ship is still moving.
  assert.deepEqual(types(t.onSnapshot(4, orbit(3520, 4480)).events), ["launched"]);
  assert.deepEqual(types(t.onSnapshot(8, orbit(3520, 4000)).events), []);
  assert.deepEqual(types(t.onSnapshot(12, orbit(3530, 3120)).events), []);
  assert.deepEqual(types(t.onSnapshot(40, orbit(3530, 3120)).events), [], "not settled yet");
  const e = t.onSnapshot(80, orbit(3530, 3120)).events;
  assert.deepEqual(types(e), ["orbited"]);
  assert.equal((e[0] as { planet: { key: string } }).planet.key, "125,100:3530,3120");
  // (No object table in this snapshot, so the planet is known by position.)
  // Coming back later a little off the first position is the same planet.
  t.onSnapshot(84, ram({ cls: 2 }));
  t.onSnapshot(200, orbit(3560, 3100));
  const again = t.onSnapshot(280, orbit(3560, 3100)).events;
  assert.equal((again[0] as { planet: { key: string } }).planet.key, "125,100:3530,3120");
});

test("game time leaping forward between snapshots is a discontinuity", () => {
  const t = new SessionTracker();
  t.onSnapshot(1, ram({ cls: 2, hours: [1, 1, 1, 0x20], balance: 50000 }));
  const e = t.onSnapshot(2, ram({ cls: 2, hours: [0x22, 1, 1, 0x20], balance: 42000 })).events;
  assert.deepEqual(
    e.map((x) => [x.type, (x as { reason?: string }).reason]),
    [["state_discontinuity", "time_jumped"]],
  );
});

test("a status report drawn in pieces becomes one journal line; menus do not", () => {
  const t = new SessionTracker();
  t.onSnapshot(10, ram({ cls: 2 }));
  const piece = (frame: number, pos: number, text: string): HookEvent => ({
    frame,
    kind: "print",
    fields: { pos: pos.toString(16), ptr: "ff8996", caller: "98ba" },
    data: new TextEncoder().encode(text),
  });
  assert.deepEqual(t.onHook(piece(12, 0x2b08, "SOMEONE ")), []);
  assert.deepEqual(t.onHook(piece(12, 0x2b1a, "DOES A THING.")), []);
  assert.deepEqual(t.onHook(piece(12, 0x2408, "MENU ITEM")), []);
  const e = t.onSnapshot(16, ram({ cls: 2 })).events as { type: string; text?: string; source?: string }[];
  assert.deepEqual(
    e.map((x) => [x.type, x.text, x.source]),
    [["text_line", "SOMEONE DOES A THING.", "report"]],
  );
});

test("a savestate tag separates two playthroughs that share a captain name", () => {
  const t = new SessionTracker();
  const tag = (frame: number, id: string): HookEvent => ({ frame, kind: "campaign", fields: { id }, data: new Uint8Array() });
  t.onHook(tag(1, "aaaa1111"));
  assert.equal(t.onSnapshot(2, ram({ cls: 1 })).state.campaign, "aaaa1111-CAPT");
  // A second new game with the same captain name gets a new tag.
  t.onHook(tag(3, "bbbb2222"));
  const second = t.onSnapshot(4, ram({ cls: 1 }));
  assert.equal(second.state.campaign, "bbbb2222-CAPT");
  assert.equal((second.events[0] as { reason?: string }).reason, "campaign_changed");
  // Loading a savestate of the first playthrough brings its tag back, and its log with it.
  t.onHook(tag(5, "aaaa1111"));
  assert.equal(t.onSnapshot(6, ram({ cls: 1 })).state.campaign, "aaaa1111-CAPT");
  // No log exists until the captain has a name.
  assert.equal(t.onSnapshot(7, ram({ cls: 1, captain: "" })).state.campaign, "");
});

test("with the system object table, a planet is known by its place in the table", () => {
  const t = new SessionTracker();
  const orbit = (x: number, y: number) => {
    const r = ram({ cls: 2 });
    const put16 = (addr: number, v: number) => r.set([v >> 8, v & 255], addr & 0xffff);
    r.set([1], REV01.inOrbit.addr & 0xffff);
    put16(REV01.inSystemX.addr, x);
    put16(REV01.inSystemY.addr, y);
    put16(REV01.systemObjectCount.addr, 3);
    const table: [number, number][] = [
      [114, 78],
      [159, 43],
      [114, 50],
    ]; // star, then two planets (coarse units)
    table.forEach(([cx, cy], i) => {
      put16(REV01.systemObjects.addr + i * 38, cx);
      put16(REV01.systemObjects.addr + i * 38 + 2, cy);
    });
    return r;
  };
  t.onSnapshot(0, ram({ cls: 2 }));
  const s0 = t.onSnapshot(4, orbit(4932, 3298)).state;
  assert.deepEqual(s0.location.systemObjects[1], { index: 1, x: 4970, y: 3344 });
  const e = t.onSnapshot(100, orbit(4932, 3298)).events as { type: string; planet?: { key: string; x: number; index?: number } }[];
  assert.equal(e[0].type, "orbited");
  assert.equal(e[0].planet!.key, "125,100:p1");
  assert.equal(e[0].planet!.x, 4970, "the planet's own position, not where the ship happened to stop");
});

test("what a system holds is reported once its table has held still, once per system, and again only if it differs", () => {
  const t = new SessionTracker();
  const inSystem = (table: [number, number][], cls = 2, sys: [number, number] = [125, 100]) => {
    const r = ram({ cls, sys });
    const put16 = (addr: number, v: number) => r.set([v >> 8, v & 255], addr & 0xffff);
    put16(REV01.inSystemX.addr, 1000);
    put16(REV01.inSystemY.addr, 1000);
    put16(REV01.systemObjectCount.addr, table.length);
    table.forEach(([cx, cy], i) => {
      put16(REV01.systemObjects.addr + i * 38, cx);
      put16(REV01.systemObjects.addr + i * 38 + 2, cy);
    });
    return r;
  };
  const seen = (evs: { type: string }[]) =>
    evs.filter((e) => e.type === "system_seen") as unknown as {
      system: { x: number; y: number };
      star: { x: number; y: number };
      planets: { index: number; x: number; y: number }[];
    }[];
  const A: [number, number][] = [
    [114, 78],
    [159, 43],
    [114, 50],
  ];
  t.onSnapshot(0, inSystem(A));
  t.onSnapshot(4, inSystem(A));
  assert.deepEqual(seen(t.onSnapshot(20, inSystem(A)).events), [], "not before the table has held still");
  const first = seen(t.onSnapshot(40, inSystem(A)).events);
  assert.equal(first.length, 1);
  assert.deepEqual(first[0].system, { x: 125, y: 100 });
  assert.deepEqual(first[0].star, { x: 114 * 32 - 118, y: (150 - 78) * 32 - 80 });
  assert.deepEqual(first[0].planets, [
    { index: 1, x: 4970, y: 3344 },
    { index: 2, x: 3530, y: 3120 },
  ]);
  assert.deepEqual(seen(t.onSnapshot(80, inSystem(A)).events), [], "once");
  // Away to hyperspace and back: the same table is not reported again.
  t.onSnapshot(84, inSystem([], 3));
  t.onSnapshot(88, inSystem(A));
  assert.deepEqual(seen(t.onSnapshot(140, inSystem(A)).events), []);
  // A table that reads differently is reported again.
  const B: [number, number][] = [
    [114, 78],
    [159, 43],
    [114, 50],
    [60, 60],
  ];
  t.onSnapshot(144, inSystem(B));
  assert.equal(seen(t.onSnapshot(200, inSystem(B)).events)[0].planets.length, 3);
  // A table that fails its checks is not reported.
  t.onSnapshot(
    204,
    inSystem(
      [
        [0, 0],
        [10, 10],
      ],
      2,
      [130, 100],
    ),
  );
  assert.deepEqual(
    seen(
      t.onSnapshot(
        300,
        inSystem(
          [
            [0, 0],
            [10, 10],
          ],
          2,
          [130, 100],
        ),
      ).events,
    ),
    [],
  );
  // Tables the log already holds are not reported by a new tracker.
  const t2 = new SessionTracker();
  t2.addKnownSystems(first);
  t2.onSnapshot(0, inSystem(A));
  t2.onSnapshot(4, inSystem(A));
  assert.deepEqual(seen(t2.onSnapshot(60, inSystem(A)).events), []);
});
