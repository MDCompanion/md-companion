import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { wideRenderer, drawWide } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { installDom } from "../../shining-force-2/test/minidom.ts";
import { game } from "../module.ts";
import { u16 } from "../../shared/bytes.ts";
import { bands, wideView, playCamera } from "../wideview.ts";
import { follow, status } from "../status.ts";
import { stripStyle } from "../gamestyle.ts";
import { pagePanels, drawTrail, open } from "../companion/pagepanels.ts";
import { start, run, forest, approach, cave, toSamurai, samurai } from "../bot/play.ts";
import { toHorse, horseback } from "../bot/rounds.ts";
import { tabLayout } from "../../../standalone/overlayer.ts";

test("the trail places the player and health drops relative to the camera", () => {
  const dots: number[][] = [],
    lines: number[][] = [],
    rectangles: number[][] = [];
  const ctx = {
    strokeRect() {},
    beginPath() {},
    stroke() {},
    lineTo(...v: number[]) {
      lines.push(v);
    },
    fillRect(...v: number[]) {
      rectangles.push(v);
    },
    arc(...v: number[]) {
      dots.push(v);
    },
  } as unknown as CanvasRenderingContext2D;
  drawTrail(ctx, {
    stats: null,
    camera: { x: 228, y: 288 },
    trail: [
      { x: 333, y: 406, hit: true },
      { x: 340, y: 406, hit: false },
    ],
  });
  assert.deepEqual(lines, [
    [265, 230],
    [272, 230],
  ]);
  assert.deepEqual(rectangles.at(-1), [259, 224, 12, 12]);
  assert.deepEqual(dots[0].slice(0, 3), [272, 230, 9]);
});

test("one-screen buttons below the moved strip at both screen shapes", () => {
  for (const [width, height] of [
    [1920, 1080],
    [1280, 800],
  ]) {
    const zoom = width / 464;
    const t = tabLayout({
      width,
      height,
      dpr: 1,
      touch: true,
      count: pagePanels.panels.length + 1,
      picture: { left: 0, right: width, gamePx: zoom },
      inset: 0,
    });
    assert.ok(t);
    assert.ok(Math.min(...t.ys) > (height - 224 * zoom) / 2 + 24 * zoom);
  }
});
function hideOutside(b: Genesis, centre: ReturnType<typeof wideView>) {
  // Compare the actual margin pixels with a second renderer which leaves
  // out only complete off-screen pieces. Neither console's memory is changed.
  const original = centre.ready.bind(centre);
  centre.ready = () => {
    const ok = original();
    const v = b.vdp.vram,
      t = (b.vdp.reg[5] & 126) << 9;
    for (let i = 0; i < 80; i++) {
      const at = t + 8 * i,
        x = (u16(v, at + 6) & 511) - 128,
        y = (u16(v, at) & 511) - 128;
      if (y < 24 || y >= 224) continue;
      if (x >= 320 || x + 8 * (1 + ((v[at + 2] >> 2) & 3)) <= 0) {
        centre.spriteSet[i] = 1;
        centre.spriteEntry[i * 4 + 1] = -4096;
      }
    }
    return ok;
  };
}

const found = findGames().find((g) => g.known.game.id === game.id);

for (const demo of [false, true])
  test(demo ? "round four demo, all three scrolling bands" : "first forest, status, trail, pause and turning back", {
    skip: !found,
  }, () => {
    const rom = readFileSync(found!.path);
    const warm = new Genesis(rom);
    if (demo) run(warm, 4120);
    else start(warm);
    const initial = warm.snapshot(),
      read = follow();
    const a = new Genesis(rom, { render: drawWide }),
      b = new Genesis(rom, { render: drawWide });
    for (const m of [a, b]) m.restore(initial);
    const edge = wideView(a),
      centre = wideView(b),
      out = wideRenderer(a)!,
      reference = wideRenderer(b)!;
    edge.viewWidth = centre.viewWidth = 640;
    centre.panelsAtEdges = false;
    assert.equal(bands(a), demo);
    assert.equal(status(new Uint8Array(65536)), null);
    const look = stripStyle(a.vdp);
    assert.ok(look);
    const begin = read(a.ram, a.frame);
    // The status routine at $A6E0 substitutes three nines for this option.
    const sample = a.ram.slice();
    sample[1] |= 128;
    assert.equal(status(sample)!.stars, 999);
    assert.equal(begin.stats!.round, demo ? 4 : 1);
    if (!demo) {
      assert.deepEqual(begin.stats, { round: 1, lives: 2, health: 16, max: 16, stars: 50, magic: 1 });
      assert.deepEqual(begin.trail, [{ x: 32, y: 496, hit: false }]);
    }
    installDom();
    const root = document.createElement("div");
    pagePanels.panels[0].draw(root, begin, { width: 1280, height: 960, mm: 4 });
    assert.match(root.textContent!, /Health16 \/ 16/);
    hideOutside(b, centre);
    let grown = 0,
      different = 0,
      far = 0,
      hit = false,
      turned = false;
    // Track complete off-screen pieces into the picture. Follow the chip's
    // links, pairing only the same slot, size and tile with a short movement.
    const outside = new Map<number, { x: number; y: number; art: number; frame: number }>();
    let entered = 0;
    const cells = a.vdp.vram.slice(0xc000);
    for (let i = 0; i < (demo ? 1700 : 700); i++) {
      const mask = buttonMask(demo ? "" : i < 500 ? forest(i) : "Left");
      a.setButtons(0, mask);
      b.setButtons(0, mask);
      edge.beforeFrame();
      centre.beforeFrame();
      a.runFrame();
      b.runFrame();
      if (demo) {
        assert.ok(bands(a));
        assert.ok(cells.every((c, j) => a.vdp.vram[0xc000 + j] === c));
      }
      const v = read(a.ram, a.frame);
      if (demo && a.frame === 4800) {
        assert.deepEqual(v.trail.at(-1), { x: 480, y: 187, hit: false });
        assert.equal(v.trail.length, 256);
      }
      if (!demo && i === 299) {
        assert.equal(v.stats!.health, 15);
        assert.equal(v.stats!.stars, 40);
        checkTerrain(a);
        assert.equal(v.camera!.x, 228);
        assert.equal(v.camera!.y, 288);
        assert.equal(v.trail.at(-1)!.x, 340);
        hit = v.trail.some((p) => p.hit);
        const trail = document.createElement("div");
        pagePanels.panels[1].draw(trail, v, { width: 1280, height: 960, mm: 4 });
        assert.ok(trail.querySelector("canvas"));
        assert.match(trail.textContent!, /YouHealth lostConsole view/);
      }
      if (!demo && i > 500 && v.trail.at(-1)!.x < 300) turned = true;
      if (out.outWidth !== 464) continue;
      grown++;
      const ram = a.vdp.vram,
        base = (a.vdp.reg[5] & 126) << 9;
      for (let slot = 0, n = 0; n < 80; n++) {
        const at = base + slot * 8,
          x = (u16(ram, at + 6) & 511) - 128,
          y = (u16(ram, at) & 511) - 128;
        const width = 8 * (1 + ((ram[at + 2] >> 2) & 3)),
          art = (ram[at + 2] << 16) | u16(ram, at + 4);
        const last = outside.get(slot);
        outside.delete(slot);
        if (y >= 24 && y < 224) {
          if ((x >= 320 && x < 384) || (x + width <= 0 && x + width > -80)) outside.set(slot, { x, y, art, frame: a.frame });
          else if (
            x < 320 &&
            x + width > 0 &&
            last &&
            last.frame === a.frame - 1 &&
            last.art === art &&
            Math.abs(last.x - x) <= 8 &&
            Math.abs(last.y - y) <= 8
          )
            entered++;
        }
        slot = ram[at + 3] & 127;
        if (!slot) break;
      }
      assert.equal(edge.topPanel, 24);
      if (!demo) assert.ok(edge.spriteSet[0] === 1);
      assert.equal(centre.topPanel, 0);
      if (i % 10 === 0) {
        for (let y = 0; y < 24; y++)
          for (let x = 0; x < 320; x++) {
            const n = y * 464 + x;
            // The spacer before the split closes the LIFE part: the panel's left edge, mirrored.
            const from = x >= 136 && x < 144 ? y * 464 + 80 + 143 - x : n + 80;
            assert.equal(out.pixels[n + (x < 144 ? 0 : 144)], reference.pixels[from]);
            if (out.pixels[n + 80] !== reference.pixels[n + 80]) different++;
          }
        for (let y = 24; y < 224; y++)
          for (let x = 0; x < 464; x++) {
            const n = y * 464 + x;
            if (out.pixels[n] !== reference.pixels[n]) {
              assert.ok(x < 80 || x >= 400);
              far++;
            }
          }
      }
    }
    assert.deepEqual(stripStyle(a.vdp), look);
    assert.deepEqual(a.ram, b.ram);
    console.log({ demo, grown, different, far, hit, turned, entered });
    assert.ok(grown > 100 && different > 0);
    assert.ok(far > 0);
    if (!demo) {
      assert.ok(hit && turned && far > 0);
      assert.ok(entered > 0);
      a.restore(initial);
      assert.deepEqual(read(a.ram, a.frame), begin);
      run(a, 5, "Start");
      run(a, 40);
      edge.beforeFrame();
      assert.equal(out.outWidth, 320);
      assert.ok(status(a.ram));
      assert.deepEqual(stripStyle(a.vdp), look);
    }
  });

// The status display's two halves in the corners, read at native pixels. `hud` is the console's
// own 24 rows (from a view with the bars in the middle), `side` the columns a zoom crops each side.
function checkEnds(out: { pixels: Uint32Array; outWidth: number }, hud: Uint32Array, side: number, top = 0) {
  const w = out.outWidth,
    px = (x: number, y: number) => out.pixels[(top + y) * w + x],
    white = hud[0],
    grey = hud[320 + 1],
    right = w - side - 176; // where the weapon icon's red frame starts
  assert.notEqual(white, grey);
  // Measured, not assumed: the LIFE meter's outline ends at 135, the red frame starts at 144.
  assert.notEqual(hud[12 * 320 + 135], grey);
  assert.equal(hud[12 * 320 + 136], grey);
  assert.equal(hud[12 * 320 + 143], grey);
  assert.notEqual(hud[12 * 320 + 144], grey);
  for (let y = 0; y < 24; y++) {
    // Untouched artwork: the meter's part and the weapons and score part where the split put them.
    for (let x = 0; x < 136; x++) assert.equal(px(side + x, y), hud[y * 320 + x], `LIFE part ${x},${y}`);
    for (let x = 144; x < 320; x++) assert.equal(px(right + x - 144, y), hud[y * 320 + x], `right part ${x},${y}`);
    // Closed ends: the panel's own left edge (white, 7 grey), mirrored on the LIFE side.
    for (let k = 0; k < 8; k++) {
      assert.equal(px(side + 143 - k, y), hud[y * 320 + k], `LIFE end ${k},${y}`);
      assert.equal(px(right - 8 + k, y), hud[y * 320 + k], `weapons end ${k},${y}`);
    }
    assert.equal(px(side + 143, y), white);
    assert.equal(px(right - 8, y), white);
  }
  // Equal spacing on the middle row of the meter: 7 grey, then the white line, on each side.
  let leftPad = 0,
    rightPad = 0;
  while (px(side + 136 + leftPad, 12) === grey) leftPad++;
  while (px(right - 1 - rightPad, 12) === grey) rightPad++;
  assert.equal(leftPad, 7);
  assert.equal(rightPad, 7);
  assert.equal(px(side + 136 + leftPad, 12), white);
  assert.equal(px(right - 1 - rightPad, 12), white);
  // Top and bottom lines run on through the ends.
  for (const y of [0, 23]) for (let x = 136; x < 144; x++) assert.equal(px(side + x, y), white);
  for (const y of [0, 23]) for (let x = right - 8; x < right; x++) assert.equal(px(x, y), white);
  // The middle stays open: the scenery, not the panel's grey or white, and more than two colours.
  const colours = new Set<number>();
  let panel = 0,
    all = 0;
  for (let y = 0; y < 24; y++)
    for (let x = side + 144; x < right - 8; x++) {
      const p = px(x, y);
      colours.add(p);
      if (p === grey || p === white) panel++;
      all++;
    }
  assert.ok(all > 0 && panel < all / 10 && colours.size > 2, `open middle ${panel}/${all}, ${colours.size} colours`);
  return [leftPad, rightPad];
}

test("closed ends on the status display's corner halves: health, zoom, narrow views, bars in the middle, pause", { skip: !found }, () => {
  const rom = readFileSync(found!.path);
  const warm = new Genesis(rom);
  start(warm);
  const a = new Genesis(rom, { render: drawWide }),
    b = new Genesis(rom, { render: drawWide });
  for (const m of [a, b]) m.restore(warm.snapshot());
  const edge = wideView(a),
    centre = wideView(b),
    out = wideRenderer(a)!,
    reference = wideRenderer(b)!;
  centre.panelsAtEdges = false;
  const step = (n: number, buttons = "Right", width = 464, seen = Infinity, seenHigh = Infinity) => {
    edge.viewWidth = centre.viewWidth = width;
    out.seenWidth = seen;
    out.seenHeight = seenHigh;
    for (let i = 0; i < n; i++) {
      for (const m of [a, b]) m.setButtons(0, buttonMask(buttons));
      edge.beforeFrame();
      centre.beforeFrame();
      a.runFrame();
      b.runFrame();
    }
  };
  // The console's status rows, from the view whose bars stay in the middle.
  const hud = () => {
    const rows = new Uint32Array(24 * 320);
    for (let y = 0; y < 24; y++)
      rows.set(reference.pixels.subarray(y * reference.outWidth + reference.left, y * reference.outWidth + reference.left + 320), y * 320);
    return rows;
  };
  // Too narrow for the ends: the console's status display, every pixel of it, inside what the
  // screen shows: down by the rows cut off the top, in from a cut side, else where the console drew it.
  const middleIsConsole = (seen = Infinity, seenHigh = Infinity) => {
    const rows = hud(),
      w = out.outWidth,
      cutX = seen < w ? Math.ceil((w - seen) / 2) : 0,
      cutY = seenHigh < out.outHeight ? Math.ceil((out.outHeight - seenHigh) / 2) : 0,
      x0 = Math.min(Math.max(out.left, cutX), w - cutX - 320);
    assert.ok(x0 >= cutX && x0 + 320 <= w - cutX, `whole HUD shown across ${seen}`);
    for (let y = 0; y < 24; y++)
      for (let x = 0; x < 320; x++) assert.equal(out.pixels[(cutY + y) * w + x0 + x], rows[y * 320 + x], `console HUD ${x},${y}`);
  };
  step(224);
  assert.equal(out.outWidth, 464);
  // Full health and low health: the meter's outline ends in the same place. The first hit comes
  // before the view grows, so both are check-only settings, made on both consoles.
  for (const m of [a, b]) m.ram[0x37e9] = m.ram[0x37e8];
  step(4);
  assert.equal(status(a.ram)!.health, 16);
  assert.deepEqual(checkEnds(out, hud(), 0), [7, 7]);
  // The bars in the middle are the console's, unchanged.
  assert.equal(centre.topPanel, 0);
  for (const m of [a, b]) m.ram[0x37e9] = 1;
  step(4);
  assert.equal(status(a.ram)!.health, 1);
  checkEnds(out, hud(), 0);
  // Zooms that crop the sides: the halves step in by the crop and keep their ends while
  // 320 + 3 x 8 columns fit in what is shown; below that the console's display stays whole.
  for (const seen of [440, 400, 360, 344]) {
    step(2, "Right", 464, seen);
    assert.equal(edge.topPanel, 24, `seen ${seen}`);
    checkEnds(out, hud(), Math.ceil((464 - seen) / 2));
  }
  for (const seen of [343, 330, 320]) {
    step(2, "Right", 464, seen);
    assert.equal(out.topPanelEndsFit(), false, `seen ${seen}`);
    middleIsConsole(seen);
  }
  // Both crops at once (a zoom too big for the screen both ways): with room the halves come down
  // and in by the cuts with their ends; without, the whole display comes down and in.
  for (const [seen, high] of [
    [400, 200],
    [344, 180],
  ]) {
    step(2, "Right", 464, seen, high);
    checkEnds(out, hud(), Math.ceil((464 - seen) / 2), Math.ceil((224 - high) / 2));
  }
  for (const [seen, high] of [
    [343, 200],
    [330, 200],
    [320, 160],
  ]) {
    step(2, "Right", 464, seen, high);
    assert.equal(out.topPanelEndsFit(), false);
    middleIsConsole(seen, high);
  }
  step(2);
  // Narrow views: margins of 24 in all still fit; 23 and fewer keep the console's display.
  step(70, "Right", 344);
  assert.equal(out.outWidth, 344);
  checkEnds(out, hud(), 0);
  for (const width of [343, 330, 322]) {
    step(70, "Right", width);
    assert.equal(out.outWidth, width);
    assert.equal(out.topPanelEndsFit(), false);
    middleIsConsole();
  }
  // The console's own size: nothing is moved.
  step(2, "Right", 320);
  assert.equal(out.outWidth, 320);
  middleIsConsole();
  // Pause shows the console's picture; play resumes with the ends.
  step(70);
  checkEnds(out, hud(), 0);
  step(5, "Start");
  step(40, "");
  assert.equal(out.outWidth, 320);
  step(5, "Start");
  step(70);
  assert.equal(out.outWidth, 464);
  checkEnds(out, hud(), 0);
});

// A band that enters play later should already have been true when it
// first reached the right edge of the larger picture. Compare name words,
// not animated tile pixels. Only the complete rows below the window count.
function checkAhead() {
  const ahead = new Map<number, number>();
  let checked = 0;
  return (m: Genesis, source: ReturnType<typeof wideView>) => {
    const x = playCamera(m);
    if (x < 0) return checked;
    const y = m.vdp.vsram[0] & 511;
    for (let row = Math.ceil((y + 24) / 8); row < Math.floor((y + 224) / 8); row++) {
      const entering = Math.floor((x + 320) / 8) - 1;
      const key = entering * 64 + (row & 63);
      if (ahead.has(key)) {
        assert.equal(source.tile(0, entering, row), ahead.get(key));
        checked++;
        ahead.delete(key);
      }
      const far = Math.floor((x + 384) / 8) - 1;
      const index = far * 64 + (row & 63);
      if (!ahead.has(index)) ahead.set(index, source.tile(0, far, row));
    }
    return checked;
  };
}
test("from the guard through the next section, by buttons", { skip: !found }, () => {
  const rom = readFileSync(found!.path);
  const m = new Genesis(rom, { sound: true, render: drawWide });
  start(m);
  for (let i = 0; i < 10820; i++) run(m, 1, approach(i));
  const strip = stripStyle(m.vdp);
  assert.ok(strip);
  const beforeGuard = m.ram[0x37a8];
  assert.equal(beforeGuard, 0);
  assert.equal(m.ram[0x37aa], 2);
  assert.equal(status(m.ram)!.magic, 0);
  const view = wideView(m),
    r = wideRenderer(m)!,
    read = follow();
  view.viewWidth = 640;
  const check = checkAhead();
  let matched = 0;
  let wide = 0,
    changed = false,
    again = false;
  for (let i = 0; i < 3151; i++) {
    view.beforeFrame();
    run(m, 1, cave(i));
    const v = read(m.ram, m.frame);
    if (m.ram[0x37a8] === 1) {
      if (!changed) {
        assert.ok(v.trail.length <= 1);
        changed = true;
      }
      if (r.outWidth === 464 && i > 1650) {
        assert.equal(view.topPanel, 24);
        wide++;
        if (i >= 2450) matched = check(m, view);
      }
      if (v.stats?.lives === 0 && v.stats.health === 16) again = true;
    }
  }
  console.log({ matched, wide, changed, again, section: m.ram[0x37a8], camera: u16(m.ram, 0xe018) });
  assert.ok(changed && again && wide > 200);
  checkTerrain(m);
  assert.ok(matched > 500);
  assert.equal(m.ram[0x37a8], 1);
  assert.equal(u16(m.ram, 0xe018), 601);
  assert.equal(read(m.ram, m.frame).trail.at(-1)!.x, 715);
  assert.deepEqual(stripStyle(m.vdp), strip);
  let climbs = 0,
    drops = 0,
    resets = 0,
    bossWide = 0;
  const ahead = checkAhead();
  let checks = 0;
  for (const buttons of toSamurai()) {
    view.beforeFrame();
    run(m, 1, buttons);
    const v = read(m.ram, m.frame);
    if (m.ram[0x37a8] !== 1 || !v.camera) continue;
    if (v.trail.length === 1) resets++;
    if (v.trail.at(-1)?.hit) drops++;
    if (r.outWidth !== 464) continue;
    if (v.camera.y < 100) climbs++;
    checks = ahead(m, view);
  }
  assert.equal(m.ram[0x37a8], 2);
  assert.ok(climbs > 0 && resets >= 2 && drops > 0 && checks > 1000);
  assert.deepEqual(status(m.ram), { round: 1, health: 2, max: 16, stars: 0, lives: 0, magic: 0 });
  checkTerrain(m);
  let hit = false;
  // The first piece of the waiting samurai starts beyond the right edge.
  const piece = ((m.vdp.reg[5] & 126) << 9) + 13 * 8;
  const art = u16(m.vdp.vram, piece + 4);
  assert.equal((u16(m.vdp.vram, piece + 6) & 511) - 128, 328);
  const boss = m.snapshot();
  const entrance = m.frame;
  assert.equal(entrance, 21751);
  for (const buttons of samurai()) {
    view.beforeFrame();
    run(m, 1, buttons);
    const v = read(m.ram, m.frame);
    if (m.frame === entrance + 40) {
      assert.equal((u16(m.vdp.vram, piece + 6) & 511) - 128, 319);
      assert.equal(u16(m.vdp.vram, piece + 4), art);
    }
    if (m.frame === entrance + 60) assert.deepEqual(stripStyle(m.vdp), strip);
    if (v.trail.some((p) => p.hit)) hit = true;
    if (r.outWidth === 464 && playCamera(m) >= 0) bossWide++;
  }
  console.log({ climbs, resets, drops, checks, bossWide, hit });
  assert.ok(hit && bossWide > 0);

  // Replay the same entrance without taking the hit.
  m.restore(boss);
  for (const buttons of toHorse()) run(m, 1, buttons);
  const mounted = m.frame;
  assert.equal(mounted, 24471);
  assert.deepEqual(status(m.ram), { round: 2, health: 16, max: 16, stars: 10, lives: 0, magic: 1 });
  const horse = wideView(m),
    other = new Genesis(rom, { sound: true, render: drawWide });
  other.restore(m.snapshot());
  const centre = wideView(other),
    reference = wideRenderer(other)!;
  centre.panelsAtEdges = false;
  horse.viewWidth = centre.viewWidth = 640;
  hideOutside(other, centre);
  const begin = read(m.ram, m.frame);
  assert.deepEqual(begin.camera, { x: 7, y: 0 });
  assert.deepEqual(begin.trail, [{ x: 103, y: 208, hit: false }]);
  installDom();
  const root = document.createElement("div");
  pagePanels.panels[0].draw(root, begin, { width: 1280, height: 960, mm: 4 });
  assert.match(root.textContent!, /Round 2Health16 \/ 16Lives left0Shuriken10Ninjitsu1/);
  pagePanels.panels[1].draw(root, begin, { width: 1280, height: 960, mm: 4 });
  assert.ok(root.querySelector("canvas"));
  const cells = Buffer.from(m.vdp.vram.slice(0xc000));
  let far = 0;
  for (const buttons of horseback()) {
    horse.beforeFrame();
    centre.beforeFrame();
    run(m, 1, buttons);
    run(other, 1, buttons);
    assert.ok(bands(m));
    assert.ok(cells.equals(m.vdp.vram.subarray(0xc000)));
    const v = read(m.ram, m.frame);
    if (m.frame === mounted + 300) {
      assert.deepEqual(v.trail.at(-1), { x: 391, y: 208, hit: false });
      assert.equal(v.camera?.x, 101);
      assert.equal(r.outWidth, 464);
    }
    if (r.outWidth === 464 && m.frame % 10 === 0) {
      assert.equal(horse.topPanel, 24);
      for (let y = 24; y < 224; y++)
        for (let x = 0; x < 464; x++) {
          const p = y * 464 + x;
          if (r.pixels[p] !== reference.pixels[p]) {
            assert.ok(x < 80 || x >= 400);
            far++;
          }
        }
    }
    if (m.frame === mounted + 700) break;
  }
  assert.deepEqual(m.ram, other.ram);
  console.log({ horseFar: far });
  assert.ok(far > 0);
  run(m, 5, "Start");
  run(m, 40);
  horse.beforeFrame();
  assert.equal(r.outWidth, 320);
});

function checkTerrain(m: Genesis) {
  const logic = open();
  const watch = game.watch!(m, {
    push(kind, fields, data) {
      logic.event!({ kind, fields, frame: m.frame, data: Uint8Array.from(data ?? []) });
    },
  });
  watch.afterFrame();
  const view = logic.observe(m.ram, m.frame);
  assert.ok(view.camera && view.ground);
  const cells = view.ground.cells.slice(2);
  assert.ok(cells.includes(0) && cells.includes(2));
  let count = 0;
  drawTrail(
    {
      strokeRect() {},
      beginPath() {},
      lineTo() {},
      stroke() {},
      arc() {},
      fillRect(_x: number, _y: number, w: number) {
        if (w === 8) count++;
      },
    } as unknown as CanvasRenderingContext2D,
    view,
  );
  assert.equal(count, cells.filter(Boolean).length);
}

test("idle title cycle returns to the surf after the forest", { skip: !found }, () => {
  const m = new Genesis(readFileSync(found!.path));
  run(m, 5000);
  assert.ok(bands(m));
  assert.equal(status(m.ram)?.stars, 113);
  run(m, 6000);
  assert.equal(status(m.ram)?.round, 1);
  assert.equal(playCamera(m), 693);
  checkTerrain(m);
  run(m, 7000);
  assert.equal(status(m.ram)?.round, 4);
  assert.equal(status(m.ram)?.stars, 138);
  assert.ok(bands(m));
  const live = new Genesis(readFileSync(found!.path), { render: drawWide });
  live.restore(m.snapshot());
  const wide = wideView(live);
  wide.viewWidth = 640;
  let grown = 0;
  for (let i = 0; i < 150; i++) {
    wide.beforeFrame();
    live.runFrame();
    if (wideRenderer(live)!.outWidth === 464) grown++;
  }
  console.log({ grown });
  assert.ok(grown > 0);
});

test("surf position with sound on, at the saved demo frame", { skip: !found }, () => {
  const a = new Genesis(readFileSync(found!.path), { sound: true });
  run(a, 4120);
  const read = follow();
  while (a.frame < 4800) {
    run(a, 1);
    const v = read(a.ram, a.frame);
    if (a.frame === 4800) {
      assert.deepEqual(v.camera, { x: 234, y: 0 });
      assert.deepEqual(v.trail.at(-1), { x: 482, y: 180, hit: false });
      assert.equal(v.trail.length, 256);
      const table = (a.vdp.reg[5] & 126) << 9;
      // First rider piece in this frame, relative to the camera.
      assert.equal((u16(a.vdp.vram, table + 6 * 8 + 6) & 511) - 128, 225);
    }
  }
});
