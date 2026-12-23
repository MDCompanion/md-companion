// Tiny Toon Adventures' wide view: the map reader follows the measured format on invented tables
// (a layout byte per 256-pixel chunk with its flips, 8 x 8 blocks a chunk, 4 x 4 cells a block,
// nothing outside the layout); and (with a local game file, skipped without it) buttons from
// power-on keep the console's picture through the title, menu and map screen until round 1, then
// the picture grows on every side, its middle is the console's pixel for pixel and work RAM stays
// equal to a plain machine's.

import { existsSync } from "node:fs";
import type { MachineState } from "../../../machine/src/genesis.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { localPath } from "../../shared/localdata.ts";
import { GAMES } from "../../index.ts";
import { decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { closeScale, lines, pagePanels } from "../pagepanels.ts";
import { observe } from "../status.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { resolveConsole, versionRegister } from "../../../machine/src/game.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import {
  TinyToonWideView,
  MAPPINGS,
  planeMismatches,
  BLOCKS,
  CHUNKS,
  HEIGHTS,
  LAYOUTS,
  ROUND,
  WIDTHS,
  buildKnown,
  cellEntry,
  hudPlaces,
  objectPieces,
  roundLayout,
  roundScreen,
} from "../wideview.ts";
import { placements, firstPose, type Placement } from "../sleeping.ts";
import { u16, s16 } from "../../shared/bytes.ts";
import { autoZoom, viewSize } from "../../../player/filters.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";

function put16(mem: Uint8Array, at: number, value: number): void {
  mem[at] = (value >> 8) & 0xff;
  mem[at + 1] = value & 0xff;
}

/** Round 1's layout at $20000: 3 chunks wide, 2 high. */
function tables(): { rom: Uint8Array; ram: Uint8Array } {
  const rom = new Uint8Array(0x30000);
  const ram = new Uint8Array(0x10000);
  put16(rom, LAYOUTS + 4, 0x0002);
  put16(rom, LAYOUTS + 6, 0x0000);
  rom[WIDTHS + 1] = 3;
  rom[HEIGHTS + 1] = 2;
  put16(ram, ROUND, 1);
  return { rom, ram };
}

test("the module offers a wide view and keeps its Tweaks", () => {
  assert.equal(typeof game.wideView, "function");
  assert.equal(game.houseRules?.length, 2);
});

test("the map reader: chunk, block and cell, with the chunk's and block's flips", () => {
  const { rom, ram } = tables();
  assert.deepEqual(roundLayout(rom, ram), { at: 0x20000, width: 3, height: 2 });
  rom[0x20000 + 1 * 3 + 2] = 5; // chunk row 1, column 2: chunk 5
  ram[CHUNKS + 5 * 64 + 3 * 8 + 6] = 9; // its block at row 3, column 6: block 9
  put16(ram, BLOCKS + 9 * 32 + (2 * 4 + 1) * 2, 0x2123); // cell row 2, column 1 of block 9
  const cx = 2 * 32 + 6 * 4 + 1;
  const cy = 1 * 32 + 3 * 4 + 2;
  assert.equal(cellEntry(rom, ram, cx, cy), 0x2123);
  // The block flipped sideways: its cells mirrored and the entry's sideways flip set.
  ram[CHUNKS + 5 * 64 + 3 * 8 + 6] = 0x89;
  assert.equal(cellEntry(rom, ram, cx + 1, cy), 0x2123 ^ 0x800);
  // The chunk flipped sideways too: the two flips cancel; the block now sits at column 1.
  rom[0x20000 + 1 * 3 + 2] = 0x85;
  assert.equal(cellEntry(rom, ram, 2 * 32 + 1 * 4 + 1, cy), 0x2123);
  // The chunk upside down (not sideways): the block at row 4, its cell at row 1, the entry flipped.
  rom[0x20000 + 1 * 3 + 2] = 0x45;
  ram[CHUNKS + 5 * 64 + 3 * 8 + 6] = 9;
  assert.equal(cellEntry(rom, ram, cx, 1 * 32 + 4 * 4 + 1), 0x2123 ^ 0x1000);
  assert.equal(cellEntry(rom, ram, -1, 0), 0);
  assert.equal(cellEntry(rom, ram, 3 * 32, 0), 0, "past the layout's right edge");
  assert.equal(cellEntry(rom, ram, 0, 2 * 32), 0, "below the layout");
  put16(ram, ROUND, 60);
  assert.equal(roundLayout(rom, ram), null, "a round number outside the tables");
});

test("the status display goes to the corners at the console's fractions, even where a group overlaps the middle", () => {
  const vram = new Uint8Array(0x10000);
  const table = 0xf800;
  const sprite = (i: number, x: number, y: number, size: number, attr: number, link: number) => {
    const at = table + i * 8;
    put16(vram, at, y + 128);
    vram[at + 2] = size;
    vram[at + 3] = link;
    put16(vram, at + 4, attr);
    put16(vram, at + 6, x + 128);
  };
  sprite(0, 24, 16, 0, 0x8592, 1); // a letter of SCORE
  sprite(1, 120, 16, 0, 0x85a0, 2); // the score digit
  sprite(2, 24, 200, 5, 0x85b0, 3); // a heart
  sprite(3, 256, 200, 5, 0x85ac, 4); // the lives face
  sprite(4, 128, 96, 15, 0x0500, 5); // Buster: not in front, ends the display
  sprite(5, 40, 40, 0, 0x85a0, 0); // in front, but after Buster
  const out = new Int16Array(80 * 4);
  const set = new Uint8Array(80);
  assert.equal(hudPlaces(vram, table, 640, 360, out, set), 4);
  assert.deepEqual([...set.subarray(0, 6)], [2, 2, 2, 2, 0, 0]);
  // From the console picture's top-left (160, 68 in the 640 by 360 picture): x 24 of 320 is 48 of 640.
  assert.deepEqual([out[0], out[1]], [48 - 160, 26 - 68]);
  assert.deepEqual([out[4], out[5]], [144 - 160, 26 - 68], "the group keeps its own spacing");
  assert.deepEqual([out[8], out[9]], [48 - 160, 360 - 13 - 16 - 68]);
  assert.deepEqual([out[12], out[13]], [640 - 96 - 16 - 160, 360 - 13 - 16 - 68]);
  set.fill(0);
  assert.equal(hudPlaces(vram, table, 424, 224, out, set), 4);
  assert.deepEqual([out[0], out[1], out[4], out[8], out[12]], [-20, 16, 76, -20, 292]);
  assert.deepEqual([...set.subarray(0, 6)], [2, 2, 2, 2, 0, 0]);
  sprite(4, 40, 40, 0, 0x847c, 5); // floating points, even at the top left
  assert.equal(hudPlaces(vram, table, 424, 224, out, set), 4);
  set.fill(0);
  assert.equal(hudPlaces(vram, table, 320, 224, out, set), 0);
  assert.equal(set.indexOf(2), -1);
});

const found = findGames().find((g) => g.known.game.id === "tiny-toon-busters-hidden-treasure");

function machineFor(rom: Uint8Array): Genesis {
  const cartridge = readCartridge(rom, game.cartridge);
  const version = versionRegister(resolveConsole(game.region?.(rom), cartridge.regions, undefined));
  return new Genesis(rom, { render: drawWide, cartridge, version });
}

/** From power-on on the 50 Hz console: Start at the wiki's frames, C to begin; then run right, jumping now and then. */
function buttonsAt(frame: number): number {
  if ([1000, 1310, 1620].some((s) => frame >= s && frame < s + 5)) return buttonMask("Start");
  if (frame >= 1930 && frame < 1935) return buttonMask("C");
  if (frame < 2300) return 0;
  return buttonMask(frame % 90 < 25 ? ["Right", "C"] : ["Right"]);
}

test("buttons from power-on: the console's picture until round 1, then wider with the console's middle and the same work RAM", {
  skip: found ? false : "no Tiny Toon Adventures ROM found",
}, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  assert.ok(buildKnown(rom), "the Europe cartridge's routine bytes");
  const plain = machineFor(rom);
  const wide = machineFor(rom);
  plain.renderer!.spriteLimit = false; // the bigger picture draws every sprite on a line
  const rules = game.wideView!(wide);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  rules.panelsAtEdges = false; // "Status bars: In the middle": the console's layout, compared pixel for pixel
  let grown = 0;
  let checked = 0;
  const pieces = new Int16Array(1024 * 4);
  const key = (i: number) => Array.from(pieces.subarray(i * 4, i * 4 + 4)).join(",");
  let piecesChecked = 0;
  for (let f = 0; f < 2900; f++) {
    // The copy of the sprite builder, from work RAM before the frame: every piece of an object it draws is in the chip's table after it.
    const skipped = new Set<string>();
    for (let i = objectPieces(plain.rom, plain.ram, pieces) - 1; i >= 0; i--) skipped.add(key(i));
    const drawn: string[] = [];
    const inPlay = f >= 2300 && roundScreen(plain);
    for (let i = objectPieces(plain.rom, plain.ram, pieces, true) - 1; i >= 0; i--) if (inPlay && !skipped.has(key(i))) drawn.push(key(i));
    rules.beforeFrame();
    const mask = buttonsAt(f);
    plain.setButtons(0, mask);
    wide.setButtons(0, mask);
    plain.runFrame();
    if (drawn.length > 0) {
      const v = plain.vdp;
      const table = (v.reg[5] & 0x7e) << 9;
      const chip = new Set<string>();
      for (let i = 0, n = 0; n < 80; n++) {
        const at = table + i * 8;
        const w = (k: number) => (((v.vram[at + k] << 8) | v.vram[at + k + 1]) << 16) >> 16;
        chip.add([w(6) - 128, w(0) - 128, v.vram[at + 2] & 15, w(4)].join(","));
        i = v.vram[at + 3] & 0x7f;
        if (i === 0) break;
      }
      for (const d of drawn) assert.ok(chip.has(d), `piece ${d} not in the chip's table at frame ${f}`);
      piecesChecked += drawn.length;
    }
    wide.runFrame();
    const r = wideRenderer(wide)!;
    const p = wideRenderer(plain)!;
    if (f % 100 === 0)
      assert.ok(
        plain.ram.every((v, a) => v === wide.ram[a]),
        `work RAM differs at frame ${f}`,
      );
    if (f < 1990) assert.equal(r.left + r.right + r.top + r.bottom, 0, `grew at frame ${f}`);
    if (r.outWidth > 320) {
      grown++;
      assert.equal(r.outWidth, 640);
      assert.equal(r.outHeight, 360);
      if (f % 20 === 0 && r.mapDrawn) {
        checked++;
        for (let y = 0; y < 224; y += 3) {
          for (let x = 0; x < 320; x++) {
            assert.equal(r.pixels[(y + r.top) * r.outWidth + r.left + x], p.pixels[y * 320 + x], `middle differs at frame ${f}, ${x},${y}`);
          }
        }
      }
    }
  }
  assert.ok(piecesChecked > 1000, `${piecesChecked} object pieces compared`);
  assert.ok(grown > 500, `the wide view was on for ${grown} frames`);
  assert.ok(checked > 20, `${checked} frames compared`);
  assert.ok(wideRenderer(wide)!.mapDrawn, "the margins come from the map at the end");
});

test("the map follows a close part of a tall round and fits a small round", () => {
  const scale = closeScale(400, 600, 768, 3072);
  assert.equal(scale, 400 / 480);
  assert.ok(scale > 600 / 3072);
  assert.equal(closeScale(400, 600, 256, 256), 400 / 256);
});

test("The standalone player offers Status and a quick map", () => {
  assert.equal(GAMES.find((e) => e.game === game)?.pagePanels, pagePanels);
  assert.deepEqual(
    pagePanels.panels.map((p) => p.id),
    ["status", "map"],
  );
  assert.equal(pagePanels.quick?.panel, "map");
});
for (const [name, round] of [
  ["round17", 17],
  ["climb-round18", 18],
  ["climb-round21", 21],
  ["world6-round24", 24],
  ["world-map-all-open", 40],
] as const) {
  const path = localPath("states/tiny-toon-busters-hidden-treasure/" + name + ".state");
  test(name + " wide picture against the plain machine", { skip: !found || !existsSync(path) }, () => {
    const m = machineFor(cartridgeImage(new Uint8Array(readFileSync(found!.path))));
    m.restore(decodeState(readFileSync(path)) as MachineState);
    verifyView(m, 390);
  });
  test(name + " counters and foreground", { skip: !found || !existsSync(path) }, async () => {
    const m = machineFor(cartridgeImage(new Uint8Array(readFileSync(found!.path))));
    m.restore(decodeState(readFileSync(path)) as MachineState);
    const events: HookEvent[] = [];
    const watch = game.watch!(m, {
      push: (kind, fields, data) => events.push({ frame: m.frame, kind, fields, data: Uint8Array.from(data ?? []) }),
    });
    const initial = m.vdp.cram.slice(),
      changes = new Set<number>();
    const page = observe({ get: async () => null, set: async () => {}, keys: async () => [] });
    for (let f = 0; f < 100; f++) {
      m.runFrame();
      m.vdp.cram.forEach((c, i) => {
        if (c !== initial[i]) changes.add(i);
      });
      watch.afterFrame();
      page.take(m.frame, m.ram, events.splice(0));
    }
    await Promise.resolve();
    const v = page.views();
    console.log(name, v.status, v.stored);
    if (round === 40) {
      assert.equal(v.status, null);
      assert.equal(v.key, "");
      return;
    }
    assert.ok(v.status && v.stored);
    assert.equal(v.status.round, round);
    if (round === 17 || round === 18) assert.deepEqual([...changes].sort(), [50, 56, 57]);
    assert.deepEqual(lines(v.status), ["Round index  " + round, "Hearts  2 / 2", "Lives  2"]);
    const x = v.status.x;
    const scene = v.scene;
    m.setButtons(0, buttonMask("Right"));
    for (let f = 0; f < 30; f++) {
      m.runFrame();
      watch.afterFrame();
      page.take(m.frame, m.ram, events.splice(0));
    }
    assert.ok((page.views().status?.x ?? 0) > x, "the marker follows Buster to the right");
    const map = decodeArtMap(recallArtPicture(v.key)!)!;
    const layout = roundLayout(m.rom, m.ram)!;
    assert.deepEqual([map.width, map.height], [layout.width * 256, layout.height * 256]);
    assert.ok(v.status.x >= 0 && v.status.x < map.width && v.status.y >= 0 && v.status.y < map.height);
    assert.ok(map.tileCount > 30);
    assert.equal(page.views().scene, scene, "movement keeps the current map view");
    page.take(m.frame, m.ram, [{ frame: m.frame, kind: "jump", fields: {}, data: new Uint8Array() }]);
    assert.ok(page.views().scene > scene, "a restore at the same frame starts a new map view");
  });
}
// Enter the all-scenes password. Advance the
// conversation with C until the arena replaces its text box.
function enterRound(m: Genesis, password: string) {
  const press = (frames: number, button?: Parameters<typeof buttonMask>[0]) => {
    m.setButtons(0, button ? buttonMask(button) : 0);
    for (let i = 0; i < frames; i++) m.runFrame();
  };
  press(1000);
  press(5, "Start");
  press(305);
  press(5, "Start");
  press(200);
  press(5, "Down");
  press(20);
  press(5, "Start");
  press(250);
  let x = 0,
    y = 0;
  for (const letter of password) {
    const i = "ABCDEPQRSTFGHIJUVWXYKLMNOZ".indexOf(letter);
    const tx = i % 10,
      ty = Math.floor(i / 10);
    while (y > ty) {
      press(8, "Up");
      press(12);
      y--;
    }
    while (x !== tx) {
      press(8, x < tx ? "Right" : "Left");
      press(12);
      x += Math.sign(tx - x);
    }
    while (y < ty) {
      press(8, "Down");
      press(12);
      y++;
    }
    press(8, "B");
    press(15);
  }
  press(5, "Start");
  press(400);
  press(5, "Start");
  press(600);
}

const sizes = [
  [640, 360],
  [424, 224],
  [480, 300],
  [398, 224],
  [360, 224],
  [480, 270],
] as const;
test("handheld Fill with square pixels at automatic zoom", () => {
  for (const [height, zoom, size] of [
    [1080, 4, sizes[5]],
    [1200, 4, sizes[2]],
  ] as const) {
    assert.equal(autoZoom(1920, height, 320, 224), zoom);
    assert.deepEqual(viewSize(1920, height, zoom), { width: size[0], height: size[1] });
  }
});

function verifyView(plain: Genesis, frames: number) {
  const wide = machineFor(plain.rom);
  wide.restore(plain.snapshot());
  const rules = new TinyToonWideView(wide);
  const a = wideRenderer(plain)!,
    b = wideRenderer(wide)!;
  plain.renderer!.spriteLimit = false;
  wide.renderer!.spriteLimit = false;
  const round = u16(plain.ram, ROUND);
  const placed = placements(plain.rom, round);
  const carrots = placed.filter((v) => v.kind === 0x1001);
  if (round !== 4) {
    for (const item of placed) item.pose = firstPose(plain.rom, plain.ram, item, (x, y) => cellEntry(plain.rom, plain.ram, x, y));
    const missing = placed.filter((item) => !item.pose).map((item) => item.kind);
    assert.deepEqual(missing, round === 17 ? Array(4).fill(0x106e) : round === 21 ? [0x1016, 0x1016] : []);
  }
  const changed = new Set<number>();
  const seen = new Set<string>();
  const gone = new Set<number>();
  const flags = new Set<number>();
  const mask = new Uint8Array(320 * 224);
  const origins = new Set<number>();
  let claims = 0;
  for (let f = 0; f < frames; f++) {
    const [width, height] = sizes[Math.floor(f / 15) % sizes.length];
    rules.viewWidth = width;
    rules.viewHeight = height;
    rules.panelsAtEdges = f % 5 !== 0;
    const dir = f < 205 ? "Right" : "Left";
    const pad =
      round === 40 ? (f % 150 === 0 ? buttonMask("Up") : 0) : round === 4 ? 0 : buttonMask((f + 2300) % 90 < 25 ? [dir, "C"] : [dir]);
    plain.setButtons(0, pad);
    wide.setButtons(0, pad);
    rules.beforeFrame();
    const r = plain.ram;
    const x0 = u16(r, 0xbcbe),
      y0 = u16(r, 0xbcc2);
    if (f >= 45) checkWaiting(plain, rules, placed);
    // Frame $208 is a single 16x16 piece, offset -4,-8. A waiting
    // carrot must be present exactly once, including after a retreat.
    const out = rules.extraEntry;
    if (f >= 45)
      for (const item of carrots) {
        const x = item.x - x0 - 4,
          y = item.y - y0 - 8;
        if (x + 16 <= -(width - 320) / 2 || x >= (width + 320) / 2 || y + 16 <= -(height - 224) / 2 || y >= (height + 224) / 2) continue;
        const i = item.index;
        const claimed = (r[0xba8d + i] & 1) !== 0;
        let copies = 0;
        for (let n = 0; n < rules.extraCount * 4; n += 4)
          if (out[n] === x && out[n + 1] === y && out[n + 2] === 5 && (out[n + 3] & 2047) === 0x4df) copies++;
        if (claimed) {
          flags.add(i);
          let live = false;
          for (let p = 0xa800; p < 0xafc0; p += 64) if (u16(r, p + 36) === 2 && u16(r, p + 40) === i) live = true;
          if (!live) gone.add(i);
          if (gone.has(i)) assert.equal(copies, 0);
        } else {
          assert.equal(copies, 1, `round ${round} carrot ${i} at frame ${f}`);
          if (flags.has(i)) claims++;
          assert.ok(!gone.has(i));
        }
      }
    plain.runFrame();
    wide.runFrame();
    assert.ok(Buffer.from(plain.ram.buffer).equals(Buffer.from(wide.ram.buffer)));
    if (f < 45) continue;
    assert.equal(b.mapDrawn, true, `round ${round}, frame ${f}`);
    assert.deepEqual([b.outWidth, b.outHeight], [width, height]);
    if (round !== 4) assert.equal(planeMismatches(plain), 0);
    origins.add(rules.originY[0]);
    seen.add(width + "x" + height);
    const v = plain.vdp.vram,
      base = (plain.vdp.reg[5] & 126) << 9;
    mask.fill(0);
    let count = 0;
    for (let i = 0; i < 80; i++) {
      if (rules.spriteSet[i] !== 2) continue;
      count++;
      const j = base + i * 8;
      const oldX = (u16(v, j + 6) & 511) - 128,
        oldY = (u16(v, j) & 511) - 128;
      const w = 8 * (1 + ((v[j + 2] >> 2) & 3)),
        h = 8 * (1 + (v[j + 2] & 3));
      const nx = rules.spriteEntry[i * 4],
        ny = rules.spriteEntry[i * 4 + 1];
      assert.equal(rules.spriteEntry[i * 4 + 3] & 65535, u16(v, j + 4));
      assert.ok(nx + b.left >= 0 && ny + b.top >= 0 && nx + w + b.left <= width && ny + h + b.top <= height);
      if (oldX === 24) assert.equal(nx + b.left, Math.round((24 * width) / 320));
      for (const [x, y] of [
        [oldX, oldY],
        [nx, ny],
      ]) {
        if (x + w <= 0 || x >= 320) continue;
        for (let row = Math.max(0, y); row < Math.min(224, y + h); row++)
          mask.fill(1, row * 320 + Math.max(0, x), row * 320 + Math.min(320, x + w));
      }
    }
    if (!rules.panelsAtEdges || round === 40) assert.equal(count, 0);
    else assert.ok(round === 4 ? count === 12 : count >= 18, `round ${round}, pieces ${count} at ${f}`);
    let changes = 0;
    for (let y = 0; y < 224; y++)
      for (let x = 0; x < 320; x++) {
        const i = y * 320 + x;
        if (a.pixels[i] === b.pixels[(y + b.top) * width + x + b.left]) continue;
        if (!mask[i]) assert.fail(`round ${round}, stray difference at ${x},${y} frame ${f}`);
        changes++;
      }
    if (changes) changed.add(width);
  }
  assert.equal(seen.size, sizes.length);
  if (round === 40) assert.ok(origins.size > 25);
  else assert.equal(changed.size, new Set(sizes.map((v) => v[0])).size);
  if (round === 18 || round === 21) assert.ok(gone.size > 0);
  if (round === 24) assert.ok(claims > 0);
}

test("Dizzy Devil arena keeps the score, hearts and lives at the edges", { skip: !found }, () => {
  const m = machineFor(cartridgeImage(new Uint8Array(readFileSync(found!.path))));
  enterRound(m, "BYBGLDDLLDBDDLDDLDTG");
  for (let f = 0; f < 360; f++) {
    m.setButtons(0, f % 60 < 4 ? buttonMask("C") : 0);
    m.runFrame();
  }
  assert.equal(u16(m.ram, ROUND), 4);
  verifyView(m, 150);
});

// Audit every list, even those with no saved position. An empty collision
// table deliberately leaves ground-dependent poses out of this count.
test("round lists and first poses on empty ground", { skip: !found }, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  const kinds = new Set<number>(),
    poses = new Set<number>();
  let entries = 0;
  for (let round = 0; round < 40; round++) {
    const scratch = new Uint8Array(65536);
    put16(scratch, ROUND, round);
    const list = placements(rom, round);
    const base = 0x2b3cc + u16(rom, 0x2b3cc + 2 * round);
    const end = base + u16(rom, base) + 6 * list.length;
    for (let k = 0; k < 6; k += 2) assert.equal(u16(rom, end + k), 65535);
    for (const item of list) {
      entries++;
      kinds.add(item.kind);
      if (!poses.has(item.kind) && firstPose(rom, scratch, item, () => 0)) poses.add(item.kind);
    }
  }
  assert.deepEqual([entries, kinds.size, poses.size], [5180, 234, 213]);
  assert.deepEqual(
    [...kinds].filter((k) => !poses.has(k)).map((k) => k.toString(16)),
    "1808 103b 104d 532c 1032 512d 512e 1031 132f 1030 5043 5141 5142 5143 1242 1343 1044 106e 1016 1071 5071".split(" "),
  );
});

// Compare every part of every waiting pose in reach with its mapping,
// independently of the placement culling and of the sprite builder.
function checkWaiting(m: Genesis, rules: TinyToonWideView, placed: Placement[]) {
  const { ram, rom } = m;
  const left = (rules.viewWidth - 320) >> 1,
    top = (rules.viewHeight - 224) >> 1;
  const out = rules.extraEntry;
  for (const item of placed) {
    if (ram[0xba8d + item.index] & 1) continue;
    for (const part of item.pose ?? []) {
      const at = MAPPINGS + s16(rom, MAPPINGS + 2 * part.frame - 2);
      const x = (item.x & 0xfff0) - u16(ram, 0xbcbe) + part.dx,
        y = (item.y & 0xfff0) - u16(ram, 0xbcc2) + part.dy;
      for (let k = 0; k <= u16(rom, at); k++) {
        const p = at + 2 + 8 * k,
          size = rom[p + 2] & 15,
          w = 8 * (1 + (size >> 2)),
          h = 8 * (1 + (size & 3));
        const dx = s16(rom, p + 6),
          dy = s16(rom, p);
        const px = x + (part.attr & 2048 ? -dx - w : dx),
          py = y + (part.attr & 4096 ? -dy - h : dy);
        if (px + w <= -left || px >= 320 + left || py + h <= -top || py >= 224 + top) continue;
        const tile = (u16(rom, p + 4) | (part.attr & 0xe000)) ^ (part.attr & 0x1800);
        let matches = 0;
        for (let n = 0; n < rules.extraCount * 4; n += 4)
          if (out[n] === px && out[n + 1] === py && out[n + 2] === size && (out[n + 3] & 65535) === tile) matches++;
        assert.equal(matches, 1, `placement ${item.index} kind ${item.kind.toString(16)} at ${px},${py}`);
      }
    }
  }
}
test("Plains 2 first large placement enters from the right, then leaves on the left", { skip: !found }, () => {
  const m = machineFor(cartridgeImage(new Uint8Array(readFileSync(found!.path))));
  enterRound(m, "PBKLLLLDDDGDDLLLDDVD");
  assert.equal(u16(m.ram, ROUND), 1);
  const wide = machineFor(m.rom);
  wide.restore(m.snapshot());
  const rules = new TinyToonWideView(wide);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  const without = machineFor(m.rom);
  without.restore(m.snapshot());
  const base = new TinyToonWideView(without);
  base.viewWidth = 640;
  base.viewHeight = 360;
  const item = placements(m.rom, 1)[2];
  item.pose = firstPose(m.rom, m.ram, item, (x, y) => cellEntry(m.rom, m.ram, x, y));
  assert.equal(item.pose?.[0].frame, 0x188);
  let before = false,
    live = false,
    after = false;
  for (let f = 0; f < 390; f++) {
    const mask = buttonMask(f % 90 < 25 ? ["Right", "C"] : ["Right"]);
    m.setButtons(0, mask);
    wide.setButtons(0, mask);
    rules.beforeFrame();
    // The placement encodes a radius in the low nibble. The 30 pieces of frame $188 extend 24 pixels each side.
    const x = (item.x & 0xfff0) - u16(m.ram, 0xbcbe);
    if (m.ram[0xba8d + item.index] & 1) {
      if (u16(m.ram, 0xa800) === 0x188) live = true;
    } else if (x + 24 > -160 && x - 24 < 480) {
      checkWaiting(m, rules, [item]);
      if (!live) before = true;
      else after = true;
    }
    without.setButtons(0, mask);
    base.beforeFrame();
    base.extraCount = 0;
    m.runFrame();
    wide.runFrame();
    without.runFrame();
    // Waiting, then alive but beyond the sprite builder, then entirely
    // in the chip's list. Count pixels that the extra pieces contribute.
    if ([252, 262, 275].includes(f)) {
      const picture = wideRenderer(wide)!.pixels;
      const original = wideRenderer(without)!.pixels;
      let changed = 0;
      for (let i = 0; i < picture.length; i++) if (picture[i] !== original[i]) changed++;
      if (f === 275) assert.equal(changed, 0);
      else assert.ok(changed > 7000);
    }
    assert.equal(planeMismatches(m), 0);
    assert.ok(Buffer.from(m.ram.buffer).equals(Buffer.from(wide.ram.buffer)));
  }
  assert.ok(before && live && after);
});
