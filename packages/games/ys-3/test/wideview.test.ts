// Opening checkpoints use buttons and fresh save RAM.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, WideRenderer } from "../../../wideview/render.ts";
import { MAIN } from "../../shared/localdata.ts";
import { u16 } from "../../shared/bytes.ts";
import { game } from "../module.ts";
import { status, pagePanels } from "../status.ts";
import { foreground, objects } from "../wideview.ts";

test("Status uses the active ring flags and one-screen tabs", () => {
  const ram = new Uint8Array(65536);
  assert.equal(status(ram), null);
  ram[0xe299] = 20;
  ram[0xe295] = 3;
  ram[0xe2e3] = 8;
  assert.equal(status(ram)?.ring, "Heal");
  assert.equal(status(ram)?.level, 4);
  assert.ok(pagePanels.oneScreenTabs);
});

// Count the creature's own opaque pixels, allowing for priority scenery in front.
class Probe extends WideRenderer {
  static visible(r: Probe, p: ReturnType<typeof objects>[number], at: number) {
    let count = 0;
    for (let y = 0; y < p.height; y++)
      for (let x = 0; x < p.width; x++) {
        const entry = p.tile + (x >> 3) * (p.height >> 3) + (y >> 3);
        const pen = r.tilePixel(entry, x & 7, y & 7);
        if (pen && r.pixels[at + x + y * r.outWidth] === r.rgb[((p.tile >> 9) & 48) + pen]) count++;
      }
    return count;
  }
}

for (const file of ["Ys III - Wanderers from Ys (U) [!].gen", "Ys III (USA) [T-En by Plombo v1.1] [Retranslated].md"]) {
  const path = resolve(MAIN, "genesis-roms", file);
  test("Opening, Redmont and mine: " + file, { skip: !existsSync(path) }, () => {
    const rom = new Uint8Array(readFileSync(path));
    const g = new Genesis(rom, { sound: true });
    const wide = new Genesis(rom, { sound: true, render: drawWide });
    const plain = new Genesis(rom, { sound: true, render: true });
    const view = game.wideView!(wide);
    view.viewWidth = 480;
    const run = (frames: number, key = "") => {
      g.setButtons(0, key ? buttonMask(key) : 0);
      for (let i = 0; i < frames; i++) g.runFrame();
    };
    function talk(count: number) {
      for (let i = 0; i < count; i++) {
        run(3, "B");
        run(17);
      }
    }
    function sample(scene: string, edges = true) {
      const state = g.snapshot();
      wide.restore(state);
      plain.restore(state);
      view.panelsAtEdges = edges;
      view.beforeFrame();
      assert.equal(view.scene, scene);
      wide.runFrame();
      plain.runFrame();
      assert.deepEqual(wide.ram, plain.ram);
      const out = wide.renderer!;
      const src = plain.renderer!.pixels;
      if (scene === "console") {
        assert.equal(out.outWidth, 320);
        assert.deepEqual(out.pixels, src);
        return;
      }
      assert.equal(out.outWidth, 480);
      const v = wide.vdp.vram;
      const scroll = u16(v, 0xbd40);
      const camera = 32 - scroll + 512 * Math.round((8 * u16(g.ram, 0xe23a) - 32 + scroll) / 512);
      for (let y = 32; y < 160; y++) {
        const row = y * 480;
        assert.deepEqual(out.pixels.subarray(row + 112, row + 368), src.subarray(y * 320 + 32, y * 320 + 288));
        if (y % 8) continue;
        for (let x = 8; x < 248; x += 8) {
          const cell = (camera + x) >> 3;
          const entry = u16(v, 0xc000 + (y - 32) * 16 + 2 * (cell & 63));
          assert.equal(foreground(g.ram, cell, (y - 32) >> 3), entry);
        }
      }
      for (const start of [32, 368]) {
        const colours = new Set<number>();
        for (let y = 32; y < 160; y++) for (let x = start; x < start + 80; x++) colours.add(out.pixels[y * 480 + x]);
        assert.ok(colours.size > 4);
      }
      for (let y = 176; y < 224; y++) {
        for (let x = 0; x < 320; x++) assert.equal(out.pixels[y * 480 + x + (edges ? (x < 208 ? 0 : 160) : 80)], src[y * 320 + x]);
      }
      if (scene === "mine") {
        const pieces = objects(g);
        for (let i = 14; i <= 18; i++) {
          const a = 0xb800 + i * 8;
          assert.ok(
            pieces.some((p) => p.x + 32 - camera === u16(v, a + 6) - 128 && p.y + 32 === u16(v, a) - 128 && p.tile === u16(v, a + 4)),
          );
        }
      }
    }
    for (let i = 0; i < 6; i++) {
      run(95);
      run(5, "Start");
    }
    sample("console");
    talk(245);
    assert.deepEqual(status(g.ram), { level: 1, hp: 20, max: 20, experience: 0, gold: 1000, ring: "None", power: 0 });
    const town = g.snapshot();
    run(4, "Start");
    run(20);
    sample("console");
    g.restore(town);
    run(145, "Right");
    sample("town");
    sample("town", false);
    run(555, "Right");
    sample("console");
    talk(60);
    run(250, "Right");
    talk(55);
    run(460, "Right");
    run(180);
    sample("console");
    run(50, "Right");
    run(4, "B");
    run(230);
    run(200, "Right");
    sample("approach");
    run(520, "Right");
    sample("mine");
    run(64, "Right");
    wide.restore(g.snapshot());
    view.beforeFrame();
    wide.runFrame();
    const vram = wide.vdp.vram;
    const cam = (32 - u16(vram, 0xbd40)) & 2047;
    const flyer = objects(g).find((p) => p.x - cam > 288 && p.x - cam + p.width <= 336 && p.y < 48);
    assert.ok(flyer);
    assert.equal(flyer.tile & 0x1800, 0);
    for (let i = 13; i < 80; i++) {
      const at = 0xb800 + 8 * i;
      assert.notEqual(u16(vram, at + 6) - 128, flyer.x - cam + 32);
      if (!vram[at + 3]) break;
    }
    assert.ok(Probe.visible(wide.renderer as Probe, flyer, (32 + flyer.y) * 480 + 112 + flyer.x - cam) > 30);
  });
}
