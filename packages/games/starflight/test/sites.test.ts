// Starflight: a surface's fixed sites beyond the console's picture (sites.ts).
// First on cartridges of our own: the list is found through the draw loop's own instructions, a
// record the game has placed or cleared is left alone, the planet wraps. Then, with a ROM in the
// library and a local saved state on a surface (skipped without them), on the real game, driven by
// buttons only: the place worked out here equals the place the game itself gives every record it
// draws; a site drawn in the margin becomes the game's own sprite, of the same picture at the same
// spot, when the vehicle gets near; nothing is drawn twice; work RAM equals a plain machine's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { SCREEN_HEIGHT, SCREEN_WIDTH } from "../../../machine/src/render.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { REV00, REV01 } from "../addresses.ts";
import { game } from "../module.ts";
import { DRAW_LOOP, SITE_ATTR, SITE_LEFT_OUT, SITE_RECORD, SITE_SIZE, SurfaceSites } from "../sites.ts";
import { WideView } from "../wideview.ts";
import { ownRom00, ownRomFile } from "./ownfiles.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";

/** A loop of our own: the decoder's pattern with the operands it reads (zoom flag, count - 1, list) filled in here. */
const LOOP = DRAW_LOOP.map((w, i) => w ?? ({ 2: 0x82eb, 6: 49, 10: 0xb7e4 } as Record<number, number>)[i] ?? 0);

/** A cartridge of our own with the draw loop's first words at `at` (an endless loop is all it runs). */
function cart(at: number, words: number[], serial = ""): Uint8Array {
  const rom = new Uint8Array(0x40000);
  const w16 = (a: number, v: number) => {
    rom[a] = (v >> 8) & 0xff;
    rom[a + 1] = v & 0xff;
  };
  w16(0, 0xffff);
  w16(2, 0xff00);
  w16(6, 0x200);
  w16(0x200, 0x60fe);
  for (let i = 0; i < 14; i++) rom[0x180 + i] = i < serial.length ? serial.charCodeAt(i) : 0x20;
  words.forEach((w, i) => {
    w16(at + i * 2, w);
  });
  return rom;
}

function poke16(m: Genesis, addr: number, value: number): void {
  m.ram[addr] = (value >> 8) & 0xff;
  m.ram[addr + 1] = value & 0xff;
}

/** One record of the list, in a test machine of our own (never the real game's memory). */
function record(m: Genesis, table: number, i: number, x: number, y: number, kind: number, placed: [number, number] | null): void {
  const at = table + i * SITE_RECORD;
  poke16(m, at, x);
  poke16(m, at + 2, y);
  poke16(m, at + 4, kind);
  poke16(m, at + 6, placed ? placed[0] : SITE_LEFT_OUT);
  poke16(m, at + 8, placed ? placed[1] : SITE_LEFT_OUT);
}

test("the list is read out of the draw loop: left-out records only, the planet wraps, a cleared record is skipped", () => {
  const m = new Genesis(cart(REV01.rom.SITES_DRAW, LOOP));
  const sites = new SurfaceSites(m);
  assert.equal(sites.found, true);
  assert.deepEqual([sites.table, sites.count], [0xb7e4, 50]);
  poke16(m, REV01.ram.PIXEL_MASK_X, 0xfff);
  poke16(m, REV01.ram.PIXEL_MASK_Y, 0xfff);
  poke16(m, REV01.ram.FINE_X, 0x100);
  poke16(m, REV01.ram.FINE_Y, 0x200);
  for (let i = 0; i < 50; i++) record(m, sites.table, i, 0x800, 0x800, 0, null); // none
  record(m, sites.table, 0, 0x300, 0x280, 1, null); // right of the picture
  record(m, sites.table, 1, 0x140, 0x240, 1, [0x80 + 0x40, 0x80 + 0x40]); // the game's own sprite shows it
  record(m, sites.table, 2, 0x0c0, 0x1c0, 0, null); // taken: the game cleared its kind
  record(m, sites.table, 3, 0xff0, 0x210, 3, null); // across the planet's seam: 272 pixels left of the view
  record(m, sites.table, 4, 0x1f0, 0x370, 4, null); // below
  record(m, sites.table, 5, 0x900, 0x280, 2, null); // half a planet away: outside any picture
  assert.equal(sites.collect(320, 320, 160, 160), 3);
  assert.deepEqual(Array.from(sites.entry.subarray(0, 12)), [
    0x200,
    0x80,
    SITE_SIZE,
    SITE_ATTR[1],
    -272,
    0x10,
    SITE_SIZE,
    SITE_ATTR[3],
    0xf0,
    0x170,
    SITE_SIZE,
    SITE_ATTR[4],
  ]);
  // A smaller picture reaches fewer of them; the console's own picture none.
  assert.equal(sites.collect(280, 0, 0, 0), 1);
  assert.equal(sites.collect(0, 0, 0, 0), 0);
  // The zoomed-out view draws them by another rule: nothing from here.
  m.ram[0x82eb] = 1;
  assert.equal(sites.collect(320, 320, 160, 160), 0);
});

test("revision 00 has the loop and the list at its own addresses; a cartridge without the loop is left alone", () => {
  assert.equal(REV00.rom.SITES_DRAW, 0x0235a4 - 0x118);
  const words = LOOP.slice();
  words[10] = 0xb5ec;
  const rev00 = new SurfaceSites(new Genesis(cart(REV00.rom.SITES_DRAW, words, "GM T-50216 -00")));
  assert.equal(rev00.found, true);
  assert.deepEqual([rev00.table, rev00.count], [0xb5ec, 50]);
  // Revision 01's place on a revision 00 header: not there.
  assert.equal(new SurfaceSites(new Genesis(cart(REV01.rom.SITES_DRAW, LOOP, "GM T-50216 -00"))).found, false);
  const none = new SurfaceSites(new Genesis(cart(0x1000, [0x4e71])));
  assert.equal(none.found, false);
  assert.equal(none.collect(320, 320, 160, 160), 0);
});

// ------------------------------------------------------------------ with local game files

const file = ownRomFile();
const rom = file ? cartridgeImage(file) : null;
const DEV = localPath("runtime/dev");
const SF_POSITIONS = process.env.STARFLIGHT_POSITIONS ?? DEV;

function position(name: string): string | null {
  for (const at of [join(DEV, `starflight_${name}.state`), join(SF_POSITIONS, `${name}.state`)]) if (existsSync(at)) return at;
  return null;
}

test("both ROMs in the library: the draw loop is where the table says, with the list each revision uses", {
  skip: !rom && "no verified Starflight revision 01 ROM in the ROM folders",
}, () => {
  const s01 = new SurfaceSites(new Genesis(rom!));
  assert.deepEqual([s01.found, s01.table, s01.count], [true, 0xb7e4, 50]);
  const rom00 = ownRom00();
  if (rom00) {
    const s00 = new SurfaceSites(new Genesis(rom00));
    assert.deepEqual([s00.found, s00.table, s00.count], [true, 0xb5ec, 50]);
  }
});

const skipDrive = !rom
  ? "no verified Starflight revision 01 ROM in the ROM folders"
  : !position("surface_tv_start")
    ? "no developer position surface_tv_start"
    : false;

test("on a surface, driven by buttons: every site the game draws is where the reading puts it, and margin sites become the game's own", {
  skip: skipDrive,
}, () => {
  const state = () => decodeState(new Uint8Array(readFileSync(position("surface_tv_start")!))) as MachineState;
  const machine = (render: boolean) =>
    new Genesis(rom!, { render: render && drawWide, cartridge: readCartridge(rom!, game.cartridge), battery: true });
  const plain = machine(false);
  plain.restore(state());
  const wide = machine(true);
  wide.restore(state());
  const view = new WideView(wide);
  view.viewWidth = 960;
  view.viewHeight = 540;
  const sites = view.sites;
  assert.equal(sites.found, true);
  const a = REV01.ram;
  const word = (addr: number) => (wide.ram[addr] << 8) | wide.ram[addr + 1];
  const signed = (v: number) => ((v + 0x800) & 0xfff) - 0x800;
  // Turn to face west (40 frames of Left), then drive: two sites lie 50 and 80 pixels beyond the left edge.
  const FRAMES = 1100;
  const wasMine = new Map<number, { x: number; y: number; attr: number; originX: number; originY: number }>();
  const mineNow = new Set<number>();
  let agreed = 0,
    sprites = 0,
    drawn = 0,
    crossedIn = 0,
    crossedOut = 0,
    frames = 0;
  for (let f = 0; f < FRAMES; f++) {
    const mask = buttonMask(f < 40 ? "Left" : "Up");
    view.beforeFrame();
    const r = wideRenderer(wide)!;
    const count = view.farSitesDrawn; // the sites come first in the margins' list; the deposits follow (minerals.test.ts)
    assert.equal(view.scene, "surface");
    assert.deepEqual([r.outWidth, r.outHeight], [960, 540]);
    // What the reading gives this frame, against the records as the game left them.
    const originX = word(a.FINE_X),
      originY = word(a.FINE_Y);
    let expected = 0;
    mineNow.clear();
    for (let i = 0; i < sites.count; i++) {
      const rec = sites.table + i * SITE_RECORD;
      const kind = word(rec + 4);
      if (kind === 0) continue;
      const x = signed(word(rec) - originX),
        y = signed(word(rec + 2) - originY);
      const gx = word(rec + 6),
        gy = word(rec + 8);
      if (gx !== SITE_LEFT_OUT || gy !== SITE_LEFT_OUT) {
        // The game drew it: its place is the reading's sum, and its sprite is the one the reading would use.
        assert.deepEqual([gx - 128, gy - 128], [x, y], `frame ${f}, record ${i}: the game's place`);
        agreed++;
        let found = false;
        for (let s = 0; s < 80 && !found; s++) {
          const at = a.SPRITE_SHADOW + s * 8;
          found = word(at) === gy && wide.ram[at + 2] === SITE_SIZE && word(at + 4) === SITE_ATTR[kind] && word(at + 6) === gx;
        }
        assert.ok(found, `frame ${f}, record ${i}: the game's sprite`);
        sprites++;
        const before = wasMine.get(i);
        if (before) {
          // It was ours in the margin a frame ago: the same picture, at the same spot of the world.
          assert.equal(SITE_ATTR[kind], before.attr, `frame ${f}, record ${i}: picture`);
          assert.deepEqual(
            [x + originX, y + originY],
            [before.x + before.originX, before.y + before.originY],
            `frame ${f}, record ${i}: spot`,
          );
          crossedIn++;
          wasMine.delete(i);
        }
        continue;
      }
      if (x + 16 <= -r.left || x >= SCREEN_WIDTH + r.right || y + 16 <= -r.top || y >= SCREEN_HEIGHT + r.bottom) continue;
      // Left out by the game and inside the picture: ours, and wholly outside the console's own picture.
      let at = -1;
      for (let e = 0; e < count; e++)
        if (sites.entry[e * 4] === x && sites.entry[e * 4 + 1] === y && (sites.entry[e * 4 + 3] & 0xffff) === SITE_ATTR[kind]) at = e;
      assert.ok(at >= 0, `frame ${f}, record ${i}: in the margin's list`);
      assert.ok(
        x + 16 <= 0 || x >= SCREEN_WIDTH || y + 16 <= 0 || y >= SCREEN_HEIGHT,
        `frame ${f}, record ${i}: not over the console's picture`,
      );
      if (!wasMine.has(i) && f > 0) crossedOut++;
      wasMine.set(i, { x, y, attr: SITE_ATTR[kind], originX, originY });
      mineNow.add(i);
      expected++;
    }
    for (const i of [...wasMine.keys()]) if (!mineNow.has(i)) wasMine.delete(i);
    assert.equal(count, expected, `frame ${f}: sites in the margins`);
    drawn += count;
    plain.setButtons(0, mask);
    wide.setButtons(0, mask);
    plain.runFrame();
    wide.runFrame();
    frames++;
  }
  assert.equal(frames, FRAMES);
  assert.ok(agreed > 2000, `places agreed (${agreed})`);
  assert.equal(sprites, agreed);
  assert.ok(drawn > 5000, `sites drawn in the margins (${drawn})`);
  assert.ok(crossedIn >= 2, `sites that went from the margin to the game's own sprite (${crossedIn})`);
  // The bigger picture did not disturb the game.
  assert.deepEqual(wide.ram, plain.ram);
  console.log(
    `  sites: ${agreed} places agreed, ${drawn} drawn in the margins, ${crossedIn} crossed in, ${crossedOut} crossed out, ${FRAMES} frames`,
  );

  // The picture: with the sites off, only the margins change, and only where a site is.
  const at = wide.snapshot();
  const off = machine(true);
  off.restore(at);
  const viewOff = new WideView(off);
  viewOff.viewWidth = 960;
  viewOff.viewHeight = 540;
  viewOff.farSites = false;
  for (let f = 0; f < 2; f++) {
    view.beforeFrame();
    viewOff.beforeFrame();
    wide.runFrame();
    off.runFrame();
  }
  const r = wideRenderer(wide)!;
  const n = r.fieldExtraCount;
  assert.ok(view.farSitesDrawn >= 3);
  assert.equal(wideRenderer(off)!.fieldExtraCount, 0);
  const p = r.pixels,
    q = off.renderer!.pixels;
  let differ = 0,
    outside = 0;
  for (let y = 0; y < r.outHeight; y++) {
    for (let x = 0; x < r.outWidth; x++) {
      if (p[y * r.outWidth + x] === q[y * r.outWidth + x]) continue;
      differ++;
      let inSite = false;
      for (let e = 0; e < n && !inSite; e++) {
        const sx = view.farEntry[e * 4] + r.left,
          sy = view.farEntry[e * 4 + 1] + r.top;
        inSite = x >= sx && x < sx + 16 && y >= sy && y < sy + 16;
      }
      if (!inSite) outside++;
    }
  }
  assert.ok(differ >= n * 20, `the sites show (${differ} pixels for ${n} sites)`);
  assert.equal(outside, 0, "pixels changed anywhere but at a site or a deposit");
});
