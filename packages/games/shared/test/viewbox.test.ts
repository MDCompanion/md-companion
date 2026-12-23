// Map view-box bounds and pixel shape (shared/artmap.ts, shared/artmappanel.ts):
// guards Original, Fill (640 x 360), a 256-wide chip, and Shape square vs As on a TV.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Genesis } from "../../../machine/src/genesis.ts";
import { pixelAspect } from "../../../player/filters.ts";
import type { WideRenderer } from "../../../wideview/render.ts";
import { PICTURE_VIEW_EVENT, pictureViewFromEvent, screenRect } from "../artmap.ts";
import { ArtMapCanvas } from "../artmappanel.ts";
import { showSize } from "../widesize.ts";

/** Computes the renderer's margins and bitmap size via `showSize` for a given chip and view size. */
function simulateShowSize(chipW: number, chipH: number, viewWidth: number, viewHeight: number, mode: "wide" | "console") {
  let left = 0;
  let right = 0;
  let top = 0;
  let bottom = 0;
  const renderer = {
    around: "none",
    setView(l: number, r: number, t: number, b: number) {
      left = l;
      right = r;
      top = t;
      bottom = b;
      return true;
    },
  } as unknown as WideRenderer;
  const vdpReg = new Uint8Array(24);
  if (chipW === 320) vdpReg[12] = 0x81; // H40
  const m = { vdp: { reg: vdpReg } } as unknown as Genesis;
  const view = { scene: "console", forceConsole: false, viewWidth, viewHeight };
  showSize(view, m, renderer, mode);
  return { left, top, width: left + chipW + right, height: top + chipH + bottom };
}

/** Minimal 2D canvas stand-in that records `drawImage` and `strokeRect` calls. */
function recordingCanvas() {
  const draws: { dx: number; dy: number; dw: number; dh: number }[] = [];
  const strokes: { x: number; y: number; w: number; h: number; lineWidth: number }[] = [];
  const ctx = {
    imageSmoothingEnabled: true,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    fillRect() {},
    drawImage(_img: unknown, _sx: number, _sy: number, _sw: number, _sh: number, dx: number, dy: number, dw: number, dh: number) {
      draws.push({ dx, dy, dw, dh });
    },
    strokeRect(x: number, y: number, w: number, h: number) {
      strokes.push({ x, y, w, h, lineWidth: ctx.lineWidth });
    },
  };
  const canvas = {
    width: 0,
    height: 0,
    style: {} as Record<string, string>,
    dataset: {} as Record<string, string>,
    setAttribute() {},
    addEventListener() {},
    getContext: () => ctx,
  } as unknown as HTMLCanvasElement;
  return { canvas, draws, strokes };
}

test("pictureViewFromEvent parses valid view events and ignores others", () => {
  const parsed = pictureViewFromEvent({
    frame: 10,
    kind: PICTURE_VIEW_EVENT,
    fields: { left: "160", top: "68", width: "640", height: "360", aspect: String(32 / 35) },
    data: new Uint8Array(0),
  });
  assert.deepEqual(parsed, { left: 160, top: 68, width: 640, height: 360, pixelAspect: 32 / 35 });

  assert.equal(
    pictureViewFromEvent({
      frame: 10,
      kind: "other",
      fields: { left: "0", top: "0", width: "320", height: "224", aspect: "1" },
      data: new Uint8Array(0),
    }),
    null,
  );
  assert.equal(
    pictureViewFromEvent({
      frame: 10,
      kind: PICTURE_VIEW_EVENT,
      fields: { left: "0", top: "0", width: "0", height: "224", aspect: "1" },
      data: new Uint8Array(0),
    }),
    null,
  );
});

test("screenRect matches Original, Fill 640 x 360, and a 256-wide chip under square and TV shapes", () => {
  const camX = 500;
  const camY = 400;

  // Original, 320 x 224 chip, square and TV
  const orig320 = simulateShowSize(320, 224, 320, 224, "console");
  assert.deepEqual(screenRect(camX, camY, { ...orig320, pixelAspect: pixelAspect("square", 320) }), {
    x: 500,
    y: 400,
    width: 320,
    height: 224,
    pixelAspect: 1,
  });
  assert.deepEqual(screenRect(camX, camY, { ...orig320, pixelAspect: pixelAspect("tv", 320) }), {
    x: 500,
    y: 400,
    width: 320,
    height: 224,
    pixelAspect: 32 / 35,
  });

  // Fill 640 x 360, 320 x 224 chip (margins 160 and 68), square and TV
  const fill320 = simulateShowSize(320, 224, 640, 360, "wide");
  assert.deepEqual(fill320, { left: 160, top: 68, width: 640, height: 360 });
  assert.deepEqual(screenRect(camX, camY, { ...fill320, pixelAspect: pixelAspect("square", 320) }), {
    x: 340,
    y: 332,
    width: 640,
    height: 360,
    pixelAspect: 1,
  });
  assert.deepEqual(screenRect(camX, camY, { ...fill320, pixelAspect: pixelAspect("tv", 320) }), {
    x: 340,
    y: 332,
    width: 640,
    height: 360,
    pixelAspect: 32 / 35,
  });

  // 256-wide chip: Original (256 x 224) and Fill 640 x 360 (left margin 192), square and TV (8/7)
  const orig256 = simulateShowSize(256, 224, 256, 224, "console");
  assert.deepEqual(screenRect(camX, camY, { ...orig256, pixelAspect: pixelAspect("tv", 256) }), {
    x: 500,
    y: 400,
    width: 256,
    height: 224,
    pixelAspect: 8 / 7,
  });
  const fill256 = simulateShowSize(256, 224, 640, 360, "wide");
  assert.deepEqual(fill256, { left: 192, top: 68, width: 640, height: 360 });
  assert.deepEqual(screenRect(camX, camY, { ...fill256, pixelAspect: pixelAspect("tv", 256) }), {
    x: 308,
    y: 332,
    width: 640,
    height: 360,
    pixelAspect: 8 / 7,
  });

  // Odd view difference and 240-line tall picture
  const oddTall = simulateShowSize(320, 240, 641, 361, "wide");
  assert.deepEqual(oddTall, { left: 160, top: 68, width: 641, height: 377 });
  assert.deepEqual(screenRect(camX, camY, { ...oddTall, pixelAspect: 1 }), {
    x: 340,
    y: 332,
    width: 641,
    height: 377,
    pixelAspect: 1,
  });
});

test("ArtMapCanvas applies pixelAspect and aligns toCanvas and stroke bounds with the map blit", () => {
  const cases = [
    { name: "Original square 320x224", rect: { x: 400, y: 300, width: 320, height: 224, pixelAspect: 1 } },
    { name: "Original TV 320x224", rect: { x: 400, y: 300, width: 320, height: 224, pixelAspect: 32 / 35 } },
    { name: "Fill 640x360 square", rect: { x: 240, y: 232, width: 640, height: 360, pixelAspect: 1 } },
    { name: "Fill 640x360 TV", rect: { x: 240, y: 232, width: 640, height: 360, pixelAspect: 32 / 35 } },
    { name: "256-wide Original TV", rect: { x: 400, y: 300, width: 256, height: 224, pixelAspect: 8 / 7 } },
  ];

  for (const c of cases) {
    const { canvas, draws, strokes } = recordingCanvas();
    const view = new ArtMapCanvas(canvas, "one");
    const picture = { width: 1024, height: 1024 } as HTMLCanvasElement;
    let edgeTL = { x: 0, y: 0 };
    let edgeBR = { x: 0, y: 0 };
    let boxBounds = { x0: 0, y0: 0, x1: 0, y1: 0 };

    view.update({
      areaKey: c.name,
      picture,
      viewW: 900,
      viewH: 700,
      target: { x: 560, y: 412 },
      pixelAspect: c.rect.pixelAspect,
      overlay(o) {
        edgeTL = o.toCanvas(0, 0);
        edgeBR = o.toCanvas(o.mapW, o.mapH);
        const tl = o.toCanvas(c.rect.x, c.rect.y);
        const br = o.toCanvas(c.rect.x + c.rect.width, c.rect.y + c.rect.height);
        const x0 = Math.round(tl.x);
        const y0 = Math.round(tl.y);
        const x1 = Math.round(br.x);
        const y1 = Math.round(br.y);
        boxBounds = { x0, y0, x1, y1 };
        const line = Math.max(1.5, Math.round(1.5 * o.dpr));
        o.ctx.lineWidth = line;
        o.ctx.strokeRect(x0 + line / 2, y0 + line / 2, Math.max(0, x1 - x0 - line), Math.max(0, y1 - y0 - line));
      },
    });

    assert.equal(draws.length, 1, c.name);
    const blit = draws[0]!;
    // Map picture blit respects pixelAspect and toCanvas(0,0)/(mapW,mapH) matches it exactly.
    assert.equal(blit.dw, Math.round(1024 * c.rect.pixelAspect), `${c.name}: blit width`);
    assert.equal(blit.dh, 1024, `${c.name}: blit height`);
    assert.deepEqual(edgeTL, { x: blit.dx, y: blit.dy }, `${c.name}: top-left matches blit`);
    assert.deepEqual(edgeBR, { x: blit.dx + blit.dw, y: blit.dy + blit.dh }, `${c.name}: bottom-right matches blit`);

    // Stroke outer edges land exactly on [x0, x1] x [y0, y1] with the expected pixel shape.
    assert.equal(strokes.length, 1, c.name);
    const s = strokes[0]!;
    assert.equal(s.x - s.lineWidth / 2, boxBounds.x0, `${c.name}: left outer edge`);
    assert.equal(s.y - s.lineWidth / 2, boxBounds.y0, `${c.name}: top outer edge`);
    assert.equal(s.x + s.w + s.lineWidth / 2, boxBounds.x1, `${c.name}: right outer edge`);
    assert.equal(s.y + s.h + s.lineWidth / 2, boxBounds.y1, `${c.name}: bottom outer edge`);
    const drawnW = boxBounds.x1 - boxBounds.x0;
    const drawnH = boxBounds.y1 - boxBounds.y0;
    assert.ok(Math.abs(drawnW - c.rect.width * c.rect.pixelAspect) <= 1, `${c.name}: box width ${drawnW}`);
    assert.equal(drawnH, c.rect.height, `${c.name}: box height`);
  }
});
