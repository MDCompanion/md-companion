import { test } from "node:test";
import assert from "node:assert/strict";
import { M68k } from "../../../machine/src/m68k.ts";
import { Vdp } from "../../../machine/src/vdp.ts";
import { scratchCpu } from "../../shared/scratchcpu.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { GAMES, CATALOGUE } from "../../index.ts";
import { Explored } from "../../shared/explored.ts";
import { u16 as w } from "../../shared/bytes.ts";
import { beyond, pieces, resting } from "../sprites.ts";
import { ART_STORE_KEY, decodeArtMap, PICTURE_VIEW_EVENT } from "../../shared/artmap.ts";
import { game } from "../module.ts";
import { type Level, BLOCKS, FLAGS, KINDS, layout, marks, status, tile } from "../level.ts";
import { HOUSE_RULES } from "../houserules.ts";
import { readAlienStyle, alienStyle } from "../gamestyle.ts";
import { writePatch, patchFits } from "../../../machine/src/patch.ts";
import { watch, observer, visibleGrid, CHOICE } from "../panels.ts";

import { differences, playing, wideView } from "../wideview.ts";
import { cartridge, play, press, rescue, starts } from "../bot/play.ts";

test("one module, with Map first, and no extras on a serial alone", () => {
  const entry = GAMES.find((k) => k.game.id === "alien-3");
  assert.equal(entry?.game, game);
  assert.deepEqual(
    entry?.pagePanels?.panels.map((p) => p.title),
    ["Map", "Status"],
  );
  assert.ok(!CATALOGUE.some((k) => k.game.id === game.id));
  const file = new Uint8Array(0x80000);
  file.set(new TextEncoder().encode("SEGA GENESIS    "), 256);
  file.set(new TextEncoder().encode("GM T--81096 01"), 384);
  assert.equal(game.identify(file).support, "not-this-game");
});

test("column order, two-by-two definitions, the other passage and fog", () => {
  const r = new Uint8Array(65536),
    rom = new Uint8Array(128);
  const l = { level: 1, layer: 0, width: 3, height: 2, front: 32, back: 64, bw: 2, bh: 2, base: 5 };
  r[BLOCKS + 2] = 3;
  rom[32 + 24 + 7] = 91;
  rom[32 + 8 + 7] = 56;
  assert.equal(tile(rom, r, l, 0, 3, 1), 91);
  const seen = new Explored();
  seen.mark(1, 6, 4, { x0: 3, x1: 3, y0: 1, y1: 1 });
  assert.equal(visibleGrid(r, l, seen, true).trim(), String.fromCharCode(259));
  assert.equal(visibleGrid(r, l, seen, false).length, 24);
  r[FLAGS + 2] = 32;
  assert.equal(tile(rom, r, l, 0, 3, 1), 56);
  assert.equal(visibleGrid(r, { ...l, layer: 32 }, seen, true).trim(), "");
  assert.equal(status(r), null);
});

const rom = cartridge(),
  skip = rom ? false : "no verified Alien 3 revision 01 (ALIEN3_ROM)";
function harness() {
  const m = new Genesis(rom!, { render: drawWide, sound: true }),
    v = wideView(m);
  v.viewWidth = 640;
  v.viewHeight = 360;
  return { m, v, r: wideRenderer(m)! };
}
function memory() {
  const files = new Map<string, Uint8Array>();
  return {
    get: async (k: string) => files.get(k) ?? null,
    set: async (k: string, b: Uint8Array) => {
      files.set(k, b);
    },
    keys: async () => [...files.keys()],
  };
}

test("normal play to the rescue, masked map, timer and a plain twin", { skip, timeout: 120000 }, async () => {
  const { m, v, r } = harness(),
    plain = new Genesis(rom!, { sound: true, render: drawWide });
  const store = memory(),
    obs = await observer(store);
  const feed = watch(m, {
    push(kind, fields, data) {
      const event = { kind, fields, frame: m.frame, data: Uint8Array.from(data ?? []) };
      events.push(event);
      obs.take(m.frame, null, [event]);
    },
  });
  let on = 0,
    checkpoint = 0,
    first = 0;
  let alien = false,
    prisoner = false;
  const events: Parameters<typeof obs.take>[2] = [];

  const times = ["4:00", "3:56", "3:50", "3:48", "3:41"];
  play(
    m,
    () => {
      assert.deepEqual(m.ram, plain.ram);
      assert.ok(r.mapDrawn);
      assert.equal(r.outWidth, 640);
      assert.ok(v.spriteSet.filter((k) => k === 2).length >= 17);
      const info = obs.views();
      assert.equal(info.status?.time, times[checkpoint]);
      assert.ok(info.hidden && info.key);
      const count = info.cells.replaceAll(" ", "").length;
      if (!checkpoint) {
        first = count;
        assert.equal(info.columns, 206);
        assert.equal(info.rows, 110);
        assert.equal(count, 60 * 37);
        assert.equal(info.cells.at(-1), " ");
        assert.ok(v.extraCount > 0);
        assert.ok(v.extraEntry.subarray(0, v.extraCount * 4).some((a, i) => i % 4 === 3 && (a & 2047) === 0x6a9));
        assert.equal(v.spriteEntry[0] + r.left, 32);
        assert.equal(v.spriteEntry[1] + r.top, 26);
        const pos = v.spriteEntry.findIndex((a, i) => i % 4 === 3 && (a & 65535) === 0xe5a0) - 3;
        assert.ok(pos >= 0);
        assert.equal(v.spriteEntry[pos] + r.left, 640 - 32 - 56);
        assert.equal(v.spriteEntry[pos + 1] + r.top, 360 - 26 - 8);
      } else assert.ok(count > first);
      checkpoint++;
    },
    () => {
      v.beforeFrame();
      const pad = m.pads[0].buttons;
      plain.setButtons(0, pad);
      m.runFrame();
      plain.runFrame();
      feed.afterFrame();
      if (m.frame === 850) assert.ok(!r.mapDrawn);
      if (r.mapDrawn) {
        on++;
        for (let j = 0; j < v.extraCount; j++) {
          const attr = v.extraEntry[4 * j + 3] & 65535;
          if (attr === 0x4aa6) alien = true;
          if (attr === 0x6680) prisoner = true;
        }
        const l = layout(m.ram)!;
        assert.equal(differences(m, l, 0), 0);
        assert.equal(differences(m, l, 1), 0);
      }
      obs.take(m.frame, m.ram, [
        {
          kind: PICTURE_VIEW_EVENT,
          fields: { left: String(r.left), top: String(r.top), width: String(r.outWidth), height: String(r.outHeight), aspect: "1" },
          data: new Uint8Array(),
          frame: m.frame,
        },
      ]);
    },
  );
  assert.ok(alien, "a ground alien outside the console");
  assert.ok(prisoner, "a prisoner outside the console");
  assert.equal(checkpoint, 5);
  assert.equal(on, 1263);
  await Promise.resolve();
  const before = obs.views();
  assert.equal(before.status?.left, 7);
  assert.ok(before.stored);
  assert.ok(decodeArtMap((await store.get(ART_STORE_KEY))!));
  obs.act!(CHOICE);
  assert.equal(obs.views().hidden, false);
  assert.ok(!obs.views().cells.includes(" "));
  const restored = await observer(store);
  assert.equal(restored.views().hidden, false);
  obs.act!(CHOICE);
  assert.equal(obs.views().cells, before.cells);
  const again = await observer(store);
  again.take(m.frame, m.ram, events);
  assert.equal(again.views().cells, before.cells);
  v.viewHeight = 400;
  v.beforeFrame();
  m.runFrame();
  plain.runFrame();
  assert.ok(r.mapDrawn);
  assert.equal(r.outHeight, 400);
  assert.equal(v.spriteEntry[v.spriteEntry.findIndex((a, i) => i % 4 === 3 && (a & 65535) === 0xe5c4) - 2] + r.top, 29);
  v.viewHeight = 360;
  v.panelsAtEdges = false;
  v.beforeFrame();
  m.runFrame();
  plain.runFrame();
  assert.ok(r.mapDrawn && !v.spriteSet.includes(2));
  for (let y = 0; y < 224; y++) {
    const at = (r.top + y) * r.outWidth + r.left;
    assert.deepEqual(r.pixels.subarray(at, at + 320), plain.renderer!.pixels.subarray(y * 320, y * 320 + 320));
  }
});

// Exercise $10E7C and $12DF8 independently of gameplay. Only private
// scratch space and a fresh video chip receive writes. Arguments from $4A4-$4C0.
// This checks the foreground writer, not a live transition or the scrolling
// background. Cover every passage cell, even in the last row and column.
function checkPassages(m: Genesis, l: Level) {
  const flags = m.ram.subarray(FLAGS, FLAGS + l.width * l.height);
  if (!flags.some((v) => v & 32)) return null;
  let clock = 0;
  const chip = new Vdp({
    cpuMclk: () => clock,
    setCpuMclk: (t) => {
      clock = t;
    },
    dmaRead16: () => assert.fail("unexpected DMA"),
    setIrq() {},
    openBus: () => 0,
    count() {},
  });
  chip.writeControl(0x8f00 | m.vdp.reg[15]);
  const scratch = new Uint8Array(65536);
  const data = new DataView(scratch.buffer);
  scratch.set(m.ram.subarray(0x7f8, 0x918), 0x7f8);
  scratch.set(m.ram.subarray(BLOCKS, FLAGS + flags.length), BLOCKS);
  const cpu = new M68k({
    read8: (a) => (a >= 0xff0000 ? scratch[a & 65535] : m.rom[a]),
    read16(a) {
      if (a === 0xff0896) return 32;
      return a >= 0xff0000 ? w(scratch, a & 65535) : w(m.rom, a);
    },
    write8: () => assert.fail("unexpected byte write"),
    write16(a, v) {
      if (a >= 0xff0000) data.setUint16(a & 65535, v);
      else if (a === 0xc00004 || a === 0xc00006) chip.writeControl(v);
      else if (a === 0xc00000 || a === 0xc00002) chip.writeData(v);
      else assert.fail("unexpected port " + a.toString(16));
    },
  });
  const passage = { ...l, layer: 32 };
  const windows = new Set<number>();
  for (let n = 0; n < flags.length; n++) {
    if (!(flags[n] & 32)) continue;
    const x = Math.min(l.width - 20, Math.floor(n / l.height / 20) * 20),
      y = Math.min(l.height - 14, Math.floor((n % l.height) / 14) * 14);
    if (windows.has(x * l.height + y)) continue;
    windows.add(x * l.height + y);
    cpu.pc = 0x10e7c;
    cpu.s = 1;
    cpu.imask = 7;
    cpu.r[0] = x * 16;
    cpu.r[1] = y * 16;
    cpu.r[2] = l.height;
    cpu.r[6] = 0x60000003;
    cpu.r[8] = 0xff0000 + BLOCKS;
    cpu.r[9] = l.front;
    cpu.r[14] = 0xff07f8;
    cpu.r[15] = 0xfffffc;
    for (let step = 0; step < 16000 && cpu.pc !== 0x10f0c; step++) cpu.step();
    assert.equal(cpu.pc, 0x10f0c);
    for (let j = y * 2; j < y * 2 + 28; j++)
      for (let i = x * 2; i < x * 2 + 40; i++) {
        const address = 0xe000 + (j & 31) * 128 + (i & 63) * 2;
        assert.equal(tile(m.rom, m.ram, passage, 0, i, j), w(chip.vram, address), "passage " + l.level + " at " + i + "," + j);
      }
  }
  // $51E selects the passage art. Run its actual loader so no frame
  // can pass with a made-up tile address or the outdoor tile bank.
  cpu.pc = 0x12df8;
  for (let i = 0; i < 100000 && cpu.pc !== 0x12e0e; i++) cpu.step();
  assert.equal(cpu.pc, 0x12e0e);
  return scratch.subarray(0xdc80, 0xe134);
}

// Check each placement with Ripley to the left and right. The cartridge
// routines have only private scratch storage. There is no game or pad on
// this CPU. The placement and builder see the same tile bases.
function checkStartRoutine(m: Genesis, l: Level, n: number, kind: number, side: number, bases: Uint8Array) {
  const { cpu, bytes, ok } = scratchCpu(m.rom);
  const data = new DataView(bytes.buffer);
  const x = Math.floor(n / l.height) * 16,
    y = (n % l.height) * 16;
  bytes.set(m.ram.subarray(FLAGS, FLAGS + l.width * l.height), FLAGS);
  bytes.set(m.ram.subarray(0xe134, 0xe134 + 2 * l.width), 0xe134);
  data.setUint16(0x812, l.level);
  data.setUint16(0x836, l.height);
  data.setUint16(0x896, l.layer);
  data.setUint16(0x334a, 1);
  // The third sample for a ceiling placement is just below it, where
  // $17BCC can take the immediate drop instead of the hanging pose.
  const dx = side === 0 ? -48 : side * (kind === 20 || kind === 21 ? 48 : 192);
  const dy = side === 0 ? 32 : kind === 20 ? 128 : kind === 21 ? 0 : side * 96;
  data.setUint16(0x334c, x + dx);
  data.setUint16(0x3350, y + dy);
  const pose = resting(bytes, l, n, kind);
  assert.ok(pose);
  bytes.set(bases, 0xdc80);
  if (kind === 30) assert.ok(w(bytes, 0xdc80 + pose.id * 2), "passage tile base on level " + l.level);
  // Put the waiting placement wholly in the right margin before the
  // cartridge consumes its flag. Compare the actual output of beyond.
  const margin = new Int16Array(4 * 128);
  const count = beyond({ ram: bytes, rom: m.rom }, l, pose.x - 384, pose.y - 80 - (l.level >= 17 ? 4 : 0), 640, 360, margin);
  const run = (start: number, end: number) => {
    cpu.pc = start;
    cpu.r[15] = 0xfffffc;
    for (let i = 0; i < 2048 && cpu.pc !== end && ok(); i++) cpu.step();
    assert.ok(ok());
    assert.equal(cpu.pc, end, "kind " + kind + " on level " + l.level);
  };
  cpu.r[0] = x;
  cpu.r[1] = y;
  cpu.r[8] = 0xff0000 + FLAGS + n;
  cpu.r[14] = 0xff07f8;
  run(0xcdd4, 0x12042);
  const a = cpu.r[12] & 65535;
  cpu.r[13] = cpu.r[12];
  run(cpu.r[8], 0x121b6);
  assert.equal(w(bytes, a + 2) & 16, 0);
  assert.deepEqual(
    { id: w(bytes, a + 42) + w(bytes, a + 44), x: w(bytes, a + 4), y: w(bytes, a + 8) },
    pose,
    "kind " + kind + " on level " + l.level,
  );
  cpu.r[0] = 384;
  cpu.r[1] = 80;
  cpu.r[5] = 1;
  cpu.r[9] = 0xff0458;
  cpu.r[10] = 0x46342;
  run(0x12d28, 0x12d72);
  const actual: number[] = [];
  for (let p = 0x458; p < (cpu.r[9] & 65535); p += 8) actual.push(w(bytes, p + 6), w(bytes, p), bytes[p + 2], w(bytes, p + 4));
  assert.ok(actual.length);
  assert.ok(
    margin.subarray(0, 4 * count).some((_, i) => i % 4 === 0 && actual.every((v, j) => v === (margin[i + j] & 65535))),
    "missing margin pieces for " + kind + " on level " + l.level,
  );
  return pose.id;
}

// The loader leaves a pointer to the placement and its former flags at
// actor +$8A and +$8E. Compare the projected pose against the builder's
// output only while that actor is still in its starting pose.
function checkResting(m: Genesis, matched: Set<number>, concealed: Set<number>) {
  const r = m.ram,
    cpu = m.cpu.r;
  let at = 0,
    kind = 0;
  const expected: number[][] = [];
  m.onExec(0x12cea, () => {
    const a = cpu[13] & 65535,
      k = r[a + 0x8e] & 31;
    if ((k !== 20 && k !== 21) || concealed.has(k) || !(r[a + 3] & 16)) return;
    const l = layout(r);
    if (!l) return;
    const n = w(r, a + 0x8c) - FLAGS;
    if (n < 0 || n >= l.width * l.height) return;
    assert.equal(resting(r, l, n, k), null);
    assert.equal(w(r, a + 42), k === 20 ? 0x3e : 0x28);
    concealed.add(k);
  });
  m.onExec(0x12d28, () => {
    const a = cpu[13] & 65535,
      k = r[a + 0x8e] & 31;
    if (k < 18 || matched.has(k) || r[a + 3] & 64) return;
    const l = layout(r);
    if (!l) return;
    const n = w(r, a + 0x8c) - FLAGS;
    if (n < 0 || n >= l.width * l.height) return;
    const pose = resting(r, l, n, k);
    if (!pose || w(r, a + 42) + w(r, a + 44) !== pose.id) return;
    if (w(r, a + 4) !== pose.x || w(r, a + 8) !== pose.y) return;
    expected.length = 0;
    // D3 and D4 are the camera values less the hardware bias.
    pieces(m, pose.id, pose.x - cpu[3], pose.y - cpu[4] - (l.level >= 17 ? 4 : 0), 0, (x, y, size, attr) =>
      expected.push([x & 65535, y & 65535, size, attr]),
    );
    at = cpu[9] & 65535;
    kind = k;
  });
  m.onExec(0x12d72, () => {
    if (!at) return;
    const end = cpu[9] & 65535;
    const actual = [];
    for (let a = at; a < end; a += 8) actual.push([w(r, a + 6), w(r, a), r[a + 2], w(r, a + 4)]);
    assert.ok(actual.length, "empty builder for kind " + kind);
    assert.deepEqual(expected, actual, "placement " + kind);
    matched.add(kind);
    at = 0;
  });
}

test("all twenty level starts by controller, both planes and a restored wide frame", { skip, timeout: 180000 }, async () => {
  const driver = new Genesis(rom!, { sound: true }),
    { m, v, r } = harness();
  const obs = await observer(memory());
  const feed = watch(m, {
    push(kind, fields, data) {
      obs.take(m.frame, null, [{ kind, fields, frame: m.frame, data: Uint8Array.from(data ?? []) }]);
    },
  });
  let total = 0;
  const kinds = new Set<string>();
  const matched = new Set<number>(),
    concealed = new Set<number>();
  const passages: number[] = [];
  const startsChecked = new Map<number, Set<number>>();
  checkResting(driver, matched, concealed);
  checkResting(m, matched, concealed);
  starts(driver, (i) => {
    m.restore(driver.snapshot());
    feed.reset();
    const l = layout(m.ram)!;
    const bank = checkPassages(m, l);
    if (bank) passages.push(i);
    for (let n = 0; n < l.width * l.height; n++) {
      const tag = m.ram[FLAGS + n],
        k = tag & 31;
      if (k < 18) continue;
      const frames = startsChecked.get(k) ?? new Set<number>();
      const bases = tag & 32 ? bank : m.ram.subarray(0xdc80, 0xe134);
      assert.ok(bases);
      for (const side of k === 24 ? [-1, 0, 1] : [-1, 1]) frames.add(checkStartRoutine(m, { ...l, layer: tag & 32 }, n, k, side, bases));
      startsChecked.set(k, frames);
    }
    assert.equal(differences(m, l, 0), 0, "foreground " + i);
    assert.equal(differences(m, l, 1), 0, "background " + i);
    for (let j = 0; j < 32; j++) {
      v.beforeFrame();
      m.runFrame();
      feed.afterFrame();
      obs.take(m.frame, m.ram, []);
    }
    const info = obs.views();
    assert.equal(info.status?.level, i);
    assert.ok(info.key && info.cells.includes(" ") && info.cells.trim(), "level map " + i);
    assert.ok(r.mapDrawn && v.spriteSet.includes(2), "wide " + i);
    assert.equal(v.cover(-1, 1), 1);
    assert.equal(v.cover(l.width * 2, 1), 1);
    if (i === 10) assert.equal(info.status?.left, 19);
    // Every prisoner is on the map, and each rescue level has one exit.
    const found = marks(m.ram)!;
    const count = (kind: string) => found.filter(([k]) => k === kind).length;
    assert.equal(count("prisoner"), info.status?.left, "prisoners " + i);
    assert.equal(count("exit"), info.status!.left > 0 ? 1 : 0, "exit " + i);
    assert.equal(info.exit, count("exit") > 0);
    // Every waiting pick-up code in the block flags is a mark, and the fog hides those not yet seen.
    let codes = 0;
    for (let n = 0; n < l.width * l.height; n++) if ((m.ram[FLAGS + n] & 31) >= 12 && (m.ram[FLAGS + n] & 31) <= 17) codes++;
    assert.ok(found.filter(([k]) => k !== "prisoner" && k !== "exit").length >= codes, "pick-ups " + i);
    if (found.length > 4) assert.ok(info.marks.length < found.length, "fog " + i);
    for (const [k] of found) kinds.add(k);
    assert.equal(info.status?.lives, 3);
    // A little of each level's play: every frame in play widens, so both planes match the chip.
    let played = 0;
    for (const buttons of ["Right+B", "Left+C"])
      press(m, "120:" + buttons, () => {
        v.beforeFrame();
        m.runFrame();
        const now = layout(m.ram);
        if (now && playing(m, now)) {
          played++;
          assert.ok(r.mapDrawn, "play " + i + " frame " + m.frame);
        }
      });
    assert.ok(played > 200, "played " + i);
    total++;
  });
  assert.equal(total, 20);
  assert.deepEqual(passages, [1, 2, 3, 5, 6, 7, 13, 15, 17]);
  assert.deepEqual(Object.fromEntries([...startsChecked].map(([k, ids]) => [k, [...ids].sort((a, b) => a - b)])), {
    18: [0xc4],
    20: [0, 4, 0x36, 0x37],
    21: [0x28, 0x2e],
    22: [0, 4],
    23: [8, 12],
    24: [8, 12, 0x14, 0x38],
    26: [0x94],
    27: [0x8d],
    28: [0x61],
    29: [0x156],
    30: [8, 12, 0x18, 0x1c],
  });
  assert.deepEqual([...concealed].sort(), [20, 21]);
  assert.deepEqual([...matched].sort(), [18, 21, 22, 23, 24, 26, 27, 28, 29]);
  assert.deepEqual([...kinds].sort(), [...KINDS].sort());
});

// Compare the normal frame reader with live pieces in the pending sprite
// list, including the game's palette bit. Both observations are read-only.
test("the margin frames match the actual alien, pickup and prisoner pieces", { skip, timeout: 60000 }, () => {
  const m = new Genesis(rom!, { sound: true });
  let at = 0,
    frame = 0;
  const groups = new Set<string>();
  const decoded: number[][] = [];
  m.onExec(0x12d6e, () => {
    const cpu = m.cpu.r,
      a = cpu[13] & 65535;
    if (m.ram[a + 3] & 64) return;
    decoded.length = 0;
    at = cpu[9] & 65535;
    frame = w(m.ram, a + 42) + w(m.ram, a + 44);
    pieces(m, frame, cpu[0] & 65535, cpu[1] & 65535, (m.ram[a + 1] & 8) << 10, (x, y, size, attr) =>
      decoded.push([x & 65535, y & 65535, size, attr]),
    );
  });
  m.onExec(0x12d72, () => {
    if (!at) return;
    const end = m.cpu.r[9] & 65535;
    if (end > at && end < 0x458 + 72 * 8) {
      const actual = [];
      for (let a = at; a < end; a += 8) actual.push([w(m.ram, a + 6), w(m.ram, a), m.ram[a + 2], w(m.ram, a + 4)]);
      assert.deepEqual(decoded, actual, "frame " + frame);
      if (frame < 0x40) groups.add("alien");
      if (frame >= 0x4f && frame <= 0x52) groups.add("prisoner");
      if (frame >= 0xca && frame <= 0xcf) groups.add("pickup");
    }
    at = 0;
  });
  play(m);
  assert.deepEqual([...groups].sort(), ["alien", "pickup", "prisoner"]);
});

// The cartridge adds up its words from $200 on the way to the title ($25B6): each Tweak keeps that
// sum, the clock runs at half speed from a new level, firing costs nothing and a lost life is kept.
test("the Tweaks keep the ROM's sum and do what they say", { skip, timeout: 120000 }, () => {
  const sum = (r: Uint8Array) => {
    let t = 0;
    for (let i = 0x200; i < r.length; i += 2) t = (t + w(r, i)) & 0xffff;
    return t;
  };
  for (const rule of HOUSE_RULES) {
    const copy = rom!.slice();
    assert.ok(patchFits(copy, rule.patch), rule.id);
    writePatch(copy, rule.patch, true);
    assert.equal(sum(copy), w(rom!, 0x18e), rule.id);
  }
  const copy = rom!.slice();
  for (const rule of HOUSE_RULES) writePatch(copy, rule.patch, true);
  const m = new Genesis(copy, { sound: true });
  press(m, rescue[0][1]);
  assert.equal(status(m.ram)?.time, "4:00");
  press(m, "60:B 1140");
  const s = status(m.ram)!;
  assert.equal(s.time, "3:50");
  assert.equal(s.ammo[0], 99);
  // The same presses without the Tweaks: the clock runs at its own pace and firing costs rounds.
  const plain = new Genesis(rom!, { sound: true });
  press(plain, rescue[0][1] + " 60:B 1140");
  assert.equal(status(plain.ram)?.time, "3:40");
  assert.ok(status(plain.ram)!.ammo[0] < 99);
  // Stand until the clock runs out, then the level starts again with the lives as they were.
  let low = "";
  for (let i = 0; i < 600 && !(low && status(m.ram)?.time === "4:00"); i++) {
    press(m, "60");
    if (status(m.ram)?.time === "0:30") low = "seen";
  }
  assert.ok(low);
  assert.equal(status(m.ram)?.time, "4:00");
  assert.equal(status(m.ram)?.lives, 3);
});

test("the options screen's letters make the look, with made-up tiles", () => {
  const vram = new Uint8Array(65536),
    cram = new Uint16Array(64);
  cram[49] = 0xeee;
  for (let c = 0x22; c <= alienStyle.lastCode; c++) vram.fill(0x11, (alienStyle.fontTile + c) * 32 + 4, (alienStyle.fontTile + c) * 32 + 8);
  const look = readAlienStyle(vram, cram);
  assert.equal(look?.text, "#eeeeee");
  assert.equal(look?.back, "#000000");
  vram[(alienStyle.fontTile + 0x41) * 32] = 0x33;
  assert.equal(readAlienStyle(vram, cram), null);
});

// From the start of the first level by the route: each pick-up's mark leaves the Map as Ripley takes
// it and that weapon's count rises; the prisoner's goes as the count falls. A kind turned off in the
// Key leaves the marks, and the choice is kept.
test("the Map's marks follow the pick-ups and the prisoner, and the Key turns a kind off", { skip, timeout: 120000 }, async () => {
  const m = new Genesis(rom!, { sound: true });
  const store = memory(),
    obs = await observer(store);
  const feed = watch(m, {
    push(kind, fields, data) {
      obs.take(m.frame, null, [{ kind, fields, frame: m.frame, data: Uint8Array.from(data ?? []) }]);
    },
  });
  const taken = new Map<string, number[]>();
  let before: Record<string, number> | null = null;
  play(m, undefined, () => {
    m.runFrame();
    feed.afterFrame();
    obs.take(m.frame, m.ram, []);
    const found = marks(m.ram),
      s = status(m.ram);
    if (!found || !s) return;
    const now: Record<string, number> = {};
    for (const [k] of found) now[k] = (now[k] ?? 0) + 1;
    if (before) for (const k of Object.keys(before)) if ((now[k] ?? 0) < before[k]) taken.set(k, [...s.ammo, s.left]);
    before = now;
  });
  assert.deepEqual(taken.get("flame")?.[1], 99);
  assert.ok(taken.get("rifle")![0] > 44);
  assert.equal(taken.get("launcher")?.[2], 60);
  assert.equal(taken.get("prisoner")?.[4], 7);
  // While the unexplored is hidden the Key counts only the seen marks; Shown gives the whole level.
  const covered = obs.views();
  assert.ok(covered.marks.length > 0);
  for (const k of KINDS) assert.equal(covered.counts[k], covered.marks.filter(([m]) => m === k).length, "seen " + k);
  assert.ok(covered.counts.prisoner < 7);
  assert.ok(covered.exit && covered.counts.exit === 0);
  obs.act!(CHOICE);
  const shown = obs.views();
  assert.equal(shown.counts.prisoner, 7);
  assert.equal(shown.marks.filter(([k]) => k === "prisoner").length, 7);
  obs.act!("key:prisoner");
  assert.equal(obs.views().marks.filter(([k]) => k === "prisoner").length, 0);
  assert.deepEqual(obs.views().off, ["prisoner"]);
  const again = await observer(store);
  assert.deepEqual(again.views().off, ["prisoner"]);
});
