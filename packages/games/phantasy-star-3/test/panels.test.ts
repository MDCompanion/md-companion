// Phantasy Star III's panels: the party from its records, the explored map from the fog's record,
// kept in the page's storage. Invented work RAM only, no game data.

import { test } from "node:test";
import assert from "node:assert/strict";
import { GAMES } from "../../index.ts";
import {
  ExploredMap,
  HP_AT,
  RING_A,
  RING_B,
  ROUTINE,
  ROUTINE_PLAY,
  WINDOW_ROUTINE,
  cellBlocked,
  HP_MAX_AT,
  LEADER,
  LEVEL_AT,
  NAME_AT,
  PARTY_LESS_ONE,
  PARTY_RECORDS,
  RECORDS,
  TP_AT,
  TP_MAX_AT,
  partyView,
} from "../panels.ts";
import { JUMP_FRAMES, KEPT_NAME, WRITE_EVERY_MS, openCompanion } from "../companion/pagepanels.ts";
import { createCompanionHost } from "../host.ts";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LAYOUT_A, LAYOUT_B, SCENE, SCREEN, SCREEN_MAIN } from "../wideview.ts";
import { PageHost, panelSetup } from "../../../standalone/pagehost.ts";
import type { PanelMessage, ViewsMessage } from "../../../standalone/panelchannel.ts";
import type { PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import type { PanelViews } from "../panels.ts";

const word = (ram: Uint8Array, at: number, v: number) => ((ram[at] = (v >> 8) & 0xff), (ram[at + 1] = v & 0xff));

function member(ram: Uint8Array, offset: number, name: string, level: number, hp: number, hpMax: number, tp: number, tpMax: number): void {
  const base = RECORDS + offset;
  for (let i = 0; i < name.length; i++) ram[base + NAME_AT + i] = name.charCodeAt(i);
  ram[base + NAME_AT + name.length] = 0xfc;
  word(ram, base + LEVEL_AT, level);
  word(ram, base + HP_AT, hp);
  word(ram, base + HP_MAX_AT, hpMax);
  ram[base + 0x3e] = 0x04; // A technique user, so both TP words are displayed.
  word(ram, base + TP_AT, tp);
  word(ram, base + TP_MAX_AT, tpMax);
}

/** A map of 10 x 8 blocks on screen, the camera at (camX, camY), the leader at map pixel (x, y). */
function mapRam(map: number, camX: number, camY: number, x: number, y: number): Uint8Array {
  const ram = new Uint8Array(0x10000);
  word(ram, SCREEN, SCREEN_MAIN);
  word(ram, ROUTINE, ROUTINE_PLAY);
  word(ram, WINDOW_ROUTINE, 0xff10);
  word(ram, SCENE, map);
  word(ram, 0xd208, 20);
  word(ram, 0xd20e, 16);
  word(ram, 0xd200, -camX & 0xffff);
  word(ram, 0xd204, camY);
  for (let i = 0; i < 20 * 16; i++) {
    ram[LAYOUT_A + i] = 0;
    ram[LAYOUT_B + i] = i % 20 < 4 ? 5 : 9;
  }
  // The collision rings round the camera, as the game draws them: cells 16 to 69 across are
  // blocked (a $20 ground bit in plane B's ring, or $80 in plane A's), the rest open or grass ($40).
  for (let cy = camY >> 3; cy < (camY + 224) >> 3; cy++) {
    for (let cx = camX >> 3; cx < (camX + 320) >> 3; cx++) {
      const i = ((cy & 63) << 6) | (cx & 63);
      ram[RING_A + i] = cx >= 60 && cx < 70 ? 0x80 : cx < 8 ? 0x40 : 0x02;
      ram[RING_B + i] = cx >= 16 && cx < 60 ? 0x20 : 0;
    }
  }
  word(ram, LEADER + 8, x + 128);
  word(ram, LEADER + 10, y + 128);
  ram[LEADER + 0x0e] = 1;
  word(ram, PARTY_LESS_ONE, 1);
  word(ram, PARTY_RECORDS, 0x80);
  word(ram, PARTY_RECORDS + 2, 0x100);
  member(ram, 0x80, "Abe", 3, 20, 30, 0, 8);
  member(ram, 0x100, "Bo", 2, 0, 24, 11, 11);
  return ram;
}

test("the party comes from the records the list names, in its order", () => {
  const ram = mapRam(5, 0, 0, 40, 40);
  assert.deepEqual(
    partyView(ram).map((m) => [m.name, m.level, m.hp, m.hpMax, m.tp, m.tpMax, m.down]),
    [
      ["Abe", 3, 20, 30, 0, 8, false],
      ["Bo", 2, 0, 24, 11, 11, true],
    ],
  );
  word(ram, PARTY_LESS_ONE, 0);
  assert.equal(partyView(ram).length, 1, "a party of one");
  word(ram, PARTY_LESS_ONE, 9);
  assert.deepEqual(partyView(ram), [], "a count that is not a party");
  assert.deepEqual(partyView(new Uint8Array(0x10000)), [], "nothing before a game starts");
});

test("the map marks only what the picture showed, on a steady map, and ground is where the leader stood", () => {
  const m = new ExploredMap();
  const ram = mapRam(5, 0, 0, 40, 40);
  m.take(ram);
  assert.equal(m.explored.count(), 0, "the first snapshot of a map marks nothing (it may be mid-change)");
  m.take(ram);
  const v = m.area();
  assert.equal(v.on, true);
  assert.equal(v.width, 80);
  assert.equal(v.height, 64);
  assert.equal(m.explored.count(5), 40 * 28, "the 320 x 224 picture is 40 x 28 cells");
  assert.deepEqual(v.party, { x: 5, y: 5, facing: 8 });
  assert.equal(v.cells[0], "1", "grass ($40) is open to the walking party");
  assert.equal(v.cells[10], "1", "another walker's bit ($02) is not the ground's");
  assert.equal(v.cells[20], "2", "a $20 ground bit in plane B's ring blocks");
  assert.equal(v.cells[79], "0", "beyond the picture: unseen");
  const before = m.version;
  m.take(ram);
  assert.equal(m.version, before, "nothing new: the same version");
  // A map changing: the new map's number with the old map's size and camera; nothing is marked.
  const changing = mapRam(6, 0, 0, 40, 40);
  word(changing, ROUTINE, 0);
  m.take(changing);
  m.take(changing);
  assert.equal(m.explored.count(6), 0, "not in free play: nothing marked");
  // A battle or a menu: the map last shown stays.
  const menu = ram.slice();
  word(menu, SCREEN, 0x14);
  m.take(menu);
  assert.equal(m.area().on, true);
});

test("the explored record is kept in the page's storage and read back when the page opens", async () => {
  const kept = new Map<string, Uint8Array>();
  const store: PanelStore = {
    get: async (k) => kept.get(k) ?? null,
    set: async (k, b) => void kept.set(k, b),
    keys: async (p) => [...kept.keys()].filter((k) => k.startsWith(p)).sort(),
  };
  let clock = 0;
  const first = openCompanion(await panelSetup(store, null), () => clock);
  const ram = mapRam(5, 0, 0, 40, 40);
  first.observe(ram);
  const views = first.observe(ram);
  assert.ok(kept.has(KEPT_NAME), "the first change is written at once");
  assert.deepEqual(JSON.parse(JSON.stringify(views)), views, "plain JSON for the channel");
  // More seen: written only once the interval has passed.
  const moved = mapRam(5, 320, 0, 360, 40);
  first.observe(moved);
  first.observe(moved);
  const groundOf = () => (JSON.parse(new TextDecoder().decode(kept.get(KEPT_NAME)!)) as { ground: Record<string, number[]> }).ground["5"];
  assert.deepEqual(groundOf(), [5], "not yet: only the first ground");
  clock += WRITE_EVERY_MS;
  first.observe(moved);
  const text = new TextDecoder().decode(kept.get(KEPT_NAME)!);
  assert.match(text, /"explored":"1;5:80:64:/);
  assert.deepEqual(groundOf(), [5, 9]);
  const back = openCompanion(await panelSetup(store, null), () => clock);
  const v = back.observe(ram);
  assert.equal(v.area.cells[0], "1", "the ground and the marks came back");
  assert.equal(v.area.cells[79], "1", "including what the second picture showed");
});

test("the walking rule is the game's: plane A's and plane B's rings ORed, $B0 blocks, the ring wraps every 64 cells", () => {
  const ram = new Uint8Array(0x10000);
  ram[RING_B + ((3 << 6) | 5)] = 0x10;
  assert.equal(cellBlocked(ram, 5, 3), true);
  assert.equal(cellBlocked(ram, 5 + 64, 3 + 128), true, "the same ring cell 64 cells on");
  ram[RING_A + 7] = 0x40 | 0x08 | 0x02;
  assert.equal(cellBlocked(ram, 7, 0), false, "grass, a way and a walker do not block");
  ram[RING_A + 7] = 0x80;
  assert.equal(cellBlocked(ram, 7, 0), true);
});

test("a record kept before the walking rule shows cells it cannot tell as not known, not as wall", () => {
  const old = new ExploredMap();
  const ram = mapRam(5, 0, 0, 40, 40);
  old.take(ram);
  old.take(ram);
  const kept = old.keep();
  const before = new ExploredMap();
  before.restore({ explored: kept.explored, ground: kept.ground });
  // Off the map's picture now (a battle): only what the record says is drawn.
  before.take(ram);
  const v = before.area();
  assert.equal(v.cells[0], "1", "a block stood on is ground");
  assert.equal(v.cells[20], "4", "another seen block: not known");
  assert.equal(v.cells[79], "0", "unseen");
});

test("the record keeps what was seen through a rewind, an earlier state and a power cycle, and is written on close", () => {
  const kept = new Map<string, unknown>();
  let clock = 0;
  const c = openCompanion({ kept: {}, keep: (n, v) => void kept.set(n, v) }, () => clock);
  const left = mapRam(5, 0, 0, 40, 40);
  const right = mapRam(5, 320, 0, 360, 40);
  c.frame(1000);
  c.observe(left);
  c.observe(left);
  const seenLeft = c.map.explored.count(5);
  c.frame(1600);
  c.observe(right);
  c.frame(1604);
  c.observe(right);
  const all = c.map.explored.count(5);
  assert.ok(all > seenLeft, "more seen on the right");
  // Rewound to before the right side was seen: it stays seen.
  c.frame(1200);
  assert.equal(c.map.explored.count(5), all, "a rewind keeps what was seen");
  // The first snapshot after a jump marks nothing (it may be mid-change); the next one does.
  const fresh = mapRam(5, 0, 288, 40, 328);
  c.observe(fresh);
  assert.equal(c.map.explored.count(5), all, "the first snapshot after a jump marks nothing");
  c.frame(1204);
  c.observe(fresh);
  assert.ok(c.map.explored.count(5) > all, "play goes on marking");
  const after = c.map.explored.count(5);
  // A power cycle and a state from far later: the record stays.
  c.frame(8);
  c.frame(8 + JUMP_FRAMES * 10);
  assert.equal(c.map.explored.count(5), after);
  // Close writes what the interval held back.
  clock = 1;
  c.observe(left);
  c.observe(left);
  const written = kept.get(KEPT_NAME);
  c.observe(mapRam(5, 320, 288, 360, 328));
  c.observe(mapRam(5, 320, 288, 360, 328));
  c.close();
  assert.notEqual(kept.get(KEPT_NAME), written, "written on close");
  assert.ok((kept.get(KEPT_NAME) as { explored: string }).explored.startsWith("1;5:80:64:"));
});

test("a battle's background is not taken for a map: the field stays shown and nothing is marked", () => {
  const c = openCompanion({ kept: {}, keep() {} });
  c.frame(4);
  c.observe(mapRam(0, 0, 0, 40, 40));
  c.frame(8);
  c.observe(mapRam(0, 0, 0, 40, 40));
  const seen = c.map.explored.count(0);
  // The battle scene as the game has it: screen and layout as on a map, scene 562, the battle routine running.
  const battle = mapRam(562, 0, 0, 40, 40);
  battle[WINDOW_ROUTINE] = 0;
  battle[WINDOW_ROUTINE + 1] = 0x24;
  c.frame(12);
  c.observe(battle);
  c.frame(16);
  const v = c.observe(battle);
  assert.equal(v.area.map, 0, "the field stays on the panel");
  assert.equal(c.map.explored.count(562), 0, "nothing of the battle is marked");
  assert.equal(c.map.explored.count(0), seen);
});

test("the PC host serves the same party and map at /companion/panels and keeps the record as a file", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ps3host-"));
  const host = createCompanionHost({ rom: new Uint8Array(0), dataDir: dir });
  host.sink.deliver({ frame: 4, ram: mapRam(5, 0, 0, 40, 40), events: [] });
  host.sink.deliver({ frame: 8, ram: mapRam(5, 0, 0, 40, 40), events: [] });
  let body = "";
  const res = {
    writeHead() {},
    end(t: string) {
      body = t;
    },
  } as unknown as import("node:http").ServerResponse;
  assert.equal(await host.routes({} as import("node:http").IncomingMessage, res, new URL("http://x/companion/panels")), true);
  const v = JSON.parse(body) as PanelViews;
  assert.equal(v.party.length, 2);
  assert.equal(v.area.on, true);
  host.close();
  assert.ok(existsSync(join(dir, KEPT_NAME)), "kept as a file");
});

test("the page host posts Phantasy Star III's views from snapshots", async () => {
  const ps3 = GAMES.find((g) => g.game.id === "phantasy-star-3")!;
  assert.ok(ps3.pagePanels?.observe, "its companion opens in the page and sees every delivery's frame");
  assert.deepEqual(
    ps3.pagePanels.panels.map((p) => p.id),
    ["map", "party"],
  );
  const posted: PanelMessage[] = [];
  let clock = 0;
  const store: PanelStore = { get: async () => null, set: async () => {}, keys: async () => [] };
  const host = await PageHost.open(
    { id: ps3.game.id, title: ps3.game.title },
    ps3.pagePanels,
    (m) => posted.push(m),
    { rom: new Uint8Array(0), store, now: () => 0 },
    { now: () => clock },
  );
  const ram = mapRam(5, 0, 0, 40, 40);
  host.offer(4, ram);
  clock += 300;
  host.offer(8, ram);
  const last = posted.at(-1) as ViewsMessage;
  assert.equal(last.game, "phantasy-star-3");
  const v = last.views as PanelViews;
  assert.equal(v.party.length, 2);
  assert.equal(v.area.on, true);
});
