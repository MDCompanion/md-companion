// Deeper Tigray Quarry rooms reached by buttons from a fresh game on both supported copies.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, WideRenderer } from "../../../wideview/render.ts";
import { MAIN } from "../../shared/localdata.ts";
import { s16, u16, u32 } from "../../shared/bytes.ts";
import { game } from "../module.ts";
import { foreground, objects } from "../wideview.ts";

function slotPieces(g: Genesis, slot: number) {
  const { ram, rom } = g;
  const pieces: Array<{ x: number; y: number; width: number; height: number; tile: number }> = [];
  if ((ram[slot] & 0xc4) !== 0x80 || ram[slot + 2] & 4 || (ram[slot + 2] & 1 && ram[0xe1f1] & 16)) return pieces;
  const faces = u32(ram, slot + 42);
  if (!faces || faces + 8 > rom.length) return pieces;
  const frames = u32(rom, faces + (ram[slot] & 1) * 4);
  const frame = frames + 4 * u16(ram, slot + 40);
  if (!frames || frame + 4 > rom.length) return pieces;
  const start = u32(rom, frame);
  if (!start) return pieces;
  for (let p = start + 8; p + 8 <= rom.length && p <= start + 128; p += 8) {
    const size = rom[p + 4];
    pieces.push({
      x: s16(ram, slot + 6) + s16(ram, slot + 14) + s16(rom, p) - 128,
      y: s16(ram, slot + 10) + s16(ram, slot + 18) + s16(rom, p + 2) - 128,
      width: 8 * (1 + ((size >> 2) & 3)),
      height: 8 * (1 + (size & 3)),
      tile: u16(rom, p + 6),
    });
    if (size & 128) break;
  }
  return pieces;
}

class Probe extends WideRenderer {
  static countInSpan(r: Probe, p: ReturnType<typeof objects>[number], camX: number, camY: number, xMin: number, xMax: number) {
    let count = 0;
    const baseX = 112 + p.x - camX;
    const baseY = 32 + p.y - camY;
    for (let y = 0; y < p.height; y++) {
      const sy = baseY + y;
      if (sy < 32 || sy >= 160) continue;
      for (let x = 0; x < p.width; x++) {
        const sx = baseX + x;
        if (sx < xMin || sx >= xMax) continue;
        let dx = x;
        let dy = y;
        if (p.tile & 0x800) dx = p.width - 1 - dx;
        if (p.tile & 0x1000) dy = p.height - 1 - dy;
        const entry = (p.tile & 0x7ff) + (dx >> 3) * (p.height >> 3) + (dy >> 3);
        const pen = r.tilePixel(entry, dx & 7, dy & 7);
        if (pen && r.pixels[sy * r.outWidth + sx] === r.rgb[((p.tile >> 9) & 48) + pen]) count++;
      }
    }
    return count;
  }
}

for (const file of ["Ys III - Wanderers from Ys (U) [!].gen", "Ys III (USA) [T-En by Plombo v1.1] [Retranslated].md"]) {
  const path = resolve(MAIN, "genesis-roms", file);
  test("Tigray Quarry shaft, locked room and lower tunnel: " + file, { skip: !existsSync(path) }, () => {
    const rom = new Uint8Array(readFileSync(path));
    const g = new Genesis(rom, { sound: false });
    const wide = new Genesis(rom, { sound: false, render: drawWide });
    const plain = new Genesis(rom, { sound: false, render: true });
    const view = game.wideView!(wide);

    const run = (frames: number, keyOrMask: string | number = 0) => {
      const m = typeof keyOrMask === "string" ? (keyOrMask ? buttonMask(keyOrMask) : 0) : keyOrMask;
      g.setButtons(0, m);
      for (let i = 0; i < frames; i++) g.runFrame();
    };
    const talk = (n: number) => {
      for (let i = 0; i < n; i++) {
        run(3, "B");
        run(17);
      }
    };
    const waitFree = (max = 150) => {
      for (let i = 0; i < max && u32(g.ram, 0xffdc) !== 0xe6a; i++) run(1);
    };
    const enemyIn = (minDx: number, maxDx: number, maxDy = 36) => {
      const adolWX = u16(g.ram, 0xe23a) * 8 + u16(g.ram, 0xe25c);
      const adolY = u16(g.ram, 0xe25e);
      for (let a = 0xe300; a <= 0xe768; a += 94) {
        if ((g.ram[a] & 0x84) !== 0x80) continue;
        const dx = s16(g.ram, a + 6) - adolWX;
        const dy = s16(g.ram, a + 10) - adolY;
        if (dx >= minDx && dx <= maxDx && Math.abs(dy) <= maxDy) return true;
      }
      return false;
    };

    function check(expectedScene: string, width = 480, edges = true, checkSprites = false) {
      const state = g.snapshot();
      wide.restore(state);
      plain.restore(state);
      view.viewWidth = width;
      view.panelsAtEdges = edges;
      view.beforeFrame();
      assert.equal(view.scene, expectedScene);
      wide.runFrame();
      plain.runFrame();
      assert.deepEqual(wide.ram, plain.ram);
      const out = wide.renderer!;
      const src = plain.renderer!.pixels;
      if (expectedScene === "console") {
        assert.equal(out.outWidth, 320);
        assert.deepEqual(out.pixels, src);
        return;
      }
      assert.equal(out.outWidth, width);
      const left = (width - 320) >> 1;
      for (let y = 32; y < 160; y++) {
        const row = y * width;
        assert.deepEqual(out.pixels.subarray(row + left + 32, row + left + 288), src.subarray(y * 320 + 32, y * 320 + 288));
      }
      for (let y = 176; y < 224; y++) {
        for (let x = 0; x < 320; x++) {
          const dstX = edges ? (x < 208 ? x : width - 320 + x) : left + x;
          assert.equal(out.pixels[y * width + dstX], src[y * 320 + x]);
        }
      }
      const v = wide.vdp.vram;
      const tall = expectedScene === "shaft";
      const scroll = u16(v, tall ? 0xbc00 : 0xbd40) & 511;
      const camera = 32 - scroll + 512 * Math.round((8 * u16(wide.ram, 0xe23a) - 32 + scroll) / 512);
      const vsA = tall ? wide.vdp.vsram[0] & 511 : 0;
      const camY = tall ? (32 + vsA) & 511 : 0;
      const shift = tall ? 6 : 8;
      for (let y = 32; y < 160; y += 8) {
        const cy = (tall ? (y + vsA) & 511 : y - 32) >> 3;
        for (let x = 8; x < 248; x += 8) {
          const cell = (camera + x) >> 3;
          const entry = u16(v, 0xc000 + (cy & (tall ? 63 : 31)) * 128 + 2 * (cell & 63));
          assert.equal(foreground(wide.ram, cell, cy, shift), entry);
        }
      }
      const minX = 8 * u16(wide.ram, 0xe246);
      const limit = 256 + 8 * u16(wide.ram, 0xe242);
      for (let y = 32; y < 160; y += 8) {
        const row = y * width;
        for (let i = 32; i < width - 32; i++) {
          if (i === left + 32) {
            i += 255;
            continue;
          }
          const x = i - left - 32 + camera;
          if (x < minX || x >= limit) assert.equal(out.pixels[row + i] & 0xffffff, 0);
        }
      }
      if (checkSprites) {
        const pieces = objects(g);
        const vramSprites: Array<{ sx: number; sy: number; tile: number }> = [];
        for (let i = 14; i < 64; i++) {
          const a = 0xb800 + i * 8;
          const sy = u16(v, a) - 128;
          const sx = u16(v, a + 6) - 128;
          const tile = u16(v, a + 4);
          if (tile && sx >= 32 && sx < 288 && sy >= 32 && sy < 160) {
            vramSprites.push({ sx, sy, tile });
          }
          if (!v[a + 3]) break;
        }
        // Every fully on-screen piece emitted by objects() must correspond to a real console sprite
        // (guards against dead/inactive bit-6 slots being drawn as ghosts and clipping at x=112).
        const onScreenPieces = pieces.filter((p) => {
          const sx = p.x + 32 - camera;
          const sy = p.y - camY + 32;
          return sx >= 48 && sx + p.width <= 272 && sy >= 40 && sy + p.height <= 152;
        });
        for (const p of onScreenPieces) {
          const sx = p.x + 32 - camera;
          const sy = p.y - camY + 32;
          assert.ok(
            vramSprites.some((s) => Math.abs(s.sx - sx) <= 2 && Math.abs(s.sy - sy) <= 2 && (s.tile & 0x7ff) === (p.tile & 0x7ff)),
            `Phantom object not in console sprite table at (${sx},${sy}) tile=0x${p.tile.toString(16)}`,
          );
        }
        assert.ok(vramSprites.some((s) => pieces.some((p) => p.x + 32 - camera === s.sx && p.y - camY + 32 === s.sy && p.tile === s.tile)));
      }
    }

    // 1. Opening to Redmont, gate news, buy gear in shop (console size)
    for (let i = 0; i < 6; i++) {
      run(95);
      run(5, "Start");
    }
    talk(245);
    const townSnap = g.snapshot();
    run(145, "Right");
    run(555, "Right");
    talk(60);
    run(250, "Right");
    talk(55);
    while (u16(g.ram, 0xe23a) * 8 + u16(g.ram, 0xe25c) > 1416) run(2, "Left");
    run(4);
    run(12, "Up");
    run(150);
    waitFree();
    check("console");

    const buy = (catDowns: number) => {
      run(40, "Right");
      run(80);
      for (let i = 0; i < catDowns; i++) {
        run(6, "Down");
        run(12);
      }
      run(6, "B");
      run(45);
      run(6, "Down");
      run(12);
      run(6, "B");
      run(45);
      const g0 = u16(g.ram, 0xe2aa);
      run(6, "B");
      run(45);
      if (u16(g.ram, 0xe2aa) === g0) {
        run(6, "Down");
        run(12);
        run(6, "B");
        run(45);
      }
      for (let i = 0; i < 5 && u32(g.ram, 0xffdc) !== 0xe6a; i++) {
        run(6, "B");
        run(25);
      }
      run(15, "Left");
      run(10);
    };
    buy(1);
    buy(2);
    buy(3);
    while (u16(g.ram, 0xe25c) > 130) run(2, "Left");
    run(4);
    run(12, "Up");
    run(150);
    waitFree();

    // Equip sword and shield
    run(5, "Start");
    run(25);
    run(5, "B");
    run(70);
    run(5, "Right");
    run(20);
    run(5, "B");
    run(25);
    run(5, "Start");
    run(70);
    waitFree();
    run(5, "Start");
    run(25);
    run(5, "B");
    run(70);
    run(5, "Down");
    run(20);
    run(5, "Down");
    run(20);
    run(5, "Right");
    run(20);
    run(5, "B");
    run(25);
    run(5, "Start");
    run(70);
    waitFree();

    // Travel map -> Tigray Mine -> Level 2 at entrance of Room 3
    for (let i = 0; i < 1000 && u16(g.ram, 0xe236) !== 255; i++) run(1, "Right");
    run(180);
    check("console");
    run(50, "Right");
    run(4, "B");
    run(230);
    for (let i = 0; i < 1000 && u16(g.ram, 0xe236) !== 3; i++) run(1, "Right");
    waitFree();

    for (let round = 0; round < 110 && u16(g.ram, 0xe294) + 1 < 2; round++) {
      const cp = g.snapshot();
      let ok = false;
      for (let attempt = 0; attempt < 12; attempt++) {
        g.restore(cp);
        if (attempt > 0) run(attempt * 9);
        const exp0 = u16(g.ram, 0xe29c);
        for (let s = 0; s < 70; s++) {
          if (u16(g.ram, 0xe296) <= Math.floor(u16(g.ram, 0xe298) * 0.65)) break;
          if (u16(g.ram, 0xe23a) >= 28) break;
          if (enemyIn(-4, 48)) {
            run(4, "B");
            run(5);
          } else run(6, "Right");
        }
        for (let s = 0; s < 300 && u16(g.ram, 0xe236) === 3; s++) {
          const wx = u16(g.ram, 0xe23a) * 8 + u16(g.ram, 0xe25c);
          const ay = u16(g.ram, 0xe25e);
          const climb = wx <= 190 && ay > 48 ? buttonMask("Up") : 0;
          if (enemyIn(-48, 8)) {
            run(4, buttonMask("Left") | buttonMask("B") | climb);
            run(4, buttonMask("Left") | climb);
          } else if (wx <= 190 && ay > 48) {
            run(6, (wx < 84 ? buttonMask("Right") : buttonMask("Left")) | (wx >= 84 ? buttonMask("Up") : 0));
          } else run(6, "Left");
          if (u16(g.ram, 0xe296) === 0) break;
        }
        if (u16(g.ram, 0xe236) === 2 && u16(g.ram, 0xe296) > 0 && u16(g.ram, 0xe29c) > exp0) {
          ok = true;
          break;
        }
      }
      assert.ok(ok);
      for (let i = 0; i < 600 && u16(g.ram, 0xe296) < u16(g.ram, 0xe298); i++) run(1);
      for (let i = 0; i < 400 && u16(g.ram, 0xe236) !== 3; i++) run(1, "Right");
      waitFree();
    }
    assert.ok(u16(g.ram, 0xe294) + 1 >= 2);

    // Cross Room 3 into Room 4 (vertical shaft)
    const cpCross = g.snapshot();
    let bestR4Hp = 0;
    let bestR4: ReturnType<Genesis["snapshot"]> | null = null;
    for (let attempt = 0; attempt < 15; attempt++) {
      g.restore(cpCross);
      if (attempt > 0) run(attempt * 6);
      for (let s = 0; s < 500 && u16(g.ram, 0xe236) === 3; s++) {
        const cam = u16(g.ram, 0xe23a);
        const ay = u16(g.ram, 0xe25e);
        let mask = buttonMask("Right");
        if (cam >= 176 && cam <= 198 && ay > 56) {
          mask = (cam >= 190 ? buttonMask("Left") : buttonMask("Right")) | buttonMask("Up") | (s % 2 === 0 ? buttonMask("B") : 0);
        } else {
          const p = s % 4;
          if (p === 0) mask |= buttonMask("C") | buttonMask("B");
          else if (p === 2) mask |= buttonMask("B");
        }
        run(6, mask);
        if (u16(g.ram, 0xe296) === 0) break;
      }
      if (u16(g.ram, 0xe236) === 4 && u16(g.ram, 0xe296) > bestR4Hp) {
        bestR4Hp = u16(g.ram, 0xe296);
        bestR4 = g.snapshot();
        if (bestR4Hp >= 24) break;
      }
    }
    assert.ok(bestR4);
    g.restore(bestR4);
    check("console"); // room transition loading
    waitFree();
    const r4Entry = g.snapshot();
    run(30);
    check("shaft", 480, true);
    check("shaft", 480, false);
    check("shaft", 1920, true);
    // Start menu in shaft -> console
    const r4Left = g.snapshot();
    run(5, "Start");
    run(25);
    check("console");
    g.restore(r4Left);
    // Cross-area restore (town -> shaft) and reset check
    wide.restore(townSnap);
    view.viewWidth = 480;
    view.beforeFrame();
    wide.runFrame();
    assert.equal(view.scene, "town");
    check("shaft", 480, true);
    const fresh = new Genesis(rom, { sound: false, render: drawWide });
    const freshView = game.wideView!(fresh);
    fresh.restore(r4Left);
    freshView.viewWidth = 480;
    freshView.beforeFrame();
    fresh.runFrame();
    assert.equal(freshView.scene, "shaft");

    // Regression: consecutive distinct frames for the SAME live enemy slot crossing BOTH x=368 (right)
    // and x=112 (left), resetting streak on any gap or identity change, with pixels on both sides and
    // a single console VRAM sprite match (no omissions or duplicates).
    {
      let bestLeftStreak = 0;
      let bestRightStreak = 0;
      for (const jumpStart of [25, 18, 12, 30]) {
        if (bestLeftStreak >= 4 && bestRightStreak >= 6) break;
        wide.restore(r4Entry);
        view.viewWidth = 480;
        view.panelsAtEdges = true;
        let leftSlot = -1;
        let leftStreak = 0;
        let rightSlot = -1;
        let rightStreak = 0;
        for (let f = 0; f < 220 && u16(wide.ram, 0xe236) === 4 && u16(wide.ram, 0xe296) > 0; f++) {
          let m = buttonMask("Right");
          if ((f >= jumpStart && f < jumpStart + 28) || (f >= 100 && f < 130) || (f >= 150 && f < 180)) m |= buttonMask("C");
          view.beforeFrame();
          const allPieces = objects(wide);
          const bySlot: Array<{ slot: number; pieces: ReturnType<typeof slotPieces> }> = [];
          for (let a = 0xe300; a <= 0xe768; a += 94) {
            const sp = slotPieces(wide, a);
            if (sp.length) bySlot.push({ slot: a, pieces: sp });
          }
          wide.setButtons(0, m);
          wide.runFrame();
          const v = wide.vdp.vram;
          const camX = (32 - (u16(v, 0xbc00) & 511)) & 511;
          const camY = (32 + (wide.vdp.vsram[0] & 511)) & 511;
          const vramSprs: Array<{ sx: number; sy: number; tile: number }> = [];
          for (let i = 14; i < 64; i++) {
            const a = 0xb800 + i * 8;
            const tile = u16(v, a + 4);
            if (tile) vramSprs.push({ sx: u16(v, a + 6) - 128, sy: u16(v, a) - 128, tile });
            if (!v[a + 3]) break;
          }

          let frameLeftSlot = -1;
          let frameRightSlot = -1;
          for (const { slot, pieces } of bySlot) {
            let lMargin = 0;
            let lCenter = 0;
            let lStraddle = 0;
            let rMargin = 0;
            let rCenter = 0;
            let rStraddle = 0;
            for (const p of pieces) {
              const sy = 32 + p.y - camY;
              if (sy + p.height <= 32 || sy >= 160) continue;
              const sx = 112 + p.x - camX;
              if (sx < 112 && sx + p.width > 112) {
                lStraddle++;
                const inObjs = allPieces.filter(
                  (q) => q.x === p.x && q.y === p.y && q.tile === p.tile && q.width === p.width && q.height === p.height,
                ).length;
                assert.equal(inObjs, 1);
                const matches = vramSprs.filter(
                  (s) => s.tile === p.tile && Math.abs(s.sx - (p.x + 32 - camX)) <= 2 && Math.abs(s.sy - (p.y - camY + 32)) <= 2,
                );
                assert.equal(matches.length, 1);
                lMargin += Probe.countInSpan(wide.renderer as Probe, p, camX, camY, 32, 112);
                lCenter += Probe.countInSpan(wide.renderer as Probe, p, camX, camY, 112, 368);
              }
              if (sx < 368 && sx + p.width > 368) {
                rStraddle++;
                const inObjs = allPieces.filter(
                  (q) => q.x === p.x && q.y === p.y && q.tile === p.tile && q.width === p.width && q.height === p.height,
                ).length;
                assert.equal(inObjs, 1);
                const matches = vramSprs.filter(
                  (s) => s.tile === p.tile && Math.abs(s.sx - (p.x + 32 - camX)) <= 2 && Math.abs(s.sy - (p.y - camY + 32)) <= 2,
                );
                assert.equal(matches.length, 1);
                rCenter += Probe.countInSpan(wide.renderer as Probe, p, camX, camY, 112, 368);
                rMargin += Probe.countInSpan(wide.renderer as Probe, p, camX, camY, 368, 448);
              }
            }
            if (lStraddle > 0 && lMargin > 0 && lCenter > 0 && (frameLeftSlot === -1 || slot === leftSlot)) frameLeftSlot = slot;
            if (rStraddle > 0 && rMargin > 0 && rCenter > 0 && (frameRightSlot === -1 || slot === rightSlot)) frameRightSlot = slot;
          }

          if (frameLeftSlot !== -1 && frameLeftSlot === leftSlot) leftStreak++;
          else if (frameLeftSlot !== -1) {
            leftSlot = frameLeftSlot;
            leftStreak = 1;
          } else {
            leftSlot = -1;
            leftStreak = 0;
          }
          if (leftStreak > bestLeftStreak) bestLeftStreak = leftStreak;

          if (frameRightSlot !== -1 && frameRightSlot === rightSlot) rightStreak++;
          else if (frameRightSlot !== -1) {
            rightSlot = frameRightSlot;
            rightStreak = 1;
          } else {
            rightSlot = -1;
            rightStreak = 0;
          }
          if (rightStreak > bestRightStreak) bestRightStreak = rightStreak;
        }
      }
      assert.ok(bestLeftStreak >= 4, `Expected >=4 consecutive left-boundary (x=112) frames for same enemy, got ${bestLeftStreak}`);
      assert.ok(bestRightStreak >= 6, `Expected >=6 consecutive right-boundary (x=368) frames for same enemy, got ${bestRightStreak}`);
    }

    // Middle and deep shaft (vertical scroll + far objects)
    for (let d = 0; d < 40; d += 8) {
      g.restore(r4Entry);
      if (d > 0) run(d);
      run(35, buttonMask("Right"));
      run(25, buttonMask("Right") | buttonMask("C") | buttonMask("B"));
      run(35, buttonMask("Right"));
      if (u16(g.ram, 0xe236) === 4 && u16(g.ram, 0xe296) >= 14) break;
    }
    check("shaft", 480, true, true);
    check("shaft", 1920, true);

    const r4Desc = g.snapshot();
    let bestDeepHp = 0;
    let bestDeep: ReturnType<Genesis["snapshot"]> | null = null;
    for (let d = 0; d < 64; d += 4) {
      g.restore(r4Desc);
      if (d > 0) run(d);
      for (let seg = 0; seg < 14 && u16(g.ram, 0xe236) === 4 && u16(g.ram, 0xe296) > 0; seg++) {
        if ((g.vdp.vsram[0] & 511) >= 260) break;
        const dir = seg % 2 === 0 ? buttonMask("Left") : buttonMask("Right");
        for (let k = 0; k < 14 && u16(g.ram, 0xe236) === 4 && u16(g.ram, 0xe296) > 0; k++) {
          if ((g.vdp.vsram[0] & 511) >= 260) break;
          if (k === 11) run(14, dir | buttonMask("C") | buttonMask("B"));
          else run(6, dir | buttonMask("Down") | (k % 3 === 0 ? buttonMask("B") : 0));
        }
      }
      if (u16(g.ram, 0xe236) === 4 && (g.vdp.vsram[0] & 511) >= 260 && u16(g.ram, 0xe23a) <= 10 && u16(g.ram, 0xe296) > bestDeepHp) {
        bestDeepHp = u16(g.ram, 0xe296);
        bestDeep = g.snapshot();
        if (bestDeepHp >= 6) break;
      }
    }
    assert.ok(bestDeep);
    g.restore(bestDeep);
    check("shaft", 480, true, true);

    const r4Last = g.snapshot();
    let reachedBot = false;
    for (let slashes = 0; slashes <= 4 && !reachedBot; slashes++) {
      for (const walkR of [20, 30, 42]) {
        g.restore(r4Last);
        for (let k = 0; k < slashes; k++) {
          run(4, "B");
          run(6);
        }
        run(walkR, buttonMask("Right"));
        for (let k = 0; k < 24 && u16(g.ram, 0xe236) === 4 && u16(g.ram, 0xe296) > 0; k++) {
          run(8, buttonMask("Left") | buttonMask("Down") | (k % 4 === 0 ? buttonMask("B") : 0));
        }
        if (u16(g.ram, 0xe236) === 4 && (g.vdp.vsram[0] & 511) >= 320 && u16(g.ram, 0xe296) > 0) {
          reachedBot = true;
          break;
        }
      }
    }
    assert.ok(reachedBot);
    const r4Bot = g.snapshot();

    // Regression: dead/defeated enemy slots (bit 6 set, bit 2 clear) must NOT emit pieces in objects()
    {
      let deadSlots = 0;
      for (let a = 0xe300; a <= 0xe768; a += 94) {
        if ((g.ram[a] & 0xc4) === 0xc0) deadSlots++;
      }
      assert.ok(deadSlots > 0, "Expected at least one defeated enemy slot (bit 6 set) at bottom of Room 4");
      const pieces = objects(g);
      // Verify no on-screen piece is missing from console VRAM sprites at bottom of Room 4!
      wide.restore(r4Bot);
      view.viewWidth = 480;
      view.beforeFrame();
      wide.runFrame();
      const v = wide.vdp.vram;
      const camX = (32 - (u16(v, 0xbc00) & 511)) & 511;
      const camY = (32 + (wide.vdp.vsram[0] & 511)) & 511;
      for (const p of pieces) {
        const sx = p.x + 32 - camX;
        const sy = p.y - camY + 32;
        if (sx >= 48 && sx + p.width <= 272 && sy >= 40 && sy + p.height <= 152) {
          let found = false;
          for (let i = 14; i < 64; i++) {
            const a = 0xb800 + i * 8;
            if (u16(v, a + 4) === p.tile && Math.abs(u16(v, a + 6) - 128 - sx) <= 2 && Math.abs(u16(v, a) - 128 - sy) <= 2) {
              found = true;
              break;
            }
            if (!v[a + 3]) break;
          }
          assert.ok(found, `Dead/phantom object emitted at (${sx},${sy}) tile=0x${p.tile.toString(16)}`);
        }
      }
    }

    // Bottom-left -> Room 14 (locked single-screen chamber stays at console size)
    for (let s = 0; s < 100 && u16(g.ram, 0xe236) === 4 && u16(g.ram, 0xe296) > 0; s++) {
      run(6, buttonMask("Left") | (s % 4 === 0 ? buttonMask("C") | buttonMask("B") : s % 2 === 0 ? buttonMask("B") : 0));
    }
    assert.equal(u16(g.ram, 0xe236), 14);
    waitFree();
    run(30);
    check("console");

    // Bottom-right -> right end of Room 4 and enter Room 5 (lower mine tunnel)
    let enteredR5 = false;
    let checkedR4Right = false;
    for (let d = 0; d < 90 && !enteredR5; d += 4) {
      g.restore(r4Bot);
      run(d, d % 12 === 0 ? buttonMask("B") : 0);
      for (let s = 0; s < 160 && u16(g.ram, 0xe236) === 4 && u16(g.ram, 0xe296) > 0; s++) {
        if (!checkedR4Right && u16(g.ram, 0xe23a) >= 28) {
          check("shaft", 480, true);
          check("shaft", 1920, true);
          checkedR4Right = true;
        }
        const p = (s + d) % 5;
        let m = buttonMask("Right");
        if (p === 0 || p === 1) m |= buttonMask("C");
        if (p === 2) m |= buttonMask("Down") | buttonMask("B");
        if (p === 4) m |= buttonMask("B");
        run(6, m);
      }
      if (u16(g.ram, 0xe236) === 5 && u16(g.ram, 0xe296) > 0) enteredR5 = true;
    }
    assert.ok(enteredR5 && checkedR4Right);
    check("console"); // transition loading
    waitFree();
    run(40);
    check("mine-lower", 480, true);
    check("mine-lower", 480, false);
    check("mine-lower", 1920, true);
    const r5Start = g.snapshot();
    run(5, "Start");
    run(25);
    check("console");
    g.restore(r5Start);

    // Traverse Room 5 to middle and right end
    let targetCam = 20;
    let checkedMid = false;
    let checkedRight = false;
    for (let seg = 0; seg < 24 && u16(g.ram, 0xe236) === 5 && !checkedRight; seg++) {
      const segCp = g.snapshot();
      let best: ReturnType<Genesis["snapshot"]> | null = null;
      let bestScore = -1;
      for (let attempt = 0; attempt < 28; attempt++) {
        g.restore(segCp);
        const hp0 = u16(g.ram, 0xe296);
        if (attempt > 0 && attempt < 12) run(attempt * 5, attempt % 2 ? buttonMask("B") : 0);
        else if (attempt >= 16 && attempt < 22) {
          for (let k = 0; k < (attempt - 15) * 2; k++) {
            run(4, "B");
            run(5);
          }
        } else if (attempt >= 22) {
          run((attempt - 21) * 8, "Left");
        }
        for (let s = 0; s < 120 && u16(g.ram, 0xe236) === 5 && u16(g.ram, 0xe296) > 0; s++) {
          const p = (s + attempt) % 5;
          let m = buttonMask("Right");
          if (attempt === 12) m = buttonMask("Right");
          else if (attempt === 13) m = buttonMask("Right") | buttonMask("Up");
          else if (attempt === 14) m = buttonMask("Right") | (s % 2 === 0 ? buttonMask("B") : 0);
          else if (attempt === 15) m = buttonMask("Right") | (s < 3 ? 0 : buttonMask("C"));
          else {
            if (p === 0 || p === 1) m |= buttonMask("C");
            if (p === 2) m |= buttonMask("Down") | buttonMask("B");
            if (p === 4) m |= buttonMask("B");
          }
          run(6, m);
          if (u16(g.ram, 0xe23a) >= targetCam) break;
        }
        const hp = u16(g.ram, 0xe296);
        const cam = u16(g.ram, 0xe23a);
        if (hp > 0) {
          const score = cam * 10 + hp * 50;
          if (score > bestScore) {
            bestScore = score;
            best = g.snapshot();
            if (cam >= targetCam && hp === hp0) break;
          }
        }
      }
      assert.ok(best);
      g.restore(best);
      const cam = u16(g.ram, 0xe23a);
      if (!checkedMid && cam >= 100) {
        check("mine-lower", 480, true, true);
        check("mine-lower", 1920, true);
        checkedMid = true;
      }
      if (!checkedRight && cam >= 213) {
        check("mine-lower", 480, true);
        check("mine-lower", 1920, true);
        checkedRight = true;
      }
      targetCam = cam + (cam >= 195 ? 10 : 16);
    }
    assert.ok(checkedMid && checkedRight);

    // Death drops to console size
    for (let s = 0; s < 200 && u16(g.ram, 0xe296) > 0; s++) run(6, "Right");
    if (u16(g.ram, 0xe296) === 0) {
      run(10);
      check("console");
    }
  });
}
