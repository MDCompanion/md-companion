// Thunder Force II, top view: ground enemies the game has not woken yet are drawn where, and as, they
// are the moment it wakes them. Proved on the ones that are awake: for each, the game's own record
// against what the module would draw if it still waited. And in the picture each enemy is there once.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { direction, GROUND_ENTRIES, GROUND_LIST, GroundEnemies, kindOf, near } from "../ground.ts";
import { BUILD_START, codeShift, LIST_SENT, LIST_SPRITES } from "../sprites.ts";
import { wideView } from "../wideview.ts";
import { copies, demoAt } from "./uncut.ts";

const word = (mem: Uint8Array, at: number) => (mem[at & 0xffff] << 8) | mem[(at + 1) & 0xffff];
const signed = (v: number) => (v << 16) >> 16;
const found = copies();
const skip = found.length === 0 && "Thunder Force II ROM not present locally";

test("both releases are checked", { skip }, () => assert.equal(found.length, 2));

test("directions straight down and up need no table", () => {
  const none = new Uint8Array(0x11000);
  assert.deepEqual([direction(none, 0, 50), direction(none, 0, -50)], [4, 12]);
});

/** Compares every awake ground enemy with the module's own answer, each time the game builds its sprites. */
function checkAwake(m: Genesis, rom: Uint8Array, kinds: Set<string>, label: string): void {
  const ground = new GroundEnemies(rom);
  let turns = 0;
  m.onExec(BUILD_START[0] + codeShift(rom)!, () => {
    const { ram } = m;
    ground.build(ram);
    if (++turns < 3) return; // the picture of an aiming one needs the camera of the turn before
    for (let n = 0; n < GROUND_ENTRIES; n++) {
      const at = GROUND_LIST + n * 8;
      const kind = ram[at + 2];
      const record = 0x8000 + ram[at + 7] * 64;
      // Awake, and still what the list says (not exploding).
      if (!kind || !ram[at + 7] || !ram[record] || word(ram, record + 2) !== kind) continue;
      // The builder has yet to move the record by the camera's step.
      const got = {
        x: signed(word(ram, record + 0x10) - word(ram, 0x99ba)),
        y: signed(word(ram, record + 0x12) - word(ram, 0x99bc)),
        tile: word(ram, record + 6),
        wide: word(ram, record + 0x1c),
        tall: word(ram, record + 0x1e),
      };
      const { wide, tall } = kindOf(rom, kind);
      const x = near(ram[at] * 8 - word(ram, 0x99a2), 160);
      const y = near(ram[at + 1] * 8 - word(ram, 0x99a4), 112);
      assert.deepEqual(got, { x, y, tile: ground.tile(n), wide, tall }, `${label} frame ${m.frame}: entry ${n}, kind ${kind}`);
      kinds.add(`${word(ram, 0x981a)}:${kind}`);
    }
  });
}

/** Every ground enemy that touches the picture is drawn once on each frame, waiting or awake. */
function checkOnce(rom: Uint8Array, start: ReturnType<Genesis["snapshot"]>, frames: number, label: string) {
  const plain = new Genesis(rom, { sound: true });
  const m = new Genesis(rom, { sound: true, render: drawWide });
  const view = wideView(m);
  view.viewWidth = 640;
  view.viewHeight = 360;
  const inside = view as unknown as { spriteSet: Uint8Array; spriteEntry: Int16Array; extraCount: number; extraEntry: Int16Array };
  interface Enemy {
    n: number;
    awake: boolean;
    same: boolean;
    x: number;
    y: number;
    wide: number;
    tall: number;
  }
  let building: Enemy[] = [];
  let onShow = building;
  const shift = codeShift(rom)!;
  plain.onExec(BUILD_START[0] + shift, () => {
    const { ram } = plain;
    building = [];
    for (let n = 0; n < GROUND_ENTRIES; n++) {
      const at = GROUND_LIST + n * 8;
      const slot = ram[at + 7];
      const { wide, tall } = kindOf(rom, ram[at + 2]);
      if (!ram[at + 2] || !wide) continue;
      const same = !slot || (ram[0x8000 + slot * 64] !== 0 && word(ram, 0x8002 + slot * 64) === ram[at + 2]);
      const x = near(ram[at] * 8 - word(ram, 0x99a2), 160);
      const y = near(ram[at + 1] * 8 - word(ram, 0x99a4), 112) + 16;
      building.push({ n, awake: slot !== 0, same, x, y, wide, tall });
    }
  });
  plain.onExec(LIST_SENT + shift, () => (onShow = building));
  plain.restore(start);
  m.restore(start);
  const before = new Map<number, boolean>();
  const seen = { waiting: 0, handedOver: 0 };
  for (let f = 0; f < frames; f++) {
    view.beforeFrame();
    m.runFrame();
    plain.runFrame();
    if (f < 3) continue;
    const where = `${label} frame ${m.frame}`;
    assert.ok(wideRenderer(m)!.mapDrawn, `${where}: drawn wide`);
    const { vram } = m.vdp;
    const drawn: string[] = [];
    for (let n = 40; n < LIST_SPRITES; n++) {
      const at = 0xa800 + n * 8;
      if (inside.spriteSet[n]) drawn.push(inside.spriteEntry.subarray(n * 4, n * 4 + 3).join());
      else drawn.push([signed(word(vram, at + 6)) - 128, word(vram, at) - 128, vram[at + 2] & 15].join());
    }
    for (let e = 0; e < inside.extraCount; e++) drawn.push(inside.extraEntry.subarray(e * 4, e * 4 + 3).join());
    for (const e of onShow) {
      if (!e.same || e.x >= 480 || e.x + e.wide * 8 <= -160 || e.y >= 292 || e.y + e.tall * 8 <= -68) continue;
      const corner = [e.x, e.y, ((Math.min(4, e.wide) - 1) << 2) | (Math.min(4, e.tall) - 1)].join();
      assert.equal(drawn.filter((d) => d === corner).length, 1, `${where}: entry ${e.n} at ${corner}`);
      if (!e.awake) seen.waiting++;
      if (before.has(e.n) && before.get(e.n) !== e.awake) seen.handedOver++;
      before.set(e.n, e.awake);
    }
  }
  return seen;
}

for (const { version, rom } of found) {
  test(`${version}: waiting ground enemies in the demo's first stage`, () => {
    const m = demoAt(rom, 2280);
    const seen = checkOnce(rom, m.snapshot(), 260, version);
    assert.ok(seen.waiting > 500 && seen.handedOver > 5, JSON.stringify(seen));
    const kinds = new Set<string>();
    checkAwake(m, rom, kinds, version);
    while (m.frame < 5500) m.runFrame();
    for (const kind of ["1:1", "1:2", "1:3", "1:4", "1:16", "1:17", "1:18"]) assert.ok(kinds.has(kind), `kind ${kind} was awake`);
  });

  test(`${version}: the ground enemies of the later stages, from a start the test makes`, () => {
    // The stage number is written into the game's memory on the title screen, and nobody steers: an extra
    // check of the drawing, not evidence that these stages were reached by play.
    const kinds = new Set<string>();
    for (const stage of [3, 4, 5]) {
      const m = demoAt(rom, 700);
      checkAwake(m, rom, kinds, `${version} stage ${stage}`);
      m.ram[0x9825] = stage;
      m.setButtons(0, buttonMask("Start"));
      for (let i = 0; i < 10; i++) m.runFrame();
      for (let i = 0; i < 1500; i++) {
        m.setButtons(0, i > 700 ? buttonMask(i % 400 < 200 ? "Right" : "Down") : 0);
        m.runFrame();
      }
    }
    assert.ok([...kinds].some((k) => k.startsWith("3:")) && [...kinds].some((k) => k.startsWith("4:")), [...kinds].join(" "));
    assert.ok(kinds.has("5:9"), [...kinds].join(" "));
  });
}
