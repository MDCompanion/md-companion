// Light Crusader: pure unit tests for module identification, region detection, floor height grid,
// standable solids, jump landing prediction, ROM name tables, status reading, panel formatting and
// companion lifecycle. Invented RAM and ROM only: runs with no game files on disk.

import { test } from "node:test";
import assert from "node:assert/strict";
import { computeChecksum } from "../../../machine/src/cartridge.ts";
import { GAMES, hasOwnFeatures } from "../../index.ts";
import { rank } from "../../identify.ts";
import { game, identify, region, PRODUCT_CODE, ROM_SIZE } from "../module.ts";
import { openCompanion } from "../companion.ts";
import { pagePanels, jumpLines, statusLines } from "../companion/pagepanels.ts";
import {
  ACTIVE_SPELL,
  ATTACK,
  DEFENCE,
  ELEMENTS,
  EQUIP_ARMOUR,
  EQUIP_GLOVES,
  EQUIP_SWORD,
  FLOOR_GRID,
  GAME_STATE,
  GOLD,
  GRAVITY,
  GRID_COLS,
  HERO_BASE,
  HERO_FLAGS,
  HERO_FOOT,
  HERO_HALFX,
  HERO_HALFY,
  HERO_HP,
  HERO_VY,
  HERO_VZ,
  HERO_X,
  HERO_Y,
  HERO_Z,
  ITEMS,
  ITEM_NAMES_ROM,
  ITEM_NAME_COUNT,
  LOCAL_GRID_SIZE,
  MAX_HP_TENS,
  OFF,
  ROOM,
  SOLID_COUNT,
  SOLID_LIST,
  SPELL_TABLE_ROM,
  STATUS_FLAGS,
  floorHeight,
  inPlay,
  readJump,
  readNames,
  readStatus,
  roomLabel,
  terrainFloor,
} from "../panels.ts";

const put16 = (r: Uint8Array, at: number, v: number) => {
  r[at] = (v >> 8) & 0xff;
  r[at + 1] = v & 0xff;
};
const put32 = (r: Uint8Array, at: number, v: number) => {
  r[at] = (v >>> 24) & 0xff;
  r[at + 1] = (v >>> 16) & 0xff;
  r[at + 2] = (v >>> 8) & 0xff;
  r[at + 3] = v & 0xff;
};

function fakeCart(serial: string, regionCode: string, size = ROM_SIZE, goodChecksum = true): Uint8Array {
  const rom = new Uint8Array(size);
  for (let i = 0x200; i < Math.min(size, 0x2000); i++) rom[i] = (i * 13 + 5) & 0xff;
  const write = (at: number, text: string) => {
    for (let i = 0; i < text.length; i++) rom[at + i] = text.charCodeAt(i);
  };
  write(0x100, "SEGA MEGA DRIVE ");
  write(0x180, serial);
  write(0x1f0, regionCode.padEnd(16, " "));
  const sum = computeChecksum(rom) ^ (goodChecksum ? 0 : 1);
  put16(rom, 0x18e, sum);
  return rom;
}

/** Invented work RAM in active play with a uniform floor of height `floor`. */
function makeRam(floor = 96): Uint8Array {
  const r = new Uint8Array(0x10000);
  for (let i = 0; i < 40 * 40; i++) r[FLOOR_GRID + i] = floor;
  put16(r, GAME_STATE, 0x0012);
  put16(r, HERO_BASE, 0x8060);
  put16(r, HERO_FLAGS, 0x0800); // grounded
  put32(r, HERO_X, 160 << 16);
  put32(r, HERO_Y, 240 << 16);
  put32(r, HERO_Z, (floor + 21) << 16);
  put16(r, HERO_HALFX, 8);
  put16(r, HERO_HALFY, 8);
  put16(r, HERO_FOOT, 21);
  put32(r, GRAVITY, 0x2000);
  put16(r, HERO_HP, 100);
  r[MAX_HP_TENS] = 10;
  r[ATTACK] = 24;
  r[DEFENCE] = 10;
  put16(r, ROOM, 0x0000);
  put16(r, GOLD, 200);
  return r;
}

test("Light Crusader is registered with host and jump/status page panels before Starflight", () => {
  const idx = GAMES.findIndex((g) => g.game.id === "light-crusader");
  const sfIdx = GAMES.findIndex((g) => g.game.id === "starflight");
  assert.ok(idx >= 0 && idx < sfIdx, "registered before Starflight");
  const known = GAMES[idx];
  assert.equal(known.game, game);
  assert.equal(hasOwnFeatures(known), true);
  assert.equal(known.host, "packages/games/light-crusader/host.ts");
  assert.deepEqual(
    known.pagePanels!.panels.map((p) => p.id),
    ["jump", "status"],
  );
});

test("module identification accepts US and Europe MK-01187 headers and rejects Japan/Korea G-005545", () => {
  const us = fakeCart(`GM ${PRODUCT_CODE}-00`, "4");
  const eu = fakeCart(`GM ${PRODUCT_CODE}-00`, "A");
  const jp = fakeCart("GM G-005545-00", "B");
  const kr = fakeCart("GM G-005545-00", "1");
  const badCsum = fakeCart(`GM ${PRODUCT_CODE}-00`, "4", ROM_SIZE, false);
  const wrongSize = fakeCart(`GM ${PRODUCT_CODE}-00`, "4", 0x100000);

  assert.equal(identify(us).support, "known-unverified");
  assert.equal(region(us), undefined);
  assert.equal(identify(eu).support, "known-unverified");
  assert.equal(region(eu), "europe");
  assert.match(identify(eu).message, /50 frames a second/);
  assert.equal(identify(jp).support, "not-this-game");
  assert.equal(identify(kr).support, "not-this-game");
  assert.equal(identify(badCsum).support, "unsupported");
  assert.equal(identify(wrongSize).support, "unsupported");
  assert.ok(
    rank(
      { support: "supported", order: 0, version: "US", message: "", size: ROM_SIZE, crc32: "", sha1: "", checksumValid: true },
      undefined,
    ) >
      rank(
        { support: "supported", order: 1, version: "Europe", message: "", size: ROM_SIZE, crc32: "", sha1: "", checksumValid: true },
        "europe",
      ),
  );
});

test("terrainFloor and floorHeight read the 40x40 height grid and standable solid objects", () => {
  const r = makeRam(32);
  // Raise cell (11, 15) to height 64 with edge bit 0 set (64 | 1 = 0x41 -> masked to 64).
  r[FLOOR_GRID + 15 * GRID_COLS + 11] = 0x41;
  assert.equal(terrainFloor(r, 160, 240, 8, 8), 32);
  // Stepping across the boundary onto cell 11 (x = 170, x + 8 = 178 -> cell 11).
  assert.equal(terrainFloor(r, 170, 240, 8, 8), 64);

  // Add a standable solid crate at (160, 240) with top z = 40 + 16 = 56.
  const obj = 0xd200;
  r[obj + 0x20] = 0x80; // standable bit 7
  put16(r, obj + 0x0a, 160);
  put16(r, obj + 0x0e, 240);
  put16(r, obj + 0x12, 40);
  put16(r, obj + 0x22, 8);
  put16(r, obj + 0x24, 8);
  put16(r, obj + 0x26, 16);
  put16(r, SOLID_COUNT, 1);
  put16(r, SOLID_LIST, 160);
  put16(r, SOLID_LIST + 2, obj);

  assert.equal(floorHeight(r, 160, 240, 8, 8, 56), 56, "feet at top of crate");
  assert.equal(floorHeight(r, 160, 240, 8, 8, 32), 32, "feet below crate do not snap upward onto it");
  r[obj + 0x20] = 0x00; // non-standable object ignored
  assert.equal(floorHeight(r, 160, 240, 8, 8, 56), 32);
});

test("readJump predicts stationary jump, drop off dais, step up, pit, wall stop and high-jump reach", () => {
  // 1. Grounded
  const r = makeRam(96);
  const g = readJump(r);
  assert.equal(g.airborne, false);
  assert.equal(g.heightAbove, 0);
  assert.equal(g.floorUnder, 96);
  assert.equal(g.landingFrames, 0);
  assert.equal(g.grid.length, LOCAL_GRID_SIZE * LOCAL_GRID_SIZE);
  assert.equal(jumpLines(g).landing, "Grounded");
  assert.equal(jumpLines(g).landingFloor, "Reach +37 px");

  // High-jump flag bit 3
  r[STATUS_FLAGS] = 0x08;
  assert.equal(jumpLines(readJump(r)).landingFloor, "Reach +96 px");
  r[STATUS_FLAGS] = 0x00;

  // 2. Stationary jump from dais (z=120 = floor 96 + foot 21 + 3, vz=+3.0 -> lands in exactly 48 frames)
  put16(r, HERO_FLAGS, 0x0000);
  put32(r, HERO_Z, 120 << 16);
  put32(r, HERO_VZ, 0x30000);
  const stat = readJump(r);
  assert.equal(stat.airborne, true);
  assert.equal(stat.heightAbove, 3);
  assert.equal(stat.landingFrames, 48);
  assert.equal(stat.landingFloor, 96);
  assert.equal(stat.landingDelta, 0);
  assert.equal(jumpLines(stat).landing, "Landing in 48 frames");
  assert.equal(jumpLines(stat).tone, "level");

  // 3. Moving jump down off a dais (cells with cy >= 17 drop from 96 to 32)
  for (let cy = 17; cy < 40; cy++) {
    for (let cx = 0; cx < 40; cx++) r[FLOOR_GRID + cy * GRID_COLS + cx] = 32;
  }
  put32(r, HERO_VY, 0x18000); // +1.5 px/frame toward lower floor
  const drop = readJump(r);
  assert.equal(drop.floorUnder, 96);
  assert.equal(drop.landingFloor, 32);
  assert.equal(drop.landingDelta, -64);
  assert.ok(drop.landingFrames > 48, "falling onto lower floor takes longer than level jump");
  assert.equal(jumpLines(drop).tone, "drop");

  // 4. Jump over a pit (floor 0)
  for (let cy = 17; cy < 40; cy++) {
    for (let cx = 0; cx < 40; cx++) r[FLOOR_GRID + cy * GRID_COLS + cx] = 0;
  }
  const pit = readJump(r);
  assert.equal(pit.landingFloor, 0);
  assert.equal(pit.landingPit, true);
  assert.equal(jumpLines(pit).tone, "pit");
  assert.equal(jumpLines(pit).landingFloor, "Pit (0 px)");

  // 5. Jump onto a higher reachable ledge (32 -> 56)
  const rUp = makeRam(32);
  put16(rUp, HERO_FLAGS, 0x0000);
  put32(rUp, HERO_Z, (32 + 21 + 3) << 16);
  put32(rUp, HERO_VZ, 0x30000);
  put32(rUp, HERO_VY, 0x10000);
  for (let cy = 17; cy < 40; cy++) {
    for (let cx = 0; cx < 40; cx++) rUp[FLOOR_GRID + cy * GRID_COLS + cx] = 56;
  }
  const up = readJump(rUp);
  assert.equal(up.floorUnder, 32);
  assert.equal(up.landingFloor, 56);
  assert.equal(up.landingDelta, 24);
  assert.equal(jumpLines(up).tone, "up");

  // 6. Wall stop ($F0 wall directly ahead stops horizontal movement)
  const rWall = makeRam(32);
  put16(rWall, HERO_FLAGS, 0x0000);
  put32(rWall, HERO_Z, (32 + 21 + 3) << 16);
  put32(rWall, HERO_VZ, 0x30000);
  put32(rWall, HERO_VY, 0x10000);
  for (let cy = 16; cy < 40; cy++) {
    for (let cx = 0; cx < 40; cx++) rWall[FLOOR_GRID + cy * GRID_COLS + cx] = 0xf0;
  }
  const walled = readJump(rWall);
  assert.equal(walled.hitWall, true);
  assert.equal(walled.landingFloor, 32);
});

test("readNames parses synthetic ROM item and spell tables and degrades gracefully without a ROM", () => {
  const rom = new Uint8Array(SPELL_TABLE_ROM + 0x200);
  let off = ITEM_NAMES_ROM;
  const writeCstr = (s: string) => {
    for (let i = 0; i < s.length; i++) rom[off++] = s.charCodeAt(i);
    rom[off++] = 0;
  };
  for (let id = 1; id <= ITEM_NAME_COUNT; id++) {
    writeCstr(`DE${id}`);
    writeCstr(`ES${id}`);
    writeCstr(`FR${id}`);
    writeCstr(`THING ${id}`);
  }
  let strOff = SPELL_TABLE_ROM + 32;
  for (let i = 0; i < 16; i++) {
    const rel = strOff - (SPELL_TABLE_ROM + i * 2);
    put16(rom, SPELL_TABLE_ROM + i * 2, rel);
    const label = `MAGIC ${i}  `;
    for (let c = 0; c < label.length; c++) rom[strOff++] = label.charCodeAt(c);
    rom[strOff++] = 0;
  }
  const names = readNames(rom);
  assert.equal(names.items.length, ITEM_NAME_COUNT + 1);
  assert.equal(names.items[5], "Thing 5");
  assert.equal(names.spells.length, 16);
  assert.equal(names.spells[3], "Magic 3");

  const empty = readNames(null);
  assert.deepEqual(empty.items, [""]);
  assert.deepEqual(empty.spells, []);
});

test("readStatus reads room, life, max life, gold, gear, elements, spell casts and grouped items", () => {
  const r = makeRam(32);
  put16(r, ROOM, 0x0207);
  put16(r, HERO_HP, 85);
  r[MAX_HP_TENS] = 12; // 120 max
  put16(r, GOLD, 435);
  r[ATTACK] = 30;
  r[DEFENCE] = 18;
  r[EQUIP_SWORD] = 1;
  r[EQUIP_ARMOUR] = 2;
  r[EQUIP_GLOVES] = 0;
  r[ELEMENTS] = 5; // Air
  r[ELEMENTS + 1] = 3; // Fire
  r[ELEMENTS + 2] = 0; // Earth
  r[ELEMENTS + 3] = 7; // Water
  put16(r, ACTIVE_SPELL, 0x0003); // Air + Fire -> min(5, 3) = 3 casts
  r[ITEMS] = 5;
  r[ITEMS + 1] = 10;
  r[ITEMS + 2] = 5;

  const fakeNames = {
    items: Array.from({ length: ITEM_NAME_COUNT + 1 }, (_, i) => (i === 0 ? "" : `Name ${i}`)),
    spells: Array.from({ length: 16 }, (_, i) => `Spell ${i}`),
  };
  const s = readStatus(r, fakeNames);
  assert.equal(s.roomCode, "Floor B2 $07");
  assert.equal(roomLabel(0x0016), "Village $16");
  assert.deepEqual([s.hp, s.hpMax, s.gold], [85, 120, 435]);
  assert.equal(s.sword, "Name 65"); // $40 + 1
  assert.equal(s.armour, "Name 74"); // $48 + 2
  assert.equal(s.gloves, "Name 80"); // $50 + 0
  assert.deepEqual(s.elements, [5, 3, 0, 7]);
  assert.equal(s.spellName, "Spell 3");
  assert.equal(s.spellCasts, 3);
  assert.equal(s.itemCount, 3);
  assert.deepEqual(s.items, [
    { id: 5, name: "Name 5", count: 2 },
    { id: 10, name: "Name 10", count: 1 },
  ]);

  const lines = statusLines(s);
  assert.equal(lines.hp, "85 / 120");
  assert.equal(lines.stats, "435 GP · Atk 30 · Def 18");
  assert.equal(lines.magic, "Magic: Spell 3 (3 casts)");
  assert.equal(lines.items, "Items (3): Name 5 x2, Name 10");
});

test("inPlay and openCompanion hold views across room fades and clear on boot/title ($0004)", () => {
  const logic = openCompanion({ rom: null, kept: {}, keep() {} });
  const r = makeRam(96);
  const v1 = logic.observe(r);
  assert.equal(v1.on, true);
  assert.equal(v1.status?.paused, false);

  // Pause menu ($001A) stays active and marks paused.
  put16(r, GAME_STATE, 0x001a);
  assert.equal(inPlay(r), true);
  assert.equal(logic.observe(r).status?.paused, true);

  // Transient room fade ($0008 while MAX_HP_TENS > 0) keeps last valid views.
  put16(r, GAME_STATE, 0x0008);
  assert.equal(inPlay(r), false);
  assert.equal(logic.observe(r).on, true);

  // Title / boot ($0004) clears back to OFF.
  put16(r, GAME_STATE, 0x0004);
  assert.deepEqual(logic.observe(r), OFF);
});

test("Dashboard clears outside play and Jump switches scales without losing the marker", () => {
  const views = openCompanion({ rom: new Uint8Array(0), kept: {}, keep() {} }).observe(makeRam());
  let cells = 0,
    dots = 0;
  class Part {
    className = "";
    textContent = "";
    style = {};
    dataset = {};
    children: Part[] = [];
    tag = "";
    onclick?: () => void;
    // The Game theme's wrapper looks for the panel page around a panel and its marked children: none here.
    closest() {
      return null;
    }
    querySelectorAll() {
      return [];
    }
    append(...kids: Part[]) {
      this.children.push(...kids);
    }
    replaceChildren(...kids: Part[]) {
      this.children = kids;
    }
    querySelector(selector: string): Part | undefined {
      const [first, ...rest] = selector.split(" ");
      for (const child of this.children) {
        if (
          first === child.tag ||
          (first.startsWith(".") &&
            first
              .slice(1)
              .split(".")
              .every((k) => child.className.split(" ").includes(k)))
        )
          return rest.length ? child.querySelector(rest.join(" ")) : child;
        const hit = child.querySelector(selector);
        if (hit) return hit;
      }
    }
    getContext() {
      return new Proxy(
        {},
        {
          get: (_, name) => () => {
            if (name === "closePath") cells++;
            if (name === "arc") dots++;
          },
        },
      );
    }
  }
  const root = new Part(),
    host = root as unknown as HTMLElement;
  const original = globalThis.document;
  Object.assign(globalThis, { document: { createElement: (tag: string) => Object.assign(new Part(), { tag }) } });
  try {
    const size = { width: 1280, height: 960, mm: 8 };
    pagePanels.panels[0].draw(host, views, size);
    assert.deepEqual([cells, dots], [81, 1]);
    root.querySelector("button")!.onclick!();
    assert.deepEqual([cells, dots], [1681, 2]);
    root.querySelector("button")!.onclick!();
    assert.deepEqual([cells, dots], [1762, 3]);
    const slim = { width: 160, height: 900, mm: 3.5 };
    pagePanels.margin!.draw(host, views, slim);
    assert.ok(root.children[0].children.some((c) => c.textContent === "200 GP"));
    assert.deepEqual([cells, dots], [1843, 4]);
    pagePanels.margin!.draw(host, OFF, slim);
    assert.equal(root.children.length, 0);
  } finally {
    Object.assign(globalThis, { document: original });
  }
});
