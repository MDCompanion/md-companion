// The wide view through pauses, loaded states and rooms that scroll line by line, and the proof
// that the game itself never notices it. Local ROMs; skipped without them. Spoilers: rooms are
// named and reached through the game's own room selector.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Genesis } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { s16, u16 } from "../../shared/bytes.ts";
import { wideView } from "../wideview.ts";
import { Twins, inRoom, objects, releases, run, table } from "./twin.ts";
import type { Thing } from "./twin.ts";

const found = releases();
if (found.length === 0) test("the wide view in play", { skip: "no verified Castle of Illusion ROM found" }, () => {});

const walk = (f: number) => (f < 50 ? "" : f % 90 > 60 ? "Right+C" : "Right");
const lit = (pixel: number) => (pixel & 0xffffff) !== 0;

for (const release of found) {
  test(`${release.name}: the same game and the same middle with the wide view on and off`, () => {
    for (const [room, right] of [
      [7, 260],
      [21, 200],
    ]) {
      const wide = inRoom(release, room);
      const plain = inRoom(release, room);
      const view = wideView(wide);
      view.viewWidth = 480;
      view.viewHeight = 270;
      view.panelsAtEdges = true;
      let compared = 0;
      for (let f = 0; f < 50 + right * 2; f++) {
        const buttons = f < 50 ? "" : (f < 50 + right ? "Right" : "Left") + (f % 90 > 60 ? "+C" : "");
        view.beforeFrame();
        run(wide, 1, buttons);
        run(plain, 1, buttons);
        assert.ok(Buffer.compare(wide.ram, plain.ram) === 0, `room ${room}, frame ${f}: work RAM differs`);
        const a = wideRenderer(wide)!;
        const b = wideRenderer(plain)!;
        if (!a.mapDrawn) continue;
        for (let y = 0; y < 192; y++) {
          const row = a.pixels.subarray((a.top + y) * a.outWidth + a.left, (a.top + y) * a.outWidth + a.left + 320);
          const own = b.pixels.subarray(y * 320, (y + 1) * 320);
          assert.ok(
            row.every((v, x) => v === own[x]),
            `room ${room}, frame ${f}, line ${y}`,
          );
        }
        compared++;
      }
      assert.ok(compared > 300);
    }
  });

  test(`${release.name}: a room that scrolls line by line shows nothing where the game sets no scroll`, () => {
    const twins = new Twins(release, 9);
    let frames = 0;
    for (let f = 0; f < 280; f++) {
      twins.step(f < 50 ? "" : "Right");
      const r = wideRenderer(twins.game)!;
      if (!r.mapDrawn || twins.cameraX < 90) continue;
      frames++;
      assert.deepEqual([r.top, r.bottom], [46, 0]);
      // Between the two halves of the status bar, and just above it.
      const at = (r.top + 192) * r.outWidth;
      for (let y = 0; y < 32; y++)
        assert.ok(!r.pixels.subarray(at + y * r.outWidth + 160, at + y * r.outWidth + 320).some(lit), `frame ${f}`);
      assert.ok(r.pixels.subarray(at - r.outWidth, at).filter(lit).length > 200, `frame ${f}: ground above the bar`);
    }
    assert.ok(frames > 40, `${frames} frames`);
  });

  test(`${release.name}: a pause holds the margins' objects still with the console's`, () => {
    const twins = new Twins(release, 7);
    for (let f = 0; f < 440; f++) twins.step(walk(f));
    twins.step("Start");
    for (let f = 0; f < 4; f++) twins.step();
    assert.equal(twins.game.ram[0xf41d], 1, "paused");
    const held = [table(twins.game), twins.extras()];
    assert.ok(held[1].length > 0);
    for (let f = 0; f < 20; f++) {
      twins.step();
      assert.deepEqual([table(twins.game), twins.extras()], held);
    }
    twins.step("Start");
    for (let f = 0; f < 60; f++) twins.step("Right");
    assert.equal(twins.game.ram[0xf41d], 0);
    assert.notDeepEqual([table(twins.game), twins.extras()], held);
  });

  test(`${release.name}: what was beaten stays gone while its place is in view, after a loaded state too`, () => {
    const g = inRoom(release, 7);
    const view = wideView(g);
    view.viewWidth = 480;
    const step = (buttons = "") => {
      view.beforeFrame();
      run(g, 1, buttons);
    };
    // Walk until a thing from the list stands in the right margin, past what the console's own list holds.
    let hit: [number, Thing] | undefined;
    for (let f = 0; f < 700 && !hit; f++) {
      step(walk(f));
      const place = (o: Thing) => u16(g.ram, o.entry + 4) - s16(g.ram, 0xfa84);
      if (view.extraCount > 0)
        hit = [...objects(g)].find(([, o]) => o.entry && !o.fixed && o.pieces.length > 0 && place(o) > 370 && place(o) < 420);
    }
    assert.ok(hit, "nothing in the margin to beat");
    const [slot, thing] = hit;
    const at = u16(g.ram, thing.entry + 4);
    const near = () =>
      Array.from({ length: view.extraCount }, (_, i) => view.extraEntry[i * 4] + s16(g.ram, 0xfa84)).filter((x) => Math.abs(x - at) < 14)
        .length;
    step();
    assert.ok(near() > 0);
    // An extra check that imitates the game, not evidence of play: nobody beats anything here. The test
    // writes what the game writes when one is beaten: the object goes and its line in the list is free again.
    g.ram.fill(0, slot, slot + 64);
    g.ram[thing.entry] = 0;
    const beaten = g.snapshot();
    for (let f = 0; f < 5; f++) step();
    assert.equal(near(), 0);
    for (let f = 0; f < 30; f++) step("Right");
    g.restore(beaten);
    for (let f = 0; f < 5; f++) step();
    assert.equal(near(), 0);
    const other = new Genesis(release.rom, { sound: false, render: drawWide });
    other.restore(beaten);
    const fresh = wideView(other);
    fresh.viewWidth = 480;
    for (let f = 0; f < 60; f++) {
      fresh.beforeFrame();
      run(other, 1);
    }
    assert.ok(wideRenderer(other)!.mapDrawn);
  });
}
