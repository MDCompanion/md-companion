// Thunder Force III's margins along two recorded flights: a repeating backdrop is whole on both
// sides from take-off to the boss, and a wall the player shot away stays away once it is behind.
// Buttons only, from power-on. Needs the verified ROM.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { type MapSource, drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16 } from "../../shared/bytes.ts";
import { game } from "../module.ts";
import { cellA, wideView } from "../wideview.ts";
import { GORGON, HAIDES } from "./flights.ts";

const WIDTH = 480;
const SIDE = (WIDTH - 320) / 2;
const roms = findGames()
  .filter((g) => g.known.game.id === game.id && g.identity.support === "supported")
  .map((g) => ({ name: basename(g.path), path: g.path }));

/** The buttons held on each frame of a flight. */
function buttons(flight: string): number[] {
  return flight.split(" ").flatMap((item) => {
    const [frames, held] = item.split(":");
    return new Array<number>(Number(frames)).fill(held ? buttonMask(held) : 0);
  });
}

/** Flies `from` frames without a picture, then goes on with the wide one from the state it reached. */
function fly(rom: Uint8Array, held: number[], from: number) {
  const pilot = new Genesis(rom, { sound: true });
  for (let f = 0; f < from; f++) {
    pilot.setButtons(0, held[f] ?? 0);
    pilot.runFrame();
  }
  const machine = new Genesis(rom, { sound: true, render: drawWide });
  machine.restore(pilot.snapshot());
  const rules = wideView(machine);
  rules.viewWidth = WIDTH;
  rules.viewHeight = 270;
  let f = from;
  const step = () => {
    machine.setButtons(0, held[f++] ?? 0);
    rules.beforeFrame();
    machine.runFrame();
  };
  return { machine, step, rules, picture: wideRenderer(machine)! };
}

/** Margin cells of the backdrop that are covered, or are not what the repeating plane holds there. */
function holes(machine: Genesis, map: MapSource): number {
  const { vram } = machine.vdp;
  const table = (machine.vdp.reg[13] & 0x3f) << 10;
  const everyLine = (machine.vdp.reg[11] & 3) === 3;
  let count = 0;
  for (let y = 32; y < 224; y += 8) {
    const scroll = u16(vram, table + (everyLine ? y : y & ~7) * 4 + 2);
    const row = (machine.vdp.vsram[1] + y) >> 3;
    for (let x = -SIDE; x < 320 + SIDE; x += 8) {
      if (x === 0) x = 320;
      // The renderer places the layer by the scroll of each line, counted from the map's own place.
      const moved = ((((map.scrollX[1] - scroll + 256) & 511) - 256 + map.originX[1] + x) >> 3) | 0;
      const plane = u16(vram, 0xe000 + (((row & 31) << 6) + (((x - scroll) >> 3) & 63)) * 2);
      if (map.tile(1, moved, row) !== plane || map.cover((map.originX[0] + x) >> 3, row) !== 0) count++;
    }
  }
  return count;
}

for (const [planet, flight, from, to] of [
  ["Gorgon: the lava is whole in both margins from take-off", GORGON, 1215, 1520],
  ["Gorgon: the lava goes on past the end of the ground at the boss", GORGON, 8900, 8960],
  ["Seiren: the sea is whole in both margins from take-off", "600 8:Start 60 6:Down 15 6:Down 15 8:Start", 1240, 1600],
] as const) {
  test(planet, (t) => {
    if (roms.length === 0) return t.skip("Thunder Force III ROM not present locally");
    for (const { name, path } of roms) {
      const { machine, step, picture } = fly(cartridgeImage(new Uint8Array(readFileSync(path))), buttons(flight), from);
      for (let f = from; f < to; f++) {
        step();
        assert.equal(picture.outWidth, WIDTH, `${name}: wide at frame ${f}`);
        assert.equal(holes(machine, picture.map!), 0, `${name}: backdrop cells wrong at frame ${f}`);
      }
    }
  });
}

test("Haides: a wall the player shot away stays away in the left margin, on a loaded state and further left too", (t) => {
  if (roms.length === 0) return t.skip("Thunder Force III ROM not present locally");
  for (const { name, path } of roms) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(path)));
    const { machine, step, picture } = fly(rom, buttons(HAIDES), 2740);
    step();
    const map = picture.map!;
    const cellX = map.originX[0] >> 3;
    const cellY = map.originY[0] >> 3;
    const gone: [number, number][] = [];
    for (let y = cellY + 4; y < cellY + 28; y++) {
      // The column at the edge too: part of it is in the margin.
      for (let x = cellX - SIDE / 8; x <= cellX; x++) {
        const plane = u16(machine.vdp.vram, 0xc000 + (((y & 31) << 6) + (x & 63)) * 2);
        if (plane === 0 && cellA(machine.ram, x, y) !== 0) gone.push([x, y]);
        else assert.equal(map.tile(0, x, y), plane, `${name}: standing cell ${x},${y}`);
      }
    }
    assert.ok(gone.length > 40, `${name}: the wall was shot away (${gone.length} cells)`);
    assert.equal(gone.filter(([x, y]) => map.tile(0, x, y) !== 0).length, 0, `${name}: cells back in the margin`);
    // Until the columns have left the plane, which a very wide picture still shows.
    const passed = () => gone.every(([x]) => x < (map.originX[0] >> 3) - 20);
    for (let f = 2741; f < 3040 && !passed(); f++) step();
    assert.ok(passed(), `${name}: the wall is past the plane`);
    assert.equal(gone.filter(([x, y]) => map.tile(0, x, y) !== 0).length, 0, `${name}: cells back further left`);
  }
});

test("Haides: no ground is missing in the left margin while the camera flies backwards", (t) => {
  if (roms.length === 0) return t.skip("Thunder Force III ROM not present locally");
  for (const { name, path } of roms) {
    const { machine, step, picture } = fly(cartridgeImage(new Uint8Array(readFileSync(path))), buttons(HAIDES), 7150);
    // The plane holds other columns 5 cells left of the picture here. No wall is shot on this stretch.
    for (let f = 7150; f < 7560; f++) {
      step();
      const map = picture.map!;
      const cellX = map.originX[0] >> 3;
      const cellY = map.originY[0] >> 3;
      let missing = 0;
      for (let y = cellY + 4; y < cellY + 28; y++) {
        for (let x = cellX - SIDE / 8; x < cellX; x++) if (map.tile(0, x, y) !== cellA(machine.ram, x, y)) missing++;
      }
      assert.equal(missing, 0, `${name}: ground cells missing at frame ${f}`);
    }
  }
});

/** The ground cells the wide view draws from `far` columns left of the picture up to its edge. */
function groundLeft(map: MapSource, far: number): number[] {
  const cellX = map.originX[0] >> 3;
  const cellY = map.originY[0] >> 3;
  const cells: number[] = [];
  for (let x = cellX - far; x <= cellX; x++) for (let y = cellY + 4; y < cellY + 28; y++) cells.push(map.tile(0, x, y));
  return cells;
}

/** Cells that differ: a shot wall drawn again, and standing ground left out. */
function against(unbroken: number[], shown: number[]) {
  return {
    back: unbroken.filter((cell, i) => cell === 0 && shown[i] !== 0).length,
    lost: unbroken.filter((cell, i) => cell !== 0 && shown[i] === 0).length,
  };
}

test("Haides: after a saved state is loaded, the ground is right as far left as the console still holds it", (t) => {
  if (roms.length === 0) return t.skip("Thunder Force III ROM not present locally");
  for (const { name, path } of roms) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(path)));
    const flown = fly(rom, buttons(HAIDES), 2340);
    for (let f = 2340; f < 2800; f++) flown.step();
    const loaded = fly(rom, buttons(HAIDES), 2800);
    let shot = 0;
    for (let f = 2800; f < 2860; f++) {
      flown.step();
      loaded.step();
      const { map } = flown.picture;
      const cells = groundLeft(map!, 19);
      assert.deepEqual(against(cells, groundLeft(loaded.picture.map!, 19)), { back: 0, lost: 0 }, `${name}: frame ${f}`);
      if (f > 2800) continue;
      for (let x = -19; x < -15; x++) {
        for (let y = 4; y < 28; y++) {
          const at = [(map!.originX[0] >> 3) + x, (map!.originY[0] >> 3) + y] as const;
          if (map!.tile(0, ...at) === 0 && cellA(flown.machine.ram, ...at) !== 0) shot++;
        }
      }
    }
    assert.ok(shot > 0, `${name}: a shot wall stood 16 to 19 columns left (${shot} cells)`);
  }
});

test("Haides: a loaded state brings its own walls, not those of the flight left behind", (t) => {
  if (roms.length === 0) return t.skip("Thunder Force III ROM not present locally");
  for (const { name, path } of roms) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(path)));
    const held = buttons(HAIDES);
    // The same flight without a shot from here on: at the same frame the camera is in the same place.
    const peaceful = held.map((mask, f) => (f < 2300 ? mask : mask & ~buttonMask("A+B+C")));
    const whole = fly(rom, peaceful, 2300);
    const { machine, step, picture, rules } = fly(rom, held, 2300);
    for (let f = 2300; f < 2800; f++) {
      whole.step();
      step();
    }
    const before = groundLeft(picture.map!, 40);
    machine.restore(whole.machine.snapshot());
    rules.stateLoad?.(null);
    whole.step();
    step();
    const unbroken = groundLeft(whole.picture.map!, 40);
    assert.ok(against(before, unbroken).back > 20, `${name}: the two flights differ`);
    assert.equal(against(unbroken, groundLeft(picture.map!, 40)).lost, 0, `${name}: standing walls left out`);
  }
});

test("Haides: walls shot away stay away at every width while Rewind runs back, and after it", (t) => {
  if (roms.length === 0) return t.skip("Thunder Force III ROM not present locally");
  for (const { name, path } of roms) {
    const held = buttons(HAIDES);
    const { machine, step, picture, rules } = fly(cartridgeImage(new Uint8Array(readFileSync(path))), held, 2340);
    const ground: number[][] = [];
    const states: ReturnType<Genesis["snapshot"]>[] = [];
    for (let f = 2340; f < 3100; f++) {
      if (f % 32 === 0) states[f] = machine.snapshot();
      step();
      ground[f] = groundLeft(picture.map!, 40);
    }
    // Rewind at its fastest on a slow screen: 32 frames a step. The player tells the view nothing.
    let last = 0;
    for (let f = 3072; f >= 2720; f -= 32) {
      machine.restore(states[f]);
      // One frame without a button draws each step, as in the player.
      machine.setButtons(0, 0);
      rules.beforeFrame();
      machine.runFrame();
      assert.deepEqual(against(ground[f], groundLeft(picture.map!, 40)), { back: 0, lost: 0 }, `${name}: back at frame ${f}`);
      last = f;
    }
    machine.restore(states[last]);
    for (let f = last; f < 3100; f++) {
      machine.setButtons(0, held[f]);
      rules.beforeFrame();
      machine.runFrame();
      assert.deepEqual(against(ground[f], groundLeft(picture.map!, 40)), { back: 0, lost: 0 }, `${name}: on again at frame ${f}`);
    }
  }
});

test("Gorgon: the Sever beam goes on past the old right edge, whole", (t) => {
  if (roms.length === 0) return t.skip("Thunder Force III ROM not present locally");
  for (const { name, path } of roms) {
    const { machine, step, picture } = fly(cartridgeImage(new Uint8Array(readFileSync(path))), buttons(GORGON), 5279);
    // Two beams, 32 pixels further on each frame; the game itself draws nothing past x = 320.
    const drawn: number[][] = [];
    for (let f = 5279; f <= 5285; f++) {
      step();
      const { extraCount, extraEntry } = picture.map!;
      drawn.push(Array.from({ length: extraCount ?? 0 }, (_, i) => extraEntry![i * 4]));
    }
    assert.deepEqual(drawn, [[], [], [], [], [341], [341, 373], [341, 373, 405]], name);
    // The picture has the beam's light where the game has no sprite.
    const y = 98 + 4;
    let lit = 0;
    for (let x = 330; x < 330 + 60; x++) if ((picture.pixels[y * WIDTH + SIDE + x] & 0xff) > 200) lit++;
    assert.equal(lit, 60, `${name}: beam at line ${y}`);
    assert.equal(machine.ram[0xf2bd] & 1, 1);
  }
});
