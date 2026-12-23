// Checks Phantasy Star III's Tweaks (houserules.ts) by pressing buttons only. Prints numbers only,
// and keeps them in a log file.
//
//   node packages/games/phantasy-star-3/tools/housecheck.ts encounters | walking
//
// The encounter check is the field script's battle, a counted walk on map 0, and boot and save with
// the rule on.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { DEV, DIRS, ROOT, hash, sinkL, sinkR } from "../../housecheckkit.ts";
import { romForTool } from "../../library.ts";
import { FAST_WALKING as PS3_FAST_WALKING, NO_RANDOM_BATTLES as PS3_NO_RANDOM_BATTLES } from "../houserules.ts";

/** Fast walking. From free control on the boot script, buttons only. */
function walkingPs3(): string[] {
  const ps3rom = new Uint8Array(readFileSync(romForTool(["--game", "phantasy-star-3"])));
  const lines: string[] = [];
  const say = (line: string) => {
    lines.push(line);
    console.log(line);
  };
  const sw = (m: Genesis, at: number) => (m.ram[at] << 8) | m.ram[at + 1];
  const make = (fast: boolean): Genesis => {
    const m = new Genesis(ps3rom, { sound: true, battery: true });
    for (const patch of fast ? [PS3_NO_RANDOM_BATTLES, PS3_FAST_WALKING] : [PS3_NO_RANDOM_BATTLES]) {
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
  const file = resolve(ROOT, "packages/games/phantasy-star-3/scripts/boot.script.json");
  const script = JSON.parse(readFileSync(file, "utf8")) as { frames: number; events: { at: number; hold: number; buttons: string }[] };
  const masks = new Uint16Array(script.frames);
  for (const e of script.events) {
    if (e.buttons === "reset") continue;
    const mask = buttonMask(e.buttons);
    for (let f = e.at; f < e.at + e.hold && f < script.frames; f++) masks[f] |= mask;
  }
  const plainBoot = new Genesis(ps3rom, { sound: true, battery: true });
  const fastBoot = new Genesis(ps3rom, { sound: true, battery: true });
  if (fastBoot.applyPatch(PS3_FAST_WALKING) !== "done") throw new Error("walking patch");
  let differ = -1;
  for (let t = 0; t < 4695 && differ < 0; t++) {
    go(plainBoot, masks[t] ?? 0);
    go(fastBoot, masks[t] ?? 0);
    for (let i = 0; i < plainBoot.ram.length; i++)
      if (plainBoot.ram[i] !== fastBoot.ram[i]) {
        differ = t;
        break;
      }
  }
  say(`boot, rule on, before the first free step: work RAM first differs at frame ${differ < 0 ? "never" : differ}`);

  const FREE = 4695;
  const arrive = (fast: boolean): Genesis => {
    const m = make(fast);
    for (let t = 0; t < FREE; t++) go(m, masks[t] ?? 0);
    return m;
  };
  const plain0 = arrive(false);
  const fast0 = arrive(true);
  const HOLD = 48;
  const SETTLE = 16;
  const SLOTS = [0xc080, 0xc100, 0xc180, 0xc200];
  let offGrid = 0;
  let stuck = 0;
  let followers = 0;
  let wall = "";
  const line: string[] = [];
  for (const dir of DIRS) {
    const ends: { dist: number; end: number; grid: number; map: number; followers: number[][] }[] = [];
    for (const fast of [false, true]) {
      const m = new Genesis(ps3rom, { sound: true, battery: true });
      for (const patch of fast ? [PS3_NO_RANDOM_BATTLES, PS3_FAST_WALKING] : [PS3_NO_RANDOM_BATTLES]) {
        if (m.applyPatch(patch) !== "done") throw new Error(patch.id);
      }
      m.restore(fast ? fast0.snapshot() : plain0.snapshot());
      const x0 = sw(m, 0xc008);
      const y0 = sw(m, 0xc00a);
      const map0 = sw(m, 0xd022);
      for (let i = 0; i < HOLD; i++) go(m, buttonMask(dir));
      const dist = Math.abs(sw(m, 0xc008) - x0) + Math.abs(sw(m, 0xc00a) - y0);
      for (let i = 0; i < SETTLE; i++) go(m, 0);
      const dx = sw(m, 0xc008) - x0;
      const dy = sw(m, 0xc00a) - y0;
      const sameMap = sw(m, 0xd022) === map0;
      const grid = sameMap && (((dx % 8) + 8) % 8 !== 0 || ((dy % 8) + 8) % 8 !== 0) ? 1 : 0;
      const party = SLOTS.filter((r) => (m.ram[r] & 0x80) !== 0).map((r) => [sw(m, r + 8) - sw(m, 0xc008), sw(m, r + 10) - sw(m, 0xc00a)]);
      ends.push({ dist, end: Math.abs(dx) + Math.abs(dy), grid, map: sw(m, 0xd022), followers: party });
    }
    const [plain, quick] = ends;
    offGrid += quick.grid;
    if (plain.dist > 0 && quick.dist === 0 && plain.map === quick.map) stuck++;
    if (plain.map !== quick.map) stuck++;
    let lineOut = 0;
    for (let i = 0; i < Math.min(plain.followers.length, quick.followers.length); i++) {
      if (plain.followers[i][0] !== quick.followers[i][0] || plain.followers[i][1] !== quick.followers[i][1]) {
        followers++;
        lineOut++;
      }
    }
    if (!wall && plain.dist > 0 && plain.dist < HOLD && plain.grid === 0 && quick.grid === 0) {
      wall = `${dir} plain ${plain.dist} fast ${quick.dist}`;
    }
    line.push(`${dir} plain ${plain.dist} fast ${quick.dist}${quick.grid ? " OFFGRID" : ""}${lineOut ? ` LINE ${lineOut}` : ""}`);
  }
  say(`four directions, ${HOLD} frames then settle: ${line.join("; ")}`);
  say(`off the 8-pixel grid ${offGrid}, stuck ${stuck}, followers out of line ${followers}`);
  say(wall ? `along a wall: ${wall}` : "along a wall: none");

  const plan: { dir: string; n: number }[] = [
    { dir: "Up", n: 27 },
    { dir: "Left", n: 2 },
    { dir: "Up", n: 20 },
    { dir: "Right", n: 4 },
    { dir: "Up", n: 24 },
  ];
  const door: string[] = [];
  for (const fast of [false, true]) {
    const m = new Genesis(ps3rom, { sound: true, battery: true });
    for (const patch of fast ? [PS3_NO_RANDOM_BATTLES, PS3_FAST_WALKING] : [PS3_NO_RANDOM_BATTLES]) {
      if (m.applyPatch(patch) !== "done") throw new Error(patch.id);
    }
    m.restore(fast ? fast0.snapshot() : plain0.snapshot());
    const map0 = sw(m, 0xd022);
    let entered = -1;
    let frames = 0;
    let from = `${sw(m, 0xc008)},${sw(m, 0xc00a)}`;
    const tap = (dir: string) => {
      if (entered < 0) from = `${sw(m, 0xc008)},${sw(m, 0xc00a)}`;
      for (let i = 0; i < 2; i++) {
        go(m, buttonMask(dir));
        frames++;
        if (entered < 0 && sw(m, 0xd022) !== map0) entered = frames;
      }
      for (let i = 0; i < 10; i++) {
        go(m, 0);
        frames++;
        if (entered < 0 && sw(m, 0xd022) !== map0) entered = frames;
      }
    };
    for (const step of plan) for (let s = 0; s < step.n && entered < 0; s++) tap(step.dir);
    door.push(`${fast ? "fast" : "plain"} frame ${entered} map ${sw(m, 0xd022)} from ${from}`);
  }
  say(`map change: ${door.join("; ")}`);
  return lines;
}

function encountersPs3(): string[] {
  const ps3rom = new Uint8Array(readFileSync(romForTool(["--game", "phantasy-star-3"])));
  const lines: string[] = [];
  const say = (line: string) => {
    lines.push(line);
    console.log(line);
  };
  const battle = (m: Genesis) => (m.ram[0xd005] & 2) !== 0;
  const make = (on: boolean, state?: MachineState, battery?: Uint8Array | true): Genesis => {
    const m = new Genesis(ps3rom, { sound: true, battery: battery ?? true });
    if (state) m.restore(state);
    if (on) {
      const result = m.applyPatch(PS3_NO_RANDOM_BATTLES);
      if (result !== "done") throw new Error(result);
    }
    return m;
  };
  const go = (m: Genesis, mask: number): void => {
    m.setButtons(0, mask);
    m.runFrame();
    m.sound!.drain(sinkL, sinkR);
  };
  const end = (ps3rom[0x1a4] << 24) | (ps3rom[0x1a5] << 16) | (ps3rom[0x1a6] << 8) | ps3rom[0x1a7];
  const wordSum = (bytes: Uint8Array) => {
    let s = 0;
    for (let a = 0x200; a + 1 < end && a + 1 < bytes.length; a += 2) s = (s + ((bytes[a] << 8) | bytes[a + 1])) & 0xffff;
    return s;
  };
  const edited = ps3rom.slice();
  const edit = PS3_NO_RANDOM_BATTLES.edits[0];
  edited.set(edit.put, edit.at);
  say(
    `startup word sum plain ${wordSum(ps3rom).toString(16)} patched ${wordSum(edited).toString(16)} header ${((ps3rom[0x18e] << 8) | ps3rom[0x18f]).toString(16)}`,
  );
  for (const other of ["phantasy-star-2", "phantasy-star-4"]) {
    const foreign = new Genesis(new Uint8Array(readFileSync(romForTool(["--game", other]))), { sound: false });
    say(`patch on ${other}'s ROM: ${foreign.applyPatch(PS3_NO_RANDOM_BATTLES)}`);
  }
  for (const script of ["field", "boot", "save"]) {
    const file = resolve(ROOT, `packages/games/phantasy-star-3/scripts/${script}.script.json`);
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
    let wasA = false;
    let wasB = false;
    let differ = -1;
    for (let t = 0; t < scriptJson.frames; t++) {
      if (resets.has(t)) {
        const keep = a.battery ? a.battery.slice() : undefined;
        a = make(false, undefined, keep ? keep.slice() : true);
        b = make(true, undefined, keep ? keep.slice() : true);
        base = t;
        wasA = false;
        wasB = false;
      }
      go(a, masks[t] ?? 0);
      go(b, masks[t] ?? 0);
      const clock = base + a.frame;
      if (battle(a) && !wasA) {
        battlesA++;
        if (firstA < 0) firstA = clock;
      }
      if (battle(b) && !wasB) {
        battlesB++;
        if (firstB < 0) firstB = clock;
      }
      wasA = battle(a);
      wasB = battle(b);
      if (differ < 0 && hash(a) !== hash(b)) differ = clock;
    }
    const shown = (n: number) => (n < 0 ? "none" : String(n));
    say(`script ${script}, rule off: battles started ${battlesA}, first at frame ${shown(firstA)} (to frame ${scriptJson.frames})`);
    say(`script ${script}, rule on : battles started ${battlesB}, first at frame ${shown(firstB)} (to frame ${scriptJson.frames})`);
    say(`script ${script} with the rule on: work RAM first differs at frame ${differ < 0 ? "never" : differ} of ${scriptJson.frames}`);
  }
  const file = resolve(DEV, "ps3_field.state");
  const st = decodeState(new Uint8Array(readFileSync(file))) as MachineState;
  const STEPS = 3000;
  const dirs = ["Left", "Right", "Up", "Down"];
  for (const on of [true, false]) {
    const m = make(on, st);
    const map0 = (m.ram[0xd022] << 8) | m.ram[0xd023];
    let steps = 0;
    let battles = 0;
    let first = -1;
    let was = false;
    let last = m.ram[0xc03f];
    let dir = 0;
    let idle = 0;
    let left = false;
    for (let f = 0; f < 250000 && steps < (on ? STEPS : 3000); f++) {
      go(m, buttonMask(dirs[dir]));
      const t = m.ram[0xc03f];
      if (t !== last) {
        steps++;
        last = t;
        idle = 0;
      } else if (++idle > 30) {
        dir = (dir + 1) % 4;
        idle = 0;
      }
      if (battle(m) && !was) {
        battles++;
        if (first < 0) first = steps;
        if (!on) break;
      }
      was = battle(m);
      const mapNow = (m.ram[0xd022] << 8) | m.ram[0xd023];
      const modeNow = (m.ram[0xd012] << 8) | m.ram[0xd013];
      if (mapNow !== map0 || modeNow !== 0x10) {
        left = true;
        break;
      }
    }
    if (on) say(`walk from ps3_field, rule on : ${steps} timer steps, battles ${battles}, left encounter ground ${left ? "yes" : "no"}`);
    else say(`walk from ps3_field, rule off: first battle at timer step ${first < 0 ? `none in ${steps}` : first}`);
  }
  return lines;
}

const what = process.argv[2];
if (what !== "encounters" && what !== "walking") {
  console.log("usage: housecheck.ts encounters | walking");
  process.exit(2);
}
const lines = what === "walking" ? walkingPs3() : encountersPs3();
mkdirSync(resolve(ROOT, "local/logs"), { recursive: true });
writeFileSync(resolve(ROOT, `local/logs/housecheck_phantasy-star-3_${what}.txt`), lines.join("\n") + "\n");
