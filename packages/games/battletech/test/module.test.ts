// BattleTech: the Tweaks fit the player's ROM, the map reader follows the format on an invented
// map, and (with the player's ROM, found by library.ts, skipped without it) buttons reach play,
// where the wide view grows, the middle of its picture is the console's, work RAM stays equal to a
// plain machine's and the map panel shows the mission with the mech on it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { patchFits, patchValid, patchesOverlap } from "../../../machine/src/patch.ts";
import { battletech } from "../../catalogue/games.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { HOUSE_RULES } from "../houserules.ts";
import { MissionMapBook, btViews } from "../panels.ts";
import { readStructures } from "../structures.ts";
import {
  AIRCRAFT_FRAMES,
  EMPTY_FRAME,
  OBJECT_LIST,
  POOL,
  POOL_BYTES,
  SHOTS,
  SHOT_BYTES,
  SHOT_FRAMES,
  SHOT_SHADOW,
  SHOT_SHADOW_FRAMES,
  SLOTS,
  SLOT_BYTES,
  SLOT_FRAMES,
  SLOT_STATE,
  TILE_BANK,
  framePieces,
  placeObjects,
  readAircraft,
  readObjects,
  readPool,
  readShots,
} from "../objects.ts";
import { reachMission } from "../bot/reach.ts";
import {
  BLOCKS,
  BUILDINGS,
  GROUND,
  MAP_COLUMNS,
  SCROLL_X,
  SCROLL_Y,
  type BattleTechWideView,
  blockEntry,
  layerEntry,
  screenOrigin,
  waitingForFrame,
} from "../wideview.ts";
import { drawWide } from "../../../wideview/render.ts";

const found = findGames().find((g) => g.known.game.id === "battletech");

test("the module is the catalogue line with three Tweaks and a wide view", () => {
  assert.equal(game.id, battletech.id);
  assert.equal(game.title, battletech.title);
  assert.deepEqual(
    HOUSE_RULES.map((r) => r.id),
    ["ammo", "heat", "damage"],
  );
  assert.equal(typeof game.wideView, "function");
  for (const r of HOUSE_RULES) assert.ok(patchValid(r.patch, 0x200000), r.id);
  for (const a of HOUSE_RULES) for (const b of HOUSE_RULES) if (a !== b) assert.equal(patchesOverlap(a.patch, b.patch), false);
  // Heat: the three adds to the heat word ($1DA of the mech), each skipped; the charge word's add at $1E406 is left alone.
  const heat = HOUSE_RULES.find((r) => r.id === "heat")!.patch.edits;
  assert.deepEqual(
    heat.map((e) => e.at),
    [0x1eb60, 0x1eb68, 0x1ec20],
  );
  for (const e of heat)
    assert.deepEqual(
      [e.expect.slice(2), e.put],
      [
        [0x01, 0xda],
        [0x60, 0x02, 0x01, 0xda],
      ],
    );
});

test("each Tweak fits a ROM in the library", { skip: !found && "no ROM" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  for (const r of HOUSE_RULES) assert.ok(patchFits(rom, r.patch), r.id);
});

test("the map reader: 4 by 4 blocks from the ROM table, buildings with priority, nothing outside", () => {
  const rom = new Uint8Array(BLOCKS + 0x2000);
  const ram = new Uint8Array(0x10000);
  for (let i = 0; i < 16; i++) {
    rom[BLOCKS + 5 * 32 + i * 2] = 0x01;
    rom[BLOCKS + 5 * 32 + i * 2 + 1] = i;
  }
  ram[GROUND + 2 * MAP_COLUMNS + 3] = 5;
  ram[BUILDINGS + 2 * MAP_COLUMNS + 3] = 5;
  assert.equal(blockEntry(rom, ram, GROUND, 12, 8), 0x0100);
  assert.equal(blockEntry(rom, ram, GROUND, 15, 11), 0x010f);
  assert.equal(layerEntry(rom, ram, 0, 13, 9), 0x8105);
  assert.equal(layerEntry(rom, ram, 1, 13, 9), 0x0105);
  assert.equal(blockEntry(rom, ram, GROUND, -1, 0), 0);
  assert.equal(blockEntry(rom, ram, GROUND, 400, 0), 0);
  assert.equal(blockEntry(rom, ram, GROUND, 0, 256), 0);
  assert.deepEqual(screenOrigin(304, 32, 0, 0, 1840, 1824), { x: 1840, y: 1824 });
  assert.deepEqual(screenOrigin(304, 32, -91 & 0x3ff, 255, 1933, 1823), { x: 1931, y: 1823 });
});

test("objects: the list, piece records, a frame's pieces and tiles from the ROM, destroyed ones left out", () => {
  const rom = new Uint8Array(0x1000);
  const ram = new Uint8Array(0x10000);
  const L = (m: Uint8Array, at: number, v: number) => {
    m[at] = v >>> 24;
    m[at + 1] = (v >> 16) & 255;
    m[at + 2] = (v >> 8) & 255;
    m[at + 3] = v & 255;
  };
  const W = (m: Uint8Array, at: number, v: number) => {
    m[at] = (v >> 8) & 255;
    m[at + 1] = v & 255;
  };
  // A frame of two pieces at $800: anchor (6, 16); 2 by 1 cells then 1 by 1 below; 3 tiles.
  L(rom, 0x800, 2);
  L(rom, 0x804, 3);
  L(rom, 0x808, 6);
  L(rom, 0x80c, 16);
  rom.set([0, 0, 4, 2, 0, 8, 0, 1], 0x810);
  for (let i = 0; i < 96; i++) rom[0x818 + i] = i + 1;
  assert.deepEqual(
    framePieces(rom, 0x800, 100, 200, 0x6000).map((p) => [p.x, p.y, p.size, p.count]),
    [
      [94, 184, 4, 2],
      [94, 192, 0, 1],
    ],
  );
  assert.deepEqual(framePieces(rom, EMPTY_FRAME, 0, 0, 0), []);
  // Mirrored (the record's word +$A): flipped about the anchor as the game's routine does it, the flip bit set.
  assert.deepEqual(
    framePieces(rom, 0x800, 100, 200, 0x6000, true).map((p) => [p.x, p.y, p.size, p.attr]),
    [
      [91, 184, 4, 0x6800],
      [99, 192, 0, 0x6800],
    ],
  );
  // A frame of no pieces at $900: one sprite 2 by 2 of tiles the game keeps in video memory from tile $640, palette 1.
  L(rom, 0x900, 0);
  L(rom, 0x904, 5);
  L(rom, 0x908, 8);
  L(rom, 0x90c, 8);
  L(rom, 0x910, 0x640);
  assert.deepEqual(framePieces(rom, 0x900, 100, 200, 0x2000), [
    { x: 92, y: 192, size: 5, attr: 0x2000, tiles: 0x640 * 32, count: 4, vram: true },
  ]);
  assert.deepEqual(
    framePieces(rom, 0x900, 100, 200, 0x2000, true).map((p) => [p.x, p.attr]),
    [[93, 0x2800]],
  );
  // Two vehicles in slots, one destroyed; the player's mech first in the list.
  const slots = [SLOTS, SLOTS + 0x140];
  L(ram, OBJECT_LIST + 4, 0xffd264);
  slots.forEach((at, k) => {
    L(ram, OBJECT_LIST + 4 + (k + 1) * 16, 0xff0000 | at);
    W(ram, OBJECT_LIST + 4 + (k + 1) * 16 + 4, 90);
    W(ram, OBJECT_LIST + 4 + (k + 1) * 16 + 6, 180);
    W(ram, OBJECT_LIST + 4 + (k + 1) * 16 + 8, 110);
    W(ram, OBJECT_LIST + 4 + (k + 1) * 16 + 10, 200);
    L(ram, at, 0x800);
    W(ram, at + 8, 0x6000);
    W(ram, at + 0x16, 100);
    W(ram, at + 0x18, 200);
  });
  W(ram, slots[1] + SLOT_STATE, 2);
  const list = readObjects(rom, ram);
  assert.deepEqual(
    list.map((o) => [o.player, o.destroyed, o.x, o.y, o.pieces.length]),
    [
      [true, false, 0, 0, 0],
      [false, false, 100, 190, 2],
      [false, true, 100, 190, 2],
    ],
  );
  assert.equal(readObjects(null, ram)[1].pieces.length, 0);
  const entry = new Int16Array(16);
  const bank = new Uint8Array(TILE_BANK);
  assert.equal(placeObjects(rom, list, 64, 150, entry, bank), 2);
  assert.deepEqual([...entry.slice(0, 8)], [30, 34, 4, 0x6000, 30, 42, 0, 0x6002]);
  assert.deepEqual([...bank.slice(0, 96)], [...rom.slice(0x818, 0x818 + 96)]);
});

test("the pool: live pick-ups and flashes with their pieces, a mirrored one flipped, dead records left out; flashes drawn in front", () => {
  const rom = new Uint8Array(0x1000);
  const ram = new Uint8Array(0x10000);
  const L = (m: Uint8Array, at: number, v: number) => {
    m[at] = v >>> 24;
    m[at + 1] = (v >> 16) & 255;
    m[at + 2] = (v >> 8) & 255;
    m[at + 3] = v & 255;
  };
  const W = (m: Uint8Array, at: number, v: number) => {
    m[at] = (v >> 8) & 255;
    m[at + 1] = v & 255;
  };
  L(rom, 0x800, 1);
  L(rom, 0x804, 1);
  L(rom, 0x808, 4);
  L(rom, 0x80c, 8);
  rom.set([0, 0, 0, 1], 0x810);
  const put = (k: number, type: number, x: number, y: number, live = true, mirror = 0) => {
    const at = POOL + k * POOL_BYTES;
    L(ram, at, 0x800);
    W(ram, at + 8, 0x2000);
    W(ram, at + 10, mirror);
    W(ram, at + 0x16, x);
    W(ram, at + 0x18, y);
    W(ram, at + 0x1a, type);
    if (live) L(ram, at + 0x1c, 0x146f54);
  };
  put(0, 8, 100, 200); // a pick-up
  put(1, 4, 110, 150); // a shot
  put(2, 4, 120, 150, true, 1); // a mirrored one
  put(3, 8, 130, 200, false); // a dead record
  put(4, 5, 140, 200); // another type
  const pool = readPool(rom, ram);
  assert.deepEqual(
    pool.map((o) => [o.kind, o.x, o.y, o.pieces.length]),
    [
      ["pickup", 100, 200, 1],
      ["shot", 110, 150, 1],
      ["shot", 120, 150, 1],
    ],
  );
  assert.deepEqual(
    pool[0].pieces.map((p) => [p.x, p.y]),
    [[96, 192]],
  );
  assert.deepEqual(
    pool[2].pieces.map((p) => [p.x, p.y, p.attr]),
    [[117, 142, 0x2800]],
  );
  assert.equal(readPool(null, ram).length, 3);
  const entry = new Int16Array(16);
  assert.equal(placeObjects(rom, pool, 0, 0, entry, new Uint8Array(TILE_BANK)), 3);
  assert.deepEqual([entry[0], entry[1]], [106, 142]); // a flash first: in front
});

test("shots in flight and aircraft: the projectile pool with its shadows, tiles from video memory, the aircraft's slot in front with priority", () => {
  const rom = new Uint8Array(0x1000);
  const ram = new Uint8Array(0x10000);
  const vram = new Uint8Array(0x10000);
  const L = (m: Uint8Array, at: number, v: number) => {
    m[at] = v >>> 24;
    m[at + 1] = (v >> 16) & 255;
    m[at + 2] = (v >> 8) & 255;
    m[at + 3] = v & 255;
  };
  const W = (m: Uint8Array, at: number, v: number) => {
    m[at] = (v >> 8) & 255;
    m[at + 1] = v & 255;
  };
  // $800: a frame of one piece with its tile in the ROM; $900: a frame of no pieces, its tile $6C8 in video memory.
  L(rom, 0x800, 1);
  L(rom, 0x804, 1);
  L(rom, 0x808, 4);
  L(rom, 0x80c, 8);
  rom.set([0, 0, 0, 1], 0x810);
  rom.fill(0x11, 0x814, 0x834);
  L(rom, 0x900, 0);
  L(rom, 0x904, 0);
  L(rom, 0x908, 4);
  L(rom, 0x90c, 4);
  L(rom, 0x910, 0x6c8);
  vram.fill(0x22, 0x6c8 * 32, 0x6c9 * 32);
  // Record 3 of the projectile pool: the shot 20 above the ground at (300, 400), its shadow on the ground; record 4 free.
  const shot = SHOTS + 3 * SHOT_BYTES;
  L(ram, shot + SHOT_FRAMES, 0x8e000);
  L(ram, shot + SHOT_SHADOW_FRAMES, 0x8f000);
  L(ram, shot, 0x900);
  W(ram, shot + 8, 0x2000);
  W(ram, shot + 0x16, 300);
  W(ram, shot + 0x18, 380);
  L(ram, shot + SHOT_SHADOW, 0x800);
  W(ram, shot + SHOT_SHADOW + 8, 0x2000);
  W(ram, shot + SHOT_SHADOW + 0x16, 300);
  W(ram, shot + SHOT_SHADOW + 0x18, 400);
  L(ram, shot + SHOT_BYTES, 0x900);
  const shots = readShots(rom, ram);
  assert.deepEqual(
    shots.map((o) => [o.kind, o.x, o.y, o.pieces.map((p) => [p.x, p.y, !!p.vram])]),
    [
      [
        "shot",
        300,
        380,
        [
          [296, 376, true],
          [296, 392, false],
        ],
      ],
    ],
  );
  // Slot 4 holds an aircraft heading left (mirrored); slot 5 a vehicle, which is not one.
  const slot = SLOTS + 4 * SLOT_BYTES;
  L(ram, slot + SLOT_FRAMES, AIRCRAFT_FRAMES);
  L(ram, slot, 0x800);
  W(ram, slot + 8, 0x6000);
  W(ram, slot + 10, 1);
  W(ram, slot + 0x16, 500);
  W(ram, slot + 0x18, 600);
  L(ram, slot + SLOT_BYTES + SLOT_FRAMES, 0x3ff48);
  L(ram, slot + SLOT_BYTES, 0x800);
  const air = readAircraft(rom, ram);
  assert.deepEqual(
    air.map((o) => [o.kind, o.at, o.pieces.map((p) => [p.x, p.y, p.attr])]),
    [["aircraft", slot, [[497, 592, 0xe800]]]],
  );
  assert.equal(readAircraft(null, ram).length, 1);
  const entry = new Int16Array(16);
  const bank = new Uint8Array(TILE_BANK);
  assert.equal(placeObjects(rom, [...shots, ...air], 0, 0, entry, bank, vram), 3);
  assert.deepEqual([...entry.slice(0, 12)], [497, 592, 0, 0xe800 - 0x10000, 296, 376, 0, 0x2001, 296, 392, 0, 0x2002]);
  assert.deepEqual([bank[0], bank[32], bank[64]], [0x11, 0x22, 0x11]);
  // Without video memory the shot's own sprite is left out, never drawn from the wrong tiles.
  assert.equal(placeObjects(rom, shots, 0, 0, entry, bank), 1);
});

test("the next frame's scroll: the game's own while its main loop waits for the frame, else unchanged", () => {
  assert.equal(waitingForFrame(0xf960), true);
  assert.equal(waitingForFrame(0xf9cc), true);
  assert.equal(waitingForFrame(0xf968), false);
  assert.equal(waitingForFrame(0x1c082), false);
  assert.deepEqual([SCROLL_X, SCROLL_Y], [0x26, 0x2a]);
});

/** Five Starts, then A out of the armoury: the first mission. Then a walk round, firing. */
const PLAY: [number, string][] = [
  [600, ""],
  ...[0, 1, 2, 3, 4].flatMap((): [number, string][] => [
    [20, "Start"],
    [280, ""],
  ]),
  [20, "A"],
  [280, ""],
  [200, "Right"],
  [200, "Up+B"],
  [200, "Left"],
  [200, "Down+C"],
  [200, "Up"],
  [300, "Up+A"],
  [60, "Right+Down"],
];

test("buttons reach play; the wide view grows there, keeps the console's middle and work RAM; the panel follows", {
  skip: found ? false : "no BattleTech ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const plain = new Genesis(rom, { render: drawWide });
  const wide = new Genesis(rom, { render: drawWide });
  plain.renderer!.spriteLimit = false;
  wide.renderer!.spriteLimit = false;
  const rules = game.wideView!(wide);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  let grown = 0;
  let margins = 0;
  let hudPixels = 0;
  const drawn = [0, 0];
  const wreckDrawn = [0, 0];
  const nextScroll = [0, 0];
  const sat = (m: Genesis): Set<string> => {
    const w = (at: number) => (m.vdp.vram[at] << 8) | m.vdp.vram[at + 1];
    const base = (m.vdp.reg[5] & 0x7f) << 9;
    const out = new Set<string>();
    for (let n = 0, idx = 0; n < 80; n++) {
      const at = base + idx * 8;
      out.add(`${(w(at + 6) & 0x1ff) - 128},${(w(at) & 0x3ff) - 128},${m.vdp.vram[at + 2] & 15},${w(at + 4) & 0xf800}`);
      idx = m.vdp.vram[at + 3] & 0x7f;
      if (!idx) break;
    }
    return out;
  };
  for (const [frames, button] of PLAY) {
    const mask = button ? buttonMask(button) : 0;
    for (let i = 0; i < frames; i++) {
      // The scroll the game will show: its own ($FF0026, $FF002A) when its main loop waits for the frame.
      const wantScroll = waitingForFrame(wide.cpu.pc)
        ? [-((wide.ram[SCROLL_X] << 8) | wide.ram[SCROLL_X + 1]) & 0x3ff, ((wide.ram[SCROLL_Y] << 8) | wide.ram[SCROLL_Y + 1]) & 0x3ff]
        : null;
      rules.beforeFrame();
      // The objects the game may draw this frame, where the margins put them (the planes' place this frame, records read before it).
      const ox = (rules as unknown as BattleTechWideView).originX[0];
      const oy = (rules as unknown as BattleTechWideView).originY[0];
      const x0 = rules as unknown as { extraCount: number; extraEntry: Int16Array };
      const ours = new Set<string>();
      for (let e = 0; e < x0.extraCount; e++)
        ours.add(`${x0.extraEntry[e * 4]},${x0.extraEntry[e * 4 + 1]},${x0.extraEntry[e * 4 + 2]},${x0.extraEntry[e * 4 + 3] & 0xf800}`);
      const expect = [...readObjects(rom, wide.ram), ...readPool(rom, wide.ram)]
        .filter((o) => !o.player && o.pieces.length && o.x - ox > 30 && o.x - ox < 290 && o.y - oy > 30 && o.y - oy < 200)
        .map((o) => ({ destroyed: o.destroyed, pieces: o.pieces.map((p) => [p.x - ox, p.y - oy, p.size, p.attr]) }));
      plain.setButtons(0, mask);
      wide.setButtons(0, mask);
      // The status display's tiles ($6E0 to $6FF); the rows round the console's picture are drawn
      // at its line 111, so on a frame the game rewrites them the moved display may be a frame ahead.
      const hudTiles = plain.vdp.vram.slice(0xdc00, 0xe000);
      plain.runFrame();
      wide.runFrame();
      const hudSteady = hudTiles.every((v, a) => v === plain.vdp.vram[0xdc00 + a]);
      const shown = sat(plain);
      if (wantScroll) {
        nextScroll[1]++;
        const table = (wide.vdp.reg[13] & 0x3f) << 10;
        if (
          (((wide.vdp.vram[table] << 8) | wide.vdp.vram[table + 1]) & 0x3ff) === wantScroll[0] &&
          (wide.vdp.vsram[0] & 0x3ff) === wantScroll[1]
        )
          nextScroll[0]++;
      }
      for (const e of expect) {
        // Drawn by the game at all (within 3 pixels), and if so exactly where the margins have it.
        let at: string | null = null;
        for (let dy = -3; dy <= 3 && at === null; dy++)
          for (let dx = -3; dx <= 3 && at === null; dx++)
            if (e.pieces.every(([x, y, s, a]) => shown.has(`${x + dx},${y + dy},${s},${a}`))) at = `${dx},${dy}`;
        if (at === null) continue;
        const tally = e.destroyed ? wreckDrawn : drawn;
        tally[1]++;
        if (at === "0,0" && e.pieces.every(([x, y, s, a]) => ours.has(`${x},${y},${s},${a}`))) tally[0]++;
      }
      const p = plain.renderer!;
      const r = wide.renderer!;
      const x = rules as unknown as { extraCount: number; extraEntry: Int16Array };
      for (let e = 0; e < x.extraCount; e++) {
        const ex = x.extraEntry[e * 4];
        const ey = x.extraEntry[e * 4 + 1];
        if ((ex < -16 || ex >= 320 || ey < -16 || ey >= 224) && ex > -160 && ex < 480 && ey > -68 && ey < 292) {
          margins++;
          break;
        }
      }
      if (r.outWidth > 320 || r.outHeight > 224) {
        grown++;
        assert.equal(r.outWidth, 640);
        assert.equal(r.outHeight, 360);
        if (grown % 5 === 0) {
          assert.ok(
            plain.ram.every((v, a) => v === wide.ram[a]),
            `work RAM differs at frame ${plain.frame}`,
          );
          for (let y = 0; y < 224; y += 7) {
            for (let x = 0; x < 320; x++) {
              if (y >= 16 && y < 32 && ((x >= 16 && x < 80) || (x >= 240 && x < 304))) {
                // The status display (hudPlaces), moved to the top corners: where it covered the
                // console's picture, its pixel is at the moved place (16 of 320 is 32 of 640 from
                // its side, 16 of 224 is 26 of 360 from the top).
                const want = p.pixels[y * 320 + x];
                if (!hudSteady || r.pixels[(r.top + y) * r.outWidth + r.left + x] === want) continue;
                const mx = x < 160 ? x - 16 + 32 : x - 304 + 608;
                assert.equal(r.pixels[(y - 16 + 26) * r.outWidth + mx], want, `status display moved, frame ${plain.frame}`);
                hudPixels++;
                continue;
              }
              assert.equal(
                r.pixels[(r.top + y) * r.outWidth + r.left + x],
                p.pixels[y * 320 + x],
                `middle differs at frame ${plain.frame}`,
              );
            }
          }
        }
      } else assert.ok(plain.frame < 2400, `the view was off in play at frame ${plain.frame}`);
    }
  }
  assert.ok(
    plain.ram.every((v, a) => v === wide.ram[a]),
    "work RAM differs at the end",
  );
  assert.ok(grown > 400, `the wide view was on for ${grown} frames`);
  assert.ok(hudPixels > 1000, `status display pixels found at the moved place: ${hudPixels}`);
  // Placed on the scroll the game is about to show, from the records
  // before the frame, and kept on a frame the game shows nothing new, the margins' objects are
  // where the game draws its own (mechs, vehicles, turrets, pick-ups, shots) on 96% or more of
  // the times it draws one; one marked destroyed it draws only on the frame it is marked.
  assert.ok(nextScroll[1] > 400 && nextScroll[0] >= nextScroll[1] - 2, `next scroll as predicted: ${nextScroll}`);
  assert.ok(drawn[1] > 100 && drawn[0] >= drawn[1] * 0.95, `objects drawn where the margins put them: ${drawn}`);
  assert.ok(wreckDrawn[1] <= 10, `destroyed objects drawn: ${wreckDrawn}`);
  assert.ok(margins > 30, `frames with a far object in the margins: ${margins}`);
  const view = new MissionMapBook().observe(wide.ram);
  assert.equal(view.on, true);
  assert.equal(view.squares.length, 100 * 64);
  assert.ok(view.at && view.at.x > 50 && view.at.y > 50, JSON.stringify(view.at));
  assert.ok(view.squares.includes("1") && view.squares.includes("2") && view.squares.includes("3"));
  assert.ok(
    view.marks.some((m) => m.kind === "enemy"),
    JSON.stringify(view.marks),
  );
  assert.ok(view.facing >= 0 && view.facing < 8);
  // The first mission is Alshain, its radar site the objective now; the walk fired all three weapons.
  const views = btViews()(wide.ram);
  assert.deepEqual([views.mech.mission, views.mech.planet], [1, "Alshain"]);
  assert.equal(views.missions.objectives.length, 6);
  assert.equal(views.missions.objectives[0].now, true);
  assert.ok(
    views.mech.weapons.every((w) => w.name !== "Lost"),
    JSON.stringify(views.mech.weapons),
  );
  assert.ok(views.mech.hitRatio >= 0, "shots were counted");
  // Alshain's structures: the four corner generators (kinds $18 to $1B) are targets, the gate's four records are not buildings.
  const structures = readStructures(wide.ram);
  for (const k of [0x18, 0x19, 0x1a, 0x1b])
    assert.ok(
      structures.some((s) => s.kind === k && s.target),
      `generator ${k}`,
    );
  assert.equal(structures.filter((s) => s.kind === 0x17 && !s.building && !s.target).length, 4);
  assert.ok(view.structures.filter((s) => s.kind === "target").length >= 20, JSON.stringify(view.structures.length));
});

/**
 * Of the shots in flight and the aircraft the game itself draws inside its picture, how many the
 * margins' placement has on the same pixel. An aircraft's priority bit is left out of the
 * comparison: the game sets it only where a building's block lies under the sprite (ROM $4D2C),
 * the margins always.
 */
function countShotsAndAircraft(
  rom: Uint8Array,
  reach: [number, string][],
  play: [number, string][],
): { shots: number[]; aircraft: number[]; passes: number } {
  const m = new Genesis(rom, { render: drawWide });
  m.renderer!.spriteLimit = false;
  const rules = game.wideView!(m) as unknown as BattleTechWideView;
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  const shots = [0, 0];
  const aircraft = [0, 0];
  let passes = 0;
  const flying = new Set<number>();
  const key = (x: number, y: number, s: number, a: number) => `${x},${y},${s},${a}`;
  for (const [frames, button] of reach) {
    m.setButtons(0, button ? buttonMask(button) : 0);
    for (let i = 0; i < frames; i++) m.runFrame();
  }
  for (const [frames, button] of play) {
    m.setButtons(0, button ? buttonMask(button) : 0);
    for (let i = 0; i < frames; i++) {
      rules.beforeFrame();
      const ox = rules.originX[0];
      const oy = rules.originY[0];
      const ours = new Set<string>();
      for (let e = 0; e < rules.extraCount; e++)
        ours.add(
          key(rules.extraEntry[e * 4], rules.extraEntry[e * 4 + 1], rules.extraEntry[e * 4 + 2], rules.extraEntry[e * 4 + 3] & 0xf800),
        );
      const air = readAircraft(rom, m.ram);
      for (const o of air) if (!flying.has(o.at)) passes++;
      flying.clear();
      for (const o of air) flying.add(o.at);
      const expect = [...readShots(rom, m.ram), ...air]
        .filter((o) => o.x - ox > 30 && o.x - ox < 290 && o.y - oy > 30 && o.y - oy < 200)
        .map((o) => ({ kind: o.kind, pieces: o.pieces.map((p) => [p.x - ox, p.y - oy, p.size, p.attr]) }));
      m.runFrame();
      if (!rules.ready()) continue;
      const shown = new Set<string>();
      const w = (at: number) => (m.vdp.vram[at] << 8) | m.vdp.vram[at + 1];
      const base = (m.vdp.reg[5] & 0x7f) << 9;
      for (let n = 0, idx = 0; n < 80; n++) {
        const at = base + idx * 8;
        shown.add(key((w(at + 6) & 0x1ff) - 128, (w(at) & 0x3ff) - 128, m.vdp.vram[at + 2] & 15, w(at + 4) & 0xf800));
        idx = m.vdp.vram[at + 3] & 0x7f;
        if (!idx) break;
      }
      for (const e of expect) {
        const has = (x: number, y: number, s: number, a: number) =>
          shown.has(key(x, y, s, a)) || shown.has(key(x, y, s, e.kind === "aircraft" ? a & 0x7800 : a | 0x8000));
        // Drawn by the game where the record says, or within 3 pixels of it; then exactly where the margins have it.
        let at = e.pieces.every(([x, y, s, a]) => has(x, y, s, a)) ? "0,0" : null;
        for (let dy = -3; dy <= 3 && at === null; dy++)
          for (let dx = -3; dx <= 3 && at === null; dx++)
            if (e.pieces.every(([x, y, s, a]) => has(x + dx, y + dy, s, a))) at = `${dx},${dy}`;
        if (at === null) continue;
        const tally = e.kind === "aircraft" ? aircraft : shots;
        tally[1]++;
        if (at === "0,0" && e.pieces.every(([x, y, s, a]) => ours.has(key(x, y, s, a)))) tally[0]++;
      }
    }
  }
  return { shots, aircraft, passes };
}

const FIRING: [number, string][] = Array.from({ length: 5 }, (): [number, string][] => [
  [100, ""],
  [4, "A"],
  [4, ""],
  [4, "B"],
  [4, ""],
  [4, "C"],
  [4, ""],
  [120, "Right"],
  [120, "Up+B"],
  [100, "Left+C"],
  [100, "Up+A"],
]).flat();

test("Alshain: three aircraft pass over, and they and the shots in flight are where the margins put them", {
  skip: found ? false : "no BattleTech ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const idle = countShotsAndAircraft(rom, reachMission(1), [[4200, ""]]);
  assert.ok(idle.passes >= 3, `aircraft passes: ${idle.passes}`);
  assert.ok(
    idle.aircraft[1] > 300 && idle.aircraft[0] >= idle.aircraft[1] * 0.95,
    `aircraft drawn where the margins put them: ${idle.aircraft}`,
  );
  assert.ok(idle.shots[1] > 1000 && idle.shots[0] >= idle.shots[1] * 0.95, `shots drawn where the margins put them: ${idle.shots}`);
});

test("Satalice: the shots in flight are where the margins put them", { skip: found ? false : "no BattleTech ROM found" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const fired = countShotsAndAircraft(rom, reachMission(2), FIRING);
  assert.ok(fired.shots[1] > 1000 && fired.shots[0] >= fired.shots[1] * 0.95, `shots drawn where the margins put them: ${fired.shots}`);
});
