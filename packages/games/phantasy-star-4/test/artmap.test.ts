// Phantasy Star IV's game-art map: binary AMAP round-trip, pan/zoom/snap-back arithmetic,
// option defaults and persistence, chest types (regular, opened, white), and (when the ROM and
// saved positions are present) pixel-for-pixel agreement with wideView's map margins on a town,
// dungeon floors and the open field, plus marker-on-walkable-ground over a walk.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { localPath } from "../../shared/localdata.ts";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import type { PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import {
  ART_STORE_KEY,
  artPictureFromEvent,
  composeCell,
  cramBrightnessSum,
  cramPaletteRgb,
  decodeArtMap,
  encodeArtMap,
  renderArtMapRgba,
  renderArtMapRows,
  type ArtMapPicture,
} from "../../shared/artmap.ts";
import {
  ArtMapCanvas,
  STILL_MS,
  clampCenter,
  createViewport,
  gameToScreen,
  panViewport,
  sampleViewport,
  syncViewport,
  viewportLimits,
  zoomViewportAt,
} from "../../shared/artmappanel.ts";
import { CALM_FRAMES, facingAngle, PS4_SETTINGS_FILE, PS4PanelObserver, ps4SettingsFrom, watch } from "../artmap.ts";
import { inControl, winOf } from "../bot/read.ts";
import { MapCopy, MODE_MAP, WorldTables } from "../map.ts";
import { game } from "../module.ts";
import {
  BLOCK,
  blockMask,
  isClosed,
  CHEST_FLAG_AT,
  CHEST_FLAGS,
  CHEST_KIND,
  chestDetailsOf,
  collisionLayer,
  WHITE_CHEST_KIND,
} from "../panels.ts";
import { loadRom } from "../tools/sweep.ts";
import { fakeCanvas } from "../../shared/test/fakecanvas.ts";
import { wideView } from "../wideview.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";

function memoryStore(): { store: PanelStore; data: Map<string, Uint8Array> } {
  const data = new Map<string, Uint8Array>();
  return {
    data,
    store: {
      async get(key) {
        return data.get(key) ?? null;
      },
      async set(key, bytes) {
        data.set(key, new Uint8Array(bytes));
      },
      async keys(prefix = "") {
        return [...data.keys()].filter((k) => k.startsWith(prefix));
      },
    },
  };
}

function findState(name: string): string | null {
  for (const dir of ["local/runtime/dev", localPath("runtime/dev")]) {
    const p = resolve(dir, `${name}.state`);
    if (existsSync(p)) return p;
  }
  return null;
}

test("the module wires the incremental art-map watcher alongside wideView", () => {
  assert.equal(typeof game.wideView, "function");
  assert.equal(game.watch, watch);
});

test("AMAP binary encode/decode round-trips RLE, raw, and shadow/highlight pictures losslessly", () => {
  const cram = new Uint16Array(64);
  cram[0] = 0x000;
  cram[1] = 0x00e; // red (238, 0, 0)
  cram[2] = 0x0e0; // green (0, 238, 0)
  cram[3] = 0xe00; // blue (0, 0, 238)
  const vram = new Uint8Array(0x10000);
  // Tile 1: solid colour 1; Tile 2: solid colour 2.
  for (let i = 0; i < 32; i++) {
    vram[32 + i] = 0x11;
    vram[64 + i] = 0x22;
  }
  const tiles = new Uint8Array(2 * 64);
  composeCell(vram, 0x0001, 0x0000, 0, false, tiles, 0);
  composeCell(vram, 0x0000, 0x0002, 0, false, tiles, 64);
  // Long repeating runs trigger RLE.
  const grid = new Uint16Array(16);
  grid.fill(0, 0, 10);
  grid.fill(1, 10, 16);
  const encoded = encodeArtMap({
    key: "test:map1#1",
    width: 32,
    height: 32,
    cellsX: 4,
    cellsY: 4,
    cram,
    tiles,
    tileCount: 2,
    grid,
    shadowHighlight: false,
  });
  const decoded = decodeArtMap(encoded);
  assert.ok(decoded);
  assert.equal(decoded.key, "test:map1#1");
  assert.equal(decoded.width, 32);
  assert.equal(decoded.height, 32);
  assert.deepEqual(decoded.grid, grid);
  const rgba = renderArtMapRgba(decoded);
  assert.equal(rgba.length, 32 * 32 * 4);
  // Cell (0,0) -> red (238, 0, 0, 255)
  assert.deepEqual([rgba[0], rgba[1], rgba[2], rgba[3]], [238, 0, 0, 255]);
  // Cell (2,2) -> index 10 -> green (0, 238, 0, 255)
  const at = (16 * 32 + 16) * 4;
  assert.deepEqual([rgba[at], rgba[at + 1], rgba[at + 2], rgba[at + 3]], [0, 238, 0, 255]);
});

test("a dungeon starts at its pixel scale and a planet starts relative to the view", () => {
  const dungeon = viewportLimits(512, 512, 1024, 768, 2);
  assert.equal(dungeon.defaultScale, 2);
  assert.equal(dungeon.minScale, 1.5);
  const planet = viewportLimits(512, 512, 1024, 768, { cover: 2.6 });
  assert.equal(planet.defaultScale, 5.2);
  assert.equal(planet.minScale, 2);
  assert.equal(viewportLimits(512, 512, 512, 384, { cover: 2.6 }).defaultScale, 2.6);
});

test("pan/zoom/snap-back arithmetic: default 1x, smaller-area centring, edge clamping, zoom limits, and snap-back", () => {
  // Large area (4096x4096) in 1280x880 panel.
  const lim = viewportLimits(4096, 4096, 1280, 880, "one");
  assert.equal(lim.defaultScale, 1);
  assert.equal(lim.maxScale, 3);
  assert.ok(Math.abs(lim.minScale - 880 / 4096) < 1e-6);

  // Default 1x centred on party near top-left edge clamps so nothing leaves screen.
  let v = createViewport("field#1", 4096, 4096, 1280, 880, { x: 100, y: 100 }, "one");
  assert.equal(v.scale, 1);
  assert.equal(v.cx, 640);
  assert.equal(v.cy, 440);
  assert.equal(v.following, true);

  // Smaller area (1024x512) in 1280x880 panel: shown whole and centred at 1x.
  const small = createViewport("dung#1", 1024, 512, 1280, 880, { x: 100, y: 100 }, "one");
  assert.equal(small.scale, 1);
  assert.equal(small.cx, 512);
  assert.equal(small.cy, 256);

  // Move to middle of 4096x4096 and pan while party stands still.
  v = createViewport("field#1", 4096, 4096, 1280, 880, { x: 2000, y: 2000 }, "one");
  assert.equal(v.cx, 2000);
  assert.equal(v.cy, 2000);
  v = panViewport(v, -300, 200);
  assert.equal(v.following, false);
  assert.equal(v.cx, 2300);
  assert.equal(v.cy, 1800);

  // Dragging way past the right/bottom edge clamps cleanly to map bounds.
  const clampedRight = panViewport(v, -10000, -10000);
  assert.equal(clampedRight.cx, 4096 - 640);
  assert.equal(clampedRight.cy, 4096 - 440);
  assert.deepEqual(clampCenter(-999, -999, 1, 4096, 4096, 1280, 880), { x: 640, y: 440 });

  // Pinch/wheel zoom clamps between fitScale and 3x and keeps anchor point stationary.
  const anchorX = 400;
  const anchorY = 300;
  const gxBefore = v.cx + (anchorX - v.viewW / 2) / v.scale;
  const gyBefore = v.cy + (anchorY - v.viewH / 2) / v.scale;
  const zoomedIn = zoomViewportAt(v, 2, anchorX, anchorY);
  assert.equal(zoomedIn.scale, 2);
  const ptAfter = gameToScreen(gxBefore, gyBefore, zoomedIn.cx, zoomedIn.cy, zoomedIn.scale, zoomedIn.viewW, zoomedIn.viewH);
  assert.ok(Math.abs(ptAfter.x - anchorX) < 1e-6);
  assert.ok(Math.abs(ptAfter.y - anchorY) < 1e-6);
  assert.equal(zoomViewportAt(v, 99, 640, 440).scale, 3, "clamped to 3x max");
  assert.ok(Math.abs(zoomViewportAt(v, 0.01, 640, 440).scale - lim.minScale) < 1e-6, "clamped to whole-area fit min");

  // Standing still keeps the panned/zoomed view right where the user left it.
  const still = syncViewport(zoomedIn, "field#1", 4096, 4096, 1280, 880, { x: 2000, y: 2000 }, 1000);
  assert.equal(still.following, false);
  assert.equal(still.scale, 2);
  assert.equal(still.cx, zoomedIn.cx);

  // As soon as the party moves, it snaps back to 1x centred on the party within <= 250 ms.
  const moved = syncViewport(still, "field#1", 4096, 4096, 1280, 880, { x: 2008, y: 2000 }, 1000, 180);
  assert.equal(moved.following, true);
  assert.ok(moved.snap !== null && moved.snap.durationMs <= 250);
  const mid = sampleViewport(moved, 1090);
  assert.equal(mid.animating, true);
  assert.ok(mid.scale > 1 && mid.scale < 2);
  const done = sampleViewport(moved, 1200);
  assert.equal(done.animating, false);
  assert.equal(done.scale, 1);
  assert.equal(done.cx, 2008);
  assert.equal(done.cy, 2000);
});

test("the IV panel starts with unexplored ground hidden and keeps a choice to show it", async () => {
  const { pagePanels } = await import("../companion/pagepanels.ts");
  const { store } = memoryStore();
  const open = () => pagePanels.observe!({ rom: new Uint8Array(0), store, now: Date.now });
  const observer = await open();
  assert.equal(observer.views().unexplored, "hidden");
  observer.act!({ unexplored: "shown" });
  assert.equal((await open()).views().unexplored, "shown");
});

test("options default to Game art and Unexplored Shown, toggle via act, and persist in PanelStore", async () => {
  assert.deepEqual(ps4SettingsFrom(null), { mapStyle: "art", unexplored: "shown" });
  assert.deepEqual(ps4SettingsFrom({ mapStyle: "simple", unexplored: "hidden" }), { mapStyle: "simple", unexplored: "hidden" });
  assert.equal(facingAngle(0), 90);
  assert.equal(facingAngle(4), 270);
  assert.equal(facingAngle(8), 0);
  assert.equal(facingAngle(12), 180);

  const { store, data } = memoryStore();
  const obs = await PS4PanelObserver.open(null, store);
  assert.equal(obs.views().mapStyle, "art");
  assert.equal(obs.views().unexplored, "shown");
  obs.act({ mapStyle: "simple" });
  obs.act({ unexplored: "hidden" });
  assert.equal(obs.views().mapStyle, "simple");
  assert.equal(obs.views().unexplored, "hidden");
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(data.has(PS4_SETTINGS_FILE));

  const obs2 = await PS4PanelObserver.open(null, store);
  assert.equal(obs2.views().mapStyle, "simple");
  assert.equal(obs2.views().unexplored, "hidden");
});

test("chestDetailsOf distinguishes regular, opened, and white chests", () => {
  const ram = new Uint8Array(0x10000);
  const put16 = (at: number, v: number) => {
    ram[at] = (v >> 8) & 0xff;
    ram[at + 1] = v & 0xff;
  };
  // Regular closed chest at slot 10
  put16(0xc000 + 10 * 0x40, CHEST_KIND);
  put16(0xc000 + 10 * 0x40 + 0x30, 120);
  put16(0xc000 + 10 * 0x40 + 0x34, 80);
  ram[0xc000 + 10 * 0x40 + CHEST_FLAG_AT] = 0x10;
  // White opened chest at slot 11
  put16(0xc000 + 11 * 0x40, WHITE_CHEST_KIND);
  put16(0xc000 + 11 * 0x40 + 0x30, 240);
  put16(0xc000 + 11 * 0x40 + 0x34, 160);
  ram[0xc000 + 11 * 0x40 + CHEST_FLAG_AT] = 0x11;
  ram[CHEST_FLAGS + 2] = 0x40; // flag 0x11 opened
  assert.deepEqual(chestDetailsOf(ram), [
    { x: 120, y: 96, opened: false, white: false },
    { x: 240, y: 176, opened: true, white: true },
  ]);
});

const rom = loadRom();

const AREA_STATES: { name: string; label: string; expectedW: number; expectedH: number }[] = [
  { name: "ps4map_town", label: "town", expectedW: 1024, expectedH: 1024 },
  { name: "ps4map_a", label: "dungeon floor A", expectedW: 1024, expectedH: 512 },
  { name: "ps4map_b", label: "dungeon floor B", expectedW: 1024, expectedH: 1024 },
  { name: "ps4map_field", label: "open field", expectedW: 4096, expectedH: 4096 },
];

for (const st of AREA_STATES) {
  const path = findState(st.name);
  test(`${st.label} (${st.name}): picture size equals area size, matches wideView margins pixel-for-pixel, and builds only once`, {
    skip: !rom || !path ? `needs PS4 ROM and ${st.name}.state` : false,
  }, async () => {
    const m = new Genesis(rom!, { render: drawWide, sound: true });
    m.restore(decodeState(new Uint8Array(readFileSync(path!))) as MachineState);
    const wv = wideView(m);
    wv.viewWidth = 640;
    wv.viewHeight = 360;
    const { store, data } = memoryStore();
    const observer = await PS4PanelObserver.open(rom!, store);
    const events: HookEvent[] = [];
    const w = watch(m, {
      push: (kind, fields, bytes) => events.push({ frame: m.frame, kind, fields, data: Uint8Array.from(bytes ?? []) }),
    });

    let builtEvents = 0;
    let builtPic: ReturnType<typeof artPictureFromEvent> = null;
    let builtFrame = -1;
    for (let f = 0; f < 90; f++) {
      wv.beforeFrame();
      m.runFrame();
      w.afterFrame();
      const batch = events.splice(0);
      for (const ev of batch) {
        const p = artPictureFromEvent(ev);
        if (p) {
          builtEvents++;
          builtPic = p;
          builtFrame = f;
        }
      }
      observer.take(m.frame, m.ram, batch);
      if (builtFrame === f) {
        // Compare right on the frame the picture was finalized (same CRAM snapshot!).
        const decoded: ArtMapPicture | null = decodeArtMap(builtPic!.bytes);
        assert.ok(decoded);
        assert.equal(decoded.width, st.expectedW);
        assert.equal(decoded.height, st.expectedH);
        const artRgba = renderArtMapRgba(decoded);
        const renderer = wideRenderer(m)!;
        assert.equal(renderer.mapDrawn, true, "wideView drew map margins on the settled frame");

        // Collect bounding boxes of any extra sprites drawn in the margins so we compare pure map tiles.
        const spriteBoxes: [number, number, number, number][] = [];
        for (let i = 0; i < wv.extraCount; i++) {
          const sy = wv.extraEntry[i * 4]! - 128;
          const size = wv.extraEntry[i * 4 + 1]!;
          const sx = wv.extraEntry[i * 4 + 3]! - 128;
          const sw = (((size >> 2) & 3) + 1) * 8;
          const sh = ((size & 3) + 1) * 8;
          spriteBoxes.push([sx, sy, sx + sw, sy + sh]);
        }
        const inExtraSprite = (screenX: number, screenY: number) =>
          spriteBoxes.some(([x0, y0, x1, y1]) => screenX >= x0 && screenX < x1 && screenY >= y0 && screenY < y1);

        const ox = wv.originX[0]!;
        const oy = wv.originY[0]!;
        const left = renderer.left;
        const top = renderer.top;
        const outW = renderer.outWidth;
        const outH = renderer.outHeight;
        const pixels = renderer.pixels;
        let compared = 0;
        let mismatched = 0;
        for (let y = 0; y < outH; y++) {
          const screenY = y - top;
          const mapY = oy + screenY;
          if (mapY < 0 || mapY >= decoded.height) continue;
          for (let x = 0; x < outW; x++) {
            const screenX = x - left;
            // Margins only: outside the console's 320 x 224 picture.
            if (screenX >= 0 && screenX < renderer.width && screenY >= 0 && screenY < renderer.pictureHeight) continue;
            const mapX = ox + screenX;
            if (mapX < 0 || mapX >= decoded.width) continue;
            if (inExtraSprite(screenX, screenY)) continue;
            compared++;
            const p = pixels[y * outW + x]!;
            const r = p & 0xff;
            const g = (p >> 8) & 0xff;
            const b = (p >> 16) & 0xff;
            const k = (mapY * decoded.width + mapX) * 4;
            if (r !== artRgba[k] || g !== artRgba[k + 1] || b !== artRgba[k + 2]) mismatched++;
          }
        }
        assert.ok(compared > 20000, `compared ${compared} map-margin pixels`);
        assert.equal(mismatched, 0, `${st.name}: ${mismatched} of ${compared} margin pixels differed from wideView`);
      }
    }
    assert.equal(builtEvents, 1, "built exactly once while idle on the settled area");
    assert.ok(builtPic !== null);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(data.get(ART_STORE_KEY)?.length, builtPic.bytes.length, "stored binary picture in PanelStore");
    const v = observer.views();
    assert.equal(v.art?.on, true);
    assert.equal(v.art?.width, st.expectedW);
    assert.equal(v.art?.height, st.expectedH);
    // The arrow and the console's outline, on the open field too (a map kept as a band of rows).
    const party = v.art!.party;
    const screen = v.art!.screen;
    assert.ok(party && screen, "the party's place and the console's picture are known");
    assert.ok(
      party.x >= screen.x && party.x < screen.x + screen.width && party.y >= screen.y && party.y < screen.y + screen.height,
      "the party is inside the console's picture",
    );
  });
}

const townPath = findState("ps4map_town");
test("marker stays on walkable ground on at least 99% of frames of a walk and watch does not rebuild while walking", {
  skip: !rom || !townPath ? "needs PS4 ROM and ps4map_town.state" : false,
}, async () => {
  const m = new Genesis(rom!, { render: drawWide, sound: true });
  m.restore(decodeState(new Uint8Array(readFileSync(townPath!))) as MachineState);
  const observer = await PS4PanelObserver.open(rom!, null);
  const events: HookEvent[] = [];
  const w = watch(m, { push: (kind, fields, bytes) => events.push({ frame: m.frame, kind, fields, data: Uint8Array.from(bytes ?? []) }) });
  const world = new WorldTables(rom!);
  const copy = new MapCopy();

  let builtCount = 0;
  for (let f = 0; f < 40; f++) {
    m.runFrame();
    w.afterFrame();
    const batch = events.splice(0);
    for (const ev of batch) if (artPictureFromEvent(ev)) builtCount++;
    observer.take(m.frame, m.ram, batch);
  }
  assert.equal(builtCount, 1);

  // Walk in four directions over 320 frames.
  const dirs = ["Left", "Down", "Right", "Up"];
  let checked = 0;
  let blocked = 0;
  let moved = 0;
  let prev: { x: number; y: number } | null = null;
  for (let f = 0; f < 320; f++) {
    const dir = dirs[Math.floor(f / 80) % dirs.length]!;
    m.setButtons(0, buttonMask([dir]));
    m.runFrame();
    w.afterFrame();
    const batch = events.splice(0);
    for (const ev of batch) if (artPictureFromEvent(ev)) builtCount++;
    observer.take(m.frame, m.ram, batch);
    const art = observer.views().art;
    if (!art?.on || !art.party) continue;
    copy.take(m.ram, world);
    if (!copy.valid) continue;
    checked++;
    if (prev && (art.party.x !== prev.x || art.party.y !== prev.y)) moved++;
    prev = { x: art.party.x, y: art.party.y };
    const bx = Math.floor(art.party.x / BLOCK);
    const by = Math.floor(art.party.y / BLOCK);
    if (isClosed(blockMask(copy, collisionLayer(m.ram), bx, by))) blocked++;
  }
  assert.equal(builtCount, 1, "walking around the same map never triggers a rebuild");
  assert.ok(checked >= 250, `checked ${checked} walk frames`);
  assert.ok(moved >= 40, `party actually moved on ${moved} frames`);
  assert.ok(blocked <= checked * 0.01, `marker was on blocked ground on ${blocked} of ${checked} frames`);
});

type Decoded = NonNullable<ReturnType<typeof decodeArtMap>>;

/** A machine at a saved position with the art-map watcher on it; `step` runs one frame and returns the pictures sent on it. */
function watched(path: string) {
  const m = new Genesis(rom!, { render: drawWide, sound: false });
  m.restore(decodeState(new Uint8Array(readFileSync(path))) as MachineState);
  const events: HookEvent[] = [];
  const sink = {
    push: (kind: string, fields: Record<string, string>, bytes?: Uint8Array) =>
      events.push({ frame: m.frame, kind, fields, data: Uint8Array.from(bytes ?? []) }),
  };
  let w = watch(m, sink);
  return {
    m,
    step(buttons: string[]): Decoded[] {
      m.setButtons(0, buttonMask(buttons));
      m.runFrame();
      w.afterFrame();
      const out: Decoded[] = [];
      for (const ev of events.splice(0)) {
        const p = artPictureFromEvent(ev);
        if (p) out.push(decodeArtMap(p.bytes)!);
      }
      return out;
    },
    /** A new watcher on the same machine: it knows nothing, so its first picture is built from memory as it stands. */
    fresh() {
      w = watch(m, sink);
    },
  };
}

/**
 * Cells whose plane A and plane B words differ between two pictures. Tiles are numbered in the
 * order their word pairs are first met, so equal words give equal grids; the tiles' pixels are
 * left out because the game animates some patterns in video memory.
 */
function cellsDiffering(a: Decoded, b: Decoded): number {
  if (a.cellsX !== b.cellsX || a.cellsY !== b.cellsY) return Math.max(a.grid.length, b.grid.length);
  let n = 0;
  for (let i = 0; i < a.grid.length; i++) if (a.grid[i] !== b.grid[i]) n++;
  return n;
}

/** The picture a watcher sends when the party just stands on the map for a while. */
function cleanPicture(t: ReturnType<typeof watched>, frames = 60): Decoded {
  t.fresh();
  let pic: Decoded | null = null;
  for (let f = 0; f < frames; f++) for (const p of t.step([])) pic = p;
  assert.ok(pic, "a picture was built while standing still");
  return pic;
}

test("a picture built just after a dialogue closes is the clean one: 0 cells differ", {
  skip: !rom || !townPath ? "needs PS4 ROM and ps4map_town.state" : false,
}, () => {
  // The clean town: another machine at the same position, nothing pressed.
  const clean = cleanPicture(watched(townPath!));
  assert.equal(clean.width, 1024);

  // Walk left pressing C on 4 frames of every 16: a window opens and closes twice. On the frame the
  // window flag returns to 0 the second time the watcher is reset, as a loaded state or a rewind does,
  // so it must build afresh from memory the game is still putting back. Twelve frames later the visible
  // part of plane B agrees with a copy that is wrong in hundreds of cells; that picture must not be sent.
  const t = watched(townPath!);
  let open = false;
  let closes = 0;
  let closedAt = -1;
  const sent: { frame: number; pic: Decoded }[] = [];
  let f = 0;
  for (; f < 600 && closes < 2; f++) {
    const pics = t.step(f % 16 < 4 ? ["Left", "C"] : ["Left"]);
    for (const pic of pics) sent.push({ frame: f, pic });
    const win = winOf(t.m.ram);
    if (win !== 0) open = true;
    else if (open) {
      open = false;
      closes++;
      closedAt = f;
    }
  }
  assert.equal(closes, 2, "two windows opened and closed");
  for (const s of sent) assert.equal(cellsDiffering(s.pic, clean), 0, `picture sent at frame ${s.frame}, between the windows`);
  sent.length = 0;
  t.fresh();
  for (let g = 0; g < 90; g++, f++) for (const pic of t.step([])) sent.push({ frame: f, pic });
  assert.equal(sent.length, 1, "one picture after the window closed");
  const after = sent[0]!;
  assert.ok(after.frame - closedAt >= 13 + CALM_FRAMES - 3, `built ${after.frame - closedAt} frames after the window flag returned to 0`);
  assert.equal(after.pic.tileCount, clean.tileCount, "the same number of different tiles as the clean picture");
  assert.equal(cellsDiffering(after.pic, clean), 0, "cells differing from the clean town");
});

test("walking out of the town: no picture of the old map under the new map's key, and the new map's first picture is a clean build", {
  skip: !rom || !townPath ? "needs PS4 ROM and ps4map_town.state" : false,
}, () => {
  const t = watched(townPath!);
  const copy = new MapCopy();
  const sent: { frame: number; map: number; pic: Decoded }[] = [];
  let f = 0;
  const run = (frames: number, buttons: string[], until?: () => boolean) => {
    for (let i = 0; i < frames; i++, f++) {
      for (const pic of t.step(buttons)) sent.push({ frame: f, map: Number(pic.key.split(":")[1]), pic });
      copy.take(t.m.ram);
      if (until?.()) return true;
    }
    return until === undefined;
  };
  run(40, []);
  assert.equal(sent.length, 1, "the town was built once");
  const town = sent[0]!;
  assert.equal(town.map, 16);
  const townMap = copy.map;

  // A door: one step down, one right, then up into it. The game changes its map number some
  // 14 frames before the old map has faded out.
  run(9, ["Down"]);
  run(9, ["Right"]);
  let renamedAt = -1;
  assert.ok(
    run(300, ["Up"], () => {
      if (copy.map !== townMap && renamedAt < 0) renamedAt = f;
      return copy.map !== townMap && copy.mode === MODE_MAP && copy.layers[0]!.rows !== 32;
    }),
    "walked through the door into the next map",
  );
  const inside = copy.map;
  assert.notEqual(inside, townMap);
  run(60, []);
  const forNew = sent.filter((s) => s.map === inside);
  assert.equal(sent.length, 2, `pictures sent: ${sent.map((s) => `${s.pic.key}@${s.frame}`).join(", ")}`);
  assert.equal(forNew.length, 1, "one picture for the new map");
  const first = forNew[0]!;
  assert.ok(
    first.frame > renamedAt + 14,
    `the new map's picture (frame ${first.frame}) waited for the old map to leave (renamed at ${renamedAt})`,
  );
  assert.notEqual(first.pic.height, town.pic.height, "not the old map's size");
  assert.ok(cellsDiffering(first.pic, town.pic) > 0, "not the old map's cells");
  assert.ok(cramBrightnessSum(first.pic.cram) > 400, `lit colours, brightness sum ${cramBrightnessSum(first.pic.cram)}`);
  const clean = cleanPicture(t);
  assert.equal(cellsDiffering(first.pic, clean), 0, "the first picture of the new map equals a clean build of it");
  assert.deepEqual(first.pic.cram, clean.cram, "with the colours of the lit map");

  // And back out through the door: the town again, from the town's own cells.
  sent.length = 0;
  assert.ok(
    run(300, ["Down"], () => copy.map === townMap && copy.mode === MODE_MAP && copy.layers[0]!.rows === 32),
    "walked back out",
  );
  run(60, []);
  assert.equal(sent.length, 1, `pictures sent on the way back: ${sent.map((s) => `${s.pic.key}@${s.frame}`).join(", ")}`);
  assert.equal(sent[0]!.map, townMap);
  assert.equal(cellsDiffering(sent[0]!.pic, cleanPicture(t)), 0, "the town's picture on the way back equals a clean build");
  assert.equal(cellsDiffering(sent[0]!.pic, town.pic), 0, "and the town as it was built at first");
});

test("a battle's dark screen does not send the same picture again, and keys carry a per-session value", {
  skip: !rom || !findState("ps4map_a") ? "needs PS4 ROM and ps4map_a.state" : false,
}, () => {
  const t = watched(findState("ps4map_a")!);
  const copy = new MapCopy();
  const sent: Decoded[] = [];
  let battles = 0;
  let wasBattle = false;
  let backFor = 0;
  // The same walk (a direction for 120 frames, C on 4 frames of 16) until one battle has
  // come and gone; then C only to close whatever window is open, until the party has been free
  // on the lit map for three seconds, long enough to see a second picture sent too early.
  for (let f = 0; f < 4000 && backFor < 180; f++) {
    const tap = f % 16 < 4;
    const walk = [["Left", "Down", "Right", "Up"][Math.floor(f / 120) % 4]!];
    if (tap) walk.push("C");
    const back = battles > 0 && !wasBattle;
    sent.push(...t.step(!back ? walk : tap && winOf(t.m.ram) !== 0 ? ["C"] : []));
    copy.take(t.m.ram);
    const battle = copy.mode !== MODE_MAP;
    if (battle && !wasBattle) battles++;
    wasBattle = battle;
    if (battles > 0 && !battle) backFor = inControl(t.m.ram) ? backFor + 1 : 0;
  }
  assert.equal(battles, 1, "one battle was fought");
  assert.ok(backFor >= 180, "and the map came back");
  assert.equal(sent.length, 1, `pictures sent: ${sent.map((p) => p.key).join(", ")}`);
  assert.match(sent[0]!.key, /^ps4:21:32x16:-1:-1#[0-9a-z]+\.1$/);
  // Another watcher (the page loaded again) names its first picture differently.
  const other = cleanPicture(watched(findState("ps4map_a")!));
  assert.notEqual(other.key, sent[0]!.key);
  assert.equal(cellsDiffering(other, sent[0]!), 0);
});

test("a picture drawn in bands is the picture drawn whole", () => {
  // 40 x 30 cells of 7 different tiles in an order that repeats unevenly.
  const cellsX = 40;
  const cellsY = 30;
  const tiles = new Uint8Array(7 * 64);
  for (let i = 0; i < tiles.length; i++) tiles[i] = (i * 5 + (i >> 6) * 11) % 192;
  const grid = new Uint16Array(cellsX * cellsY);
  for (let i = 0; i < grid.length; i++) grid[i] = (i * 3 + (i >> 4)) % 7;
  const cram = new Uint16Array(64);
  for (let i = 0; i < 64; i++) cram[i] = ((i * 37) & 0xeee) | 0;
  const pic = decodeArtMap(
    encodeArtMap({
      key: "bands#x.1",
      width: cellsX * 8,
      height: cellsY * 8,
      cellsX,
      cellsY,
      cram,
      tiles,
      tileCount: 7,
      grid,
      shadowHighlight: true,
    }),
  )!;
  const whole = renderArtMapRgba(pic);
  const rgb = cramPaletteRgb(pic.cram);
  const rowBytes = pic.width * 8 * 4;
  const band = new Uint8ClampedArray(7 * rowBytes);
  const joined = new Uint8ClampedArray(whole.length);
  for (let row = 0; row < cellsY; row += 7) {
    const end = Math.min(cellsY, row + 7);
    renderArtMapRows(pic, rgb, row, end, band);
    joined.set(band.subarray(0, (end - row) * rowBytes), row * rowBytes);
  }
  assert.deepEqual(joined, whole);
});

test("a pointer that leaves without a release is forgotten, and a drag waits while the party walks", async () => {
  const { canvas, fire } = fakeCanvas();
  const view = new ArtMapCanvas(canvas, "one");
  const picture = { width: 4096, height: 4096 } as HTMLCanvasElement;
  const show = (x: number, y: number) => view.update({ areaKey: "field#s.1", picture, viewW: 1280, viewH: 880, target: { x, y } });
  show(2000, 2000);
  await new Promise((r) => setTimeout(r, 5));

  // Finger 1 goes down, drags, and leaves the canvas with no release (no capture: a synthetic or lost pointer).
  fire("pointerdown", { pointerId: 1, clientX: 600, clientY: 400 });
  fire("pointermove", { pointerId: 1, clientX: 500, clientY: 400 });
  assert.equal(view.state().cx, 2100, "dragged 100 pixels");
  fire("pointerleave", { pointerId: 1, clientX: -5, clientY: 400 });
  // Finger 2 alone must drag. With finger 1 still on the books this was read as a pinch.
  fire("pointerdown", { pointerId: 2, clientX: 600, clientY: 400 });
  fire("pointermove", { pointerId: 2, clientX: 600, clientY: 300 });
  assert.equal(view.state().scale, 1, "no pinch: the scale is unchanged");
  assert.equal(view.state().cy, 2100, "a drag: the view moved 100 pixels");
  fire("pointerup", { pointerId: 2, clientX: 600, clientY: 300 });
  // The same for a capture that is lost and for a cancel.
  for (const end of ["lostpointercapture", "pointercancel"]) {
    fire("pointerdown", { pointerId: 3, clientX: 600, clientY: 400 });
    fire(end, { pointerId: 3, clientX: 600, clientY: 400 });
    fire("pointerdown", { pointerId: 4, clientX: 600, clientY: 400 });
    fire("pointermove", { pointerId: 4, clientX: 590, clientY: 400 });
    assert.equal(view.state().scale, 1, `after ${end}`);
    fire("pointerup", { pointerId: 4, clientX: 590, clientY: 400 });
  }

  // The party walks: the view snaps back and follows; a drag begun now does nothing.
  fire("pointerdown", { pointerId: 5, clientX: 600, clientY: 400 });
  show(2002, 2000);
  assert.equal(view.state().following, true, "the snap-back wins over the drag under way");
  fire("pointermove", { pointerId: 5, clientX: 300, clientY: 400 });
  assert.equal(view.state().following, true, "the finger still down is ignored");
  fire("pointerup", { pointerId: 5, clientX: 300, clientY: 400 });
  show(2004, 2000);
  fire("pointerdown", { pointerId: 6, clientX: 600, clientY: 400 });
  fire("pointermove", { pointerId: 6, clientX: 300, clientY: 400 });
  fire("pointerup", { pointerId: 6, clientX: 300, clientY: 400 });
  assert.equal(view.state().following, true, "a drag while walking is ignored");
  // Standing still for STILL_MS, a drag works again.
  await new Promise((r) => setTimeout(r, STILL_MS + 30));
  show(2004, 2000);
  fire("pointerdown", { pointerId: 7, clientX: 600, clientY: 400 });
  fire("pointermove", { pointerId: 7, clientX: 500, clientY: 400 });
  assert.equal(view.state().following, false);
  assert.equal(view.state().cx, 2104);
});
