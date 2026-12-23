// The Auto zoom of the bigger picture and where a picture made for it is placed (filters.ts):
// the test screens, both pixel shapes. Numbers only; no game is involved.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SLOW_ZOOM_SECONDS,
  WORLD_ZOOM_HOLD,
  WorldZoom,
  ZoomAdvisor,
  autoZoom,
  largestZoom,
  placePicture,
  slowZoomMessage,
  viewSize,
} from "../filters.ts";

const TV = 8 / 7; // a pixel of the 256-wide picture as on a television
const CONSOLE = [256, 224] as const;

/** What Auto chooses for a screen of real pixels: the zoom and the game pixels shown. */
function auto(width: number, height: number, aspect: number): [number, number, number] {
  const zoom = autoZoom(width, height, CONSOLE[0], CONSOLE[1], aspect);
  const size = viewSize(width, height, zoom, aspect);
  return [zoom, size.width, size.height];
}

test("with square pixels Auto takes the whole number that divides the screen both ways, nearest 270 rows", () => {
  assert.deepEqual(auto(3840, 2160, 1), [8, 480, 270]);
  assert.deepEqual(auto(3440, 1440, 1), [5, 688, 288]);
  assert.deepEqual(auto(1920, 1080, 1), [4, 480, 270]);
  assert.deepEqual(auto(2560, 1440, 1), [5, 512, 288]);
  assert.deepEqual(auto(1280, 720, 1), [3, 426, 240]);
});

test("with television-shaped pixels Auto fills the width and the height exactly, with whole rows", () => {
  // 7 screen rows a game row would make a game pixel exactly 8 by 7 on a 3840-wide screen, but
  // that shows 308 rows, more than Auto aims at; none of these screens has such a number between
  // 240 and 300 rows.
  assert.deepEqual(auto(3840, 2160, TV), [8, 420, 270]);
  assert.deepEqual(auto(3440, 1440, TV), [5, 602, 288]);
  assert.deepEqual(auto(1920, 1080, TV), [4, 420, 270]);
  assert.deepEqual(auto(2560, 1440, TV), [5, 448, 288]);
  for (const [w, h] of [
    [3840, 2160],
    [3440, 1440],
    [1920, 1080],
    [2560, 1440],
  ]) {
    const [zoom, columns, rows] = auto(w, h, TV);
    assert.equal(Math.round(columns * zoom * TV), w, "the width is filled");
    assert.equal(rows * zoom, h, "the height is filled");
  }
});

test("on the 4K, ultra-wide and 1080-row screens Auto still shows the console's whole picture, in both modes", () => {
  for (const [w, h] of [
    [3840, 2160],
    [3440, 1440],
    [1920, 1080],
  ]) {
    for (const [minWidth, aspect] of [
      [320, 1],
      [256, 1],
      [256, TV],
    ]) {
      const zoom = autoZoom(w, h, minWidth, 224, aspect);
      const size = viewSize(w, h, zoom, aspect);
      assert.ok(size.width >= minWidth && size.height >= 224, `${w}x${h} at ${zoom}x shows ${size.width}x${size.height}`);
    }
  }
  // The handheld's 1080 rows: 4x in both pixel shapes (5x would show only 216 rows).
  assert.equal(autoZoom(1920, 1080, 320, 224, 1), 4);
  assert.equal(autoZoom(1920, 1080, 256, 224, TV), 4);
});

test("where nothing fits exactly Auto takes the whole number nearest 270 rows, and never one too big for the console's picture", () => {
  assert.equal(autoZoom(1283, 701, 256, 224, 1), 3);
  assert.equal(autoZoom(300, 230, 256, 224, 1), 1);
  assert.equal(autoZoom(4000, 300, 256, 224, 1), 1);
  // A space too narrow for the television shape at the zoom its height would allow.
  assert.equal(autoZoom(600, 1080, 256, 224, TV), 2);
});

test("a picture made for a whole zoom is placed at exactly that zoom, also when the page is told its size rounded", () => {
  // The 4K screen at 150%: the page sees 2560 by 1440 at a ratio of 1.5.
  const a = placePicture({
    stageWidth: 2560,
    stageHeight: 1440,
    srcWidth: 480,
    srcHeight: 308,
    dpr: 1.5,
    scaling: "fit",
    chosenZoom: 0,
    pixelAspect: TV,
  });
  assert.deepEqual([a.deviceWidth, a.deviceHeight, a.exact], [3840, 2156, true]);
  const b = placePicture({
    stageWidth: 2560,
    stageHeight: 1440,
    srcWidth: 640,
    srcHeight: 360,
    dpr: 1.5,
    scaling: "fit",
    chosenZoom: 0,
    pixelAspect: 1,
  });
  assert.deepEqual([b.deviceWidth, b.deviceHeight, b.exact], [3840, 2160, true]);
  // The ultra-wide screen at 150% is reported as 2293 wide: 2293 x 1.5 is 3439.5, not 3440.
  const c = placePicture({
    stageWidth: 2293,
    stageHeight: 960,
    srcWidth: 688,
    srcHeight: 288,
    dpr: 1.5,
    scaling: "fit",
    chosenZoom: 0,
    pixelAspect: 1,
  });
  assert.deepEqual([c.deviceWidth, c.deviceHeight, c.exact], [3440, 1440, true]);
  const d = placePicture({
    stageWidth: 2293,
    stageHeight: 960,
    srcWidth: 602,
    srcHeight: 288,
    dpr: 1.5,
    scaling: "fit",
    chosenZoom: 0,
    pixelAspect: TV,
  });
  assert.deepEqual([d.deviceWidth, d.deviceHeight, d.exact], [3440, 1440, true]);
});

test("a chosen zoom counts real screen pixels, whatever the scaling of the screen", () => {
  const p = placePicture({
    stageWidth: 2560,
    stageHeight: 1440,
    srcWidth: 256,
    srcHeight: 224,
    dpr: 1.5,
    scaling: "fit",
    chosenZoom: 6,
    pixelAspect: 1,
  });
  assert.deepEqual([p.deviceWidth, p.deviceHeight, p.exact], [1536, 1344, true]);
  assert.equal(p.cssWidth, 1024);
  // A bigger picture sized for a zoom that does not divide the screen is shown at that zoom, not stretched to fit.
  const size = viewSize(3840, 2160, 7, 1);
  assert.deepEqual([size.width, size.height], [548, 308]);
  const q = placePicture({
    stageWidth: 2560,
    stageHeight: 1440,
    srcWidth: 548,
    srcHeight: 308,
    dpr: 1.5,
    scaling: "fit",
    chosenZoom: 7,
    pixelAspect: 1,
  });
  assert.deepEqual([q.deviceWidth, q.deviceHeight], [3836, 2156]);
});

test("a console-sized picture is still stretched to fit unless Whole pixels is chosen", () => {
  const fit = placePicture({
    stageWidth: 2560,
    stageHeight: 1440,
    srcWidth: 256,
    srcHeight: 224,
    dpr: 1.5,
    scaling: "fit",
    chosenZoom: 0,
    pixelAspect: TV,
  });
  assert.equal(fit.exact, false);
  assert.equal(fit.deviceHeight, 2160);
  const whole = placePicture({
    stageWidth: 2560,
    stageHeight: 1440,
    srcWidth: 256,
    srcHeight: 224,
    dpr: 1.5,
    scaling: "whole",
    chosenZoom: 0,
    pixelAspect: TV,
  });
  assert.deepEqual([whole.deviceHeight, whole.exact], [9 * 224, true]);
});

test("a zoom too small for the device is named once, after seconds of slow, busy play in a big picture, with a zoom that should keep up", () => {
  const most = largestZoom(1920, 1080, 320, 224, 32 / 35);
  assert.equal(most, 4);
  const second = { zoom: 1, mostZoom: most, big: true, frames: 15, expected: 60, busyMs: 950, counts: true };
  const advisor = new ZoomAdvisor();
  for (let i = 1; i < SLOW_ZOOM_SECONDS; i++) assert.equal(advisor.second(second), 0);
  // 15 of 60 frames: a picture a quarter the size, zoom 2.
  assert.equal(advisor.second(second), 2);
  // Once per zoom.
  for (let i = 0; i < 3 * SLOW_ZOOM_SECONDS; i++) assert.equal(advisor.second(second), 0);
  // Slower still at zoom 2 (8 of 60): zoom 2 times the square root of 7.5 rounds up to 6, at most 4.
  for (let i = 1; i < SLOW_ZOOM_SECONDS; i++) assert.equal(advisor.second({ ...second, zoom: 2, frames: 8 }), 0);
  assert.equal(advisor.second({ ...second, zoom: 2, frames: 8 }), 4);
  // Nothing bigger to offer.
  const top = new ZoomAdvisor();
  for (let i = 0; i < 2 * SLOW_ZOOM_SECONDS; i++) assert.equal(top.second({ ...second, zoom: 4 }), 0);
  // Just below full speed still offers one up.
  const near = new ZoomAdvisor();
  for (let i = 1; i < SLOW_ZOOM_SECONDS; i++) near.second({ ...second, frames: 45 });
  assert.equal(near.second({ ...second, frames: 45 }), 2);
  assert.match(slowZoomMessage(1, false, 1920, 1080, 15, 2), /Zoom 1x draws 1920 x 1080 game pixels.*Try Zoom 2x/);
});

test("a slow second does not count when the page was idle, the game stood still, the picture was console-sized, or the speed was near full", () => {
  const second = { zoom: 1, mostZoom: 4, big: true, frames: 15, expected: 60, busyMs: 950, counts: true };
  const breaks = [{ busyMs: 200 }, { counts: false }, { big: false }, { frames: 55 }];
  for (const change of breaks) {
    const advisor = new ZoomAdvisor();
    for (let i = 0; i < 3 * SLOW_ZOOM_SECONDS; i++) {
      const s = i % SLOW_ZOOM_SECONDS === SLOW_ZOOM_SECONDS - 1 ? { ...second, ...change } : second;
      assert.equal(advisor.second(s), 0, JSON.stringify(change));
    }
  }
});

test("world-map auto zoom switches only after holding the new place, ignores blips, and turns off when disabled", () => {
  const wz = new WorldZoom();
  assert.equal(wz.active, false);
  // Disabled: never activates even on the world map.
  for (let i = 0; i < WORLD_ZOOM_HOLD + 2; i++) assert.equal(wz.step(true, false), false);
  assert.equal(wz.active, false);
  // Entering the world map waits WORLD_ZOOM_HOLD consecutive frames and fires once.
  for (let i = 1; i < WORLD_ZOOM_HOLD; i++) {
    assert.equal(wz.step(true, true), false);
    assert.equal(wz.active, false);
  }
  assert.equal(wz.step(true, true), true);
  assert.equal(wz.active, true);
  // Steady on the world map: never fires again.
  assert.equal(wz.step(true, true), false);
  // A one-frame (or shorter-than-hold) blip does not switch back.
  for (let i = 1; i < WORLD_ZOOM_HOLD; i++) {
    assert.equal(wz.step(false, true), false);
    assert.equal(wz.active, true);
  }
  assert.equal(wz.step(true, true), false);
  assert.equal(wz.active, true);
  // Leaving the world map for WORLD_ZOOM_HOLD frames switches back once.
  for (let i = 1; i < WORLD_ZOOM_HOLD; i++) {
    assert.equal(wz.step(false, true), false);
    assert.equal(wz.active, true);
  }
  assert.equal(wz.step(false, true), true);
  assert.equal(wz.active, false);
  // Immediate (state load / toggle): switches on the first call, returns false if unchanged.
  assert.equal(wz.step(true, true, true), true);
  assert.equal(wz.active, true);
  assert.equal(wz.step(true, true, true), false);
  // Disabling turns it off immediately.
  assert.equal(wz.step(true, false), true);
  assert.equal(wz.active, false);
});
