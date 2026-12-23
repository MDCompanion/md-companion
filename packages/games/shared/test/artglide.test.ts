import assert from "node:assert/strict";
import { test } from "node:test";
import { ArtMapCanvas, GLIDE_MAX } from "../artmappanel.ts";
import type { Point } from "../artmappanel.ts";

/** Just enough of a canvas for ArtMapCanvas to paint on in Node. */
function fakeCanvas(): HTMLCanvasElement {
  const ctx = new Proxy({}, { get: () => () => {}, set: () => true });
  return {
    width: 0,
    height: 0,
    style: {},
    dataset: {},
    setAttribute() {},
    addEventListener() {},
    getContext: () => ctx,
  } as unknown as HTMLCanvasElement;
}

test("art map: under glideMs the party glides between two updates; a jump is drawn at once", () => {
  const frames: ((t: number) => void)[] = [];
  const g = globalThis as { requestAnimationFrame?: (fn: (t: number) => void) => number };
  const had = g.requestAnimationFrame;
  g.requestAnimationFrame = (fn) => frames.push(fn);
  try {
    const view = new ArtMapCanvas(fakeCanvas());
    const picture = { width: 800, height: 800 } as HTMLCanvasElement;
    let drawn: Point | null = null;
    const update = (x: number) =>
      view.update({
        areaKey: "a",
        picture,
        viewW: 200,
        viewH: 200,
        target: { x, y: 100 },
        glideMs: 100,
        overlay: (o) => void (drawn = o.target),
      });
    update(100);
    assert.equal(drawn!.x, 100);
    update(108);
    assert.equal(drawn!.x, 100, "a step starts where the party was drawn");
    const start = performance.now();
    frames.shift()!(start + 50);
    assert.ok(drawn!.x > 100 && drawn!.x < 108, `half way, drawn at ${drawn!.x}`);
    frames.shift()!(start + 200);
    assert.equal(drawn!.x, 108);
    update(108 + GLIDE_MAX + 1);
    assert.equal(drawn!.x, 108 + GLIDE_MAX + 1, "a jump (a door) is not glided");
  } finally {
    g.requestAnimationFrame = had;
  }
});
