import { test } from "node:test";
import { farPixels } from "../tools/farpixels.ts";
import { bridge } from "../bot/stages.ts";
import assert from "node:assert/strict";
import { join } from "node:path";
import { localPath } from "../../shared/localdata.ts";
import { decodeState } from "../../../machine/src/state.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { tabLayout } from "../../../standalone/overlayer.ts";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { buttons, opening } from "../opening.ts";
import { SHORT_OPENING } from "../houserules.ts";
import { status, enemyMeter } from "../status.ts";
import { pagePanels, rows } from "../companion/pagepanels.ts";
import { titleFont, windowStyle } from "../gamestyle.ts";
import { GAME_STYLE_EVENT } from "../../shared/gamestyle.ts";
import { wideView, placeStatus, playCamera, cameraRange } from "../wideview.ts";
import { patchFits, patchesOverlap } from "../../../machine/src/patch.ts";

const found = findGames().find((g) => g.known.game.id === "castlevania-bloodlines");
const rom = found ? new Uint8Array(readFileSync(found.path)) : null;
const skip = !rom && "no US cartridge";
const word = (r: Uint8Array, a: number) => r[a] * 256 + r[a + 1];

test("window groups keep their outside and centre anchors, including odd widths", () => {
  for (const width of [321, 398, 427, 480]) {
    const left = Math.ceil((width - 320) / 2);
    const line = new Uint32Array(width);
    const original = Uint32Array.from({ length: 320 }, (_, i) => i + 1);
    line.set(original, left);
    placeStatus(line, 0, width, left, false);
    assert.deepEqual(line.slice(left, left + 320), original);
    placeStatus(line, 0, width, left, true);
    const inset = Math.round(width / 20),
      icon = Math.round((width * 168) / 320) - 16;
    assert.deepEqual(line.slice(inset, inset + 128), original.slice(16, 144));
    assert.deepEqual(line.slice(icon, icon + 32), original.slice(152, 184));
    const end = width - Math.round((width * 104) / 320);
    assert.deepEqual(line.slice(end - 16, end), original.slice(200, 216));
    assert.deepEqual(line.slice(width - inset - 80, width - inset), original.slice(224, 304));
    assert.equal(line[width - 1], 320);
  }
});

test("the panel reads both gauges, decimal counters and two-digit areas", () => {
  const r = new Uint8Array(65536);
  const v = new Uint8Array(65536);
  assert.equal(status(r).on, false);
  const put = (at: number, value: number) => {
    r[at] = value >> 8;
    r[at + 1] = value;
  };
  put(0x90d0, 4);
  put(0x90ec, 4);
  put(0xfa4e, 0x8506);
  put(0xfa50, 0x851e);
  put(0xfa52, 0x8502);
  put(0xfa54, 0x8502);
  put(0x9c10, 41);
  put(0xfb08, 1);
  put(0xfb06, 1234);
  r[0xfb0e] = 0x25;
  r[0xfb2f] = 0x03;
  r[0x9c1f] = 2;
  for (let i = 0; i < 10; i++) {
    v[0xb190 + 2 * i] = 0x85;
    v[0xb191 + 2 * i] = i < 3 ? 0x1a : i === 3 ? 0x1b : 0x1c;
  }
  const view = status(r, enemyMeter(v));
  assert.ok(view.on);
  assert.equal(view.character, "Eric Lecarde");
  assert.deepEqual(rows(view), [
    ["Stage", "5-11"],
    ["Health", "41 / 80", 11],
    ["Enemy", "7 / 20", 7],
    ["Special", "Axe"],
    ["Jewels", "25"],
    ["Lives", "3"],
    ["Score", "12340"],
  ]);
  assert.ok(pagePanels.margin && pagePanels.oneScreenTabs && pagePanels.dress);
  assert.equal(pagePanels.displaySettings![0].normal, "game");
});

test("hold the menu alphabet until the status frame appears, reject empty letters and fades", () => {
  const m = new Genesis(new Uint8Array(65536));
  const { vram: v, cram, reg } = m.vdp;
  assert.equal(titleFont(v), null);
  for (let i = 1; i <= 36; i++) v[i * 32] = 0xd0;
  const font = titleFont(v)!;
  v.fill(0);
  reg[18] = 4;
  reg[3] = 44;
  reg[12] = 129;
  v[0xb001] = 31;
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++) {
      const at = 0xb026 + y * 128 + x * 2;
      v[at] = 5;
      v[at + 1] = x === 0 || x === 3 ? (y === 0 || y === 3 ? 34 : 36) : y === 0 || y === 3 ? 35 : 0;
    }
  assert.equal(windowStyle(m.vdp, font), null);
  cram[13] = 0xeee;
  assert.ok(windowStyle(m.vdp, font));
  assert.equal(v[32], 0);
});

test("a new game skips only the stage intro with the fourth Tweak, and keeps the checksum", { skip, timeout: 90000 }, () => {
  const rules = game.houseRules!;
  assert.deepEqual(
    rules.map((r) => r.id),
    ["health", "lives", "jewels", "opening"],
  );
  const plain = new Genesis(rom!);
  const quick = new Genesis(rom!);
  const patch = SHORT_OPENING.patch;
  assert.ok(patchFits(quick.rom, patch));
  for (const rule of rules.slice(0, 3)) assert.equal(patchesOverlap(rule.patch, patch), false);
  const changed = rom!.slice();
  changed[0xc3e2] ^= 1;
  assert.ok(!patchFits(changed, patch));
  quick.applyPatch(patch);
  let delta = 0;
  for (let i = 512; i < rom!.length; i += 2) delta += word(quick.rom, i) - word(plain.rom, i);
  assert.equal(delta & 65535, 0);
  function firstPlay(m: Genesis) {
    for (const b of buttons(opening(1))) {
      m.setButtons(0, b);
      m.runFrame();
      if (status(m.ram).on && word(m.ram, 0x9c10) === 80) return m.frame;
    }
    return -1;
  }
  assert.equal(firstPlay(plain), 2958);
  assert.equal(firstPlay(quick), 2168);
  assert.deepEqual(status(quick.ram), status(plain.ram));
});

test("buttons reach every stage with no patches, the live window, two kinds of fixed backdrop and the banded opening of stage six", {
  skip,
  timeout: 180000,
}, () => {
  for (let n = 1; n <= 6; n++) {
    const m = new Genesis(rom!, { render: drawWide });
    const rules = wideView(m);
    const rt = m.renderer!;
    rules.viewWidth = 640;
    const panel = pagePanels.open!({ rom, kept: {}, keep() {} });
    const watcher = game.watch!(m, {
      push(kind, fields) {
        panel.event!({ frame: m.frame, kind, fields, data: new Uint8Array() });
      },
    });
    function frame(mask: number) {
      rules.beforeFrame();
      m.setButtons(0, mask);
      m.runFrame();
      watcher.afterFrame();
    }
    for (const mask of buttons(opening(n))) {
      frame(mask);
      if (m.frame === 800) {
        assert.ok(!status(m.ram).on);
        assert.equal(rt.outWidth, 256);
      }
    }
    assert.deepEqual(m.patchIds(), []);
    const s = panel.observe(m.ram);
    assert.ok(s.on && s.gameStyle);
    assert.deepEqual(
      [s.character, s.stage, s.area, s.health, s.jewels, s.enemy],
      [n === 1 ? "John Morris" : "Eric Lecarde", n, 1, 80, 0, 0],
    );
    const plain = new Genesis(rom!, { render: true });
    plain.restore(m.snapshot());
    const dir = buttonMask("Right");
    let wide = 0,
      left = 0,
      right = 0,
      wrapped = 0,
      columns = 0,
      back = false;
    const ahead = new Map<number, number[]>();
    let old = playCamera(m);
    const turn = n === 2 ? 145 : n === 1 ? 620 : 420;
    for (let f = 0; f < turn + 170; f++) {
      const key = f < turn ? dir : buttonMask("Left");
      rules.panelsAtEdges = f % 4 !== 0;
      frame(key);
      plain.setButtons(0, key);
      plain.runFrame();
      if (rt.outWidth === 320) continue;
      assert.equal(rt.outWidth, 480);
      wide++;
      const x = playCamera(m);
      if (x < old && x >= 0) back = true;
      old = x;
      const [first, last] = cameraRange(m);
      const middle = plain.renderer!.pixels;
      if (f % 23 === 0) {
        assert.deepEqual(m.ram, plain.ram);
        for (let y = rules.panelsAtEdges ? 32 : 0; y < 224; y++) {
          const a = 480 * y + 80;
          assert.ok(
            // Stage 6's opening hides its first 16 columns behind sprites; the wide view shows the plane there.
            rt.pixels.subarray(a, a + 320).every((p, k) => p === middle[y * 320 + k] || (n === 6 && y >= 32 && k < 16)),
            "stage " + n + " frame " + f + " line " + y,
          );
        }
        if (rules.panelsAtEdges) {
          for (let y = 0; y < 32; y++) {
            const start = y * 480;
            assert.deepEqual(rt.pixels.slice(start + 24, start + 152), middle.slice(y * 320 + 16, y * 320 + 144));
            assert.deepEqual(rt.pixels.slice(start + 236, start + 268), middle.slice(y * 320 + 152, y * 320 + 184));
            assert.deepEqual(rt.pixels.slice(start + 308, start + 324), middle.slice(y * 320 + 200, y * 320 + 216));
            if (y >= 24) assert.deepEqual(rt.pixels.slice(start + 388, start + 444), middle.slice(y * 320 + 240, y * 320 + 296));
            else assert.deepEqual(rt.pixels.slice(start + 376, start + 456), middle.slice(y * 320 + 224, y * 320 + 304));
          }
        }
      }
      // The stage 1 candle does not exist at the far side of the margin.
      // The game makes it with centre x=351, then uploads its two pieces.
      if (n === 1 && f === 138) assert.equal(word(m.ram, 0xbe00), 0);
      if (n === 1 && f === 139) assert.equal(word(m.ram, 0xbe18), 351);
      if (n === 1 && f >= 140 && f <= 163) {
        const base = (m.vdp.reg[5] & 126) << 9;
        const v = m.vdp.vram;
        const candle = Array.from({ length: 80 }, (_, i) => base + 8 * i).find((a) => word(v, a + 4) === 0x142 && word(v, a) === 128 + 75);
        assert.ok(candle && Math.abs(word(v, candle + 6) - 128 - (432 - 8 - x)) <= 2);
      }
      // The builder writes x=514 as 2. The chip gets that list one frame later.
      if (n === 5 && f === 297) {
        assert.equal(word(m.ram, 0xeeb0 + 86), 2);
        assert.equal(word(m.vdp.vram, ((m.vdp.reg[5] & 126) << 9) + 86), 421);
      }
      if (n === 5 && f === 298) {
        assert.equal(rules.spriteSet[10], 1);
        assert.equal(rules.spriteEntry[40], 386);
        assert.equal(word(m.vdp.vram, ((m.vdp.reg[5] & 126) << 9) + 86), 2);
      }
      const far = farPixels(m, rules);
      left += far.left;
      right += far.right;
      wrapped += far.wrapped;
      if (x === first) assert.ok(rt.pixels.slice(480 * 120, 480 * 120 + 80).every((p) => p === 0xff000000));
      if (x === last) assert.ok(rt.pixels.slice(480 * 120 + 400, 480 * 121).every((p) => p === 0xff000000));
      if (f === 100 && (n === 3 || n === 4)) {
        for (const [to, from] of [
          [-1, 0],
          [43, 36],
        ])
          assert.equal(rules.tile(1, to, 41), rules.tile(1, from, 41) ^ 0x800);
      }
      // The farthest whole column on plane A against its first appearance
      // on the console. Keep the original row numbers through vertical motion.
      if (x >= 0 && f < turn) {
        const edge = (x + 319) >> 3;
        const seen = ahead.get(edge);
        if (seen) {
          for (let row = 0; row < 64; row++) {
            // The three cells in column 82 animate together as the
            // camera passes. Check both frames of the animation explicitly.
            const animated = n === 1 && edge === 82 && row >= 36 && row <= 38;
            if (animated) assert.equal(seen[row], 0x64a0 + row - 36);
            assert.equal(
              rules.tile(0, edge, row),
              animated ? 0x64a3 + row - 36 : seen[row],
              "stage " + n + " column " + edge + " row " + row,
            );
          }
          ahead.delete(edge);
          columns++;
        }
        if (!ahead.has(edge + 10) && (edge + 10) * 8 < last + 320)
          ahead.set(
            edge + 10,
            Array.from({ length: 64 }, (_, y) => rules.tile(0, edge + 10, y)),
          );
      }
    }
    console.log({ stage: n, wide, columns, left, right, wrapped, back });
    assert.deepEqual(m.ram, plain.ram);
    assert.ok(wide > 100);
    assert.ok(columns > 0);
    assert.ok(right > 0 && left > 0);
    if (n === 5) assert.ok(wrapped > 0);
    assert.ok(back);
    // A load from another frame must drop old unmasked sprite positions.
    m.restore(plain.snapshot());
    rules.stateLoad();
    assert.ok(rules.ready());
    assert.ok(rules.spriteSet.every((slot) => slot === 0));
    rules.forceConsole = true;
    frame(0);
    assert.equal(rt.outWidth, 320);
  }
});

test("attacking through the first transition changes the displayed score, health, area and jewels", { skip, timeout: 60000 }, () => {
  const m = new Genesis(rom!);
  for (const key of buttons(opening(1))) {
    m.setButtons(0, key);
    m.runFrame();
  }
  for (let f = 0; f <= 1970; f++) {
    m.setButtons(0, buttonMask("Right") | (f % 55 < 4 ? buttonMask("A") : 0));
    m.runFrame();
  }
  const s = status(m.ram);
  assert.ok(s.on);
  assert.deepEqual([s.stage, s.area, s.health, s.jewels, s.score, s.lives], [1, 2, 48, 4, 100, 2]);
  const v = m.vdp.vram;
  const digits = (at: number, n: number) => {
    let value = 0;
    for (let i = 0; i < n; i++) value = value * 10 + Math.max(0, word(v, at + 2 * i) - 0x8501);
    return value;
  };
  assert.equal(digits(0xb090, 8), s.score);
  assert.equal(digits(0xb1b2, 2), s.jewels);
  assert.equal(digits(0xb1c6, 2), s.lives);
  assert.equal(digits(0xb0c8, 2), s.area);
});

test("a changed sprite writer keeps the console picture", { skip }, () => {
  for (const at of [0x31f24, 0x31ff4, 0x32188]) {
    const other = rom!.slice();
    other[at] ^= 1;
    const rules = game.wideView!(new Genesis(other, { render: drawWide }));
    assert.equal(rules.scene, "other layout");
    assert.equal(rules.beforeFrame(), false);
  }
});

// The shared tab check assumes a full 640-wide map. This game caps each
// side at ten cells and adds no rows. Check every saved position at its
// actual size, including the unused space around the picture.
test("the two squares clear the moved window at 16:9 and 16:10", { skip, timeout: 90000 }, () => {
  const dir = localPath("states/" + game.id);
  const states = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".state")) : [];
  if (!states.length) states.push("");
  let wide = 0;
  for (const file of states) {
    const m = new Genesis(rom!);
    if (file) m.restore(decodeState(new Uint8Array(readFileSync(join(dir, file)))) as MachineState);
    else
      for (const key of buttons(opening(1))) {
        m.setButtons(0, key);
        m.runFrame();
      }
    const snapshot = m.snapshot();
    for (const [width, height, zoom] of [
      [1920, 1080, 3],
      [1280, 800, 2],
    ]) {
      function run(edges: boolean) {
        const machine = new Genesis(rom!, { render: drawWide });
        machine.restore(snapshot);
        const rules = game.wideView!(machine);
        assert.ok(rules.movesPanels);
        rules.viewWidth = width / zoom;
        rules.viewHeight = height / zoom;
        rules.panelsAtEdges = edges;
        for (let f = 0; f < 120; f++) {
          rules.beforeFrame();
          machine.setButtons(0, 0);
          machine.runFrame();
        }
        return machine.renderer!;
      }
      const a = run(true),
        b = run(false);
      assert.equal(a.outWidth, b.outWidth);
      if (a.outWidth !== 480) {
        assert.deepEqual(a.pixels, b.pixels);
        continue;
      }
      wide++;
      assert.equal(a.outHeight, 224);
      assert.notDeepEqual(a.pixels.slice(0, 480 * 32), b.pixels.slice(0, 480 * 32));
      for (const scale of [zoom, width / 480]) {
        const left = (width - 480 * scale) / 2,
          top = (height - 224 * scale) / 2;
        const tabs = tabLayout({
          width,
          height,
          dpr: 1,
          touch: true,
          count: pagePanels.panels.length + 1,
          picture: { left, right: width - left, gamePx: scale },
          inset: 0,
          ...pagePanels.oneScreenTabs,
        });
        assert.ok(tabs);
        const y0 = Math.floor((Math.min(...tabs.ys) - top) / scale);
        assert.ok(y0 >= 32);
        const x0 = Math.max(0, Math.floor((tabs.x - left) / scale)),
          x1 = Math.min(480, Math.ceil((tabs.x + tabs.side - left) / scale));
        for (let y = y0; y < 224; y++)
          if (x0 < x1) assert.deepEqual(a.pixels.subarray(480 * y + x0, 480 * y + x1), b.pixels.subarray(480 * y + x0, 480 * y + x1));
      }
    }
  }
  console.log({ states: states.length, wide });
  assert.ok(wide > 0);
});

test("the third candle in 1-2 supplies the item, throwing it costs jewels only under normal rules", { skip, timeout: 90000 }, () => {
  const m = new Genesis(rom!, { render: drawWide });
  const rules = game.wideView!(m);
  rules.viewWidth = 480;
  function frame(mask: number) {
    rules.beforeFrame();
    m.setButtons(0, mask);
    m.runFrame();
  }
  for (const key of buttons(opening(1))) frame(key);
  for (let f = 0; f < 1072; f++) frame(buttonMask("Right") | (f % 55 < 4 ? buttonMask("A") : 0));
  for (const key of buttons([
    [163, "Right"],
    [8, "Right+B"],
    [5, "Right+A"],
    [71, "Right"],
  ]))
    frame(key);
  assert.deepEqual(m.patchIds(), []);
  const s = status(m.ram);
  assert.ok(s.on);
  assert.deepEqual([s.area, s.special, s.jewels], [2, "Boomerang", 3]);
  const v = m.vdp.vram;
  assert.deepEqual(
    [0xb0a8, 0xb128, 0xb0aa, 0xb12a].map((a) => word(v, a)),
    [0x81cc, 0x81cd, 0x81ce, 0x81cf],
  );
  const rt = m.renderer!;
  assert.equal(rt.outWidth, 480);
  const colours = new Set<number>();
  for (let y = 8; y < 24; y++) for (let x = 244; x < 260; x++) colours.add(rt.pixels[y * 480 + x]);
  assert.ok(colours.size > 2);
  const free = new Genesis(rom!);
  free.restore(m.snapshot());
  free.applyPatch(game.houseRules!.find((h) => h.id === "jewels")!.patch);
  for (const key of buttons([
    [5, "C"],
    [105, ""],
    [5, "C"],
    [35, ""],
  ])) {
    frame(key);
    free.setButtons(0, key);
    free.runFrame();
  }
  assert.equal(status(m.ram).jewels, 1);
  assert.equal(status(free.ram).jewels, 3);
});

test("Health prevents hits costing health and Lives preserves the counter after a loss", { skip, timeout: 60000 }, () => {
  const original = new Genesis(rom!);
  for (const key of buttons(opening(1))) {
    original.setButtons(0, key);
    original.runFrame();
  }
  function walk(id?: string) {
    const m = new Genesis(rom!);
    m.restore(original.snapshot());
    if (id) m.applyPatch(game.houseRules!.find((h) => h.id === id)!.patch);
    m.setButtons(0, buttonMask("Right"));
    let least = 80;
    for (let f = 0; f < 2800; f++) {
      m.runFrame();
      least = Math.min(least, word(m.ram, 0x9c10));
    }
    const s = status(m.ram);
    assert.ok(s.on);
    return [least, s.health, s.lives];
  }
  assert.deepEqual(walk(), [0, 56, 1]);
  assert.deepEqual(walk("health"), [80, 80, 2]);
  assert.deepEqual(walk("lives"), [0, 56, 2]);
});

test("a throw, a hit and a fall in 2-1 separate the three counter Tweaks from the first stage intro", { skip, timeout: 90000 }, () => {
  function toBridge(skipIntro: boolean) {
    const m = new Genesis(rom!);
    if (skipIntro) m.applyPatch(SHORT_OPENING.patch);
    let first = 0;
    for (const key of buttons(opening(2))) {
      m.setButtons(0, key);
      m.runFrame();
      if (!first && status(m.ram).on) first = m.frame;
    }
    assert.ok(first);
    return { m, first };
  }
  const normal = toBridge(false);
  const quick = toBridge(true);
  assert.equal(quick.first, normal.first);
  assert.deepEqual(status(quick.m.ram), status(normal.m.ram));
  const original = normal.m;
  for (const key of buttons(bridge)) {
    original.setButtons(0, key);
    original.runFrame();
  }
  const before = status(original.ram);
  assert.deepEqual([before.stage, before.area, before.special, before.jewels, before.health, before.lives], [2, 1, "Boomerang", 1, 80, 2]);
  const position = original.snapshot();
  function play(ids: string[]) {
    const m = new Genesis(rom!);
    m.restore(position);
    for (const id of ids) m.applyPatch(game.houseRules!.find((rule) => rule.id === id)!.patch);
    function after(frames: number, key: number) {
      m.setButtons(0, key);
      for (let i = 0; i < frames; i++) m.runFrame();
      return status(m.ram);
    }
    const jewels = after(4, buttonMask("C")).jewels;
    const health = after(30, 0).health;
    const lives = after(60, 0).lives;
    return [jewels, health, lives];
  }
  assert.deepEqual(play([]), [0, 68, 1]);
  assert.deepEqual(play(["jewels"]), [1, 68, 1]);
  assert.deepEqual(play(["health"]), [0, 80, 1]);
  assert.deepEqual(play(["lives"]), [0, 68, 2]);
  assert.deepEqual(play(["health", "lives", "jewels"]), [1, 80, 2]);
});

test("a position loaded before the title showed still gets the Game theme", { skip, timeout: 60000 }, () => {
  const before = new Genesis(rom!);
  for (const key of buttons(opening(2, true))) {
    before.setButtons(0, key);
    before.runFrame();
  }
  const m = new Genesis(rom!);
  m.restore(before.snapshot());
  const kinds: string[] = [];
  const watcher = game.watch!(m, { push: (kind) => kinds.push(kind) });
  for (let f = 0; f < 30; f++) {
    m.runFrame();
    watcher.afterFrame();
  }
  assert.ok(status(m.ram).on);
  assert.ok(kinds.includes(GAME_STYLE_EVENT));
});
