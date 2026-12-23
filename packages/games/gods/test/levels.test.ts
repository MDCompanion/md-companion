import { pagePanels } from "../companion/pagepanels.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { opening, stretch } from "../bot/opening.ts";
import { level, matches, watch, wideView, word } from "../wideview.ts";
import { artPictureFromEvent, decodeArtMap } from "../../shared/artmap.ts";

const found = findGames().find((g) => g.known.game.id === "gods");
for (let n = 1; n <= 4; n++)
  test("Level " + n + " by buttons, with both scrolling layers, window and map", { skip: !found }, async (t) => {
    const rom = new Uint8Array(readFileSync(found!.path));
    const m = new Genesis(rom, { render: drawWide }),
      plain = new Genesis(rom, { render: drawWide });
    const rr = wideRenderer(m)!,
      base = wideRenderer(plain)!,
      view = wideView(m);
    view.viewWidth = 424;
    const observer = await pagePanels.observe!({
      rom,
      now: () => 0,
      store: {
        async get() {
          return null;
        },
        async keys() {
          return [];
        },
        async set() {},
      },
    });
    assert.equal(observer.views().level, 0);
    let previous = new Uint8Array(0);
    let maps = 0;
    const watcher = watch(m, {
      push(kind, fields, data) {
        observer.take(m.frame, m.ram, [{ kind, fields, data: Uint8Array.from(data ?? []), frame: m.frame }]);
        const pic = artPictureFromEvent({ kind, fields, data: Uint8Array.from(data ?? []), frame: m.frame });
        if (!pic) return;
        const decoded = decodeArtMap(pic.bytes)!;
        assert.equal(fields.areaKey, "gods-" + n);
        assert.equal(decoded.width, 4096);
        assert.equal(decoded.height, 1024);
        assert.ok(decoded.tileCount > 10);
        maps++;
      },
    });
    function run(count: number, b: string) {
      const mask = b ? buttonMask(b) : 0;
      m.setButtons(0, mask);
      plain.setButtons(0, mask);
      for (let i = 0; i < count; i++) {
        view.beforeFrame();
        m.runFrame();
        plain.runFrame();
        watcher.afterFrame();
        if (n === 1 && m.frame === 914) {
          previous = plain.vdp.vram.slice(0x36c * 32, 0x370 * 32);
          assert.equal(word(m.vdp.vram, 0xd006) - 128, -30);
          assert.equal(word(m.vdp.vram, 0xd004), 0x236c);
        }
        if (n === 1 && m.frame === 916) {
          assert.equal(view.extraCount, 1);
          assert.deepEqual([...view.extraEntry.slice(0, 4)], [-34, 64, 5, 0x2000]);
          assert.deepEqual(view.extraTiles.slice(0, 128), previous);
          assert.ok(rr.mapDrawn);
        }
        if (m.frame < 500) assert.equal(rr.outWidth, base.outWidth);
      }
    }
    for (const [frames, b] of opening(n)) run(frames, b);
    assert.equal(level(m.ram), n);
    assert.equal(word(m.ram, 0xef3c), 24);
    assert.ok(matches(m));
    observer.take(m.frame, m.ram, []);
    const panel = observer.views();
    assert.equal(panel.level, n);
    assert.equal(panel.lives, 2);
    assert.equal(panel.energy, 24);
    assert.deepEqual(
      [panel.x, panel.y],
      [
        [80, 968],
        [3904, 136],
        [80, 72],
        [400, 520],
      ][n - 1],
    );
    assert.ok(panel.key.startsWith("gods-" + n + "#"));
    const saved = m.snapshot();
    m.restore(saved);
    watcher.reset();
    let grown = 0,
      margin = 0;
    const steps: [number, string][] =
      n === 1
        ? [
            [250, "Right"],
            [40, "Left"],
            [140, "Up"],
            [400, "Right"],
          ]
        : [
            [100, ""],
            [80, "Right"],
            [80, "Left"],
          ];
    for (const [frames, b] of steps) {
      for (let j = 0; j < frames; j += 10) {
        view.panelsAtEdges = j % 20 === 0;
        run(10, b);
        if (!rr.mapDrawn) continue;
        grown++;
        if (rr.pixels.subarray(424 * 86 + 372, 424 * 86 + 424).some((p) => p & 0xffffff)) margin++;
        assert.equal(rr.outWidth, 424);
        for (const y of [0, 42, 90, 183, 192, 200, 218]) {
          const start = y * 424;
          for (let x = 0; x < 320; x++) {
            const hint = word(m.vdp.vram, 0xdc00) === 0xa781;
            if (n === 1 && m.frame === 910) assert.ok(hint);
            const shift = y < 192 || hint || !view.panelsAtEdges ? rr.left : x < 96 ? 0 : x >= 224 ? 104 : rr.left;
            assert.equal(rr.pixels[start + x + shift], base.pixels[y * 320 + x]);
          }
        }
      }
      assert.deepEqual(m.ram, plain.ram);
    }
    t.diagnostic(JSON.stringify({ grown, maps, margin }));
    assert.ok(grown >= 15);
    assert.ok(maps > 0);
    assert.ok(margin > 0);
    if (n === 1) {
      for (const height of [360, 400]) {
        m.restore(saved);
        plain.restore(saved);
        view.stateLoad();
        view.viewWidth = 640;
        view.viewHeight = height;
        view.panelsAtEdges = true;
        run(250, "Right");
        assert.equal(rr.outHeight, height);
        assert.equal(rr.top, height - 224);
        assert.ok(rr.mapDrawn);
        assert.ok(rr.pixels.subarray(0, rr.top * 640).some((p) => p & 0xffffff));
        assert.equal(word(m.vdp.vram, 0xdc00), 0x8781);
        for (const y of [0, 80, 191, 192, 211, 223])
          for (let x = 0; x < 320; x++) {
            const shift = y < 192 ? rr.left : x < 96 ? 0 : x >= 224 ? 320 : rr.left;
            assert.equal(rr.pixels[(rr.top + y) * 640 + x + shift], base.pixels[y * 320 + x]);
          }
        assert.deepEqual(m.ram, plain.ram);
      }
    }
    // Replay the longer route against the same wide picture with no recovered
    // sprites. Only the margins should gain pixels, never the console picture.
    m.restore(saved);
    plain.restore(saved);
    watcher.reset();
    view.stateLoad();
    const control = wideView(plain);
    plain.onExec(0x1098, () => control.stateLoad());
    view.panelsAtEdges = control.panelsAtEdges = false;
    view.viewWidth = control.viewWidth = 640;
    view.viewHeight = control.viewHeight = 360;
    let active = 0,
      changed = 0,
      frames = 0;
    for (const [count, key] of stretch(n)) {
      m.setButtons(0, buttonMask(key));
      plain.setButtons(0, buttonMask(key));
      for (let i = 0; i < count; i++) {
        frames++;
        view.beforeFrame();
        control.beforeFrame();
        m.runFrame();
        plain.runFrame();
        watcher.afterFrame();
        if (!rr.mapDrawn || !base.mapDrawn) continue;
        active++;
        if (!view.extraCount) continue;
        let different = false;
        for (let j = 0; j < view.extraCount * 4; j += 4) {
          const x = view.extraEntry[j] + rr.left,
            y = view.extraEntry[j + 1] + rr.top;
          for (let yy = Math.max(0, y); yy < Math.min(328, y + 32); yy++)
            for (let xx = Math.max(0, x); xx < Math.min(640, x + 32); xx++) {
              const at = yy * 640 + xx;
              if (rr.pixels[at] === base.pixels[at]) continue;
              assert.ok(yy < rr.top || xx < rr.left || xx >= rr.left + 320);
              different = true;
            }
        }
        if (different) changed++;
      }
    }
    assert.deepEqual(m.ram, plain.ram);
    t.diagnostic(JSON.stringify({ frames, active, changed }));
    assert.ok(active >= frames - 60);
    assert.equal(changed, [590, 166, 54, 16][n - 1]);
    observer.take(m.frame, m.ram, [
      {
        kind: "picture_view",
        frame: m.frame,
        fields: { left: String(rr.left), top: String(rr.top), width: String(rr.outWidth), height: String(rr.outHeight), aspect: "1" },
        data: new Uint8Array(),
      },
    ]);
    const later = observer.views();
    assert.equal(later.level, n);
    assert.ok(later.key.startsWith("gods-" + n + "#"));
    assert.deepEqual(
      [later.x, later.y, later.energy, later.lives],
      [
        [304, 968, 24, 1],
        [3520, 360, 24, 2],
        [304, 232, 19, 2],
        [516, 456, 22, 2],
      ][n - 1],
    );
    assert.deepEqual(later.screen, { x: word(m.ram, 0xea38) - 160, y: word(m.ram, 0xea3a) - 136, width: 640, height: 328, pixelAspect: 1 });
  });
