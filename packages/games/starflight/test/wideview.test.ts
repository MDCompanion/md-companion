// Starflight: the wide view (wideview.ts, terrain.ts) through the module's seam. The renderer's own
// tests are in packages/machine/test (render-playfield, panelhold). First on cartridges of our own;
// then, with a ROM in the library and local saved states (skipped without them), on the real game:
// terrain beyond the screen equals the game's own cells, the middle equals the console's picture,
// work RAM is the same with the wide view on and off, and no panel jumps for a frame.
//
// Positions are looked for in this repository's gitignored local/runtime/dev as
// starflight_<name>.state, then as <name>.state in the folder STARFLIGHT_POSITIONS names.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { SCREEN_HEIGHT, SCREEN_WIDTH } from "../../../machine/src/render.ts";
import { masksPerFrame } from "../../../machine/src/script.ts";
import type { InputScript } from "../../../machine/src/script.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { NO_PLACE, placeKey } from "../../../machine/src/panelhold.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { PARKED_SPRITE_Y, PLACE_SPRITE_TEST, WideView } from "../wideview.ts";
import { localPath } from "../../shared/localdata.ts";
import { pixelAspect, SHAPE_DEFAULT, viewSize } from "../../../player/filters.ts";
import { NO_TRUE_Y, WideRenderer, drawWide, wideRenderer } from "../../../wideview/render.ts";

/** A 64 KB cartridge of our own: vectors, then `words` at $200. Handlers default to an endless loop. */
function cart(words: number[]): Uint8Array {
  const rom = new Uint8Array(0x10000);
  const w16 = (a: number, v: number) => {
    rom[a] = (v >> 8) & 0xff;
    rom[a + 1] = v & 0xff;
  };
  w16(0, 0xffff);
  w16(2, 0xff00);
  w16(6, 0x200);
  w16(0x1f0, 0x60fe); // bra.s to itself
  for (let v = 2; v < 64; v++) w16(v * 4 + 2, 0x1f0);
  words.forEach((w, i) => {
    w16(0x200 + i * 2, w);
  });
  return rom;
}

test("the module's wide view: offered, can move panels, and starts as the console's own picture", () => {
  assert.equal(typeof game.wideView, "function");
  const m = new Genesis(cart([0x60fe]), { render: drawWide });
  const rules = game.wideView!(m);
  assert.ok(rules instanceof WideView);
  assert.equal(rules.movesPanels, true);
  assert.equal(rules.panelsAtEdges, true, "Status bars: at the edges");
  assert.deepEqual([rules.viewWidth, rules.viewHeight], [SCREEN_WIDTH, SCREEN_HEIGHT]);
  // Nothing bigger is asked for: the console's picture.
  m.ram[0xc4a1] = 3; // even in flight
  rules.beforeFrame();
  assert.deepEqual([m.renderer!.outWidth, m.renderer!.outHeight], [SCREEN_WIDTH, SCREEN_HEIGHT]);
  assert.equal(wideRenderer(m)!.parkedSpriteY, PARKED_SPRITE_Y);
  // Asked for 640 by 360 in flight: all of it.
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  rules.beforeFrame();
  assert.equal(rules.scene, "flight");
  assert.deepEqual([m.renderer!.outWidth, m.renderer!.outHeight], [640, 360]);
  // A game loaded from a save slot flies with $FF in the class's high byte: still flight.
  m.ram[0xc4a0] = 0xff;
  rules.beforeFrame();
  assert.equal(rules.scene, "flight");
  m.ram[0xc4a0] = 0;
  // forceConsole (a plain picture of the screen): the console's own.
  rules.forceConsole = true;
  rules.beforeFrame();
  assert.deepEqual([m.renderer!.outWidth, m.renderer!.outHeight], [SCREEN_WIDTH, SCREEN_HEIGHT]);
});

test("revision 00 (by its header) gets the rules at its own addresses, not revision 01's", () => {
  const serial = (text: string) => {
    const rom = cart([0x60fe]);
    for (let i = 0; i < 14; i++) rom[0x180 + i] = i < text.length ? text.charCodeAt(i) : 0x20;
    return rom;
  };
  const m = new Genesis(serial("GM T-50216 -00"), { render: drawWide });
  const rules = game.wideView!(m);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  m.ram[0xc4a1] = 3; // revision 01's location class: another variable in revision 00
  rules.beforeFrame();
  assert.equal(rules.scene, "console");
  assert.deepEqual([m.renderer!.outWidth, m.renderer!.outHeight], [SCREEN_WIDTH, SCREEN_HEIGHT]);
  m.ram[0xc4a1] = 0;
  m.ram[0xc2a9] = 3; // revision 00's: flight
  rules.beforeFrame();
  assert.equal(rules.scene, "flight");
  assert.deepEqual([m.renderer!.outWidth, m.renderer!.outHeight], [640, 360]);
});

test("the sprite-placing routine is watched without changing it, and only when it is found", () => {
  // The module's own signature as words, run here as the routine's bounds test.
  const test32 = Array.from(
    { length: PLACE_SPRITE_TEST.length / 2 },
    (_, i) => (PLACE_SPRITE_TEST[i * 2] << 8) | PLACE_SPRITE_TEST[i * 2 + 1],
  );
  // Sprite 5 at X $100 with a Y the routine rejects ($1F0), then one it accepts ($100).
  const program = (y: number) => [0x3c3c, 0x0005, 0x323c, y, 0x303c, 0x0100, ...test32, 0x60fe];
  const outside = new Genesis(cart(program(0x1f0)), { render: (vdp) => new WideRenderer(vdp, { left: 8, right: 8 }) });
  const view = new WideView(outside);
  assert.equal(view.watchingSprites, true);
  view.beforeFrame();
  outside.runFrame();
  assert.equal(view.spriteTrueY[5], 0x1f0);
  assert.equal(outside.cpu.r[1] & 0xffff, PARKED_SPRITE_Y); // the game still parks it
  // The renderer is given the table as it stood when the frame began: what the game worked out
  // during a frame belongs to the sprite table it sends at that frame's end, drawn in the next.
  // (Location class 3, a flight scene, so that the table is handed over at all.)
  outside.ram[0xc4a1] = 3;
  const shown = () => (wideRenderer(outside)!.spriteTrueY as Int16Array)[5];
  view.spriteTrueY[5] = 0x123; // as if the game placed the sprite elsewhere during this frame
  assert.notEqual(wideRenderer(outside)!.spriteTrueY, view.spriteTrueY);
  view.beforeFrame();
  assert.equal(shown(), 0x123);
  view.spriteTrueY[5] = 0x99; // noted during the frame under way: not for this picture
  assert.equal(shown(), 0x123);

  const inside = new Genesis(cart(program(0x100)), { render: (vdp) => new WideRenderer(vdp, { left: 8, right: 8 }) });
  const view2 = new WideView(inside);
  view2.beforeFrame();
  view2.spriteTrueY[5] = 77;
  inside.runFrame();
  assert.equal(view2.spriteTrueY[5], NO_TRUE_Y);
  assert.equal(inside.cpu.r[1] & 0xffff, 0x100);

  // A cartridge without the routine: nothing watched, margins off outside the scenes we know.
  const other = new Genesis(cart([0x60fe]), { render: (vdp) => new WideRenderer(vdp, { left: 8, right: 8 }) });
  const view3 = new WideView(other);
  assert.equal(view3.watchingSprites, false);
  view3.viewWidth = 1280;
  view3.viewHeight = 720;
  assert.equal(view3.beforeFrame(), true); // the margins it was built with are taken away
  assert.equal(view3.scene, "console");
  assert.equal(wideRenderer(other)!.terrain, null);
  assert.equal(wideRenderer(other)!.around, "none");
  assert.equal(other.renderer!.outWidth, SCREEN_WIDTH);
  assert.equal(other.renderer!.outHeight, SCREEN_HEIGHT);
});

test("in the starport only the corridor gets a wider picture, not a room", () => {
  const m = new Genesis(cart([0x60fe]), { render: drawWide });
  const wide = new WideView(m);
  wide.viewWidth = 640;
  wide.viewHeight = 360;
  // Location class 1 (starport) and the plane size the corridor and the rooms share.
  m.ram[0xc4a1] = 1;
  m.write16(0xc00004, 0x9003);
  const onStack = (addr: number, value: number) => {
    for (let i = 0; i < 4; i++) m.ram[addr + i] = (value >>> (24 - i * 8)) & 0xff;
  };
  // The starport's loop called the corridor: wider, never taller.
  onStack(0xfff4, 0x006e44);
  onStack(0xfff0, 0x013130);
  wide.beforeFrame();
  assert.equal(wide.scene, "corridor");
  assert.deepEqual([m.renderer!.outWidth, m.renderer!.outHeight], [640, SCREEN_HEIGHT]);
  // It called a room instead: the plane now holds the room's own tiles, so nothing is shown beside it.
  onStack(0xfff0, 0x013154);
  wide.beforeFrame();
  assert.equal(wide.scene, "console");
  assert.deepEqual([m.renderer!.outWidth, m.renderer!.outHeight], [SCREEN_WIDTH, SCREEN_HEIGHT]);
  // Neither address there: the console's own picture, which is always right.
  onStack(0xfff0, 0);
  wide.beforeFrame();
  assert.equal(wide.scene, "console");
});

// ------------------------------------------------------------------ with local game files

/** The verified revision 01 file, from the ROM folders the library looks in, or null. */
function userRom(): Uint8Array | null {
  const found = findGames()
    .filter((g) => g.known.game === game)
    .flatMap((g) => [...(g.copies ?? [g])])
    .filter((c) => c.identity.support === "supported" && !!c.identity.version?.includes("revision 01"));
  return found.length ? cartridgeImage(new Uint8Array(readFileSync(found[0].path))) : null;
}
const rom = userRom();

const DEV = localPath("runtime/dev");
const SF_POSITIONS = process.env.STARFLIGHT_POSITIONS ?? DEV;

/** A local saved state's file, or null. */
function position(name: string): string | null {
  for (const at of [join(DEV, `starflight_${name}.state`), join(SF_POSITIONS, `${name}.state`)]) if (existsSync(at)) return at;
  return null;
}

/** Why a test is skipped, or false when the ROM and the positions it needs are here. */
function needs(...names: string[]): string | false {
  if (!rom) return "no verified Starflight revision 01 ROM in the ROM folders";
  const missing = names.filter((n) => !position(n));
  return missing.length ? `no developer position ${missing.join(", ")}` : false;
}

/** A machine as the player makes one for this game: the picture drawn, the module's save memory. */
function machine(): Genesis {
  return new Genesis(rom!, { render: drawWide, cartridge: readCartridge(rom!, game.cartridge), battery: true });
}

test("on a planet's surface the terrain routine agrees with the game's own picture while driving", {
  skip: needs("surface_tv_start"),
}, () => {
  const statePath = position("surface_tv_start")!;
  const state = () => decodeState(new Uint8Array(readFileSync(statePath))) as MachineState;
  const plain = machine();
  plain.restore(state());
  const wide = machine();
  wide.restore(state());
  const view = new WideView(wide);
  view.viewWidth = 640;
  view.viewHeight = 416;
  view.panelsAtEdges = false; // first: the console's picture stays whole in the middle
  assert.equal(view.watchingSprites, true);
  const vw = (a: number) => (wide.vdp.vram[a & 0xffff] << 8) | wide.vdp.vram[(a + 1) & 0xffff];
  const plan = ["Up", "Up,Right", "Right", "Down"];
  let cells = 0;
  let checkedFrames = 0;
  for (let f = 0; f < 160; f++) {
    const mask = buttonMask(plan[Math.floor(f / 40)]);
    view.beforeFrame();
    plain.setButtons(0, mask);
    wide.setButtons(0, mask);
    plain.runFrame();
    wide.runFrame();
    const r = wideRenderer(wide)!;
    assert.ok(r.terrain, "terrain source is on while on the surface");
    assert.equal(view.scene, "surface");
    assert.equal(r.outWidth, 640);
    assert.equal(r.outHeight, 416);
    // 1. The cells on screen: the routine's answer equals the name-table entry the game wrote.
    const reg = wide.vdp.reg;
    const nameA = (reg[2] & 0x38) << 10;
    const tableW = [32, 64, 32, 128][reg[16] & 3];
    const tableH = [32, 64, 32, 128][(reg[16] >> 4) & 3];
    const hs = vw((reg[13] & 0x3f) << 10) & 0x3ff;
    const vs = wide.vdp.vsram[0] & 0x3ff;
    const lagX = (((r.terrainScrollX - hs + 256) & 511) - 256) | 0;
    const lagY = (((vs - r.terrainScrollY + 256) & 511) - 256) | 0;
    for (let sy = 8; sy + 16 <= SCREEN_HEIGHT; sy += 8) {
      for (let sx = 8; sx + 16 <= SCREEN_WIDTH; sx += 8) {
        const wx = r.terrainWorldX + sx + lagX;
        const wy = r.terrainWorldY + sy + lagY;
        const px = (sx - hs) & (tableW * 8 - 1);
        const py = (sy + vs) & (tableH * 8 - 1);
        assert.equal(px & 7, wx & 7, `frame ${f}: horizontal offset inside the cell`);
        assert.equal(py & 7, wy & 7, `frame ${f}: vertical offset inside the cell`);
        const entry = vw(nameA + (((py >> 3) * tableW + (px >> 3)) << 1));
        assert.equal(view.terrain.tile(wx >> 3, wy >> 3), entry, `frame ${f}: cell at screen (${sx}, ${sy})`);
        cells++;
      }
    }
    // 2. The middle of the bigger picture is the console's picture, pixel for pixel.
    if (f % 20 === 19) {
      const a = plain.renderer!.pixels;
      const b = r.pixels;
      let differ = 0;
      for (let y = 0; y < SCREEN_HEIGHT; y++) {
        const rowA = y * SCREEN_WIDTH;
        const rowB = (r.top + y) * r.outWidth + r.left;
        for (let x = 0; x < SCREEN_WIDTH; x++) if (a[rowA + x] !== b[rowB + x]) differ++;
      }
      assert.equal(differ, 0, `frame ${f}: pixels differing in the middle`);
      checkedFrames++;
    }
  }
  assert.ok(cells > 100000);
  assert.equal(checkedFrames, 8);

  // Now with the panels at the edges: the vehicle's surroundings are unchanged, the panels have
  // left the middle, and the top bar is found at the top edge.
  view.panelsAtEdges = true;
  for (let f = 0; f < 2; f++) {
    view.beforeFrame();
    plain.setButtons(0, 0);
    wide.setButtons(0, 0);
    plain.runFrame();
    wide.runFrame();
  }
  const r = wideRenderer(wide)!;
  assert.ok(r.panelCount >= 3, "panels were found");
  const a = plain.renderer!.pixels;
  const b = r.pixels;
  let nearVehicle = 0;
  for (let y = 96; y < 160; y++)
    for (let x = 144; x < 208; x++) if (a[y * SCREEN_WIDTH + x] !== b[(r.top + y) * r.outWidth + r.left + x]) nearVehicle++;
  assert.equal(nearVehicle, 0, "pixels differing around the vehicle");
  let topBarSame = 0;
  const shift = (r.outWidth - SCREEN_WIDTH) >> 1;
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < SCREEN_WIDTH; x++) if (a[y * SCREEN_WIDTH + x] === b[y * r.outWidth + shift + x]) topBarSame++;
  assert.ok(topBarSame > 16 * SCREEN_WIDTH * 0.9, `top bar at the top edge (${topBarSame} of ${16 * SCREEN_WIDTH} pixels)`);
  let middleChanged = 0;
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < SCREEN_WIDTH; x++) if (a[y * SCREEN_WIDTH + x] !== b[(r.top + y) * r.outWidth + r.left + x]) middleChanged++;
  assert.ok(middleChanged > 500, `the top bar is no longer in the middle (${middleChanged} pixels changed)`);
  // The bigger picture did not disturb the game: both machines hold the same work RAM.
  assert.deepEqual(wide.ram, plain.ram);
});

/** "Button:frames" and "wait:frames" steps, as cli/drive.ts takes them, into a mask per frame. */
function steps(text: string): number[] {
  const masks: number[] = [];
  for (const step of text.trim().split(/\s+/)) {
    const [word, n] = step.split(":");
    for (let i = 0; i < Number(n); i++) masks.push(word === "wait" ? 0 : buttonMask(word));
  }
  return masks;
}

/**
 * From `comm_other_ship_opens`: the other ship's two messages closed, the channel opened from the
 * crew list, a message of ours sent and closed (where panels could jump for a frame), and on.
 */
const HAIL = steps(
  `wait:213 A:5 wait:38 A:5 wait:159 A:5 wait:9 B:5 wait:14 C:5 wait:15 Right:5 wait:26 Right:5 wait:19 Up:5 wait:107 A:5 wait:35 B:5 wait:29 A:5
   wait:27 Left:5 wait:29 A:5 wait:12 B:5 wait:21 C:5 wait:32 Left:5 wait:13 B:5 wait:20 C:5 wait:38 Down:5 wait:24 Down:5 wait:23 Down:5 wait:11 A:5
   wait:49 A:5 wait:83 Down:5 wait:46 A:5 wait:181 A:5 wait:34 A:5 wait:111 A:5 wait:34 A:5 wait:41 B:5 wait:22 A:5 wait:16 B:5 wait:12 C:5 wait:400`,
);
/** From `encounter_start`: the channel opened, a greeting, a reply, a statement and a reply, each closed. */
const REPLYING: InputScript = {
  frames: 3300,
  events: "5:3:C 48:3:C 81:2:Down 87:2:Down 93:2:Down 99:3:A 142:3:A 205:2:Down 213:3:A 516:3:C 1819:3:C 1852:3:A 2185:3:C 2888:3:C"
    .split(" ")
    .map((e) => {
      const [at, hold, buttons] = e.split(":");
      return { at: Number(at), hold: Number(hold), buttons };
    }),
};

/**
 * Plays the masks at a bigger picture and follows every panel cell's place. Returns the places
 * that did not last: a cell drawn at one place, then for 1 to 3 frames at another, then at the
 * first again; and the number of frames drawn with panels moved.
 */
function flicker(name: string, masks: ArrayLike<number>, width: number, height: number): { jumps: string[]; moved: number; boxes: number } {
  const m = machine();
  m.restore(decodeState(new Uint8Array(readFileSync(position(name)!))) as MachineState);
  const view = new WideView(m);
  view.viewWidth = width;
  view.viewHeight = height;
  const r = wideRenderer(m)!;
  const cells = r.cellGroup.length;
  const history: Int32Array[] = [];
  const jumps: string[] = [];
  let moved = 0;
  let boxes = 0;
  let boxWas = false;
  for (let i = 0; i < masks.length; i++) {
    const mask = masks[i];
    view.beforeFrame();
    m.setButtons(0, mask);
    m.runFrame();
    const place = new Int32Array(cells).fill(NO_PLACE);
    if (r.moving) {
      moved++;
      for (let c = 0; c < cells; c++) if (r.cellGroup[c]) place[c] = placeKey(r.groupDx[r.cellGroup[c]], r.groupDy[r.cellGroup[c]]);
    }
    // A conversation box is up when the bottom of the screen above the status bar is a panel.
    const box = place[24 * 40 + 20] !== NO_PLACE;
    if (box && !boxWas) boxes++;
    boxWas = box;
    history.push(place);
    const k = history.length - 1;
    for (let d = 1; d <= 3 && k - d - 1 >= 0; d++) {
      for (let c = 0; c < cells; c++) {
        const before = history[k - d - 1][c];
        if (before === NO_PLACE || place[c] !== before) continue;
        let elsewhere = true;
        for (let j = k - d; j < k; j++) if (history[j][c] === before || history[j][c] === NO_PLACE) elsewhere = false;
        if (elsewhere) jumps.push(`frame ${m.frame - d - 1}, cell ${c % 40},${Math.floor(c / 40)}`);
      }
    }
  }
  return { jumps, moved, boxes };
}

for (const [width, height] of [
  [571, 313],
  [640, 360],
]) {
  test(`opening a channel and closing messages, ${width} by ${height}: no panel jumps for a frame`, {
    skip: needs("comm_other_ship_opens", "encounter_start"),
  }, () => {
    const a = flicker("comm_other_ship_opens", HAIL, width, height);
    assert.ok(a.moved > HAIL.length * 0.99, "panels were moved to the edges");
    assert.ok(a.boxes >= 3, `${a.boxes} conversation boxes`);
    assert.deepEqual(a.jumps.slice(0, 5), []);
    const b = flicker("encounter_start", masksPerFrame(REPLYING), width, height);
    assert.ok(b.boxes >= 4, `${b.boxes} conversation boxes`);
    assert.deepEqual(b.jumps.slice(0, 5), []);
  });
}

test("on a planet's surface at Zoom 3x to 6x in Fill, no moved panel overlaps another", {
  skip: needs("surface_tv_start"),
}, () => {
  const state = decodeState(new Uint8Array(readFileSync(position("surface_tv_start")!))) as MachineState;
  const aspect = pixelAspect(SHAPE_DEFAULT, SCREEN_WIDTH);
  for (const screen of [
    { name: "1920 x 1080", width: 1920, height: 1080 },
    { name: "1920 x 1200", width: 1920, height: 1200 },
  ]) {
    for (const zoom of [3, 4, 5, 6]) {
      const m = machine();
      m.restore(state);
      const view = new WideView(m);
      const r = wideRenderer(m)!;
      const size = viewSize(screen.width, screen.height, zoom, aspect);
      view.viewWidth = Math.min(1920, Math.max(SCREEN_WIDTH, size.width));
      view.viewHeight = Math.min(1080, Math.max(SCREEN_HEIGHT, size.height));
      r.seenWidth = screen.width / (zoom * aspect);
      r.seenHeight = screen.height / zoom;
      for (let f = 0; f < 20; f++) {
        view.beforeFrame();
        m.runFrame();
      }
      const where = `${screen.name} at ${zoom}x`;
      assert.equal(r.panelCount, 4, where);
      const cutX = r.seenWidth < r.outWidth ? Math.ceil((r.outWidth - r.seenWidth) / 2) : 0;
      const cutY = r.seenHeight < r.outHeight ? Math.ceil((r.outHeight - r.seenHeight) / 2) : 0;
      const cells: { g: number; x: number; y: number }[] = [];
      for (let i = 0; i < r.cellGroup.length; i++) {
        const g = r.cellGroup[i];
        if (!g) continue;
        const x = r.left + (i % 40) * 8 + r.groupDx[g];
        const y = r.top + Math.floor(i / 40) * 8 + r.groupDy[g];
        assert.ok(x >= cutX && x + 8 <= r.outWidth - cutX, `${where}: panel cell x inside seen`);
        assert.ok(y >= cutY && y + 8 <= r.outHeight - cutY, `${where}: panel cell y inside seen`);
        cells.push({ g, x, y });
      }
      for (let i = 0; i < cells.length; i++) {
        for (let j = i + 1; j < cells.length; j++) {
          const a = cells[i];
          const b = cells[j];
          if (a.g === b.g) continue;
          assert.ok(
            !(a.x < b.x + 8 && b.x < a.x + 8 && a.y < b.y + 8 && b.y < a.y + 8),
            `${where}: panel ${a.g} (${a.x},${a.y}) overlaps panel ${b.g} (${b.x},${b.y})`,
          );
        }
      }
    }
  }
});
