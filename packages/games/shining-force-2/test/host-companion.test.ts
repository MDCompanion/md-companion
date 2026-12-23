// The companion's host (host.ts) on invented snapshots and events, with a temporary data folder:
// what it builds, what it serves, and that its log alone rebuilds the same view.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { createCompanionHost } from "../host.ts";
import type { CompanionHost } from "../host.ts";
import { FLAG, MAP } from "../memory-map.ts";
import { blankRam, putRecord, setFlag } from "./images.ts";

const none = new Uint8Array(0);
const hook = (frame: number, kind: string, fields: Record<string, string>, data = none) => ({ frame, kind, fields, data });

function partyRam(): Uint8Array {
  const ram = blankRam();
  ram[MAP.map.addr] = 3;
  putRecord(ram, MAP.allies.addr, 0, { name: "AB", level: 1, hpMax: 12, items: [4] });
  putRecord(ram, MAP.allies.addr, 1, { name: "C", level: 1, hpMax: 11 });
  putRecord(ram, MAP.allies.addr, 2, { name: "D", level: 3, hpMax: 9, cls: 6 });
  setFlag(ram, FLAG.joined);
  setFlag(ram, FLAG.joined + 1);
  return ram;
}

interface FakeRes {
  status: number;
  body: string;
  writeHead(status: number, headers?: Record<string, string>): FakeRes;
  write(chunk: string): boolean;
  end(chunk?: string | Uint8Array): void;
}
function fakeRes(): FakeRes {
  const res: FakeRes = {
    status: 0,
    body: "",
    writeHead(status) {
      res.status = status;
      return res;
    },
    write(chunk) {
      res.body += chunk;
      return true;
    },
    end(chunk) {
      if (chunk !== undefined) res.body += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("latin1");
    },
  };
  return res;
}
function fakeReq(method: string, body?: string): IncomingMessage {
  return Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(body)]), { method }) as unknown as IncomingMessage;
}
async function call(
  host: CompanionHost,
  method: string,
  path: string,
  body?: string,
): Promise<{ handled: boolean; status: number; body: string }> {
  const res = fakeRes();
  const handled = await host.routes(fakeReq(method, body), res as unknown as ServerResponse, new URL(`http://localhost${path}`));
  return { handled, status: res.status, body: res.body };
}

/** Plays an invented stretch into a host: a playthrough named, records, a line of text, a map shown, a member joining. */
function play(host: CompanionHost, ram: Uint8Array): void {
  host.sink.deliver({ frame: 2, ram: null, events: [hook(2, "campaign", { id: "tagA" })] });
  host.sink.deliver({ frame: 10, ram: ram.slice(), events: [] });
  host.sink.deliver({
    frame: 12,
    ram: null,
    events: [hook(12, "text", { message: "9", kind: "dialogue", speaker: "4", map: "3", battle: "" }, Uint8Array.from([2, 3]))],
  });
  host.sink.deliver({ frame: 14, ram: null, events: [hook(14, "scene", { kind: "exploring", detail: "" })] });
  host.sink.deliver({ frame: 200, ram: ram.slice(), events: [] });
  setFlag(ram, FLAG.joined + 2);
  host.sink.deliver({ frame: 204, ram: ram.slice(), events: [] });
}

test("the host builds the panels' view from what the page delivers", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sf2-host-"));
  const host = createCompanionHost({ rom: new Uint8Array(0x400), dataDir: dir, session: "s1" });
  try {
    assert.equal(host.view().playthrough, "", "nothing on show in an empty folder");
    play(host, partyRam());
    const v = host.view();
    assert.equal(v.playthrough, "tagA");
    assert.deepEqual(
      v.roster.map((m) => [m.index, m.level]),
      [
        [0, 1],
        [1, 1],
        [2, 3],
      ],
    );
    assert.deepEqual(v.roster[2].classes, [6]);
    const map = v.maps.find((m) => m.map === 3);
    assert.ok(map);
    assert.equal(map.squares, 110);
    assert.equal(v.lineCount, 1);
    // No name tables in this ROM: no names, whatever the records hold.
    assert.deepEqual(v.names, { item: {}, class: {}, spell: {}, ally: {}, enemy: {} });
    const lines = host.lines();
    assert.equal(lines.length, 1);
    assert.equal(lines[0].speaker, 4);
    assert.equal(lines[0].map, 3);
    assert.deepEqual(host.lines(lines[0].seq), []);
    const live = host.live();
    assert.equal(live.connected, true);
    assert.equal(live.map, 3);
    assert.equal(live.battle, null);
    assert.equal(live.scene, "exploring");
    assert.ok(host.status().stored > 0);
  } finally {
    host.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the companion's routes: the view, lines, squares seen and the player's labels", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sf2-host-"));
  const host = createCompanionHost({ rom: new Uint8Array(0x400), dataDir: dir, session: "s1" });
  try {
    // Before any playthrough there is nothing to name things in.
    let r = await call(host, "POST", "/companion/label", JSON.stringify({ what: "map", index: 4, label: "Aaa" }));
    assert.equal(r.status, 409);
    play(host, partyRam());
    assert.equal((await call(host, "GET", "/elsewhere")).handled, false);
    r = await call(host, "GET", "/companion/view");
    assert.equal(r.status, 200);
    const body = JSON.parse(r.body);
    assert.equal(body.view.roster.length, 3);
    assert.equal(body.lines, 1);
    assert.equal(body.live.map, 3);
    r = await call(host, "GET", "/companion/lines?after=-1");
    assert.equal(JSON.parse(r.body).length, 1);
    r = await call(host, "GET", "/companion/seen?map=3");
    assert.equal(JSON.parse(r.body).squares, "0:0-a;1:0-a;2:0-a;3:0-a;4:0-a;5:0-a;6:0-a;7:0-a;8:0-a;9:0-a");
    r = await call(host, "GET", "/companion/map/3.png");
    assert.equal(r.status, 404, "no picture of the map was delivered");

    r = await call(host, "POST", "/companion/label", JSON.stringify({ what: "map", index: 4, label: "  Aaa\u0001 " }));
    assert.equal(r.status, 200);
    r = await call(host, "POST", "/companion/label", JSON.stringify({ what: "speaker", index: 4, label: "Bbb" }));
    assert.equal(r.status, 200);
    r = await call(host, "POST", "/companion/label", JSON.stringify({ what: "playthrough", label: "Ccc" }));
    assert.equal(r.status, 200);
    for (const bad of [
      "{",
      JSON.stringify({ what: "other", index: 1, label: "x" }),
      JSON.stringify({ what: "map", index: 1 }),
      JSON.stringify({ what: "map", index: "12", label: "x" }),
    ]) {
      r = await call(host, "POST", "/companion/label", bad);
      assert.equal(r.status, 400, bad);
    }
    const v = host.view();
    assert.deepEqual(v.labels.map, { 4: "Aaa" });
    assert.deepEqual(v.labels.speaker, { 4: "Bbb" });
    assert.equal(v.label, "Ccc");
    r = await call(host, "GET", "/companion/journal.md");
    assert.equal(r.status, 200);
    assert.match(r.body, /^# Journal: Ccc/);
    assert.match(r.body, /\*\*Bbb:\*\*/, "the speaker's label is used");
  } finally {
    host.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a second host on the same folder rebuilds the same view from the log alone", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sf2-host-"));
  let first: { roster: unknown; maps: unknown; battles: unknown; lines: unknown; seen: string } | null = null;
  const a = createCompanionHost({ rom: new Uint8Array(0x400), dataDir: dir, session: "s1" });
  try {
    play(a, partyRam());
    await call(a, "POST", "/companion/label", JSON.stringify({ what: "map", index: 3, label: "Aaa" }));
    const v = a.view();
    first = {
      roster: v.roster,
      maps: v.maps,
      battles: v.battles,
      lines: a.lines(),
      seen: JSON.parse((await call(a, "GET", "/companion/seen?map=3")).body).squares,
    };
  } finally {
    a.close();
  }
  const b = createCompanionHost({ rom: new Uint8Array(0x400), dataDir: dir, session: "s2" });
  try {
    const v = b.view();
    assert.equal(v.playthrough, "tagA", "the playthrough played last is on show");
    assert.deepEqual(v.roster, first.roster);
    assert.deepEqual(v.maps, first.maps);
    assert.deepEqual(v.battles, first.battles);
    assert.deepEqual(v.labels.map, { 3: "Aaa" });
    assert.deepEqual(b.lines(), first.lines);
    // What was seen carries on into the tracker: the wide view's squares are the same.
    assert.equal(JSON.parse((await call(b, "GET", "/companion/seen?map=3")).body).squares, first.seen);
    // The recap is of the session before this one.
    assert.ok(v.recap);
    assert.deepEqual(v.recap.joined.sort(), [0, 1, 2]);
    // Until the game names the playthrough, nothing is written to its log.
    b.sink.deliver({ frame: 300, ram: partyRam(), events: [] });
    assert.equal(b.status().stored, 0);
    assert.deepEqual(b.view().roster, first.roster);
  } finally {
    b.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
