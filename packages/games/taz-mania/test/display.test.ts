import { watch, WIDTH, HEIGHT } from "../trail.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { installDom } from "../../shining-force-2/test/minidom.ts";
import { controls } from "../bot/play.ts";
import { wideView } from "../wideview.ts";
import { pagePanels, status } from "../companion/pagepanels.ts";

import { tabLayout } from "../../../standalone/overlayer.ts";
import { localPath } from "../../shared/localdata.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
const found = findGames().find((g) => g.known.game.id === "taz-mania");
const states = localPath("states/taz-mania");
// This game caps the picture at 496 by 224. Check the actual picture rectangle
// and the edge-to-edge fit at both screen shapes, on every available position.
test("the one-screen column stays clear at the capped width", { skip: !found || !existsSync(states) }, () => {
  const rom = readFileSync(found!.path);
  let count = 0;
  for (const file of readdirSync(states).filter((f) => f.endsWith(".state"))) {
    const draw = (atEdges: boolean) => {
      const m = new Genesis(rom, { render: drawWide });
      m.restore(decodeState(readFileSync(join(states, file))) as ReturnType<typeof m.snapshot>);
      const rules = wideView(m);
      rules.viewWidth = 640;
      rules.viewHeight = 360;
      rules.panelsAtEdges = atEdges;
      for (let i = 0; i < 120; i++) {
        rules.beforeFrame();
        m.setButtons(0, 0);
        m.runFrame();
      }
      return wideRenderer(m)!;
    };
    const a = draw(true),
      b = draw(false);
    if (a.outWidth === 320) continue;
    count++;
    assert.equal(a.outWidth, 496);
    assert.equal(a.outHeight, 224);
    for (const [width, height] of [
      [1920, 1080],
      [1280, 800],
    ]) {
      for (const zoom of [Math.floor(width / 496), width / 496]) {
        const left = (width - 496 * zoom) / 2,
          top = (height - 224 * zoom) / 2;
        const tabs = tabLayout({
          width,
          height,
          dpr: 1,
          touch: true,
          count: pagePanels.panels.length + 1,
          picture: { left, right: width - left, gamePx: zoom },
          inset: 0,
        })!;
        for (const y0 of tabs.ys) {
          for (let y = Math.max(0, Math.floor((y0 - top) / zoom)); y < Math.min(224, Math.ceil((y0 + tabs.side - top) / zoom)); y++) {
            for (
              let x = Math.max(0, Math.floor((tabs.x - left) / zoom));
              x < Math.min(496, Math.ceil((tabs.x + tabs.side - left) / zoom));
              x++
            ) {
              const j = y * 496 + x;
              assert.equal(a.pixels[j], b.pixels[j], file);
            }
          }
        }
      }
    }
  }
  assert.ok(count > 0);
});

test("the cartridge's two-pad select, the play display and pieces beyond the picture", { skip: !found }, () => {
  const rom = readFileSync(found!.path);
  const machine = new Genesis(rom);
  assert.equal(status(machine.ram), null);
  controls(machine).start(true);
  assert.equal(machine.ram[0xcffc], 1);
  const first = machine.snapshot();
  installDom();
  for (const level of [1, 2, 4]) {
    machine.restore(first);
    if (level > 1) controls(machine).choose(level);
    const wide = new Genesis(rom, { render: drawWide }),
      plain = new Genesis(rom, { render: drawWide });
    wide.restore(machine.snapshot());
    plain.restore(machine.snapshot());
    const rules = wideView(wide),
      other = wideView(plain),
      a = wideRenderer(wide)!,
      b = wideRenderer(plain)!;
    rules.viewWidth = other.viewWidth = 496;
    other.panelsAtEdges = false;
    assert.ok(rules.movesPanels);
    const original = other.ready.bind(other);
    other.ready = () => {
      const ok = original();
      other.extraCount = 0;
      return ok;
    };
    let extraPixels = 0;
    const v = status(wide.ram)!;
    assert.equal(v.level, level);
    assert.equal(v.health, 12);
    assert.equal(v.lives, 3);
    const root = document.createElement("div");
    pagePanels.panels[0].draw(root, v, { width: 1280, height: 960, mm: 4 });
    assert.match(root.textContent!, /Health12 \/ 12/);
    let grown = 0,
      moved = 0,
      far = 0,
      pixels = 0,
      hit = false;
    for (let i = 0; i < 560; i++) {
      const mask = buttonMask(i % 50 < 6 ? "Right+B" : "Right");
      for (const m of [plain, wide]) m.setButtons(0, mask);
      rules.beforeFrame();
      other.beforeFrame();
      plain.runFrame();
      wide.runFrame();
      const now = status(wide.ram);
      if (now && now.health < 12 && now.timer > 0) hit = true;
      if (a.outWidth !== 496) continue;
      grown++;
      assert.equal(a.mapMismatches(rules, 0), 0);
      assert.equal(a.mapMismatches(rules, 1), 0);
      assert.ok(!other.spriteSet.some(Boolean));
      if (rules.spriteSet[0] === 2) {
        moved++;
        assert.equal(rules.spriteEntry[0] + 88, 63);
        assert.equal(rules.spriteEntry[1], 200);
        assert.equal(rules.spriteEntry[4] + 88, 463);
        if (i % 10 === 0)
          for (let y = 195; y < 218; y++)
            for (let x = 23; x < 80; x++) {
              const j = y * 496 + x;
              if (a.pixels[j] !== b.pixels[j]) pixels++;
            }
      }
      if (rules.extraCount) {
        far++;
        // Outside the two rows of display sprites only the extra pieces can differ.
        for (let y = 40; y < 190; y++)
          for (let x = 0; x < 88; x++)
            for (const dx of [0, 408]) {
              const j = y * 496 + x + dx;
              if (a.pixels[j] !== b.pixels[j]) extraPixels++;
            }
        for (let j = 0; j < rules.extraCount; j++) {
          const x = rules.extraEntry[j * 4];
          assert.ok(x < -32 || x > 320);
        }
      }
    }
    assert.deepEqual(wide.ram, plain.ram);
    console.log({ level, grown, moved, far, pixels, hit, extraPixels });
    assert.ok(grown > 100 && moved > 100 && pixels > 0);
    if (level === 1) assert.ok(hit);
    if (level <= 2) {
      assert.ok(far > 0);
      assert.ok(extraPixels > 0);
    }
  }
});

test("Status and the seen foreground follow the two-pad selector", { skip: !found, timeout: 400000 }, () => {
  const rom = readFileSync(found!.path);
  const boot = new Genesis(rom, { sound: true });
  controls(boot).start(true);
  const initial = boot.snapshot();
  for (const pick of [1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]) {
    boot.restore(initial);
    if (pick > 1) controls(boot).choose(pick);
    const m = new Genesis(rom, { render: drawWide, sound: true });
    m.restore(boot.snapshot());
    const rules = wideView(m);
    rules.viewWidth = 496;
    const page = pagePanels.open!({ rom, kept: {}, keep() {} });
    const hook = watch(m, {
      push: (kind, fields, data) => page.event!({ frame: m.frame, kind, fields, data: Uint8Array.from(data ?? []) }),
    });
    let active = 0,
      grown = 0,
      extras = 0,
      terrain = 0,
      behind = 0,
      ink = 0;
    for (let f = 0; f < 560; f++) {
      m.setButtons(0, buttonMask(f % 50 < 6 ? "Right+B" : "Right"));
      rules.beforeFrame();
      m.runFrame();
      hook.afterFrame();
      const s = page.observe(m.ram);
      if (s?.level === pick) {
        active++;
        assert.ok(s.health <= 12 && s.position >= 0 && s.position <= 100);
        if (s.terrain) {
          terrain++;
          assert.equal(s.terrain.length, WIDTH * HEIGHT);
          if (s.terrain[28 * WIDTH + 29]) behind++;
          if (s.terrain.includes(3)) ink++;
        }
      }
      if (wideRenderer(m)!.outWidth !== 496) continue;
      grown++;
      if (rules.extraCount) extras++;
    }
    assert.equal(active, 560);
    assert.ok(ink > 0 && terrain > 0);
    if (pick !== 10 && pick !== 13) assert.ok(behind > 0);
    if (pick !== 10) assert.ok(grown > 0);
    if ([1, 2, 3, 4, 5, 7, 8, 12, 14, 15, 17, 18].includes(pick)) assert.ok(extras > 0);
    hook.reset();
    assert.equal(pagePanels.quick?.panel, "map");
    console.log("Sample", pick, active, grown, extras, terrain, behind, ink);
  }
});
