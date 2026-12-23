// The Tweaks (houserules.ts). The first and last tests need only the ROM (the last plays the
// opening route's buttons from power-on, about 30 seconds); the others need the saved town
// position sf2_town (local/runtime/dev), and are skipped without them. The patch is put on the
// machine's copy of the ROM, as the player does. The game is driven by buttons only; the one
// exception is the encounter draw test, which runs the patched routine on its own (no game
// running) with the step counter set to 0 before each draw.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { patchFits, patchValid } from "../../../machine/src/patch.ts";
import { FAST_WALKING, HALF_RANDOM_BATTLES, NO_RANDOM_BATTLES, REWARDS_X15, REWARDS_X2, REWARDS_X3, houseRules } from "../houserules.ts";
import { masksPerFrame } from "../../../machine/src/script.ts";
import { layoutWord } from "../map.ts";
import { ROM_SIZE, game } from "../module.ts";
import { Session, romFile } from "../tools/harness.ts";
import { localPath } from "../../shared/localdata.ts";
import { MACROS } from "../tools/macros.ts";

const romPath = romFile();
const rom = romPath ? new Uint8Array(readFileSync(romPath)) : null;
const TOWN = localPath("runtime/dev/sf2_town.state");
const skip = rom === null ? "needs the verified ROM" : existsSync(TOWN) ? false : "needs the position sf2_town (local/runtime/dev)";
const town = () => decodeState(new Uint8Array(readFileSync(TOWN))) as MachineState;
const SQUARE = 384; // sixteenths of a pixel
const w = (m: Genesis, at: number) => (m.ram[at] << 8) | m.ram[at + 1];
const leader = (m: Genesis) => [w(m, 0xa902), w(m, 0xa904)];

test("the module offers three Tweaks, each choice a well formed patch that fits the verified ROM", {
  skip: rom === null ? "needs the verified ROM" : false,
}, () => {
  assert.equal(game.houseRules, houseRules);
  assert.deepEqual(
    houseRules.map((r) => [r.id, r.normal, r.changed, (r.more ?? []).map((m) => m.label)]),
    [
      ["walking", "Normal", "Fast", []],
      ["encounters", "Normal", "Off", ["Two thirds", "Half", "A third"]],
      ["rewards", "Normal", "x2", ["x1.5", "x3"]],
    ],
  );
  // Lowering the encounters asks to raise the rewards, as Phantasy Star IV does.
  assert.deepEqual(
    houseRules.find((r) => r.id === "encounters")!.more!.map((m) => m.suggest),
    [
      { rule: "rewards", value: "x1.5" },
      { rule: "rewards", value: "on" },
      { rule: "rewards", value: "x3" },
    ],
  );
  const patches = houseRules.flatMap((r) => [r.patch, ...(r.more ?? []).map((m) => m.patch)]);
  for (const p of patches) {
    assert.ok(patchValid(p, ROM_SIZE), p.id);
    assert.ok(patchFits(rom!, p), p.id);
  }
  // One choice of each Tweak at a time, and every pair of Tweaks fits together (no shared bytes).
  const spans = (p: typeof FAST_WALKING) => p.edits.flatMap((e) => e.put.map((_, i) => e.at + i));
  const choicesOf = (r: (typeof houseRules)[number]) => [r.patch, ...(r.more ?? []).map((m) => m.patch)];
  for (const ra of houseRules)
    for (const rb of houseRules)
      if (ra !== rb)
        for (const a of choicesOf(ra))
          for (const b of choicesOf(rb)) assert.ok(!spans(a).some((x) => spans(b).includes(x)), `${a.id} ${b.id}`);
  // Story battles: no encounter patch touches CheckRandomBattle before the draw ($47856-$47879:
  // the completed-flag test and the step counter test).
  for (const p of [NO_RANDOM_BATTLES, ...houseRules.find((r) => r.id === "encounters")!.more!.map((m) => m.patch)])
    for (const e of p.edits) assert.ok(e.at >= 0x4787a, p.id);
});

test("Random encounters: the repeat-battle draw, fed with the step counter run out, starts 1 in 8, 12, 16, 24 and never when Off", {
  skip,
}, () => {
  // The routine CheckRandomBattle from the draw on ($4786E, after the won-battle test), run on
  // the machine 20,000 times per choice; the counter is set to 0 before each draw. The game is
  // not running here: this measures the patched routine itself.
  const enc = houseRules.find((r) => r.id === "encounters")!;
  const choices: [string, typeof FAST_WALKING | null, number][] = [
    ["Normal", null, 8],
    ["Off", enc.patch, 0],
    ...enc.more!.map((m, i): [string, typeof FAST_WALKING, number] => [m.label, m.patch, [12, 16, 24][i]]),
  ];
  for (const [name, patch, every] of choices) {
    const m = new Genesis(rom!, {});
    m.restore(town());
    if (patch) assert.equal(m.applyPatch(patch), "done");
    let battles = 0;
    const N = 20000;
    for (let i = 0; i < N; i++) {
      m.ram[0xb196] = 0;
      m.ram[0xb197] = 0;
      m.cpu.setSR(0x2700);
      m.cpu.pc = 0x4786e;
      for (let guard = 0; m.cpu.pc !== 0x47896 && guard < 1000; guard++) m.cpu.step();
      if ((m.cpu.r[1] & 0xffff) !== 0) battles++;
      else assert.ok(w(m, 0xb196) >= 2 && w(m, 0xb196) <= 5, `${name}: the counter is set to 2-5 steps`);
    }
    if (every === 0) assert.equal(battles, 0, name);
    else assert.ok(Math.abs(N / battles - every) < every * 0.06, `${name}: 1 in ${(N / battles).toFixed(2)}`);
  }
});

const ZONE = localPath("states/shining-force-2/zone_ready.state");
test("Random encounters in play: on the band of map 66 where battle 3 was won, it comes back with Normal, later with Half, and never with Off", {
  skip: rom === null ? "needs the verified ROM" : existsSync(ZONE) ? false : "needs the state zone_ready (local/states/shining-force-2)",
}, () => {
  // The state: battle 3 won (scripts/field.route.txt), on map 66 beside the band of squares whose
  // zone event checks battle 3, the step counter at 0 after two map loads. The walk steps between
  // two squares of the band by buttons; the step a battle starts on, or -1.
  const walk = (patch: typeof FAST_WALKING | null, steps: number): number => {
    const s = new Session(rom!, false);
    s.machine.restore(decodeState(new Uint8Array(readFileSync(ZONE))) as MachineState);
    if (patch) assert.equal(s.machine.applyPatch(patch), "done");
    for (let step = 0; step < steps; step++) {
      MACROS.walk(s, [step % 2 ? "16,21" : "15,21"]);
      if (s.machine.ram[0xf712] !== 0xff) {
        assert.equal(s.machine.ram[0xf712], 3, "the battle that comes back is battle 3");
        return step;
      }
    }
    return -1;
  };
  const normal = walk(null, 60);
  assert.equal(normal, 13);
  // The same draws in the same order: a fraction can only start it later, here at the 42nd step.
  assert.equal(walk(HALF_RANDOM_BATTLES, 60), 42);
  assert.equal(walk(NO_RANDOM_BATTLES, 80), -1);
});

test("Fast walk: the same walk in the town takes half the frames and ends on the same whole square", { skip }, () => {
  const sinkL = new Float32Array(4096);
  const sinkR = new Float32Array(4096);
  const result: { frames: number; end: number[] }[] = [];
  for (const fast of [false, true]) {
    const m = new Genesis(rom!, { sound: true, battery: true });
    m.restore(town());
    if (fast) assert.equal(m.applyPatch(FAST_WALKING), "done");
    const [x0, y0] = leader(m);
    let frames = -1;
    for (let i = 0; i < 160; i++) {
      m.setButtons(0, i < 60 ? buttonMask("Right") : 0);
      m.runFrame();
      m.sound!.drain(sinkL, sinkR);
      const [x, y] = leader(m);
      if (frames < 0 && Math.abs(x - x0) + Math.abs(y - y0) >= 4 * SQUARE) frames = i + 1;
    }
    result.push({ frames, end: leader(m) });
  }
  const [normal, fast] = result;
  assert.ok(normal.frames > 40 && fast.frames > 0, `Normal ${normal.frames}, Fast ${fast.frames}`);
  assert.ok(Math.abs(fast.frames * 2 - normal.frames) <= 2, `Normal ${normal.frames}, Fast ${fast.frames}`);
  assert.deepEqual(fast.end, normal.end);
  for (const v of fast.end) assert.equal(v % SQUARE, 0);
});

test("Fast walk: after a fast walk a door still opens and a person still talks", { skip }, () => {
  const s = new Session(rom!, false);
  s.machine.restore(town());
  assert.equal(s.machine.applyPatch(FAST_WALKING), "done");
  assert.equal(MACROS.walk(s, ["41,15"]), "at 41,15");
  const door = layoutWord(s.machine.ram, 41, 13);
  for (let k = 0; k < 3; k++) {
    s.run(8, "Up");
    s.run(30);
  }
  assert.notEqual(layoutWord(s.machine.ram, 41, 13), door, "the door square changed (opened)");
  assert.deepEqual(leader(s.machine), [41 * SQUARE, 10 * SQUARE]);
  const said = MACROS.talk(s, ["1"]) ?? "";
  assert.match(said, /2 presses/, said);
});

test("Battle rewards x2: the first battle's first four actions give twice the experience and the gold, shown and added", {
  skip: rom === null ? "needs the verified ROM" : false,
}, () => {
  // The opening route's buttons from power-on (scripts/opening.script.json) to just before the
  // first action is paid, then the same buttons on with the rule Normal and with x2. The awards
  // are read where the game has the number it shows and adds ($A846 experience, $A84C gold).
  // Level 2 comes after the fourth action, and from then the two games part (the level-up draws
  // the new stats), so the comparison stops there.
  const script = JSON.parse(readFileSync(resolve(import.meta.dirname, "../scripts/opening.script.json"), "utf8"));
  const masks = masksPerFrame(script);
  const L = new Float32Array(4096);
  const R = new Float32Array(4096);
  const m = new Genesis(rom!, { sound: true, battery: true });
  const run = (to: number, hook?: (cpu: typeof m.cpu) => void) => {
    while (m.frame < to) {
      m.setButtons(0, masks[m.frame] ?? 0);
      m.runFrame(hook);
      m.sound!.drain(L, R);
    }
  };
  run(26300);
  const start = m.snapshot();
  const gold = () => ((m.ram[0xf600] << 24) | (m.ram[0xf601] << 16) | (m.ram[0xf602] << 8) | m.ram[0xf603]) >>> 0;
  const seen: Record<string, { exp: number[]; gold: number[]; have: number }> = {};
  for (const name of ["Normal", "x2"]) {
    m.restore(start);
    if (name === "x2") assert.equal(m.applyPatch(REWARDS_X2), "done");
    const got = { exp: [] as number[], gold: [] as number[], have: 0 };
    run(30700, (cpu) => {
      if (cpu.pc === 0xa846) got.exp.push(cpu.r[1] & 0xffff);
      if (cpu.pc === 0xa84c) got.gold.push(cpu.r[1] >>> 0);
    });
    got.have = gold();
    seen[name] = got;
  }
  const n = seen.Normal;
  const x = seen.x2;
  assert.equal(n.exp.length, 4, JSON.stringify(seen));
  assert.deepEqual(
    x.exp,
    n.exp.map((v) => v * 2),
    JSON.stringify(seen),
  );
  assert.deepEqual(
    x.gold,
    n.gold.map((v) => v * 2),
    JSON.stringify(seen),
  );
  assert.ok(
    n.gold.some((v) => v > 0),
    JSON.stringify(seen),
  );
  const before = n.have - n.gold.reduce((a, b) => a + b, 0);
  assert.equal(x.have - before, 2 * (n.have - before));

  // x1.5 and x3: the first action's award, before any level-up parts the games (the gold kept to 65535).
  for (const [patch, scale] of [
    [REWARDS_X15, (v: number) => v + (v >> 1)],
    [REWARDS_X3, (v: number) => 3 * v],
  ] as const) {
    for (const p of [REWARDS_X2, REWARDS_X15]) if (m.hasPatch(p.id)) assert.equal(m.removePatch(p.id), "done");
    m.restore(start);
    assert.equal(m.applyPatch(patch), "done");
    let exp = -1;
    let paid = -1;
    run(30700, (cpu) => {
      if (cpu.pc === 0xa846 && exp < 0) exp = cpu.r[1] & 0xffff;
      if (cpu.pc === 0xa84c && paid < 0) paid = cpu.r[1] >>> 0;
    });
    assert.equal(exp, scale(n.exp[0]) & 0xffff, patch.id);
    assert.equal(paid, Math.min(0xffff, scale(n.gold[0])), patch.id);
  }
});
