// Thunder Force II: the wide view in the later stages. The scenes are reached by writing the game's memory:
// extra checks of the drawing, not evidence that a stage was reached by play. What is written:
// the title's demo is told which of its four recordings to show next, a new game which stage to open,
// and stage 5 that its next core is the last.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { WideViewRules } from "../../../machine/src/game.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { buttons, STAGE_5_FIRST_CORE } from "../bot/routes.ts";
import { sideColumns } from "../sidemap.ts";
import { ADDR_SPACE, fieldPlane, sideCell, wideView } from "../wideview.ts";
import { compare, copies, demoAt } from "./uncut.ts";

const found = copies();
const skip = found.length === 0 && "Thunder Force II ROM not present locally";

test("both releases are checked", { skip }, () => assert.equal(found.length, 2));

test("side views are as long as the game's loader makes them", () => {
  const ram = new Uint8Array(0x10000).fill(1);
  assert.deepEqual(
    [1, 2, 3, 4].map((stage) => [sideColumns(0, stage), sideColumns(1, stage)]),
    [
      [256, 132],
      [504, 256],
      [256, 132],
      [504, 256],
    ],
  );
  assert.notEqual(sideCell(ram, 0, 503 * 4, 0, 2), 0);
  assert.equal(sideCell(ram, 0, 504 * 4, 0, 2), 0);
  assert.equal(sideCell(ram, 1, 132 * 4, 0, 1), 0);
});

for (const { version, rom } of found) {
  test(`${version}: stage 2's side view is wide to the end of its demo, its long missiles whole`, () => {
    const m = demoAt(rom, 1000);
    m.ram[0x9bb5] = 2; // the recording shown last: the next is stage 2's side view
    const view = wideView(m) as WideViewRules & { ready(): boolean };
    let from = 0;
    let far = 0;
    while (m.frame < 4760) {
      m.runFrame();
      const ready = view.ready();
      if (ready && !from) from = m.frame;
      if (from) assert.ok(ready, `${version} frame ${m.frame}: wide`);
      if (m.frame === 3990) {
        const seen = compare(rom, m.snapshot(), 130, 480, 224, version);
        assert.ok(seen.pastRight > 5 && seen.compared > 100, JSON.stringify(seen));
      }
      far = Math.max(far, (m.ram[0x999e] << 8) | m.ram[0x999f]);
    }
    assert.ok(from > 0 && far + 320 > 256 * 32, `wide from ${from}, camera to ${far}`);
  });

  test(`${version}: stages 4 and 5 from above`, () => {
    for (const stage of [4, 5]) {
      const m = demoAt(rom, 700);
      m.ram[0x9825] = stage;
      m.setButtons(0, buttonMask("Start"));
      for (let i = 0; i < 10; i++) m.runFrame();
      m.setButtons(0, 0);
      for (let i = 0; i < 700; i++) m.runFrame();
      // Stage 5's ground is on the chip's plane A, in front of the plane with the lava.
      assert.equal(fieldPlane(m), stage === 5 ? 1 : 0);
      const seen = compare(rom, m.snapshot(), 100, 480, 270, `${version} stage ${stage}`);
      assert.ok(seen.compared > 80, JSON.stringify(seen));
    }
  });
}

for (const { version, rom } of found) {
  test(`${version}: stage 5's bases over the stars, once its last core on the ground is gone`, () => {
    const m = new Genesis(rom, { sound: true });
    const view = wideView(m) as WideViewRules & {
      ready(): boolean;
      tile(layer: number, x: number, y: number): number;
      originX: Int32Array;
      originY: Int32Array;
    };
    const word = (mem: Uint8Array, at: number) => (mem[at] << 8) | mem[at + 1];
    /** Both of the chip's planes inside the picture hold what the module gives for the same places, "in front" bits too. */
    const planesAgree = () => {
      for (const layer of [0, 1]) {
        const table = layer === fieldPlane(m) ? 0xc000 : 0xe000;
        for (let y = (view.originY[layer] >> 3) + 4; y < (view.originY[layer] >> 3) + 27; y++)
          for (let x = (view.originX[layer] >> 3) + 1; x < (view.originX[layer] >> 3) + 39; x++)
            assert.equal(
              view.tile(layer, x, y),
              word(m.vdp.vram, table + (((y & 63) << 6) + (x & 63)) * 2),
              `${version} frame ${m.frame}: ${x},${y}`,
            );
      }
    };
    for (const pad of buttons(STAGE_5_FIRST_CORE)) {
      // Not play: the stage chosen, and three of its four cores taken as gone.
      if (m.frame === 790) m.ram[0x9825] = 5;
      if (m.frame === 3195) m.ram[0x9a85] = 1;
      m.setButtons(0, pad);
      m.runFrame();
      if (m.frame === 2400) {
        assert.ok(view.ready());
        planesAgree();
      }
    }
    assert.equal(word(m.ram, ADDR_SPACE), 1);
    m.setButtons(0, 0);
    assert.ok(view.ready(), "wide again once the stars are drawn");
    const seen = compare(rom, m.snapshot(), 60, 480, 270, version);
    assert.ok(seen.compared > 40, JSON.stringify(seen));
    for (let i = 0; i < 300; i++) {
      m.runFrame();
      assert.ok(view.ready(), `${version} frame ${m.frame}: wide`);
      if (i % 10 === 0) planesAgree();
    }
  });
}

test("the status bar's mask is no sprite in the margins, right after a state is loaded too", { skip }, () => {
  const m = demoAt(found[0].rom, 8000);
  const view = wideView(m) as WideViewRules & { ready(): boolean; spriteSet: Uint8Array; spriteEntry: Int16Array };
  assert.equal((m.vdp.vram[0xa80e] << 8) | m.vdp.vram[0xa80f], 0, "the demo's ship has no shield: a mask");
  view.stateLoad?.(null);
  assert.ok(view.ready());
  assert.ok(view.spriteSet[1] && view.spriteEntry[5] > 1000, "out of sight");
});

test("a loaded state shows its own sprites, not those of the play before it", { skip }, () => {
  const { rom } = found[0];
  const start = demoAt(rom, 3560).snapshot();
  const picture = (played: number) => {
    const m = new Genesis(rom, { sound: true, render: drawWide });
    const view = wideView(m);
    view.viewWidth = 640;
    view.viewHeight = 360;
    const step = () => {
      view.beforeFrame();
      m.runFrame();
    };
    m.restore(start);
    for (let i = 0; i < played; i++) step();
    m.restore(start);
    view.stateLoad?.(null);
    const frames: Uint32Array[] = [];
    for (let i = 0; i < 6; i++) {
      step();
      frames.push(wideRenderer(m)!.pixels.slice());
    }
    return frames;
  };
  const fresh = picture(0);
  const later = picture(150);
  for (let i = 0; i < fresh.length; i++) assert.deepEqual(later[i], fresh[i], `picture ${i + 1} after the load`);
});
