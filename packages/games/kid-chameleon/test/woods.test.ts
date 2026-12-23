import { aidPlacement } from "../../../player/aid.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { u16 } from "../../shared/bytes.ts";
import { findGames } from "../../library.ts";
import { opening, play } from "../bot/opening.ts";
import { pagePanels, status } from "../companion/pagepanels.ts";
import { wideView, contradictions } from "../wideview.ts";
import { watch } from "../map.ts";

const found = findGames().find((g) => g.known.game.id === "kid-chameleon");

// Check a nontransparent pixel of a wholly offscreen sprite against the
// actual margin. Read the tile in the chip's column-first order with flips.
function visibleSprite(m: Genesis) {
  const rr = wideRenderer(m)!,
    v = m.vdp,
    base = (v.reg[5] & 126) << 9;
  const t = v.vram;
  let index = 0;
  for (let i = 0; i < 80; i++) {
    const p = base + index * 8,
      x = u16(t, p + 6) - 128,
      y = u16(t, p) - 128,
      a = u16(t, p + 4),
      sz = t[p + 2];
    const width = 8 * ((sz >> 2) + 1),
      height = 8 * ((sz & 3) + 1);
    if (y >= 24 && y + height <= 224 && x >= -rr.left && x + width <= 320 + rr.right && (x + width <= 0 || x >= 320)) {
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

// Check opaque pixels in the new position against the console's original
// sprite. The console background under the transparent ones is different.
function counters(m: Genesis, p: Genesis, view: ReturnType<typeof wideView>, count: number) {
  const r = wideRenderer(m)!,
    plain = wideRenderer(p)!,
    t = m.vdp.vram,
    base = (m.vdp.reg[5] & 126) << 9;
  assert.equal(view.spriteSet.filter((n) => n === 2).length, count);
  let compared = 0;
  for (let i = 0; i < count; i++) {
    const at = base + i * 8,
      x = u16(t, at + 6) - 128,
      y = u16(t, at) - 128;
    const a = u16(t, at + 4),
      size = t[at + 2],
      w = ((size >> 2) + 1) * 8,
      h = ((size & 3) + 1) * 8;
    const nx = view.spriteEntry[i * 4] + r.left,
      ny = view.spriteEntry[i * 4 + 1] + r.top;
    assert.equal(nx, x + (x < 160 ? 5 : 99));
    assert.equal(ny, y + 2);
    for (let j = 0; j < h; j++)
      for (let k = 0; k < w; k++) {
        const tile = (a + (k >> 3) * (h >> 3) + (j >> 3)) & 2047;
        if (!((t[tile * 32 + (j & 7) * 4 + ((k & 7) >> 1)] >> (k & 1 ? 0 : 4)) & 15)) continue;
        assert.equal(r.pixels[(ny + j) * r.outWidth + nx + k], plain.pixels[(y + j) * 320 + x + k]);
        compared++;
      }
  }
  assert.ok(compared > 100);
}

test("Two flags and the mountain entrance with the default pad", { skip: !found }, async (t) => {
  const rom = new Uint8Array(readFileSync(found!.path)),
    base = new Genesis(rom);
  assert.equal(status(base.ram), null);
  play(base, opening.woods);
  const m = new Genesis(rom, { render: drawWide }),
    p = new Genesis(rom, { render: drawWide });
  m.restore(base.snapshot());
  p.restore(base.snapshot());
  const rr = wideRenderer(m)!,
    pr = wideRenderer(p)!,
    view = wideView(m);
  rr.spriteLimit = false;
  pr.spriteLimit = false;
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
  assert.equal(view.aidOn, false);
  assert.deepEqual(view.pointer(), []);
  const wide = [0, 0, 0],
    sprites = [0, 0, 0];
  const levels = [
    [3200, 448, 3152, 176],
    [2560, 672, 2512, 208],
    [960, 1792, 912, 144],
  ];
  let level = 0,
    wall = "";
  for (const [name, steps] of Object.entries(opening)) {
    if (name === "woods") continue;
    if (name === "well" || name === "highwater") {
      // The tally parks its counters just outside the console. It must shrink.
      base.restore(m.snapshot());
      play(m, [[240]], () => {
        view.beforeFrame();
        m.runFrame();
      });
      assert.equal(rr.outWidth, 320);
      play(base, [steps[0]]);
      assert.equal(status(base.ram), null);
      m.restore(base.snapshot());
      p.restore(base.snapshot());
      level++;
      const enter = steps.slice(1);
      play(m, enter, () => {
        view.beforeFrame();
        m.runFrame();
        watcher.afterFrame();
      });
      play(p, enter);
      if (name === "highwater") base.restore(m.snapshot());
    } else {
      view.panelsAtEdges = name !== "bridge";
      play(m, steps, () => {
        view.beforeFrame();
        m.runFrame();
        watcher.afterFrame();
        if (name === "cleared" || name === "bridge") assert.ok(rr.mapDrawn, "view shrank during " + name);
        if (!rr.mapDrawn) return;
        wide[level]++;
        if (visibleSprite(m)) sprites[level]++;
      });
      play(p, steps);
    }
    assert.deepEqual(m.ram, p.ram);
    obs.take(m.frame, m.ram, []);
    const { player, map } = obs.views();
    assert.ok(player);
    assert.equal(player.lives, 3);
    const [width, height, flagX, flagY] = levels[level];
    if (["slope", "bridge", "cave", "wall", "cleared", "surface", "berzerker", "passage"].includes(name)) {
      assert.equal(map.on, true, name);
      assert.deepEqual([map.levelWidth, map.levelHeight], [width, height]);
      assert.ok(map.at && map.screen && map.at.x >= map.screen.x && map.at.x <= map.screen.x + 320);
      assert.ok(new Set(map.colours).size > 3);
      assert.equal(contradictions(m), 0);
      // Inspect the optional overlay between inputs. Never play a frame with it on.
      view.aidOn = true;
      assert.deepEqual(view.pointer(), [{ x: flagX - map.screen.x + rr.left, y: flagY - map.screen.y + rr.top, kind: "exit" }]);
      const mark = aidPlacement(rr.outWidth, rr.outHeight, view.pointer())[0];
      assert.equal(mark.inside, false);
      if (name === "slope") assert.equal(mark.x, 415);
      view.aidOn = false;
      assert.equal(rr.outWidth, 424, name);
      if (name === "bridge") {
        assert.equal(view.spriteSet.some(Boolean), false);
      } else counters(m, p, view, player.form === "No helmet" ? 11 : 12);
    }
    switch (name) {
      case "slope":
        assert.equal(m.vdp.reg[2], 0);
        assert.equal(m.vdp.reg[13], 5);
        assert.equal(view.tile(0, -1, 0), view.tile(1, 0, 0));
        assert.equal(player.time, "2:53");
        assert.match(player.goal, /slopes/);
        break;
      case "firstFlag":
      case "secondFlag":
        view.aidOn = true;
        assert.equal(aidPlacement(rr.outWidth, rr.outHeight, view.pointer())[0].inside, true);
        view.aidOn = false;
        assert.ok(Math.abs(flagX - u16(m.ram, 0xfa2c)) < 16);
        break;
      case "well":
        assert.match(player.goal, /well/);
        break;
      case "cave":
        assert.equal(player.form, "Red Stealth");
        assert.equal(player.hp, 3);
        assert.match(player.goal, /cave/);
        break;
      case "wall":
        assert.equal(player.hp, 1);
        assert.match(player.goal, /ceiling/);
        wall = map.colours;
        break;
      case "cleared":
        assert.notEqual(map.colours, wall);
        break;
      case "pad":
        assert.match(player.goal, /pad/);
        break;
      case "surface":
        assert.equal(map.at?.x, 448);
        assert.equal(map.at?.y, 143);
        assert.match(player.goal, /woods/);
        break;
      case "highwater":
        assert.match(player.goal, /prize/);
        break;
      case "berzerker":
        assert.equal(player.form, "Berzerker");
        assert.equal(player.hp, 3);
        assert.match(player.goal, /Run/);
        break;
      case "passage":
        assert.equal(map.at?.x, 417);
        assert.equal(player.goal, "");
        break;
    }
  }
  t.diagnostic(JSON.stringify({ wide, sprites }));
  assert.ok(wide[0] > 1200 && wide[1] > 2900 && wide[2] > 300);
  assert.ok(sprites.every((n) => n > 0));
  // A separate pair of jumps in the first room picks up a diamond.
  play(base, [[27, "B"], [18], [30, "B"], [60]]);
  assert.equal(status(base.ram)?.diamonds, 1);
});

import { decodeState } from "../../../machine/src/state.ts";
import { localPath } from "../../shared/localdata.ts";
import { existsSync } from "node:fs";
import { warp } from "../bot/opening.ts";

const surface = localPath("states/kid-chameleon/surface.state");
test("The prize block warp reaches Plethora with the default controls", { skip: !found || !existsSync(surface) }, async () => {
  const rom = readFileSync(found!.path),
    m = new Genesis(rom, { render: drawWide });
  m.restore(decodeState(readFileSync(surface)) as ReturnType<Genesis["snapshot"]>);
  play(m, warp);
  assert.equal(u16(m.ram, 0xfc44), 51);
  const rules = wideView(m),
    rr = wideRenderer(m)!;
  rules.viewWidth = 424;
  rules.viewHeight = 256;
  rules.panelsAtEdges = true;
  const obs = await pagePanels.observe!({
    rom,
    now: Date.now,
    store: { get: async () => null, set: async () => {}, keys: async () => [] },
  });
  const watcher = watch(m, {
    push: (kind, fields, data) => obs.take(m.frame, m.ram, [{ frame: m.frame, kind, fields, data: Uint8Array.from(data ?? []) }]),
  });
  let wide = 0,
    sprites = 0;
  play(m, [[160]], () => {
    rules.beforeFrame();
    m.runFrame();
    watcher.afterFrame();
    if (rr.mapDrawn) {
      wide++;
      if (visibleSprite(m)) sprites++;
    }
  });
  obs.take(m.frame, m.ram, []);
  const { player, map } = obs.views();
  console.log("Plethora", player, map.on, map.levelWidth, map.levelHeight, wide, sprites);
  assert.ok(player && map.on);
  assert.equal(player.name, "Plethora");
  assert.match(player.goal, /boss.*lower left/);
  assert.equal(player.lives, 3);
  assert.deepEqual([map.levelWidth, map.levelHeight], [640, 448]);
  assert.equal(contradictions(m), 0);
  assert.ok(wide > 0);
  assert.deepEqual(rules.pointer(), []);
  rules.aidOn = true;
  assert.deepEqual(rules.pointer(), [{ x: 48 - map.screen!.x + rr.left, y: 384 - map.screen!.y + rr.top, kind: "exit" }]);
  rules.aidOn = false;
});
