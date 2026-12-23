// Golden Axe's wide view: the map reader and the guard, then, with a local ROM (skipped without
// it), the console's size on the title and menus, plane B matched exactly in Stage 1, and real
// scenery in both margins after scrolling.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { ChipMap } from "../../../wideview/chipmap.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import {
  CAM_X,
  CAM_Y,
  MAP_RAM,
  MAP_STRIDE,
  MAP_WIDTH,
  MAX_X,
  MAX_Y,
  META_PTR,
  cellEntry,
  countersOnly,
  inPlay,
  layoutSane,
  mapSize,
  planeBMismatches,
  prompting,
  wideView,
  wiping,
} from "../wideview.ts";

function put16(mem: Uint8Array, at: number, value: number): void {
  mem[at & 0xffff] = (value >> 8) & 0xff;
  mem[(at + 1) & 0xffff] = value & 0xff;
}

function put32(mem: Uint8Array, at: number, value: number): void {
  put16(mem, at, value >>> 16);
  put16(mem, at + 2, value & 0xffff);
}

function makeStage(): { rom: Uint8Array; ram: Uint8Array } {
  const rom = new Uint8Array(0x80000);
  const ram = new Uint8Array(0x10000);
  // Stage 1 shape: 96x14 metatiles (1536x224 px), metatile table at $20000
  put16(ram, MAP_WIDTH, 96);
  put16(ram, MAX_X, 96 * 16 - 320);
  put16(ram, MAX_Y, 0);
  put32(ram, META_PTR, 0x20000);
  return { rom, ram };
}

test("map reader decodes 16x16 metatiles and rejects out-of-bounds cells", () => {
  const { rom, ram } = makeStage();
  assert.equal(layoutSane(ram, rom.length), true);
  assert.deepEqual(mapSize(ram), [96, 14]);

  // Metatile (5, 3) = 7 -> entries at $20000 + 7 * 8
  ram[MAP_RAM + 3 * MAP_STRIDE + 5] = 7;
  for (let q = 0; q < 4; q++) {
    const off = 0x20000 + 7 * 8 + q * 2;
    rom[off] = 0x61;
    rom[off + 1] = 0x10 + q;
  }
  assert.equal(cellEntry(rom, ram, 10, 6), 0x6110);
  assert.equal(cellEntry(rom, ram, 11, 6), 0x6111);
  assert.equal(cellEntry(rom, ram, 10, 7), 0x6112);
  assert.equal(cellEntry(rom, ram, 11, 7), 0x6113);
  assert.equal(cellEntry(rom, ram, -1, 6), 0);
  assert.equal(cellEntry(rom, ram, 192, 6), 0);
  assert.equal(cellEntry(rom, ram, 10, 28), 0);
});

test("guard rejects H32 menus, one-screen scenes, and mismatched scroll", () => {
  const { rom, ram } = makeStage();
  const g = new Genesis(rom);
  g.ram.set(ram);
  g.vdp.reg[11] = 0x00;
  g.vdp.reg[12] = 0x81;
  g.vdp.reg[13] = 0x2b; // HScroll at $AC00
  g.vdp.reg[16] = 0x11;
  put16(g.ram, CAM_X, 64);
  put16(g.ram, CAM_Y, 0);
  // Plane B HScroll = -64 = 960
  g.vdp.vram[0xac02] = (960 >> 8) & 0xff;
  g.vdp.vram[0xac03] = 960 & 0xff;
  assert.equal(inPlay(g), true);

  // H32 title/menu rejected
  g.vdp.reg[12] = 0x00;
  assert.equal(inPlay(g), false);
  g.vdp.reg[12] = 0x81;

  // One-screen scene (20 metatiles = 320px, maxX = 0) rejected
  put16(g.ram, MAP_WIDTH, 20);
  put16(g.ram, MAX_X, 0);
  assert.equal(inPlay(g), false);
});

test("the wipe, the continue prompt and a spell are told apart from the counters on plane A", () => {
  const g = new Genesis(new Uint8Array(0x80000));
  g.vdp.reg[2] = 0x30; // plane A at $C000
  const put = (x: number, y: number, entry: number) => put16(g.vdp.vram, 0xc000 + y * 128 + x * 2, entry);
  assert.equal(wiping(g), false);
  assert.equal(prompting(g), false);
  put(0, 0, 0xa55e);
  put(39, 27, 0xa55e);
  assert.equal(wiping(g), true);
  put(16, 24, 0xc14e); // a piece of a magic spell
  assert.equal(prompting(g), false);
  put(17, 24, 0x858c); // the C of the credits line
  assert.equal(prompting(g), true);
  put(2, 25, 0x856c); // a piece of the health bar
  assert.equal(countersOnly(g, 25, 26), true);
  put(20, 26, 0xc14e);
  assert.equal(countersOnly(g, 25, 26), false);
});

test("verified ROMs: console size on title/menus, wide view with real scenery on both sides in Stage 1", (t) => {
  const found = findGames().filter((g) => g.known.game.id === game.id && g.identity.support === "supported");
  if (found.length === 0) {
    t.skip("no verified Golden Axe ROM found");
    return;
  }

  for (const copy of found) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
    const g = new Genesis(rom, { sound: true, render: drawWide });
    const wv = wideView(g);
    wv.viewWidth = 480;
    wv.viewHeight = 224;

    const run = (n: number, btns = "") => {
      g.setButtons(0, btns ? buttonMask(btns) : 0);
      for (let i = 0; i < n; i++) {
        wv.beforeFrame();
        g.runFrame();
      }
      g.setButtons(0, 0);
    };

    // Title, mode select, and character select stay at console size.
    run(380);
    assert.equal(wv.scene, "console", `${copy.identity.version}: title stays console`);
    run(10, "Start");
    run(60);
    assert.equal(wv.scene, "console", `${copy.identity.version}: mode select stays console`);
    run(10, "Start");
    run(60);
    assert.equal(wv.scene, "console", `${copy.identity.version}: character select stays console`);

    run(10, "Start");
    run(240);
    assert.equal(wv.scene, "level", `${copy.identity.version}: Stage 1 grows wide`);
    assert.equal(planeBMismatches(g), 0, `${copy.identity.version}: exact plane B match at start`);

    // Clear initial enemies and scroll right past camX = 80 so both margins hold real stage scenery.
    for (let step = 0; step < 20; step++) {
      if (step === 2) {
        run(5, "A");
        run(120);
      }
      run(15, "Right");
      run(5, "B");
      run(15, "Right");
      const camX = (g.ram[CAM_X] << 8) | g.ram[CAM_X + 1];
      if (camX >= 80 && planeBMismatches(g) === 0) break;
    }

    const camX = (g.ram[CAM_X] << 8) | g.ram[CAM_X + 1];
    assert.ok(camX >= 80, `${copy.identity.version}: scrolled right (camX=${camX})`);
    assert.equal(wv.scene, "level", `${copy.identity.version}: stays wide after scrolling`);
    assert.equal(planeBMismatches(g), 0, `${copy.identity.version}: exact plane B match after scrolling`);

    // Verify rendered pixels in both left (x < 80) and right (x >= 400) margins are non-black scenery.
    const r = wideRenderer(g)!;
    assert.equal(r.outWidth, 480);
    assert.equal(r.outHeight, 224);
    assert.equal(r.mapDrawn, true, `${copy.identity.version}: margins drawn from map`);
    let leftNonBlack = 0;
    let rightNonBlack = 0;
    for (let y = 32; y < 192; y++) {
      for (let x = 0; x < 80; x++) {
        if ((r.pixels[y * 480 + x] & 0x00ffffff) !== 0) leftNonBlack++;
      }
      for (let x = 400; x < 480; x++) {
        if ((r.pixels[y * 480 + x] & 0x00ffffff) !== 0) rightNonBlack++;
      }
    }
    assert.ok(leftNonBlack > 1000, `${copy.identity.version}: left margin draws scenery (${leftNonBlack} px)`);
    assert.ok(rightNonBlack > 1000, `${copy.identity.version}: right margin draws scenery (${rightNonBlack} px)`);
  }
});

/** A machine on the console's own picture and a wide one, given the same buttons. */
function pair(rom: Uint8Array, width = 480, height = 224) {
  const plain = new Genesis(rom, { sound: true, render: true });
  const wide = new Genesis(rom, { sound: true, render: drawWide });
  const view = wideView(wide);
  view.viewWidth = width;
  view.viewHeight = height;
  const frame = (buttons = "") => {
    plain.setButtons(0, buttonMask(buttons));
    wide.setButtons(0, buttonMask(buttons));
    plain.runFrame();
    view.beforeFrame();
    wide.runFrame();
  };
  return { plain, wide, view, renderer: wideRenderer(wide)!, frame };
}

/** Lit pixels in both margins of a picture 480 wide. */
function litMargins(pixels: Uint32Array): number {
  let lit = 0;
  for (let y = 0; y < 224; y++)
    for (let x = 0; x < 80; x++) {
      if (pixels[y * 480 + x] & 0xffffff) lit++;
      if (pixels[y * 480 + 400 + x] & 0xffffff) lit++;
    }
  return lit;
}

/** Pixels of the console's picture that the wide picture's middle shows differently, on lines from to to. */
function middleDiffers(plain: Genesis, pixels: Uint32Array, from: number, to: number): number {
  const original = plain.renderer!.pixels;
  let bad = 0;
  for (let y = from; y < to; y++) for (let x = 0; x < 320; x++) if ((original[y * 320 + x] ^ pixels[y * 480 + 80 + x]) & 0xffffff) bad++;
  return bad;
}

const START: [number, string][] = [
  [380, ""],
  [10, "Start"],
  [60, ""],
  [10, "Start"],
  [60, ""],
  [10, "Start"],
];

function supportedCopies() {
  // The library lists every copy of a game under one entry.
  const entries = findGames().filter((g) => g.known.game.id === game.id);
  return entries.flatMap((g) => g.copies ?? []).filter((g) => g.identity.support === "supported");
}

test("verified ROMs: Stage 1 opens with black margins and the console's own middle until the wipe has gone", (t) => {
  const found = supportedCopies();
  if (found.length === 0) return t.skip("no verified Golden Axe ROM found");
  for (const copy of found) {
    for (const atEdges of [true, false]) {
      const { plain, view, renderer, frame } = pair(cartridgeImage(new Uint8Array(readFileSync(copy.path))));
      view.panelsAtEdges = atEdges;
      for (const [n, buttons] of START) for (let i = 0; i < n; i++) frame(buttons);
      const label = `${copy.identity.version}, counters ${atEdges ? "at the edges" : "in the middle"}`;
      let wipeFrames = 0;
      let after = 0;
      for (let i = 0; i < 300 && after < 10; i++) {
        frame();
        if (renderer.outWidth !== 480) continue;
        // The ring's top-left cell on the console's own machine: solid tile $55E.
        const ring = (((plain.vdp.vram[0xc000] << 8) | plain.vdp.vram[0xc001]) & 0x7ff) === 0x55e;
        if (ring) {
          wipeFrames++;
          assert.equal(litMargins(renderer.pixels), 0, `${label}: margins black, wipe frame ${wipeFrames}`);
          assert.equal(middleDiffers(plain, renderer.pixels, 0, 224), 0, `${label}: middle, wipe frame ${wipeFrames}`);
        } else if (wipeFrames) {
          after++;
          assert.ok(litMargins(renderer.pixels) > 10000, `${label}: margins drawn as soon as the wipe has gone`);
        }
      }
      assert.ok(wipeFrames >= 60, `${label}: the whole wipe was seen wide (${wipeFrames} frames)`);
      assert.equal(after, 10, `${label}: play was seen after the wipe`);
    }
  }
});

test("verified ROMs: the continue prompt stays whole while the stage counter is at the edge", (t) => {
  const found = supportedCopies();
  if (found.length === 0) return t.skip("no verified Golden Axe ROM found");
  for (const copy of found) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
    const quick = new Genesis(rom, { sound: true, render: false });
    const run = (n: number, buttons = "") => {
      quick.setButtons(0, buttonMask(buttons));
      for (let i = 0; i < n; i++) quick.runFrame();
    };
    for (const [n, buttons] of START) run(n, buttons);
    run(400);
    for (let i = 0; i < 6; i++) {
      run(20, "B");
      run(80, "Right");
    }
    // Stand still until the last life is lost and the credits line is written.
    quick.setButtons(0, 0);
    let waited = 0;
    while (!(((quick.vdp.vram[0xcc22] << 8) | quick.vdp.vram[0xcc23]) === 0x858c) && waited++ < 9000) quick.runFrame();
    assert.ok(waited < 9000, `${copy.identity.version}: the prompt came up`);

    const { plain, wide, renderer, frame } = pair(rom);
    plain.restore(quick.snapshot());
    wide.restore(quick.snapshot());
    for (let i = 0; i < 60; i++) frame();
    assert.equal(renderer.mapDrawn, true, `${copy.identity.version}: drawn wide`);
    assert.equal(middleDiffers(plain, renderer.pixels, 192, 224), 0, `${copy.identity.version}: the prompt is whole`);
    assert.ok(middleDiffers(plain, renderer.pixels, 24, 32) > 100, `${copy.identity.version}: the stage counter is at the edge`);
  }
});

test("verified ROMs: a spell stays whole and its shaking leaves no black strip under the margins", (t) => {
  const found = supportedCopies();
  if (found.length === 0) return t.skip("no verified Golden Axe ROM found");
  for (const copy of found) {
    const { plain, renderer, frame } = pair(cartridgeImage(new Uint8Array(readFileSync(copy.path))));
    const run = (n: number, buttons = "") => {
      for (let i = 0; i < n; i++) frame(buttons);
    };
    for (const [n, buttons] of START) run(n, buttons);
    run(300);
    for (let i = 0; i < 4; i++) {
      run(20, "B");
      run(30);
    }
    run(6, "A");
    const vram = plain.vdp.vram;
    let spellFrames = 0;
    let shaken = 0;
    for (let i = 0; i < 300; i++) {
      frame();
      let fire = false;
      for (const y of [1, 2, 3, 25, 26])
        for (let x = 0; x < 40; x++) {
          const at = 0xc000 + y * 128 + x * 2;
          const tile = ((vram[at] << 8) | vram[at + 1]) & 0x7ff;
          if (tile >= 0x140 && tile < 0x160) fire = true;
        }
      if (fire) {
        spellFrames++;
        assert.equal(middleDiffers(plain, renderer.pixels, 0, 224), 0, `${copy.identity.version}: the spell is whole, frame ${i}`);
      }
      if (plain.vdp.vsram[1] === 4) {
        shaken++;
        for (let y = 220; y < 224; y++) {
          let lit = 0;
          for (let x = 400; x < 480; x++) if (renderer.pixels[y * 480 + x] & 0xffffff) lit++;
          assert.ok(lit > 40, `${copy.identity.version}: ground on line ${y} of the right margin, frame ${i} (${lit})`);
        }
      }
    }
    assert.ok(spellFrames >= 40 && shaken >= 40, `${copy.identity.version}: the spell was seen (${spellFrames}, ${shaken})`);
  }
});

test("verified ROMs: in a taller picture a spell's shaking keeps the ground whole at the sides and shows none below it", (t) => {
  const found = supportedCopies();
  if (found.length === 0) return t.skip("no verified Golden Axe ROM found");
  const BLACK = new Uint32Array(Uint8Array.of(0, 0, 0, 255).buffer)[0];
  for (const copy of found) {
    for (const [width, height, byChip] of [
      [480, 270, false],
      [480, 270, true],
      [640, 360, false],
    ] as const) {
      const label = `${copy.identity.version}, ${width}x${height}${byChip ? ", for the graphics chip" : ""}`;
      const { plain, renderer, frame } = pair(cartridgeImage(new Uint8Array(readFileSync(copy.path))), width, height);
      const chip = byChip ? new ChipMap() : null;
      if (chip) {
        chip.keepReference = true;
        renderer.chip = chip;
      }
      const run = (n: number, buttons = "") => {
        for (let i = 0; i < n; i++) frame(buttons);
      };
      for (const [n, buttons] of START) run(n, buttons);
      run(300);
      for (let i = 0; i < 4; i++) {
        run(20, "B");
        run(30);
      }
      run(6, "A");
      const right = renderer.left + 320;
      let shaken = 0;
      let cleared = 0;
      let wasShaken = false;
      for (let i = 0; i < 300; i++) {
        frame();
        const now = plain.vdp.vsram[1] === 4;
        // The chip's picture leaves the map to the page; the software's own picture of it is kept beside it.
        const picture = chip ? chip.reference! : renderer.pixels;
        const row = (y: number) => (renderer.top + y) * width;
        if (now) {
          shaken++;
          for (let y = 220; y < 224; y++) {
            let lit = 0;
            for (let x = right; x < width; x++) if (picture[row(y) + x] & 0xffffff) lit++;
            assert.ok(lit > (width - right) / 2, `${label}: ground on line ${y} of the right side, frame ${i} (${lit})`);
          }
          for (let y = 224; y < 232; y++)
            for (let x = 0; x < width; x++) {
              if (picture[row(y) + x] & 0xffffff) assert.fail(`${label}: ground below the picture, line ${y}, column ${x}, frame ${i}`);
              if (chip) assert.equal(renderer.pixels[row(y) + x], BLACK, `${label}: line ${y} is opaque black, frame ${i}`);
            }
        } else if (chip && wasShaken) {
          cleared++;
          assert.equal(renderer.pixels[row(224)], 0, `${label}: the lines go back to the chip, frame ${i}`);
        }
        wasShaken = now;
      }
      assert.ok(shaken >= 40, `${label}: the shaking was seen (${shaken})`);
      if (chip) assert.ok(cleared >= 5, `${label}: and its going back (${cleared})`);
    }
  }
});
