// Checks Phantasy Star II's Tweaks (houserules.ts) by pressing buttons only. Prints numbers only,
// and writes them to local/logs/housecheck_phantasy-star-2_<what>.txt.
//
//   node packages/games/phantasy-star-2/tools/housecheck.ts encounters [--walk N] | walking
//
// The encounter walk goes back and forth on ground where a random battle can happen, and reports
// counted steps. The walking check is separate.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { DEV, DIRS, ROOT, hash, sinkL, sinkR, w } from "../../housecheckkit.ts";
import { romForTool } from "../../library.ts";
import { FAST_WALKING as PS2_FAST_WALKING, NO_RANDOM_BATTLES as PS2_NO_RANDOM_BATTLES } from "../houserules.ts";

/**
 * Phantasy Star II, random encounters (houserules.ts). Buttons only. A battle is mode
 * byte $FFF600 = $14. Field and dungeon positions are the free-control saves on a map whose
 * encounter routine can start a battle (map 0 or 3, or a formation word set).
 */
function encountersPs2(perWalk: number): string[] {
  const ps2rom = new Uint8Array(readFileSync(romForTool(["--game", "phantasy-star-2"])));
  void perWalk;
  const lines: string[] = [];
  const say = (line: string) => {
    lines.push(line);
    console.log(line);
  };
  const modeOf = (m: Genesis) => m.ram[0xf600];
  const mapOf = (m: Genesis) => (m.ram[0xc640] << 8) | m.ram[0xc641];
  const encOf = (m: Genesis) => (m.ram[0xcb0c] << 8) | m.ram[0xcb0d];
  const formOf = (m: Genesis) => (m.ram[0xcb06] << 8) | m.ram[0xcb07] | ((m.ram[0xcb08] << 8) | m.ram[0xcb09]);
  const make = (on: boolean, state?: MachineState, battery?: Uint8Array): Genesis => {
    const m = new Genesis(ps2rom, { sound: true, battery: battery ?? true });
    if (state) m.restore(state);
    if (on) {
      const result = m.applyPatch(PS2_NO_RANDOM_BATTLES);
      if (result !== "done") throw new Error(result);
    }
    return m;
  };
  const go = (m: Genesis, mask: number): void => {
    m.setButtons(0, mask);
    m.runFrame();
    m.sound!.drain(sinkL, sinkR);
  };
  const loadState = (name: string): MachineState | null => {
    const file = resolve(DEV, `${name}.state`);
    return existsSync(file) ? (decodeState(new Uint8Array(readFileSync(file))) as MachineState) : null;
  };
  const shown = (n: number) => (n < 0 ? "none" : String(n));

  for (const script of ["field", "boot", "save"]) {
    const file = resolve(ROOT, `packages/games/phantasy-star-2/scripts/${script}.script.json`);
    if (!existsSync(file)) {
      say(`script ${script}: absent`);
      continue;
    }
    const scriptJson = JSON.parse(readFileSync(file, "utf8")) as {
      frames: number;
      events: { at: number; hold: number; buttons: string }[];
    };
    const masks = new Uint16Array(scriptJson.frames);
    const resets = new Set<number>();
    for (const e of scriptJson.events) {
      if (e.buttons === "reset") {
        resets.add(e.at);
        continue;
      }
      const mask = buttonMask(e.buttons);
      for (let f = e.at; f < e.at + e.hold && f < scriptJson.frames; f++) masks[f] |= mask;
    }
    let a = make(false);
    let b = make(true);
    let base = 0;
    let battlesA = 0;
    let battlesB = 0;
    let firstA = -1;
    let firstB = -1;
    let differ = -1;
    let lastA = modeOf(a);
    let lastB = modeOf(b);
    for (let t = 0; t < scriptJson.frames; t++) {
      if (resets.has(t)) {
        a = make(false, undefined, a.battery ? a.battery.slice() : undefined);
        b = make(true, undefined, b.battery ? b.battery.slice() : undefined);
        base = t;
        lastA = modeOf(a);
        lastB = modeOf(b);
      }
      go(a, masks[t] ?? 0);
      go(b, masks[t] ?? 0);
      const clock = base + a.frame;
      if (modeOf(a) === 0x14 && lastA !== 0x14) {
        battlesA++;
        if (firstA < 0) firstA = clock;
      }
      if (modeOf(b) === 0x14 && lastB !== 0x14) {
        battlesB++;
        if (firstB < 0) firstB = clock;
      }
      lastA = modeOf(a);
      lastB = modeOf(b);
      if (differ < 0 && hash(a) !== hash(b)) differ = clock;
    }
    say(`script ${script}, rule off: battles started ${battlesA}, first at frame ${shown(firstA)} (to frame ${scriptJson.frames})`);
    say(`script ${script}, rule on : battles started ${battlesB}, first at frame ${shown(firstB)} (to frame ${scriptJson.frames})`);
    say(`script ${script} with the rule on: work RAM first differs at frame ${differ < 0 ? "never" : differ} of ${scriptJson.frames}`);
  }

  const names: string[] = [];
  for (const file of ["boot", "field", "save"]) {
    const path = resolve(ROOT, `packages/games/phantasy-star-2/scripts/${file}.positions.json`);
    if (!existsSync(path)) continue;
    for (const row of JSON.parse(readFileSync(path, "utf8")) as { name: string; kind: string }[]) {
      if (!row.kind.startsWith("free control")) continue;
      const st = loadState(row.name);
      if (!st) continue;
      const m = make(false, st);
      const map = mapOf(m);
      if (modeOf(m) !== 0x0c) continue;
      if (map === 0 || map === 3 || formOf(m) !== 0) names.push(row.name);
    }
  }
  const OPP: Record<string, string> = { Left: "Right", Right: "Left", Up: "Down", Down: "Up" };
  const openDirs = (st: MachineState): string[] => {
    const open: string[] = [];
    for (const dir of DIRS) {
      const m = make(true, st);
      const map0 = mapOf(m);
      const x0 = w(m, 0xe40a);
      const y0 = w(m, 0xe40e);
      for (let i = 0; i < 48; i++) go(m, buttonMask(dir));
      const moved = w(m, 0xe40a) !== x0 || w(m, 0xe40e) !== y0;
      if (moved && mapOf(m) === map0 && modeOf(m) === 0x0c) open.push(dir);
    }
    return open;
  };
  const STEPS = 3000;
  say(`field or dungeon positions: ${names.length ? names.join(" ") : "none"}`);
  let totalSteps = 0;
  let totalBattles = 0;
  for (const name of names) {
    const st = loadState(name)!;
    const open = openDirs(st);
    const axis = (
      [
        ["Left", "Right"],
        ["Up", "Down"],
      ] as const
    ).find((pair) => pair.every((d) => open.includes(d)));
    if (!axis) {
      say(`walk from ${name}: no axis stays on encounter ground (open ${open.join(" ") || "none"})`);
      continue;
    }
    say(`walk from ${name}: back and forth ${axis[0]}/${axis[1]}`);
    for (const on of [true, false]) {
      const m = make(on, st);
      const map0 = mapOf(m);
      let dir: string = axis[0];
      let steps = 0;
      let leg = 0;
      let idle = 0;
      let battles = 0;
      let first = -1;
      let lastMode = modeOf(m);
      let lastEnc = encOf(m);
      let left = false;
      while (steps < (on ? STEPS : 3000) && !left) {
        go(m, buttonMask(dir));
        const mode = modeOf(m);
        if (mode === 0x14 && lastMode !== 0x14) {
          battles++;
          if (first < 0) first = steps;
        }
        lastMode = mode;
        if (mapOf(m) !== map0 || (mode !== 0x0c && mode !== 0x14)) left = true;
        const enc = encOf(m);
        if (enc !== lastEnc) {
          steps++;
          leg++;
          idle = 0;
          lastEnc = enc;
        } else idle++;
        if (leg >= 1 || idle > 40) {
          dir = OPP[dir];
          leg = 0;
          idle = 0;
        }
        if (!on && first >= 0) break;
      }
      if (on) {
        totalSteps += steps;
        totalBattles += battles;
        say(
          `walk from ${name}, rule on : ${steps} counter steps, battles ${battles}, left encounter ground ${left ? "yes" : "no"}, mode now ${modeOf(m)} map ${mapOf(m)}`,
        );
      } else say(`walk from ${name}, rule off: first battle at counter step ${first < 0 ? `none in ${steps}` : first}`);
    }
  }
  say(`walks with the rule on: ${totalSteps} counter steps, battles ${totalBattles}`);
  return lines;
}

/** Fast walking. Both machines have random battles off, so a battle does not cut a walk short. */
function walkingPs2(): string[] {
  const ps2rom = new Uint8Array(readFileSync(romForTool(["--game", "phantasy-star-2"])));
  const lines: string[] = [];
  const say = (line: string) => {
    lines.push(line);
    console.log(line);
  };
  const modeOf = (m: Genesis) => m.ram[0xf600];
  const mapOf = (m: Genesis) => (m.ram[0xc640] << 8) | m.ram[0xc641];
  const sw = (m: Genesis, at: number) => (((m.ram[at] << 8) | m.ram[at + 1]) << 16) >> 16;
  const SLOTS = [0xe400, 0xe440, 0xe480, 0xe4c0];
  const party = (m: Genesis): number[][] =>
    SLOTS.filter((r, i) => i === 0 || sw(m, r + 0x0a) !== 0 || sw(m, r + 0x0e) !== 0).map((r) => [sw(m, r + 0x0a), sw(m, r + 0x0e)]);
  const make = (fast: boolean, state?: MachineState): Genesis => {
    const m = new Genesis(ps2rom, { sound: true, battery: true });
    if (state) m.restore(state);
    for (const patch of fast ? [PS2_NO_RANDOM_BATTLES, PS2_FAST_WALKING] : [PS2_NO_RANDOM_BATTLES]) {
      const result = m.applyPatch(patch);
      if (result !== "done") throw new Error(result);
    }
    return m;
  };
  const go = (m: Genesis, mask: number): void => {
    m.setButtons(0, mask);
    m.runFrame();
    m.sound!.drain(sinkL, sinkR);
  };
  const loadState = (name: string): MachineState | null => {
    const file = resolve(DEV, `${name}.state`);
    return existsSync(file) ? (decodeState(new Uint8Array(readFileSync(file))) as MachineState) : null;
  };
  const names: string[] = [];
  for (const file of ["field", "save"]) {
    const path = resolve(ROOT, `packages/games/phantasy-star-2/scripts/${file}.positions.json`);
    if (!existsSync(path)) continue;
    for (const row of JSON.parse(readFileSync(path, "utf8")) as { name: string }[]) {
      if (names.includes(row.name)) continue;
      const st = loadState(row.name);
      if (!st) continue;
      if (modeOf(make(false, st)) === 0x0c) names.push(row.name);
    }
  }
  const HOLD = 64;
  const SETTLE = 32;
  let offGrid = 0;
  let stuck = 0;
  let followers = 0;
  let tries = 0;
  let wall = "";
  for (const name of names) {
    const st = loadState(name)!;
    let line = name;
    for (const dir of DIRS) {
      tries++;
      const ends: { dist: number; party: number[][]; map: number; mode: number; grid: number }[] = [];
      for (const fast of [false, true]) {
        const m = make(fast, st);
        const start = party(m);
        const map0 = mapOf(m);
        const mode0 = modeOf(m);
        for (let i = 0; i < HOLD; i++) go(m, buttonMask(dir));
        const dist = Math.abs(sw(m, 0xe40a) - start[0][0]) + Math.abs(sw(m, 0xe40e) - start[0][1]);
        for (let i = 0; i < SETTLE; i++) go(m, 0);
        const end = party(m);
        let grid = 0;
        if (mapOf(m) === map0 && modeOf(m) === mode0) {
          end.forEach((p, i) => {
            if (start[i] && ((p[0] - start[i][0]) % 16 !== 0 || (p[1] - start[i][1]) % 16 !== 0)) grid++;
          });
        }
        ends.push({ dist, party: end, map: mapOf(m), mode: modeOf(m), grid });
      }
      const [plain, quick] = ends;
      offGrid += quick.grid;
      if (plain.dist > 0 && quick.dist === 0 && quick.map === plain.map) stuck++;
      if (plain.map !== quick.map) stuck++;
      let lineOut = 0;
      for (let i = 1; i < Math.min(plain.party.length, quick.party.length); i++) {
        const po = Math.abs(plain.party[i][0] - plain.party[0][0]) + Math.abs(plain.party[i][1] - plain.party[0][1]);
        const qo = Math.abs(quick.party[i][0] - quick.party[0][0]) + Math.abs(quick.party[i][1] - quick.party[0][1]);
        if (po !== qo) {
          followers++;
          lineOut++;
        }
      }
      if (!wall && plain.dist > 0 && plain.dist < HOLD && plain.grid === 0 && quick.grid === 0)
        wall = `${name} ${dir} plain ${plain.dist} fast ${quick.dist}`;
      line += ` ${dir} plain ${plain.dist} fast ${quick.dist}${quick.grid ? ` OFFGRID ${quick.grid}` : ""}${lineOut ? ` LINE ${lineOut}` : ""}`;
    }
    say(line);
  }
  say(
    `four directions from ${names.length} positions, ${HOLD} frames then settle: ${tries} tries, off the grid ${offGrid}, stuck ${stuck}, followers not in line ${followers}`,
  );
  if (wall) say(`along a wall: ${wall}`);
  else say("along a wall: none");

  let door = "";
  for (const name of names) {
    const st = loadState(name)!;
    for (const dir of DIRS) {
      const found: { frame: number; map: number; mode: number }[] = [];
      for (const fast of [false, true]) {
        const m = make(fast, st);
        const map0 = mapOf(m);
        const mode0 = modeOf(m);
        let frame = -1;
        for (let i = 0; i < 240 && frame < 0; i++) {
          go(m, buttonMask(dir));
          if (mapOf(m) !== map0 || modeOf(m) !== mode0) frame = i;
        }
        found.push({ frame, map: mapOf(m), mode: modeOf(m) });
      }
      if (found[0].frame > 0 && found[1].frame > 0 && found[0].map === found[1].map && found[0].mode === found[1].mode && !door) {
        door = `${name} ${dir}: plain frame ${found[0].frame}, fast frame ${found[1].frame}, both mode ${found[1].mode} map ${found[1].map}`;
      }
    }
  }
  say(door ? `map change: ${door}` : "map change: none");

  const tally = (script: string): void => {
    const file = resolve(ROOT, `packages/games/phantasy-star-2/scripts/${script}.script.json`);
    const scriptJson = JSON.parse(readFileSync(file, "utf8")) as {
      frames: number;
      events: { at: number; hold: number; buttons: string }[];
    };
    const masks = new Uint16Array(scriptJson.frames);
    for (const e of scriptJson.events) {
      if (e.buttons === "reset") continue;
      const mask = buttonMask(e.buttons);
      for (let f = e.at; f < e.at + e.hold && f < scriptJson.frames; f++) masks[f] |= mask;
    }
    const plain = make(false);
    const fast = make(true);
    const counts: Record<string, number> = {};
    fast.onExec(0x3902, (mm) => {
      const a0 = mm.cpu.r[8] & 0xffff;
      const timer = (mm.ram[a0 + 0x28] << 8) | mm.ram[a0 + 0x29];
      const scripted = ((mm.ram[0xf750] << 8) | mm.ram[0xf751]) !== 0;
      const key = `${scripted ? "script" : "free"} timer ${timer}`;
      counts[key] = (counts[key] ?? 0) + 1;
    });
    let differ = -1;
    for (let t = 0; t < scriptJson.frames; t++) {
      go(plain, masks[t] ?? 0);
      go(fast, masks[t] ?? 0);
      if (differ < 0) {
        for (let i = 0; i < plain.ram.length; i++)
          if (plain.ram[i] !== fast.ram[i]) {
            differ = t;
            break;
          }
      }
    }
    const tallyText =
      Object.entries(counts)
        .map(([k, n]) => `${k}: ${n}`)
        .join("; ") || "none";
    say(
      `script ${script}: step starts ${tallyText}; work RAM first differs at frame ${differ < 0 ? "never" : differ} of ${scriptJson.frames}`,
    );
  };
  tally("boot");
  tally("field");
  return lines;
}

const args = process.argv.slice(2);
const what = args.shift();
const walkIndex = args.indexOf("--walk");
const walkFrames = Number((walkIndex >= 0 ? args[walkIndex + 1] : undefined) ?? 20000);
if (what !== "encounters" && what !== "walking") {
  console.log("usage: housecheck.ts encounters [--walk N] | walking");
  process.exit(2);
}
const lines = what === "walking" ? walkingPs2() : encountersPs2(walkFrames);
mkdirSync(resolve(ROOT, "local/logs"), { recursive: true });
writeFileSync(resolve(ROOT, `local/logs/housecheck_phantasy-star-2_${what}.txt`), lines.join("\n") + "\n");
