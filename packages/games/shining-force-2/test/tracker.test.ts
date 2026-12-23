// The tracker and the feed's receiving end on invented memory images and invented events.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCompanionHost } from "../host.ts";
import { FLAG, MAP, RECORD, RECORD_SIZE } from "../memory-map.ts";
import { Tracker, withoutContent } from "../tracker.ts";
import type { GameEvent } from "../tracker.ts";
import { blankRam, put16, putRecord, setFlag } from "./images.ts";

const LETTERS = ["", " ", "A", "B"];
const types = (events: GameEvent[]) => events.map((e) => e.type);

function started(): { tracker: Tracker; ram: Uint8Array } {
  const ram = blankRam();
  ram[MAP.map.addr] = 3;
  putRecord(ram, MAP.allies.addr, 0, { name: "AB", level: 1, hpMax: 12, items: [0x00c7, 0x0000] });
  putRecord(ram, MAP.allies.addr, 1, { name: "C", level: 1, hpMax: 11 });
  setFlag(ram, FLAG.joined);
  put16(ram, MAP.money.addr + 2, 60);
  const tracker = new Tracker(LETTERS);
  assert.deepEqual(types(tracker.update(4, ram.slice())), ["state_jump"]);
  return { tracker, ram };
}

test("a member joining, a level gained, items and money changing, a map entered", () => {
  const { tracker, ram } = started();
  assert.deepEqual(tracker.update(8, ram.slice()), []);
  setFlag(ram, FLAG.joined + 1);
  let events = tracker.update(12, ram.slice());
  assert.deepEqual(
    events.map((e) => (e.type === "member_joined" ? e.member : -1)),
    [1],
  );
  assert.equal(events[0].map, 3);
  // Level 2: the base values rise.
  const a = MAP.allies.addr;
  ram[a + RECORD.level] = 2;
  put16(ram, a + RECORD.hpMax, 13);
  ram[a + RECORD.attackBase] += 1;
  ram[a + RECORD.agilityBase] += 2;
  events = tracker.update(16, ram.slice());
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].type === "level_gained" && [events[0].member, events[0].level, events[0].gains], [
    0,
    2,
    { hp: 1, mp: 0, attack: 1, defence: 0, agility: 2 },
  ]);
  // The second item is used up, another arrives; equipping the first changes nothing owned.
  put16(ram, a + RECORD.items + 2, 0x0005);
  put16(ram, a + RECORD.items, 0x0047);
  events = tracker.update(20, ram.slice());
  assert.deepEqual(
    events.map((e) => [e.type, e.type === "item_gained" || e.type === "item_lost" ? e.item : -1]),
    [
      ["item_gained", 5],
      ["item_lost", 0],
    ],
  );
  put16(ram, MAP.money.addr + 2, 180);
  ram[MAP.map.addr] = 19;
  events = tracker.update(24, ram.slice());
  assert.deepEqual(types(events), ["map_entered", "money_changed"]);
  assert.deepEqual(events[1].type === "money_changed" && [events[1].delta, events[1].money], [120, 180]);
  assert.deepEqual(events[0].type === "map_entered" && [events[0].map, events[0].from], [19, 3]);
});

function fight(result: "won" | "lost" | "retreated"): GameEvent[] {
  const { tracker, ram } = started();
  ram[MAP.battle.addr] = 1;
  ram[MAP.map.addr] = 57;
  ram.set([0, 0, 16, 20], MAP.battleArea.addr);
  ram[MAP.allies.addr + RECORD.x] = 8;
  putRecord(ram, MAP.enemies.addr, 0, { hpMax: 5, x: 7, y: 3, type: 39 });
  const begin = tracker.update(8, ram.slice());
  assert.deepEqual(types(begin), ["map_entered", "battle_started"]);
  if (result === "won") setFlag(ram, FLAG.battleDone + 1); // set a little before the battle index is cleared
  assert.deepEqual(tracker.update(12, ram.slice()), []);
  ram[MAP.battle.addr] = 0xff;
  if (result === "lost") put16(ram, MAP.allies.addr + RECORD.defeats, 1);
  if (result !== "won") ram[MAP.map.addr] = 3;
  return tracker.update(16, ram.slice());
}

test("a battle won, lost and retreated from are told apart", () => {
  for (const result of ["won", "lost", "retreated"] as const) {
    const end = fight(result).find((e) => e.type === "battle_ended");
    assert.ok(end && end.type === "battle_ended");
    assert.equal(end.result, result);
    assert.equal(end.battleIndex, 1);
  }
});

test("nothing is worked out across a saved-state jump", () => {
  const { tracker, ram } = started();
  tracker.hook({ frame: 30, kind: "jump", fields: {}, data: new Uint8Array(0) });
  setFlag(ram, FLAG.joined + 1);
  put16(ram, MAP.money.addr + 2, 999);
  ram[MAP.map.addr] = 40;
  const events = tracker.update(32, ram.slice());
  assert.deepEqual(
    events.map((e) => [e.type, e.type === "state_jump" ? e.reason : ""]),
    [["state_jump", "saved_state"]],
  );
  assert.deepEqual(tracker.update(36, ram.slice()), []);
});

test("a text event becomes a line with an identity; its text can be left out for display", () => {
  const { tracker } = started();
  tracker.hook({ frame: 40, kind: "scene", fields: { kind: "conversation", detail: "" }, data: new Uint8Array(0) });
  const [line] = tracker.hook({
    frame: 44,
    kind: "text",
    fields: { message: "517", kind: "dialogue", speaker: "31", map: "3", battle: "" },
    data: Uint8Array.from([2, 3, 1, 2]),
  });
  assert.ok(line.type === "text_line");
  assert.equal(line.text, "AB A");
  assert.equal(line.speaker, 31);
  assert.equal(line.battle, null);
  assert.match(line.id, /^t:517:[0-9a-f]{8}$/);
  assert.equal(line.scene, "conversation");
  const shown = withoutContent(line);
  assert.equal("text" in shown, false);
  assert.equal(shown.symbols, 4);
});

test("shop stock is reported once per list while the shop's buy list is on screen", () => {
  const { tracker, ram } = started();
  ram[MAP.shop.addr] = 2;
  put16(ram, MAP.listLength.addr, 2);
  ram.set([7, 9], MAP.list.addr);
  assert.deepEqual(tracker.update(8, ram.slice()), [], "the list means nothing outside a shop");
  // The keeper's menu, the "who gets it" member list and the sell screens use the same memory.
  tracker.hook({ frame: 9, kind: "scene", fields: { kind: "shop", detail: "" }, data: new Uint8Array(0) });
  assert.deepEqual(tracker.update(10, ram.slice()), [], "the list means nothing in the keeper's menu");
  tracker.hook({ frame: 11, kind: "scene", fields: { kind: "shop", detail: "buy list" }, data: new Uint8Array(0) });
  const seen = tracker.update(12, ram.slice());
  assert.deepEqual(
    seen.map((e) => e.type === "shop_seen" && [e.shop, e.items]),
    [[2, [7, 9]]],
  );
  assert.deepEqual(tracker.update(16, ram.slice()), []);
});

test("the receiving end stores events in the playthrough's log, each text line once", () => {
  const dir = mkdtempSync(join(tmpdir(), "sf2-feed-"));
  try {
    const rom = new Uint8Array(0x400); // no text routine in it: letters stay unknown, which is fine here
    const host = createCompanionHost({ rom, dataDir: dir, session: "test" });
    const { ram } = started();
    const text = {
      frame: 5,
      kind: "text",
      fields: { message: "9", kind: "dialogue", speaker: "", map: "3", battle: "" },
      data: Uint8Array.from([2, 3]),
    };
    // Before the page has named a playthrough nothing is stored.
    host.sink.deliver({ frame: 4, ram: ram.slice(), events: [text] });
    assert.equal(host.status().stored, 0);
    host.sink.deliver({
      frame: 8,
      ram: null,
      events: [{ frame: 8, kind: "campaign", fields: { id: "tagA" }, data: new Uint8Array(0) }, text, text],
    });
    // The first snapshot of a playthrough is a starting point, not a change.
    host.sink.deliver({ frame: 10, ram: ram.slice(), events: [] });
    setFlag(ram, FLAG.joined + 1);
    host.sink.deliver({ frame: 12, ram: ram.slice(), events: [] });
    const status = host.status();
    assert.equal(status.playthrough, "tagA");
    assert.equal(status.state!.party.length, 2);
    const file = join(dir, "tagA", "events.jsonl");
    assert.ok(existsSync(file));
    const stored = readFileSync(file, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    // The basic events (the host also stores the panels' details: records, squares seen).
    const basic = stored.filter((e) => ["text_line", "state_jump", "member_joined"].includes(e.type));
    assert.deepEqual(
      basic.map((e) => e.type),
      ["text_line", "state_jump", "member_joined"],
    );
    assert.equal(basic[2].member, 1);
    assert.ok(
      stored.some((e) => e.type === "party_update"),
      "the records are stored for the panels",
    );
    assert.ok(
      stored.every((e) => typeof e.at === "string"),
      "each stored event has the time it was stored",
    );
    host.close();
    // What is offered for display never carries a line's text.
    assert.ok(status.recent.every((e) => !("text" in e)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the record layout the tests build is the one the map describes", () => {
  assert.equal(RECORD_SIZE, 56);
  assert.equal(MAP.enemies.addr - MAP.allies.addr, 32 * RECORD_SIZE);
  assert.equal(MAP.money.addr, MAP.enemies.addr + 32 * RECORD_SIZE);
});
