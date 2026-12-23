// The player's picture filters and screen effects (filters.ts): the menu's choices, what is
// left without WebGL, where the picture goes, and the shader source. The shaders themselves can
// only be compiled in a browser; here their assembly is checked.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EFFECT_DEFAULT,
  EFFECTS,
  FILTER_DEFAULT,
  FILTERS,
  STRENGTH_DEFAULT,
  STRENGTHS,
  UNIFORMS,
  effectChoices,
  effectHint,
  effectiveEffect,
  effectiveFilter,
  filterChoices,
  filterHint,
  fragmentSource,
  pixelAspect,
  placePicture,
  SHAPES,
  SHAPE_DEFAULT,
  TV_FILTER_DEFAULT,
  smoothSampling,
  strengthAmount,
  turn,
  vertexSource,
  xbrCells,
} from "../filters.ts";

const values = (choices: { value: string }[]) => choices.map((c) => c.value);

test("nothing is switched on by default: Sharp, no effect, and these are the first choices", () => {
  assert.equal(FILTER_DEFAULT, "sharp");
  assert.equal(FILTERS[0].value, FILTER_DEFAULT);
  assert.equal(EFFECT_DEFAULT, "none");
  assert.equal(EFFECTS[0].value, EFFECT_DEFAULT);
  assert.equal(STRENGTHS[0].value, STRENGTH_DEFAULT);
  assert.deepEqual(values(FILTERS), ["sharp", "sharp-bilinear", "bilinear", "scale2x", "xbr"]);
  assert.deepEqual(values(EFFECTS), ["none", "scanlines", "crt"]);
  assert.ok(strengthAmount("strong") > strengthAmount("light"));
});

test("without WebGL only what CSS can do is offered, and other choices are drawn as the nearest it can", () => {
  assert.deepEqual(values(filterChoices("gl")), values(FILTERS));
  assert.deepEqual(values(filterChoices("css")), ["sharp", "bilinear"]);
  assert.deepEqual(values(effectChoices("gl")), values(EFFECTS));
  assert.deepEqual(values(effectChoices("css")), ["none"]);
  for (const f of values(FILTERS)) assert.equal(effectiveFilter(f, "gl"), f);
  assert.equal(effectiveFilter("sharp-bilinear", "css"), "bilinear");
  assert.equal(effectiveFilter("xbr", "css"), "sharp");
  assert.equal(effectiveFilter("scale2x", "css"), "sharp");
  assert.equal(effectiveFilter("nonsense", "gl"), "sharp");
  assert.equal(effectiveEffect("crt", "css"), "none");
  assert.equal(effectiveEffect("crt", "gl"), "crt");
  assert.equal(effectiveEffect("nonsense", "gl"), "none");
  // every value the CSS path can end up with is one it offers
  for (const f of values(FILTERS)) assert.ok(values(filterChoices("css")).includes(effectiveFilter(f, "css")));
});

test("every choice has a one-line hint, and without WebGL the hint says what is missing", () => {
  for (const f of values(FILTERS)) {
    const hint = filterHint(f, "gl");
    assert.ok(hint.length > 20 && !hint.includes("\n"), f);
  }
  for (const e of values(EFFECTS)) assert.ok(effectHint(e).length > 10, e);
  assert.match(filterHint("xbr", "css"), /^Sharp: .*Without WebGL only Sharp and Bilinear/);
});

/** A plain fit rule, written out here as the reference. */
function oldFit(stageW: number, stageH: number, w: number, h: number, scaling: string, chosen: number): [number, number] {
  const ratio = Math.min(stageW / w, stageH / h);
  const k = chosen || (scaling === "whole" ? Math.max(1, Math.floor(ratio)) : Math.max(0.25, ratio));
  return [Math.floor(w * k), Math.floor(h * k)];
}

test("at 100% the picture is placed exactly as before, for every scaling and size", () => {
  const sizes: [number, number][] = [
    [320, 224],
    [640, 360],
    [426, 240],
    [960, 540],
    [1920, 1080],
  ];
  const stages: [number, number][] = [
    [1280, 720],
    [1920, 1080],
    [2560, 1440],
    [800, 1000],
    [300, 200],
  ];
  for (const [w, h] of sizes) {
    for (const [sw, sh] of stages) {
      for (const scaling of ["fit", "whole"]) {
        for (const chosen of [0, 2, 3]) {
          const p = placePicture({ stageWidth: sw, stageHeight: sh, srcWidth: w, srcHeight: h, dpr: 1, scaling, chosenZoom: chosen });
          const [cw, ch] = oldFit(sw, sh, w, h, scaling, chosen);
          assert.deepEqual([p.cssWidth, p.cssHeight], [cw, ch], `${w}x${h} in ${sw}x${sh}, ${scaling}, zoom ${chosen}`);
          // and the drawing surface is one screen pixel per CSS pixel
          assert.deepEqual([p.deviceWidth, p.deviceHeight], [cw, ch]);
        }
      }
    }
  }
});

test("on a screen at 125% or 150%, Whole pixels means whole screen pixels", () => {
  // 1536 x 864 CSS pixels is a 1920 x 1080 screen at 125%
  const p = placePicture({ stageWidth: 1536, stageHeight: 864, srcWidth: 320, srcHeight: 224, dpr: 1.25, scaling: "whole", chosenZoom: 0 });
  assert.deepEqual([p.deviceWidth, p.deviceHeight], [320 * 4, 224 * 4]); // 1080 / 224 = 4.8 -> 4
  assert.equal(p.cssWidth * 1.25, p.deviceWidth);
  const q = placePicture({ stageWidth: 1280, stageHeight: 720, srcWidth: 427, srcHeight: 240, dpr: 1.5, scaling: "whole", chosenZoom: 0 });
  assert.deepEqual([q.deviceWidth, q.deviceHeight], [427 * 4, 240 * 4]); // 1080 / 240 = 4.5 -> 4
  // Fit fills the space; its surface is the CSS size in screen pixels
  const r = placePicture({ stageWidth: 1536, stageHeight: 864, srcWidth: 320, srcHeight: 224, dpr: 1.25, scaling: "fit", chosenZoom: 0 });
  assert.equal(r.cssHeight, 864);
  assert.equal(r.deviceHeight, 1080);
  // never smaller than one screen pixel per game pixel
  const s = placePicture({ stageWidth: 100, stageHeight: 100, srcWidth: 320, srcHeight: 224, dpr: 2, scaling: "whole", chosenZoom: 0 });
  assert.deepEqual([s.deviceWidth, s.deviceHeight], [320, 224]);
});

test("pixels have their television shape unless Square pixels is chosen: wider in the 256 mode, narrower in the 320 mode", () => {
  assert.equal(SHAPE_DEFAULT, "tv");
  assert.equal(SHAPES[0].value, SHAPE_DEFAULT);
  assert.equal(pixelAspect("square", 256), 1);
  assert.equal(pixelAspect("square", 320), 1);
  assert.equal(pixelAspect("tv", 256), 8 / 7);
  assert.equal(pixelAspect("tv", 320), 32 / 35);
  // Both modes fill the same width of a television: 256 wide pixels, or 320 narrow ones.
  assert.ok(Math.abs(256 * pixelAspect("tv", 256) - 320 * pixelAspect("tv", 320)) < 1e-9);
  // and that picture is very nearly 4 by 3
  assert.ok(Math.abs((256 * pixelAspect("tv", 256)) / 224 - 4 / 3) < 0.03);
  // The filter a first visit gets with that shape is one of the filters, and a smooth one.
  assert.ok(FILTERS.some((f) => f.value === TV_FILTER_DEFAULT));
  assert.equal(smoothSampling(TV_FILTER_DEFAULT), true);
});

test("a picture of pixels that are not square is placed by its shown width, and its rows stay whole", () => {
  const tv = pixelAspect("tv", 256);
  // Fit: 1080 rows high, 256 * 8/7 * (1080 / 224) wide.
  const fit = placePicture({
    stageWidth: 1920,
    stageHeight: 1080,
    srcWidth: 256,
    srcHeight: 224,
    dpr: 1,
    scaling: "fit",
    chosenZoom: 0,
    pixelAspect: tv,
  });
  assert.equal(fit.cssHeight, 1080);
  assert.equal(fit.cssWidth, Math.floor((256 * 8 * 1080) / (7 * 224)));
  assert.ok(Math.abs(fit.cssWidth / fit.cssHeight - (256 * 8) / (7 * 224)) < 0.002);
  // Whole pixels: every row is 4 screen pixels; the width follows the shape.
  const whole = placePicture({
    stageWidth: 1920,
    stageHeight: 1080,
    srcWidth: 256,
    srcHeight: 224,
    dpr: 1,
    scaling: "whole",
    chosenZoom: 0,
    pixelAspect: tv,
  });
  assert.equal(whole.deviceHeight, 224 * 4);
  assert.equal(whole.deviceWidth, Math.round((256 * 4 * 8) / 7));
  // A narrow space limits by width.
  const narrow = placePicture({
    stageWidth: 600,
    stageHeight: 1080,
    srcWidth: 256,
    srcHeight: 224,
    dpr: 1,
    scaling: "fit",
    chosenZoom: 0,
    pixelAspect: tv,
  });
  assert.ok(narrow.cssWidth <= 600 && narrow.cssWidth >= 598);
  // Square pixels: both sides are the same whole multiple.
  const square = placePicture({
    stageWidth: 1920,
    stageHeight: 1080,
    srcWidth: 256,
    srcHeight: 224,
    dpr: 1,
    scaling: "whole",
    chosenZoom: 0,
    pixelAspect: 1,
  });
  assert.deepEqual([square.deviceWidth, square.deviceHeight], [256 * 4, 224 * 4]);
});

test("only the smooth filters ask the hardware to sample smoothly", () => {
  assert.deepEqual(values(FILTERS).filter(smoothSampling), ["sharp-bilinear", "bilinear"]);
});

test("the xBR rule reads the 5 by 5 pixels round E without its corners, turned for each corner", () => {
  assert.deepEqual(turn([1, 1], 1), [-1, 1]);
  assert.deepEqual(turn([1, 1], 2), [-1, -1]);
  assert.deepEqual(turn([1, 1], 3), [1, -1]);
  assert.deepEqual(turn([2, 1], 4), [2, 1]);
  const cells = xbrCells();
  assert.equal(cells.length, 21);
  for (const [x, y] of cells) assert.ok(Math.abs(x) <= 2 && Math.abs(y) <= 2 && !(Math.abs(x) === 2 && Math.abs(y) === 2));
});

test("a shader is put together for every filter and effect, in both GLSL versions", () => {
  const seen = new Set<string>();
  for (const gl2 of [true, false]) {
    const vs = vertexSource(gl2);
    assert.equal(vs.startsWith("#version 300 es\n"), gl2);
    for (const f of values(FILTERS)) {
      for (const e of values(EFFECTS)) {
        const src = fragmentSource(f, e, gl2);
        const where = `${f} + ${e}, ${gl2 ? "WebGL2" : "WebGL1"}`;
        assert.equal(src.startsWith("#version 300 es\n"), gl2, where);
        if (!gl2) {
          assert.ok(!/\btexture\(|\bin vec2|\bout vec4/.test(src), `${where}: GLSL 3 syntax in a WebGL1 shader`);
          assert.ok(src.includes("gl_FragColor"), where);
        }
        // balanced braces and brackets, one main, one picture() and one effect()
        assert.equal((src.match(/\{/g) ?? []).length, (src.match(/\}/g) ?? []).length, where);
        assert.equal((src.match(/\(/g) ?? []).length, (src.match(/\)/g) ?? []).length, where);
        assert.equal((src.match(/void main\(\)/g) ?? []).length, 1, where);
        assert.equal((src.match(/vec3 picture\(vec2 t\)/g) ?? []).length, 1, where);
        assert.equal((src.match(/vec3 effect\(vec3 c, vec2 t\)/g) ?? []).length, 1, where);
        for (const u of UNIFORMS) assert.ok(src.includes(`uniform `) && src.includes(` ${u};`), `${where}: ${u}`);
        // GLSL ES 1.00 has no backslash in its character set, not even in comments
        assert.ok(!src.includes("\\"), where);
        seen.add(src);
      }
    }
  }
  // each combination is its own program
  assert.equal(seen.size, 2 * FILTERS.length * EFFECTS.length);
  assert.equal((fragmentSource("xbr", "none", true).match(/a = corner\(/g) ?? []).length, 4);
  // Sharp picks the game pixel under the centre by hand, not through the sampler's rounding
  assert.match(fragmentSource("sharp", "none", true), /vec3 picture\(vec2 t\) \{ return px\(floor\(t\)\); \}/);
});
