import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { u16 } from "../../shared/bytes.ts";
import { findGames } from "../../library.ts";
import { select, enter, advancePair } from "../bot/opening.ts";
import { pagePanels, status } from "../companion/pagepanels.ts";
import { wideView, trackRepeats, bandsMatch } from "../wideview.ts";
import { watch, facts } from "../map.ts";

const found = findGames().find((g) => g.known.game.id === "gunstar-heroes");

// Check a nontransparent pixel of a wholly offscreen sprite against the
// actual margin. Read the tile in the chip's column-first order with flips.
function visibleSprite(m: Genesis, recovered?: ReturnType<typeof wideView>) {
  const rr = wideRenderer(m)!,
    v = m.vdp,
    base = (v.reg[5] & 126) << 9;
  const t = v.vram;
  let index = 0;
  for (let i = 0; i < 80; i++) {
    const p = base + index * 8,
      x = recovered ? recovered.spriteEntry[index * 4] : u16(t, p + 6) - 128,
      y = recovered ? recovered.spriteEntry[index * 4 + 1] : u16(t, p) - 128,
      a = u16(t, p + 4),
      sz = t[p + 2];
    const width = 8 * ((sz >> 2) + 1),
      height = 8 * ((sz & 3) + 1);
    if (
      (!recovered || (recovered.spriteSet[index] === 1 && u16(t, p) === 0 && x >= 384)) &&
      y >= 24 &&
      y + height <= 224 &&
      x >= -rr.left &&
      x + width <= 320 + rr.right &&
      (x + width <= 0 || x >= 320)
    ) {
      for (let j = 0; j < height; j++)
        for (let k = 0; k < width; k++) {
          const u = a & 0x800 ? width - 1 - k : k,
            z = a & 0x1000 ? height - 1 - j : j;
          const tile = (a + (u >> 3) * (height >> 3) + (z >> 3)) & 2047;
          const colour = (t[tile * 32 + (z & 7) * 4 + ((u & 7) >> 1)] >> (u & 1 ? 0 : 4)) & 15;
          if (!colour) continue;
          const c = v.cram[((a >> 9) & 48) + colour],
            lv = rr.levels;
          const pixel = rr.pixels[(rr.top + y + j) * rr.outWidth + rr.left + x + k];
          if (c && (pixel & 0xffffff) === (lv[(c >> 1) & 7] | (lv[(c >> 5) & 7] << 8) | (lv[(c >> 9) & 7] << 16))) return true;
        }
    }
    index = t[p + 3] & 127;
    if (!index) break;
  }
  return false;
}

test("Four choices by pad, wide corners and sprites where the stage fits", { skip: !found }, async (t) => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const base = new Genesis(rom);
  select(base);
  assert.equal(status(base.ram), null);
  const s = base.snapshot();
  for (let n = 1; n <= 4; n++) {
    base.restore(s);
    enter(base, n);
    const m = new Genesis(rom, { render: drawWide }),
      p = new Genesis(rom, { render: drawWide });
    m.restore(base.snapshot());
    p.restore(base.snapshot());
    const view = wideView(m),
      rr = wideRenderer(m)!,
      pr = wideRenderer(p)!;
    view.viewWidth = 424;
    view.viewHeight = 256;
    const obs = await pagePanels.observe!({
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
    const watcher = watch(m, {
      push(kind, fields, data) {
        obs.take(m.frame, m.ram, [{ frame: m.frame, kind, fields, data: Uint8Array.from(data ?? []) }]);
      },
    });
    let wide = 0,
      sprites = 0,
      loop = 0,
      bands = 0;
    const start = status(m.ram)!;
    assert.deepEqual(start, { stage: n, vitality: n === 4 ? 80 : 100 });
    for (let i = 0; i < 480; i++) {
      view.panelsAtEdges = i < 360;
      view.beforeFrame();
      for (const machine of [m, p]) {
        machine.setButtons(0, buttonMask(["Right", "B"]));
        machine.runFrame();
      }
      watcher.afterFrame();
      if (n === 3) {
        assert.equal(rr.outWidth, 320);
        continue;
      }
      if (!rr.mapDrawn) continue;
      wide++;
      if (trackRepeats(m)) loop++;
      if (bandsMatch(m)) bands++;
      if (visibleSprite(m)) sprites++;
      if (i === 200) {
        assert.equal(view.spriteSet[0], 1);
        assert.equal(view.spriteEntry[1], -1024);
      }
      if (i === 400) assert.equal(view.spriteSet[0], 0);
      if (i % 20 === 0) {
        for (const y of [0, 8, 16, 23, 45, 168])
          for (let x = 0; x < 320; x++) {
            const moved = y < 24 && view.panelsAtEdges;
            const out = (moved ? y : y + rr.top) * 424 + x + (moved ? (x < 160 ? 0 : 104) : rr.left);
            assert.equal(rr.pixels[out], pr.pixels[320 * y + x]);
          }
      }
    }
    obs.take(m.frame, m.ram, []);
    const v = obs.views();
    t.diagnostic(JSON.stringify({ n, wide, sprites, loop, bands, player: v.player, map: v.map.on, at: v.map.at }));
    assert.deepEqual(p.ram, m.ram);
    assert.equal(v.player?.stage, n);
    assert.equal(v.map.on, n === 1 || n === 4);
    if (v.map.on) {
      assert.deepEqual([v.map.levelWidth, v.map.levelHeight], n === 1 ? [8192, 1536] : [5632, 256]);
      assert.ok(v.map.at && v.map.screen && v.map.at.x > v.map.screen.x && v.map.at.x < v.map.screen.x + 320);
      assert.ok(new Set(v.map.colours).size > 3);
    }
    if (n !== 3) {
      assert.ok(wide > 250);
      assert.ok(sprites > 0);
    }
    if (n === 2) {
      assert.ok(wide >= 410);
      assert.ok(loop > 300);
    }
    if (n === 4) {
      assert.ok(bands > 300);
      assert.ok(v.player!.vitality < start.vitality);
    }
  }
});

test("Two pads beyond stage select, including a rejoin and the sliding fortress", { skip: !found }, async (t) => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const base = new Genesis(rom, { render: drawWide });
  const plain = wideRenderer(base)!;
  // Compare like for like, as in wideview.test.ts. Wide frames draw all sprites on a line.
  plain.spriteLimit = false;
  select(base, "both");
  assert.equal(status(base.ram), null);
  const menu = base.snapshot();
  for (let n = 1; n <= 4; n++) {
    base.restore(menu);
    enter(base, n);
    const m = new Genesis(rom, { render: drawWide });
    m.restore(base.snapshot());
    const view = wideView(m),
      rr = wideRenderer(m)!;
    rr.spriteLimit = false;
    view.viewWidth = 640;
    view.viewHeight = 360;
    view.panelsAtEdges = true;
    const obs = await pagePanels.observe!({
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
    const watcher = watch(m, {
      push(kind, fields, data) {
        obs.take(m.frame, m.ram, [{ frame: m.frame, kind, fields, data: Uint8Array.from(data ?? []) }]);
      },
    });
    let wide = 0,
      far = 0,
      recovered = 0,
      split = 0,
      columns = 0;
    const duration = n === 3 ? 810 : 1600;
    for (let i = 0; i < duration; i++) {
      view.beforeFrame();
      advancePair(m, n, i);
      advancePair(base, n, i);
      watcher.afterFrame();
      if (n === 3) {
        assert.equal(rr.outWidth, 320);
        const { vsram, reg } = m.vdp;
        if (reg[11] & 4 && vsram[0] !== vsram[8]) columns++;
        if (i === 799) assert.deepEqual(status(m.ram), { stage: 3, vitality: 0, firstOut: true, second: 20 });
      }
      if (!rr.mapDrawn) continue;
      wide++;
      if (i % 40 === 0)
        for (const y of [24, 64, 151, 152, 192, 223]) {
          const start = (rr.top + y) * rr.outWidth + rr.left;
          assert.deepEqual(
            rr.pixels.subarray(start, start + 320),
            plain.pixels.subarray(y * 320, (y + 1) * 320),
            `stage ${n}, frame ${i}, row ${y}`,
          );
        }
      if (i > 480 && visibleSprite(m)) far++;
      if (n === 2 && visibleSprite(m, view)) recovered++;
      const { reg, vram } = m.vdp;
      const table = (reg[13] & 63) << 10;
      if (n === 4 && u16(vram, table) !== u16(vram, table + 27 * 32)) {
        split++;
        assert.ok(bandsMatch(m));
        assert.equal(view.tile(0, 95, 14), 0);
        assert.equal(view.tile(0, 161, 18), 0);
        const a = (reg[2] & 56) << 10;
        for (const x of [96, 136, 159]) assert.equal(view.tile(0, x, 8), u16(vram, a + 8 * 128 + (x & 63) * 2));
      }
    }
    obs.take(m.frame, m.ram, []);
    const { player, map } = obs.views();
    t.diagnostic(JSON.stringify({ n, wide, far, recovered, split, columns, player, at: map.at, screen: map.screen }));
    assert.deepEqual(m.ram, base.ram);
    const [vitality, second] = [
      [74, 97],
      [45, 55],
      [10, 10],
      [31, 64],
    ][n - 1];
    assert.deepEqual(player, { stage: n, vitality, second });
    assert.equal(map.on, n === 1 || n === 4);
    if (map.on) {
      assert.ok(map.screen && map.at);
      assert.equal(map.at.x, map.screen.x + u16(m.ram, 0xa410) - 128);
      assert.equal(map.at.y, map.screen.y + u16(m.ram, 0xa414) - 128);
    }
    if (n === 3) assert.ok(columns > 0);
    else {
      assert.ok(wide >= 1500);
      assert.ok(far > 0);
    }
    if (n === 2) assert.equal(recovered, 18);
    if (n === 4) assert.ok(split > 700);
  }
});
test("A solo start on pad two follows the active player on the map", { skip: !found }, () => {
  const m = new Genesis(new Uint8Array(readFileSync(found!.path)));
  select(m, "second");
  enter(m, 1, true);
  assert.deepEqual(status(m.ram), { stage: 1, vitality: 0, firstOut: true, second: 100 });
  assert.deepEqual(facts.ecco(m.ram), { x: 64, y: 1472, angle: 90 });
});
