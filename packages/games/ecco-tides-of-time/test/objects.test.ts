// Ecco: The Tides of Time, the far objects (objects.ts, shared/eccoobjects.ts): the readers on
// invented sprite sets (pieces, shared tiles, the mirror, the flags, a loaded set, a small
// picture); and (with a local game file, skipped without it) seven levels reached by password,
// where every piece of every object the game draws is counted against the same reading the
// margins use, and work RAM stays equal to a plain machine's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { statusOf } from "../status.ts";
import { inPlay } from "../wideview.ts";
import type { EccoWideView } from "../wideview.ts";
import type { Seen } from "../objects.ts";
import { CAMERA_X, CAMERA_Y, FACTS, SMALL_PICTURES, framePieces, placeSeen } from "../objects.ts";
import { s16 } from "../../shared/bytes.ts";
import { drawWide } from "../../../wideview/render.ts";

function putWord(mem: Uint8Array, at: number, value: number): void {
  mem[at] = (value >> 8) & 0xff;
  mem[at + 1] = value & 0xff;
}

function putLong(mem: Uint8Array, at: number, value: number): void {
  putWord(mem, at, value >>> 16);
  putWord(mem, at + 2, value & 0xffff);
}

test("a sprite set's frame: pieces, the shared tiles, the skipped piece, the last one, the flags and the mirror", () => {
  const rom = new Uint8Array(0x2000);
  const ram = new Uint8Array(0x10000);
  // The set at $1004: the long before it names the tiles at $1800; one animation of two frames.
  putLong(rom, 0x1000, 0x1800);
  rom[0x1005] = 1;
  putWord(rom, 0x1006, 0x10);
  putWord(rom, 0x1014, 2);
  putWord(rom, 0x1016, 0x20);
  putWord(rom, 0x1018, 0x40);
  const pieces = [
    [0x2800, 0x0025, 0xf0, 0x08],
    [0x8000, 0x0000, 0, 0],
    [0x0801, 0x0005, 0x10, 0x08],
    [0x0080, 0x004f, 0x00, 0xf8],
  ];
  pieces.forEach(([flags, second, x, y], k) => {
    putWord(rom, 0x1044 + k * 6, flags);
    putWord(rom, 0x1046 + k * 6, second);
    rom[0x1048 + k * 6] = x;
    rom[0x1049 + k * 6] = y;
  });
  assert.deepEqual(framePieces(FACTS, rom, ram, 0x1004, 0, 1), [
    { dx: -16, dy: 8, size: 5, attr: 0x2800, tiles: 0x1800 + 0x40, count: 4 },
    { dx: 16, dy: 8, size: 5, attr: 0x0800, tiles: 0x1800 + 0x40, count: 4 },
    { dx: 0, dy: -8, size: 15, attr: 0, tiles: 0x1800 + 0x80, count: 16 },
  ]);
  // Only the animation word's low byte counts (the reader at ROM $2402 takes the byte).
  assert.equal(framePieces(FACTS, rom, ram, 0x1004, 0x0100, 1).length, 3);
  assert.deepEqual(framePieces(FACTS, rom, ram, 0x1004, 1, 0), [], "no such animation");
  assert.deepEqual(framePieces(FACTS, rom, ram, 0x1004, 0, 2), [], "no such frame");
  // The draw flags: the top five bits are xored into each piece; bit 11 mirrors across (a piece
  // 16 wide at -16 goes to 0), bit 12 down (16 high at 8 goes to -24).
  assert.deepEqual(framePieces(FACTS, rom, ram, 0x1004, 0, 1, 0x8000)[0], {
    dx: -16,
    dy: 8,
    size: 5,
    attr: 0xa800,
    tiles: 0x1840,
    count: 4,
  });
  assert.deepEqual(framePieces(FACTS, rom, ram, 0x1004, 0, 1, 0x1800)[0], {
    dx: 0,
    dy: -24,
    size: 5,
    attr: 0x3000,
    tiles: 0x1840,
    count: 4,
  });
});

test("a set of loaded tiles (its frames counted), a small picture, and the margins' entries", () => {
  const rom = new Uint8Array(0x2000);
  const ram = new Uint8Array(0x10000);
  const vram = new Uint8Array(0x10000);
  // A loaded set at $1104 (first byte not 0), two frames; frame 1 at $1140: two pieces.
  rom[0x1104] = 2;
  rom[0x1105] = 2;
  putLong(rom, 0x1106 + 4, 0x1140);
  putWord(rom, 0x1140, 0xfff8); // y -8
  rom[0x1142] = 0x05;
  putWord(rom, 0x1144, 0x2123);
  putWord(rom, 0x1146, 0x0004); // x 4
  putWord(rom, 0x1148, 0x0008);
  rom[0x114a] = 0x00;
  putWord(rom, 0x114c, 0x0130);
  putWord(rom, 0x114e, 0xfff0);
  putWord(rom, 0x1150, 0x8000);
  assert.deepEqual(framePieces(FACTS, rom, ram, 0x1104, 0, 1), [
    { dx: 4, dy: -8, size: 5, attr: 0x2000, tiles: 0x123 * 32, count: 4, vram: true },
    { dx: -16, dy: 8, size: 0, attr: 0, tiles: 0x130 * 32, count: 1, vram: true },
  ]);
  assert.deepEqual(framePieces(FACTS, rom, ram, 0x1104, 0, 2), [], "a frame past the set's count is not drawn");
  assert.deepEqual(framePieces(FACTS, rom, ram, 0x1104, 0, 1, 0x0800)[0], {
    dx: -20,
    dy: -8,
    size: 5,
    attr: 0x2800,
    tiles: 0x123 * 32,
    count: 4,
    vram: true,
  });
  // Small pictures: the table at $1200, three entries; entry 1 is two pieces.
  putLong(ram, SMALL_PICTURES, 0x1200);
  putWord(rom, 0x1200, 3);
  putWord(rom, 0x1202 + 6, 0x8000 | (5 << 10) | (128 - 8));
  putWord(rom, 0x1204 + 6, 0x4200);
  putWord(rom, 0x1206 + 6, 128 - 8);
  putWord(rom, 0x1202 + 12, (0 << 10) | (128 + 8));
  putWord(rom, 0x1204 + 12, 0x0210);
  putWord(rom, 0x1206 + 12, 128 + 8);
  assert.deepEqual(framePieces(FACTS, rom, ram, 0, 0, 0x0801, 0x8000), [
    { dx: -8, dy: -8, size: 5, attr: 0xc800, tiles: 0x200 * 32, count: 4, vram: true },
    { dx: 8, dy: 8, size: 0, attr: 0x8800, tiles: 0x210 * 32, count: 1, vram: true },
  ]);
  assert.deepEqual(framePieces(FACTS, rom, ram, 0, 0, 3), [], "no such small picture");
  // The margins take the objects the game left out, with their tiles copied into the bank.
  vram[0x200 * 32] = 0xab;
  rom[0x1800] = 0xcd;
  const seen: Seen[] = [
    { at: 0xb134, kind: 0, x: 100, y: 50, near: true, hidden: false, pieces: framePieces(FACTS, rom, ram, 0, 0, 1) },
    { at: 0xb1b4, kind: 0, x: -40, y: 60, near: false, hidden: true, pieces: framePieces(FACTS, rom, ram, 0, 0, 1) },
    {
      at: 0xb234,
      kind: 0,
      x: 400,
      y: 100,
      near: false,
      hidden: false,
      pieces: [...framePieces(FACTS, rom, ram, 0, 0, 1), { dx: 0, dy: 0, size: 0, attr: 0x6000, tiles: 0x1800, count: 1 }],
    },
  ];
  const entry = new Int16Array(16);
  const bank = new Uint8Array(0x10000);
  assert.equal(placeSeen(rom, ram, vram, seen, entry, bank), 3);
  assert.deepEqual(Array.from(entry.subarray(0, 12)), [392, 92, 5, 0x4000, 408, 108, 0, 4, 400, 100, 0, 0x6005]);
  assert.equal(bank[0], 0xab);
  assert.equal(bank[5 * 32], 0xcd);
});

const found = findGames().find((g) => g.known.game.id === "ecco-tides-of-time");

/**
 * Levels reached by typing their passwords on the game's own password screen (the public ones,
 * as listed at almarsguides.com). The letters are two rows of thirteen; the cursor starts on I.
 */
const LEVELS: [string, string][] = [
  ["Crystal Springs", "UEPMCVEB"],
  ["Fault Zone", "OZUNSKZA"],
  ["Two Tides", "KDKINTYA"],
  ["Four Islands", "UOYURFDB"],
  ["Sea of Darkness", "UQZWIIAB"],
  ["Big Water", "QQCQRDRA"],
  ["Dark Sea", "MXURVMLA"],
];

function hold(machine: Genesis, frames: number, buttons: string | string[] = []): void {
  const mask = buttonMask(buttons as never);
  for (let i = 0; i < frames; i++) {
    machine.setButtons(0, mask);
    machine.runFrame();
  }
}

/** From power-on to the password screen: Start twice on the title, then swim left out of the first bay. */
function passwordScreen(rom: Uint8Array): Genesis {
  const machine = new Genesis(rom, { render: drawWide });
  hold(machine, 700);
  hold(machine, 8, "Start");
  hold(machine, 200);
  hold(machine, 8, "Start");
  hold(machine, 400);
  hold(machine, 700, "Left");
  hold(machine, 200);
  return machine;
}

/** Types a password and goes on until the level is in play (false when it never is). */
function enter(machine: Genesis, password: string): boolean {
  const tap = (button: string, gap = 10) => {
    hold(machine, 3, button);
    hold(machine, gap);
  };
  let row = 0;
  let column = 8;
  for (const letter of password) {
    const n = letter.charCodeAt(0) - 65;
    for (; row < Math.floor(n / 13); row++) tap("Down");
    for (; row > Math.floor(n / 13); row--) tap("Up");
    for (; column < n % 13; column++) tap("Right");
    for (; column > n % 13; column--) tap("Left");
    tap("C", 20);
  }
  tap("Start", 200);
  // The level's card stays until Start, then A, is held.
  let steady = 0;
  for (let f = 0; f < 4000 && steady < 30; f++) {
    hold(machine, 1, f % 200 >= 100 && f % 200 < 140 && steady === 0 ? (Math.floor(f / 200) % 2 ? "A" : "Start") : []);
    steady = inPlay(machine) ? steady + 1 : 0;
  }
  return steady >= 30;
}

/** The chip's sprite list after a frame: "x,y,size,priority, palette and flips" to the sprite's first tile. */
function spriteList(machine: Genesis): Map<string, number> {
  const vdp = machine.vdp;
  const table = (vdp.reg[5] & 0x7e) << 9;
  const out = new Map<string, number>();
  let index = 0;
  for (let n = 0; n < 80; n++) {
    const at = table + index * 8;
    const y = (((vdp.vram[at] << 8) | vdp.vram[at + 1]) & 0x3ff) - 128;
    const attr = (vdp.vram[at + 4] << 8) | vdp.vram[at + 5];
    const x = (((vdp.vram[at + 6] << 8) | vdp.vram[at + 7]) & 0x1ff) - 128;
    out.set(`${x},${y},${vdp.vram[at + 2] & 15},${attr & 0xf800}`, attr & 0x7ff);
    index = vdp.vram[at + 3] & 0x7f;
    if (index === 0) break;
  }
  return out;
}

function wander(f: number): number {
  const way = [["Right"], ["Right", "Down"], ["Down"], ["Left"], ["Left", "Up"], ["Up", "Right"]][Math.floor(f / 240) % 6];
  return buttonMask((f % 90 < 6 ? [...way, "B"] : way) as never);
}

test("far objects: in seven levels the game draws each object exactly where the margins had it", {
  skip: found ? false : "no Ecco: The Tides of Time ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const start = passwordScreen(rom).snapshot();
  const lines: string[] = [];
  for (const [name, password] of LEVELS) {
    const wide = new Genesis(rom, { render: drawWide });
    wide.restore(start);
    wide.renderer!.spriteLimit = false;
    assert.equal(enter(wide, password), true, `${name} was not reached`);
    // A plain machine beside it: the watch only looks, so work RAM stays the same.
    const plain = new Genesis(rom, { render: drawWide });
    plain.restore(wide.snapshot());
    const rules = game.wideView!(wide) as EccoWideView;
    assert.equal(rules.objects.known, true, "the object loop is where it was read");
    rules.viewWidth = 640;
    rules.viewHeight = 360;
    let pieces = 0;
    let exact = 0;
    let crossings = 0;
    let crossedExact = 0;
    let inMargins = 0;
    let grown = 0;
    let far = new Set<number>();
    for (let f = 0; f < 900; f++) {
      rules.beforeFrame();
      const mask = wander(f);
      wide.setButtons(0, mask);
      plain.setButtons(0, mask);
      wide.runFrame();
      plain.runFrame();
      if (wide.renderer!.outWidth === 320) {
        far = new Set();
        continue;
      }
      grown++;
      if (rules.extraCount > 0) inMargins++;
      const shown = spriteList(wide);
      const nowFar = new Set<number>();
      for (const o of rules.objectsSeen) {
        if (o.hidden) continue;
        if (!o.near) {
          nowFar.add(o.at);
          continue;
        }
        // Drawn by the game this frame: every piece in the chip's list exactly where the same
        // reading puts it (place, size, flips, palette, priority), with the same tiles: the
        // ROM's bytes in video memory, or the same tile number for a picture kept there.
        let all = true;
        for (const p of o.pieces) {
          pieces++;
          const tile = shown.get(`${((o.x + p.dx + 128) & 0x1ff) - 128},${o.y + p.dy},${p.size},${p.attr}`);
          let same = tile !== undefined;
          if (same && p.vram) same = tile === p.tiles / 32;
          if (same && !p.vram) for (let k = 0; k < p.count * 32 && same; k++) same = wide.vdp.vram[tile! * 32 + k] === rom[p.tiles + k];
          if (same) exact++;
          else all = false;
        }
        // It was in the margins on the frame before: the moment it crosses to the game's own list.
        if (far.has(o.at) && o.pieces.length > 0) {
          crossings++;
          if (all) crossedExact++;
        }
      }
      far = nowFar;
    }
    assert.ok(
      plain.ram.every((v, a) => v === wide.ram[a]),
      `${name}: work RAM differs from a plain machine's`,
    );
    lines.push(
      `${name}: ${exact} of ${pieces} pieces, ${crossedExact} of ${crossings} crossings, objects in the margins on ${inMargins} of ${grown} frames`,
    );
    assert.ok(grown > 250, `${name}: the wide view was on for ${grown} frames`);
    assert.ok(pieces > 50, `${name}: only ${pieces} pieces were drawn by the game`);
    assert.ok(exact >= pieces * 0.99, `${name}: ${exact} of ${pieces} pieces were where the margins had them`);
    assert.ok(crossedExact >= crossings * 0.95, `${name}: ${crossedExact} of ${crossings} crossings were exact`);
  }
  console.log(lines.join("\n"));
});

// Public Genesis passwords (Neoseeker, Ecco 2: The Tides of Time), frame
// budget and the bounds test that must supply the pieces in each level.
const OTHER_LEVELS: [string, string, number, number][] = [
  ["Skylands", "MULXRXEB", 1600, 0xc9790],
  ["Gateway", "KDCGTAHB", 1600, 0xc9790],
  ["Gravitorbox", "UIXBGWXE", 400, 0xb6742],
  ["Fish City", "SGTDYSPA", 1300, 0x97732],
  ["Secret Cave", "CHGTEYZE", 1450, 0xc9c0c],
  ["Tube of Medusa", "QSJRYHZA", 137, 0x9edba],
  // The other caller runs after the fall.
  ["Skyway", "QSJRYHZA", 1750, 0xc4840],
];

test("the separate drawing routines put the same pieces in the margins and on the console", {
  skip: found ? false : "no Ecco: The Tides of Time ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const start = passwordScreen(rom).snapshot();
  for (const [name, password, limit, routine] of OTHER_LEVELS) {
    const m = new Genesis(rom, { render: drawWide });
    m.restore(start);
    assert.ok(enter(m, password), name);
    const fall = name === "Skyway";
    assert.equal(statusOf(m.ram, rom).name, fall ? "Tube of Medusa" : name);
    const initial = m.snapshot();
    const rules = game.wideView!(m) as EccoWideView;
    rules.viewWidth = 640;
    rules.viewHeight = 360;
    m.renderer!.spriteLimit = false;
    const tube = name === "Tube of Medusa";
    let transitionCalls = 0;
    if (fall)
      m.onExec(0xd20c6, () => {
        assert.equal(rules.scene, "console");
        // The destination byte changes before the level record during the fall.
        const transition = statusOf(m.ram, rom);
        assert.equal(transition.level, 0x14);
        assert.equal(transition.name, "Tube of Medusa");
        transitionCalls++;
      });
    const art = new Set<string>();
    let previous = new Set<number>();
    let crossings = 0,
      margins = 0,
      matched = 0;
    // The Tube effect expires before the camera can swim back. Turn right
    // after it starts on a second swim to see it at the same world position
    // and animation time, this time inside the console picture.
    for (let run = 0; run < (tube ? 2 : 1); run++) {
      if (run) {
        m.restore(initial);
        rules.objects.reset();
        rules.forceConsole = true;
        previous.clear();
      }
      for (let f = 0; f < limit && crossings < 3; f++) {
        const level = statusOf(m.ram, rom).name;
        if (!fall) assert.equal(level, name);
        rules.beforeFrame();
        const dash = f % 25 < 4 ? ["B"] : [];
        let mask = wander(f);
        if (name === "Fish City") mask = buttonMask([f < 1200 ? "Up" : "Down", ...dash]);
        if (tube) mask = buttonMask([run && f >= 115 ? "Right" : "Up", ...(f % 8 < 4 ? ["C"] : []), ...(f % 32 < 4 ? ["B"] : [])]);
        const cameraX = s16(m.ram, CAMERA_X);
        const cameraY = s16(m.ram, CAMERA_Y);
        m.setButtons(0, mask);
        m.runFrame();
        if (run) assert.equal(m.renderer!.outWidth, 320);
        if ((fall && level !== name) || (!run && m.renderer!.outWidth !== 640)) {
          previous.clear();
          continue;
        }
        const shown = spriteList(m),
          far = new Set<number>();
        for (const o of rules.objects.otherObjects) {
          if (o.routine !== routine) continue;
          if (routine === 0xc9c0c) assert.equal(o.kind, 0);
          for (const p of o.pieces) {
            const x = o.x + p.dx,
              y = o.y + p.dy;
            const key = tube ? [f, cameraX + x, cameraY + y, p.size, p.attr, p.tiles].join(",") : "";
            if (o.near) {
              const tile = shown.get(`${((x + 128) & 511) - 128},${y},${p.size},${p.attr}`);
              if (tile === undefined) {
                assert.ok(!previous.has(o.at), name);
                continue;
              }
              const exact = p.vram
                ? tile * 32 === p.tiles
                : m.vdp.vram.subarray(tile * 32, (tile + p.count) * 32).every((v, i) => v === rom[p.tiles + i]);
              if (previous.has(o.at)) assert.ok(exact, name);
              if (exact) {
                matched++;
                if (run && x >= 0 && x < 320 && y >= 0 && y < 224) art.delete(key);
              }
              continue;
            }
            if (run || x >= 480 || x + 8 * ((p.size >> 2) + 1) <= -160 || y >= 292 || y + 8 * ((p.size & 3) + 1) <= -68) continue;
            const e = rules.extraEntry;
            let k = 0;
            while (k < rules.extraCount * 4 && !(e[k] === x && e[k + 1] === y && e[k + 2] === p.size && (e[k + 3] & 0xf800) === p.attr))
              k += 4;
            assert.ok(k < rules.extraCount * 4, `${name} missing margin piece at ${x},${y}`);
            const offset = (e[k + 3] & 0x7ff) * 32;
            const tiles = p.vram ? m.vdp.vram : rom;
            assert.ok(
              rules.extraTiles.subarray(offset, offset + p.count * 32).every((v, i) => v === tiles[p.tiles + i]),
              name,
            );
            far.add(o.at);
            if (tube) art.add(key);
            margins++;
          }
          if (o.near && previous.has(o.at)) crossings++;
        }
        previous = far;
      }
    }
    assert.ok(margins > 0 && matched > 0, name);
    if (tube) {
      assert.ok(margins >= 5, name);
      assert.equal(art.size, 0, "Tube effect frames missing from the second swim");
    } else if (fall) {
      assert.equal(transitionCalls, 48);
      assert.ok(crossings >= 2, "both halves on the fall to Skyway");
    } else assert.ok(crossings >= 3, name);
    console.log(
      `${name} $${routine.toString(16)}: ${margins} margin pieces, ${matched} console pieces matched, ${crossings} inward crossings`,
    );
  }
});
