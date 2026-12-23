// Checks the Tweaks (houserules.ts) by pressing buttons only. Prints numbers only, and writes them
// to local/logs/housecheck_<what>.txt.
//
//   node packages/games/phantasy-star-4/tools/housecheck.ts encounters [--walk 20000]
//   node packages/games/phantasy-star-4/tools/housecheck.ts walking
//
// encounters:
//   1. scripts `fieldbattle` (from position field_edge, which cannot be made at present) and
//      `dungeon` (from position dungeon), each with the rule off and
//      on: the frame on which a random battle starts (routine 20).
//   2. a long walk with the rule on from the field and dungeon positions (directions held 8 to
//      40 frames, chosen by a fixed sequence): battles met; and with the rule off, the frame of
//      the first battle the same walk meets.
//   3. whole scripts with the rule on against the plain machine: the first frame on which work
//      RAM differs (none expected before a random battle would have started).
// walking:
//   1. every free-control map position, each of four directions: the plain machine holds the
//      direction 96 frames, the fast one 48; both let go and settle. Counts: rests off the
//      grid, stuck (plain moved, fast did not), end positions apart by more than one step, and
//      followers out of line (a follower not on the grid, or not where the plain one is).
//   2. walks through doors, one step at a time (each step: hold the direction until the step
//      starts), plain and fast from the same position: after every step the party's positions
//      and the map must be equal.
//   3. along a script with scripted scenes: which step table each step start took, by routine.
// Both machines in 1 and 2 have random battles off, so a battle does not cut a walk short.
// HOUSE_DEBUG=1 in the environment prints, for 2, the party at each checkpoint and the objects
// near the leader where a step could not be taken (positions only).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { masksPerFrame } from "../../../machine/src/script.ts";
import { FAST_WALKING, HALF_RANDOM_BATTLES, NO_RANDOM_BATTLES, THIRD_RANDOM_BATTLES, TWO_THIRDS_RANDOM_BATTLES } from "../houserules.ts";
import type { RomPatch } from "../../../machine/src/patch.ts";
import { DEV, DIRS, ROOT, hash, sinkL, sinkR, w } from "../../housecheckkit.ts";
import { lit } from "./fields.ts";

const cfg = JSON.parse(readFileSync(resolve(ROOT, "local/config.json"), "utf8"));
const rom = new Uint8Array(readFileSync(cfg.romPath));
const args = process.argv.slice(2);
const take = (flag: string): string | undefined => {
  const i = args.indexOf(flag);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
const what = args.shift();
const walkFrames = Number(take("--walk") ?? 20000);

const s = (m: Genesis, at: number) => (w(m, at) << 16) >> 16;
const routine = (m: Genesis) => w(m, 0xec20);
const mode = (m: Genesis) => w(m, 0xef00);
const map = (m: Genesis) => w(m, 0xec28);
/** The party's records ($FFC000, $40 bytes each): x and y of each member present. */
const PARTY = [0xc000, 0xc040, 0xc080, 0xc0c0, 0xc100];
const party = (m: Genesis) => PARTY.filter((r) => w(m, r) !== 0).map((r) => [s(m, r + 0x30), s(m, r + 0x34)]);
/** True while no party member is in the middle of a step (step lengths left at $28 and $2A). */
const atRest = (m: Genesis) => PARTY.every((r) => w(m, r + 0x28) === 0 && w(m, r + 0x2a) === 0);
const free = (m: Genesis) => mode(m) === 12 && routine(m) === 0 && m.ram[0xec9a] === 0 && lit(m);

function machine(patches: RomPatch[], state?: MachineState): Genesis {
  const m = new Genesis(rom, { sound: true });
  if (state) m.restore(state);
  for (const p of patches) {
    const r = m.applyPatch(p);
    if (r !== "done") throw new Error(`${p.id}: ${r}`);
  }
  return m;
}
function step(m: Genesis, mask: number): void {
  m.setButtons(0, mask);
  m.runFrame();
  m.sound!.drain(sinkL, sinkR);
}
const state = (name: string): MachineState | null => {
  const file = resolve(DEV, `${name}.state`);
  return existsSync(file) ? (decodeState(new Uint8Array(readFileSync(file))) as MachineState) : null;
};
const scriptMasks = (name: string) =>
  masksPerFrame(JSON.parse(readFileSync(resolve(ROOT, `packages/games/phantasy-star-4/scripts/${name}.script.json`), "utf8")));

const out: string[] = [];
const say = (line: string) => {
  out.push(line);
  console.log(line);
};

/** A fixed sequence of numbers (the same walk every run). */
function sequence(seed: number): () => number {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    return x >>> 8;
  };
}

if (what === "half") {
  // The same six walks as the encounter check, each the full length. A battle stops a walk (the
  // directions do not finish it), so the count is taken from the check itself: the Off patch
  // keeps the party walking and does not change the number the check draws or the steps. A draw
  // whose low 5 bits are zero is a battle at Normal; low 6 bits, one at Half. The flag's other
  // test is 7 bits at Normal and 8 at Half. One of the draws that only Normal accepts is then
  // reached on a fresh machine with no patch and with Half, and only the first starts a battle.
  const names = ["field", "field_far", "field_edge", "field_after_battle", "dungeon", "after_battle"];
  let normal = 0;
  let half = 0;
  let twoThirds = 0;
  let oneThird = 0;
  let frames = 0;
  let sample = null as { name: string; at: number } | null; // set inside the loop's callback
  let twoMiss = null as { name: string; at: number } | null; // set inside the loop's callback
  let twoHit = null as { name: string; at: number } | null; // set inside the loop's callback
  let thirdHit = null as { name: string; at: number } | null; // set inside the loop's callback
  for (const name of names) {
    const st = state(name);
    if (!st) {
      say(`${name}: no position`);
      continue;
    }
    const m = machine([NO_RANDOM_BATTLES], st);
    let n = 0;
    let h = 0;
    let t = 0;
    let a = 0;
    let blocked = false;
    const tally = (mm: Genesis, narrow: number, wide: number) => {
      const d0 = mm.cpu.r[0] & 0xffff;
      const normalPass = (d0 & narrow) === 0;
      const halfPass = (d0 & wide) === 0;
      const twoDiv = narrow === 0x1f ? 48 : 192;
      const thirdDiv = narrow === 0x1f ? 96 : 384;
      const twoPass = d0 % twoDiv === 0;
      const thirdPass = d0 % thirdDiv === 0;
      if (normalPass) n++;
      if (halfPass) h++;
      if (twoPass) t++;
      if (thirdPass) a++;
      if (!blocked && normalPass && !halfPass && !sample) sample = { name, at: f + 1 };
      if (!twoMiss && normalPass && !twoPass) twoMiss = { name, at: f + 1 };
      if (!twoHit && twoPass) twoHit = { name, at: f + 1 };
      if (!thirdHit && thirdPass) thirdHit = { name, at: f + 1 };
      if (normalPass || halfPass) blocked = true;
    };
    m.onExec(0x578b0, (mm) => tally(mm, 0x1f, 0x3f));
    m.onExec(0x578b8, (mm) => tally(mm, 0x7f, 0xff));
    const next = sequence(name.length * 7919 + 1);
    let f = 0;
    while (f < walkFrames) {
      const dir = DIRS[next() % 4];
      const hold = 8 + (next() % 33);
      for (let i = 0; i < hold && f < walkFrames; i++, f++) step(m, buttonMask(dir));
    }
    normal += n;
    half += h;
    twoThirds += t;
    oneThird += a;
    frames += f;
    say(`walk from ${name}: ${f} frames, battles at Normal ${n}, at Two thirds ${t}, at Half ${h}, at A third ${a}`);
  }
  say(`walks: ${frames} frames, battles at Normal ${normal}, at Two thirds ${twoThirds}, at Half ${half}, at A third ${oneThird}`);
  if (sample) {
    const replay = (patch: RomPatch | null): number => {
      const g = machine(patch ? [patch] : [], state(sample!.name)!);
      const next = sequence(sample!.name.length * 7919 + 1);
      let f = 0;
      while (f < sample!.at) {
        const dir = DIRS[next() % 4];
        const hold = 8 + (next() % 33);
        for (let i = 0; i < hold && f < sample!.at; i++, f++) step(g, buttonMask(dir));
      }
      return routine(g);
    };
    say(
      `a draw only Normal accepts, walk from ${sample.name} frame ${sample.at}: routine with no patch ${replay(null)}, with Half ${replay(HALF_RANDOM_BATTLES)}`,
    );
  }
  for (const [label, where, patch] of [
    ["only Normal, not Two thirds", twoMiss, TWO_THIRDS_RANDOM_BATTLES],
    ["Two thirds accepts", twoHit, TWO_THIRDS_RANDOM_BATTLES],
    ["A third accepts", thirdHit, THIRD_RANDOM_BATTLES],
  ] as const) {
    if (!where) continue;
    const replayAt = (p: RomPatch | null): number => {
      const g = machine(p ? [p] : [], state(where.name)!);
      const next = sequence(where.name.length * 7919 + 1);
      let f = 0;
      while (f < where.at) {
        const dir = DIRS[next() % 4];
        const hold = 8 + (next() % 33);
        for (let i = 0; i < hold && f < where.at; i++, f++) step(g, buttonMask(dir));
      }
      return routine(g);
    };
    say(`${label}, walk from ${where.name} frame ${where.at}: routine with no patch ${replayAt(null)}, with the rate ${replayAt(patch)}`);
  }
  const masks = scriptMasks("field");
  const st = state("after_battle");
  if (st && masks.length) {
    for (const [label, patch] of [
      ["normal", null],
      ["half", HALF_RANDOM_BATTLES],
    ] as const) {
      const m = machine(patch ? [patch] : [], st);
      let frame = -1;
      let where = -1;
      while (m.frame < masks.length) {
        step(m, masks[m.frame]);
        if (mode(m) === 20) {
          frame = m.frame;
          where = map(m);
          break;
        }
      }
      say(
        `field script from after_battle, ${label}: mode 20 at frame ${frame < 0 ? "none" : frame}, map ${where}, routine ${frame < 0 ? "none" : routine(m)}`,
      );
    }
  }
} else if (what === "encounters") {
  for (const [script, from] of [
    ["fieldbattle", "field_edge"],
    ["dungeon", "dungeon"],
  ]) {
    const st = state(from);
    if (!st) {
      say(`${script}: no position ${from}`);
      continue;
    }
    const masks = scriptMasks(script);
    for (const on of [false, true]) {
      const m = machine(on ? [NO_RANDOM_BATTLES] : [], st);
      let first = -1;
      let battles = 0;
      let last = routine(m);
      while (m.frame < masks.length) {
        step(m, masks[m.frame]);
        const r = routine(m);
        if (r === 20 && last !== 20) {
          battles++;
          if (first < 0) first = m.frame;
        }
        last = r;
      }
      say(
        `script ${script} from ${from}, rule ${on ? "on " : "off"}: random battles started ${battles}, first at frame ${first < 0 ? "none" : first} (to frame ${m.frame})`,
      );
    }
  }
  let total = 0;
  let totalBattles = 0;
  let totalSteps = 0;
  for (const name of ["field", "field_far", "field_edge", "field_after_battle", "dungeon", "after_battle"]) {
    const st = state(name);
    if (!st) continue;
    for (const on of [true, false]) {
      const m = machine(on ? [NO_RANDOM_BATTLES] : [], st);
      const next = sequence(name.length * 7919 + 1);
      let battles = 0;
      let first = -1;
      let steps = 0;
      let last = routine(m);
      let lastPos = party(m)[0]?.join(",");
      let f = 0;
      while (f < walkFrames) {
        const dir = DIRS[next() % 4];
        const hold = 8 + (next() % 33);
        for (let i = 0; i < hold && f < walkFrames; i++, f++) {
          step(m, buttonMask(dir));
          const r = routine(m);
          if (r === 20 && last !== 20) {
            battles++;
            if (first < 0) first = f;
          }
          last = r;
          const pos = party(m)[0]?.join(",");
          if (pos !== lastPos && atRest(m)) steps++;
          if (atRest(m)) lastPos = pos;
        }
        if (!on && first >= 0) break;
      }
      if (on) {
        total += f;
        totalBattles += battles;
        totalSteps += steps;
        say(
          `walk from ${name}, rule on : ${f} frames, ${steps} steps, random battles ${battles}, mode now ${mode(m)} routine ${routine(m)} map ${map(m)}`,
        );
      } else say(`walk from ${name}, rule off: first random battle after ${first < 0 ? `none in ${f}` : first} frames`);
    }
  }
  say(`walks with the rule on: ${total} frames, ${totalSteps} steps, random battles ${totalBattles}`);
  for (const [script, from] of [
    ["boot", ""],
    ["townwalk", "town"],
    ["field", "after_battle"],
    ["fieldbattle", "field"],
  ]) {
    const st = from ? state(from) : undefined;
    if (from && !st) continue;
    const masks = scriptMasks(script);
    const a = machine([], st ?? undefined);
    const b = machine([NO_RANDOM_BATTLES], st ?? undefined);
    let differ = -1;
    let battle2 = false;
    while (a.frame < masks.length) {
      step(a, masks[a.frame]);
      step(b, masks[b.frame]);
      if (mode(b) === 20) battle2 = true;
      if (differ < 0 && hash(a) !== hash(b)) differ = a.frame;
    }
    say(
      `script ${script}${from ? ` from ${from}` : ""} with the rule on: work RAM first differs at frame ${differ < 0 ? "never" : differ} of ${masks.length}; a battle ran: ${battle2 ? "yes" : "no"}`,
    );
  }
} else if (what === "walking") {
  const fast = [NO_RANDOM_BATTLES, FAST_WALKING];
  const slow = [NO_RANDOM_BATTLES];
  const totals = { tries: 0, offGrid: 0, stuck: 0, apart: 0, followers: 0, moved: 0, framesFast: 0 };
  const names = readdirStates().filter((n) => {
    const st = state(n)!;
    const m = machine([], st);
    return free(m);
  });
  for (const name of names) {
    const st = state(name)!;
    let line = `${name}:`;
    for (const dir of DIRS) {
      const results: { end: number[][]; offGrid: number; frames: number }[] = [];
      for (const [patches, hold] of [
        [slow, 96],
        [fast, 48],
      ] as const) {
        const m = machine([...patches], st);
        const start = party(m);
        let offGrid = 0;
        let f = 0;
        for (; f < hold; f++) step(m, buttonMask(dir));
        for (let i = 0; i < 40 && !(atRest(m) && free(m)); i++, f++) step(m, 0);
        for (let i = 0; i < 4; i++, f++) step(m, 0);
        // On the grid: every member at rest where its start was, modulo 16 (same map only).
        const end = party(m);
        if (map(m) === map(machine([], st)))
          end.forEach((p, i) => {
            if (start[i] && ((p[0] - start[i][0]) % 16 !== 0 || (p[1] - start[i][1]) % 16 !== 0)) offGrid++;
          });
        results.push({ end, offGrid, frames: f });
      }
      const [plain, quick] = results;
      totals.tries++;
      totals.offGrid += quick.offGrid;
      const st0 = party(machine([], st))[0];
      const movedPlain = plain.end[0][0] !== st0[0] || plain.end[0][1] !== st0[1];
      const movedFast = quick.end[0][0] !== st0[0] || quick.end[0][1] !== st0[1];
      if (movedPlain) totals.moved++;
      if (movedPlain && !movedFast) totals.stuck++;
      const d = Math.abs(plain.end[0][0] - quick.end[0][0]) + Math.abs(plain.end[0][1] - quick.end[0][1]);
      if (d > 16) totals.apart++;
      // Followers: each where the plain run's follower is, within one step.
      for (let i = 1; i < Math.min(plain.end.length, quick.end.length); i++) {
        const dd = Math.abs(plain.end[i][0] - quick.end[i][0]) + Math.abs(plain.end[i][1] - quick.end[i][1]);
        if (dd > 16) totals.followers++;
      }
      line += ` ${dir} ${movedPlain ? "moved" : "blocked"}${d ? ` apart ${d}` : ""}${quick.offGrid ? ` OFFGRID ${quick.offGrid}` : ""}`;
    }
    say(line);
  }
  say(
    `four directions from ${names.length} positions: ${totals.tries} tries, plain moved in ${totals.moved}; fast: off the grid ${totals.offGrid}, stuck ${totals.stuck}, leader apart by more than a step ${totals.apart}, followers apart by more than a step ${totals.followers}`,
  );

  const routes: [string, string, number][] = [
    ["town_far", "townwalk", 0], // town to a building
    ["after_battle_2", "field", 0], // the dungeon's maps and town maps, many doors
    ["scripted_scene_2_done", "field", 0], // out to the open field
    ["field", "fieldbattle", 0], // along terrain on the field
  ];
  for (const [from, route, which] of routes) {
    const st = state(from);
    if (!st) continue;
    const holds = routeHolds(route, from, which);
    const a = machine(slow, st);
    const b = machine(fast, st);
    const startsA = leaderSteps(a);
    const startsB = leaderSteps(b);
    let mismatches = 0;
    let checks = 0;
    let mapsA = 0;
    let mapsB = 0;
    let lastA = map(a);
    let lastB = map(b);
    let framesA = 0;
    let framesB = 0;
    let stuck = 0;
    const count = () => {
      if (map(a) !== lastA) mapsA++, (lastA = map(a));
      if (map(b) !== lastB) mapsB++, (lastB = map(b));
    };
    for (const [dir, n] of holds) {
      if (dir === "wait") {
        // Both wait as the route does; then party and map are compared.
        for (let i = 0; i < n; i++, framesA++, framesB++) {
          step(a, 0);
          step(b, 0);
          count();
        }
        checks++;
        if (map(a) !== map(b) || JSON.stringify(party(a)) !== JSON.stringify(party(b))) mismatches++;
        if (process.env.HOUSE_DEBUG)
          console.log(
            `  wait: plain map ${map(a)} ${JSON.stringify(party(a))} r${routine(a)}; fast map ${map(b)} ${JSON.stringify(party(b))} r${routine(b)}`,
          );
        continue;
      }
      // The plain machine does what the route does (tools/play.ts): hold n frames, then one released.
      const before = startsA.count;
      for (let i = 0; i <= n; i++, framesA++) {
        step(a, i < n ? buttonMask(dir) : 0);
        count();
      }
      // A step still under way ends on its own; the steps it started are counted when it does.
      const want = startsA.count - before;
      // The fast machine holds the direction until as many steps have started, then lets go.
      const from0 = startsB.count;
      let f = 0;
      for (; startsB.count - from0 < want && f < 60; f++, framesB++) {
        step(b, buttonMask(dir));
        count();
      }
      if (startsB.count - from0 < want) {
        stuck++;
        if (process.env.HOUSE_DEBUG) {
          const near: string[] = [];
          for (let r = 0xc300; r < 0xc800; r += 0x40) if (w(b, r) !== 0) near.push(`${s(b, r + 0x30)},${s(b, r + 0x34)}`);
          console.log(`  objects on the fast machine: ${near.join(" ")}`);
        }
        if (process.env.HOUSE_DEBUG)
          console.log(
            `  stuck: ${dir}:${n} wanted ${want} got ${startsB.count - from0}; plain map ${map(a)} ${JSON.stringify(party(a)[0])} r${routine(a)} m${mode(a)}; fast map ${map(b)} ${JSON.stringify(party(b)[0])} r${routine(b)} m${mode(b)}`,
          );
      }
    }
    for (let i = 0; i < 60; i++) {
      step(a, 0);
      step(b, 0);
      count();
    }
    checks++;
    if (map(a) !== map(b) || JSON.stringify(party(a)) !== JSON.stringify(party(b))) mismatches++;
    say(
      `steps from ${from} (route ${route}): ${startsA.count} steps; map changes plain ${mapsA}, fast ${mapsB}; at the end both on map ${map(a)}/${map(b)}; checkpoints (after each wait, and the end) where party or map differ: ${mismatches} of ${checks}; fast stuck ${stuck}; frames walking plain ${framesA}, fast ${framesB}`,
    );
  }

  // 3. Which table step starts take, by routine, along the boot script (scripted scenes and free walking).
  const m = machine(fast);
  const tally = new Map<string, number>();
  m.onExec(0x477be, (mm) => {
    const key = `routine ${routine(mm)} table ${(mm.cpu.r[1] & 0xffff) >> 7}`;
    tally.set(key, (tally.get(key) ?? 0) + 1);
  });
  const masks = scriptMasks("boot");
  while (m.frame < masks.length) step(m, masks[m.frame]);
  say(
    `boot script with fast walking: step tables taken: ${[...tally]
      .sort()
      .map(([k, n]) => `${k}: ${n}`)
      .join("; ")}`,
  );
} else {
  console.log("usage: housecheck.ts encounters [--walk N] | half [--walk N] | walking");
  process.exit(2);
}
mkdirSync(resolve(ROOT, "local/logs"), { recursive: true });
writeFileSync(resolve(ROOT, `local/logs/housecheck_${what}.txt`), out.join("\n") + "\n");

function readdirStates(): string[] {
  const positions: string[] = [];
  for (const f of ["boot", "conversation", "save", "save2", "townwalk", "dungeon", "field", "fieldbattle"]) {
    const file = resolve(ROOT, `packages/games/phantasy-star-4/scripts/${f}.positions.json`);
    if (!existsSync(file)) continue;
    for (const p of JSON.parse(readFileSync(file, "utf8")) as { name: string }[])
      if (existsSync(resolve(DEV, `${p.name}.state`))) positions.push(p.name);
  }
  return positions;
}

/**
 * The holds of a route file after the line naming position `from` (or from the start): every
 * "Dir:n" and "wait:n" token of the `which`-th line of steps after it, as [direction or "wait", frames].
 */
function routeHolds(route: string, from: string, which: number): [string, number][] {
  const lines = readFileSync(resolve(ROOT, `packages/games/phantasy-star-4/scripts/${route}.route.txt`), "utf8").split(/\r?\n/);
  let i = lines.findIndex((l) => l.startsWith(`pos:${from}:`));
  i = i < 0 ? 0 : i + 1;
  const stepLines = lines.slice(i).filter((l) => /^(Up|Down|Left|Right):\d+/.test(l));
  const line = stepLines[which] ?? "";
  return line
    .split(/\s+/)
    .filter((t) => /^(Up|Down|Left|Right|wait):\d+$/.test(t))
    .map((t) => [t.split(":")[0], Number(t.split(":")[1])]);
}

/** Counts the leader's step starts (the shared step routine taking a step of some length for $FFC000). */
function leaderSteps(m: Genesis): { count: number } {
  const c = { count: 0 };
  m.onExec(0x477ac, (mm) => {
    if ((mm.cpu.r[12] & 0xffff) === 0xc000 && ((mm.cpu.r[3] | mm.cpu.r[4]) & 0xffff) !== 0) c.count++;
  });
  return c;
}
