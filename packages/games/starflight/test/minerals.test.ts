// Starflight: a surface's mineral deposits (the pick marks) beyond the console's picture (minerals.ts).
// First on cartridges of our own: the list and the sprite are read out of the draw loop's own
// instructions, a record the game has placed or mined is left alone, a record made after the loop
// ran is judged by the game's window, the planet wraps. Then, with a ROM in the library and a developer
// position on a surface (skipped without them), on the real game, driven by buttons only: every
// deposit the game draws is where the reading puts it and has the game's sprite; deposits the game
// makes ahead of the vehicle are drawn in the margin and become the game's own sprite, at the same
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
import { DEPOSIT_LEFT_OUT, DEPOSIT_RECORD, DRAW_LOOP, SurfaceDeposits } from "../minerals.ts";
import { WideView } from "../wideview.ts";
import { ownRom00, ownRomFile } from "./ownfiles.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";

const PICK = 0x6439;
/**
 * A loop of our own: the decoder's pattern with the operands it reads filled in by this test (zoom
 * flag, skipped planet and where its number is kept, record count - 1, list, sprite size, attribute)
 * and the rest zero. Only the real-ROM tests below see the game's own loop.
 */
const OPERANDS: Record<number, number> = { 2: 0x82eb, 6: 0x074d, 7: 0xba44, 11: 9, 13: 0x949c, 31: 0x0005, 37: PICK };
const LOOP = DRAW_LOOP.map((w, i) => w ?? OPERANDS[i] ?? 0);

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

/** One record, in a test machine of our own (never the real game's memory). */
function record(m: Genesis, i: number, x: number, y: number, there: boolean, placed: [number, number] | null): void {
  const at = 0x949c + i * DEPOSIT_RECORD;
  poke16(m, at, x);
  poke16(m, at + 2, y);
  poke16(m, at + 6, placed ? placed[0] : DEPOSIT_LEFT_OUT);
  poke16(m, at + 8, placed ? placed[1] : DEPOSIT_LEFT_OUT);
  poke16(m, at + 10, there ? 1 : 0);
}

test("the list and the sprite are read out of the draw loop: left-out records only, the planet wraps, a mined record is skipped", () => {
  const m = new Genesis(cart(REV01.rom.DEPOSITS_DRAW, LOOP));
  const d = new SurfaceDeposits(m);
  assert.equal(d.found, true);
  assert.deepEqual([d.table, d.count, d.size, d.attr], [REV01.ram.DEPOSITS, 10, 0x05, PICK]);
  poke16(m, REV01.ram.PIXEL_MASK_X, 0xfff);
  poke16(m, REV01.ram.PIXEL_MASK_Y, 0xfff);
  poke16(m, REV01.ram.FINE_X, 0x100);
  poke16(m, REV01.ram.FINE_Y, 0x200);
  record(m, 0, 0x100 + 400, 0x200 + 100, true, null); // ahead, right of the picture
  record(m, 1, 0x100 + 64, 0x200 + 64, true, [0x80 + 64, 0x80 + 64]); // the game's own sprite shows it
  record(m, 2, 0x100 + 450, 0x200 + 50, false, null); // mined
  record(m, 3, 0xff0, 0x210, true, null); // across the planet's seam: 272 pixels left of the view
  record(m, 4, 0x100 + 500, 0x200 + 150, true, [0, 0]); // made after the loop ran: an old place, outside the window
  record(m, 5, 0x100 + 10, 0x200 + 200, true, [0, 0]); // the same, but inside the window: the game draws it next
  for (let i = 6; i < 10; i++) record(m, i, 0, 0, false, null);
  assert.equal(d.collect(320, 320, 160, 160), 3);
  assert.deepEqual(Array.from(d.entry.subarray(0, 12)), [400, 100, 5, PICK, -272, 0x10, 5, PICK, 500, 150, 5, PICK]);
  // Into another list, after what is there already.
  const out = new Int16Array(8 * 4).fill(7);
  assert.equal(d.collect(320, 320, 160, 160, out, 2), 3);
  assert.deepEqual(Array.from(out.subarray(0, 12)), [7, 7, 7, 7, 7, 7, 7, 7, 400, 100, 5, PICK]);
  // A smaller picture reaches fewer; the console's own none.
  assert.equal(d.collect(0, 100, 0, 0), 1);
  assert.equal(d.collect(0, 0, 0, 0), 0);
  // The zoomed-out view, and the one planet the loop passes over: nothing.
  m.ram[0x82eb] = 1;
  assert.equal(d.collect(320, 320, 160, 160), 0);
  m.ram[0x82eb] = 0;
  poke16(m, 0xba44, 0x074d);
  assert.equal(d.collect(320, 320, 160, 160), 0);
});

test("revision 00 has the loop at its own address; a cartridge without the loop is left alone", () => {
  assert.equal(REV00.rom.DEPOSITS_DRAW, 0x006c4c - 0x3e);
  assert.equal(REV00.ram.DEPOSITS, 0x949c);
  assert.equal(new SurfaceDeposits(new Genesis(cart(REV00.rom.DEPOSITS_DRAW, LOOP, "GM T-50216 -00"))).found, true);
  assert.equal(new SurfaceDeposits(new Genesis(cart(REV01.rom.DEPOSITS_DRAW, LOOP, "GM T-50216 -00"))).found, false);
  const none = new SurfaceDeposits(new Genesis(cart(0x1000, [0x4e71])));
  assert.equal(none.found, false);
  assert.equal(none.collect(320, 320, 160, 160), 0);
});

// ------------------------------------------------------------------ with local game files

const file = ownRomFile();
const rom = file ? cartridgeImage(file) : null;
const START = join(localPath("runtime/dev"), "starflight_surface_tv_start.state");

test("both ROMs in the library: the draw loop is where the table says, with the list and sprite each revision uses", {
  skip: !rom && "no verified Starflight revision 01 ROM in the ROM folders",
}, () => {
  const d01 = new SurfaceDeposits(new Genesis(rom!));
  assert.deepEqual([d01.found, d01.table, d01.count, d01.size, d01.attr], [true, 0x949c, 10, 5, PICK]);
  const rom00 = ownRom00();
  if (rom00) {
    const d00 = new SurfaceDeposits(new Genesis(rom00));
    assert.deepEqual([d00.found, d00.table, d00.count, d00.size, d00.attr], [true, 0x949c, 10, 5, PICK]);
  }
});

const skipDrive = !rom
  ? "no verified Starflight revision 01 ROM in the ROM folders"
  : !existsSync(START)
    ? "no developer position surface_tv_start"
    : false;

test("on a surface, driven east by buttons: deposits made ahead show in the margin and become the game's own pick marks", {
  skip: skipDrive,
}, () => {
  const state = () => decodeState(new Uint8Array(readFileSync(START))) as MachineState;
  const machine = (render: boolean) =>
    new Genesis(rom!, { render: render && drawWide, cartridge: readCartridge(rom!, game.cartridge), battery: true });
  const plain = machine(false);
  plain.restore(state());
  const wide = machine(true);
  wide.restore(state());
  const view = new WideView(wide);
  view.viewWidth = 960;
  view.viewHeight = 540;
  const d = view.deposits;
  assert.equal(d.found, true);
  const a = REV01.ram;
  const word = (addr: number) => (wide.ram[addr] << 8) | wide.ram[addr + 1];
  const signed = (v: number) => ((v + 0x800) & 0xfff) - 0x800;
  // Turn east (40 frames of Right), then drive: the game makes deposits beyond the right edge.
  const FRAMES = 2600;
  const wasMine = new Map<number, { wx: number; wy: number }>();
  let agreed = 0,
    drawn = 0,
    crossedIn = 0,
    made = 0;
  const there = new Set<number>();
  for (let f = 0; f < FRAMES; f++) {
    view.beforeFrame();
    const r = wideRenderer(wide)!;
    const first = view.farSitesDrawn,
      count = view.farDepositsDrawn;
    assert.equal(r.fieldExtraCount, first + count);
    const originX = word(a.FINE_X) & 0xfff,
      originY = word(a.FINE_Y) & 0xfff;
    let expected = 0;
    const now = new Set<number>();
    for (let i = 0; i < d.count; i++) {
      const rec = d.table + i * DEPOSIT_RECORD;
      if (word(rec + 10) === 0) continue;
      if (!there.has(i)) made++;
      now.add(i);
      const x = signed((word(rec) & 0xfff) - originX),
        y = signed((word(rec + 2) & 0xfff) - originY);
      const gx = word(rec + 6),
        gy = word(rec + 8);
      const inWindow = x >= -32 && x <= 320 && y >= -32 && y <= 224;
      if (inWindow) {
        // The game drew it: at the reading's sum, with the pick sprite.
        assert.deepEqual([gx - 128, gy - 128], [x, y], `frame ${f}, deposit ${i}: the game's place`);
        let found = false;
        for (let s = 0; s < 80 && !found; s++) {
          const at = a.SPRITE_SHADOW + s * 8;
          found = word(at) === gy && wide.ram[at + 2] === 5 && word(at + 4) === PICK && word(at + 6) === gx;
        }
        assert.ok(found, `frame ${f}, deposit ${i}: the game's sprite`);
        for (let e = 0; e < count; e++)
          assert.ok(
            view.farEntry[(first + e) * 4] !== x || view.farEntry[(first + e) * 4 + 1] !== y,
            `frame ${f}, deposit ${i}: drawn twice`,
          );
        agreed++;
        const before = wasMine.get(i);
        if (before) {
          assert.deepEqual([x + originX, y + originY], [before.wx, before.wy], `frame ${f}, deposit ${i}: the same spot`);
          crossedIn++;
          wasMine.delete(i);
        }
        continue;
      }
      if (x + 16 <= -r.left || x >= SCREEN_WIDTH + r.right || y + 16 <= -r.top || y >= SCREEN_HEIGHT + r.bottom) continue;
      let at = -1;
      for (let e = 0; e < count; e++)
        if (
          view.farEntry[(first + e) * 4] === x &&
          view.farEntry[(first + e) * 4 + 1] === y &&
          (view.farEntry[(first + e) * 4 + 3] & 0xffff) === PICK
        )
          at = e;
      assert.ok(at >= 0, `frame ${f}, deposit ${i}: in the margin's list`);
      assert.ok(
        x + 16 <= 0 || x >= SCREEN_WIDTH || y + 16 <= 0 || y >= SCREEN_HEIGHT,
        `frame ${f}, deposit ${i}: not over the console's picture`,
      );
      wasMine.set(i, { wx: x + originX, wy: y + originY });
      expected++;
    }
    for (const i of [...wasMine.keys()]) if (!now.has(i)) wasMine.delete(i);
    there.clear();
    for (const i of now) there.add(i);
    assert.equal(count, expected, `frame ${f}: deposits in the margins`);
    drawn += count;
    const mask = buttonMask(f < 40 ? "Right" : "Up");
    plain.setButtons(0, mask);
    wide.setButtons(0, mask);
    plain.runFrame();
    wide.runFrame();
  }
  assert.ok(made >= 4, `deposits the game made (${made})`);
  assert.ok(agreed > 1000, `places agreed (${agreed})`);
  assert.ok(drawn > 2000, `deposits drawn in the margins (${drawn})`);
  assert.ok(crossedIn >= 2, `deposits that went from the margin to the game's own sprite (${crossedIn})`);
  assert.deepEqual(wide.ram, plain.ram, "the bigger picture did not disturb the game");
  console.log(
    `  deposits: ${made} made, ${agreed} places agreed, ${drawn} drawn in the margins, ${crossedIn} crossed in, ${FRAMES} frames`,
  );
});
