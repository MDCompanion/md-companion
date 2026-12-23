// Replays every button script in scripts/ from power-on and checks each test position.
//
//   node packages/games/phantasy-star-4/tools/sweep.ts [--write] [name ...]
//
// For each scripts/<name>.script.json it runs the machine from power-on (the same options as
// tools/play.ts) and, at each position's frame listed in scripts/<name>.positions.json, compares a
// SHA-256 of work RAM and of video memory with the stored ones. It prints one line per script.
// An event with buttons "reset" (hold 0) powers the machine off and on there, keeping the save
// memory. Each position also keeps its mode, routine and map ("at"), which must match too: after a
// change to the machine, old buttons can replay to a different moment of the game. --write stores
// the hashes it finds and rewrites local/runtime/dev/<position>.state (and
// the script that reaches it). Positions files hold names, frames, structure words and hashes only.

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { encodeState } from "../../../machine/src/state.ts";
import type { InputScript } from "../../../machine/src/script.ts";
import { hashes, where } from "./fields.ts";
import { drawWide } from "../../../wideview/render.ts";

export const ROOT = resolve(import.meta.dirname, "../../../..");
export const SCRIPTS = resolve(import.meta.dirname, "../scripts");
const DEV = resolve(ROOT, "local/runtime/dev");

export interface Position {
  name: string;
  frame: number;
  kind: string;
  /** Mode, routine and map at the position ("mode 12 routine 0 map 19"); see fields.ts where(). */
  at?: string;
  ram?: string;
  vram?: string;
}

export interface Checked extends Position {
  got: { ram: string; vram: string; at: string };
  /** Mode, routine and map are as stored (true when none are stored). */
  same: boolean;
  equal: boolean;
}

/** The ROM named in local/config.json, or null when the file or the ROM is absent. */
export function loadRom(): Uint8Array | null {
  const file = resolve(ROOT, "local/config.json");
  if (!existsSync(file)) return null;
  const cfg = JSON.parse(readFileSync(file, "utf8")) as { romPath?: string };
  if (!cfg.romPath || !existsSync(cfg.romPath)) return null;
  return new Uint8Array(readFileSync(cfg.romPath));
}

/** Names of the scripts that have both a script file and a positions file. */
export function scriptNames(): string[] {
  return readdirSync(SCRIPTS)
    .filter((f) => f.endsWith(".script.json"))
    .map((f) => f.slice(0, -".script.json".length))
    .filter((n) => existsSync(resolve(SCRIPTS, `${n}.positions.json`)))
    .sort();
}

export function readScript(name: string): { script: InputScript; positions: Position[] } {
  return {
    script: JSON.parse(readFileSync(resolve(SCRIPTS, `${name}.script.json`), "utf8")) as InputScript,
    positions: JSON.parse(readFileSync(resolve(SCRIPTS, `${name}.positions.json`), "utf8")) as Position[],
  };
}

/**
 * Replays a script from power-on and checks each position. `onPosition` sees the machine at each
 * position's frame (for --write).
 */
export function replay(
  rom: Uint8Array,
  script: InputScript,
  positions: Position[],
  onPosition?: (p: Position, m: Genesis) => void,
): Checked[] {
  let machine = new Genesis(rom, { render: drawWide, sound: true });
  const left = new Float32Array(4096);
  const right = new Float32Array(4096);
  const masks = new Uint16Array(script.frames + 1);
  const resets = new Set<number>();
  for (const e of script.events) {
    if (e.buttons === "reset") {
      resets.add(e.at);
      continue;
    }
    const mask = buttonMask(e.buttons);
    for (let f = e.at; f < e.at + e.hold && f < script.frames; f++) masks[f] |= mask;
  }
  const byFrame = new Map<number, Position[]>();
  for (const p of positions) byFrame.set(p.frame, [...(byFrame.get(p.frame) ?? []), p]);
  const out: Checked[] = [];
  let base = 0;
  for (let t = 0; t <= script.frames; t++) {
    for (const p of byFrame.get(t) ?? []) {
      const got = { ...hashes(machine), at: where(machine) };
      const same = !p.at || p.at === got.at;
      out.push({ ...p, got, same, equal: same && got.ram === p.ram && got.vram === p.vram });
      onPosition?.(p, machine);
    }
    if (t === script.frames) break;
    if (resets.has(t)) {
      const keep: Uint8Array | true = machine.battery ? machine.battery.slice() : true;
      machine = new Genesis(rom, { render: drawWide, sound: true, battery: keep });
      base = t;
    }
    machine.setButtons(0, masks[t]);
    machine.runFrame();
    if (machine.sound) machine.sound.drain(left, right);
    if (machine.frame + base !== t + 1) throw new Error(`frame count out of step at ${t}`);
  }
  return out;
}

function main(): void {
  const args = process.argv.slice(2);
  const write = args.includes("--write");
  const only = args.filter((a) => !a.startsWith("--"));
  const rom = loadRom();
  if (!rom) {
    console.log("no ROM: local/config.json or the ROM it names is absent");
    process.exitCode = 1;
    return;
  }
  let bad = 0;
  for (const name of scriptNames()) {
    if (only.length && !only.includes(name)) continue;
    const { script, positions } = readScript(name);
    const started = performance.now();
    const checked = replay(rom, script, positions, (p, m) => {
      if (!write || (p.at && p.at !== where(m))) return;
      mkdirSync(DEV, { recursive: true });
      writeFileSync(resolve(DEV, `${p.name}.state`), encodeState(m.snapshot()));
      const events = script.events.filter((e) => e.at < p.frame);
      const cut = events.map((e) => (e.at + e.hold > p.frame ? { ...e, hold: p.frame - e.at } : e));
      writeFileSync(resolve(DEV, `${p.name}.script.json`), JSON.stringify({ frames: p.frame, events: cut }));
    });
    const equal = checked.filter((c) => c.equal).length;
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    const missing = positions.length - checked.length;
    console.log(
      `${name}: ${script.frames} frames, positions equal ${equal}/${positions.length}${missing ? ` (${missing} past the end)` : ""}, ${seconds} s`,
    );
    for (const c of checked)
      if (!c.equal)
        console.log(
          `  differs: ${c.name} at frame ${c.frame}${c.same ? "" : ` (now ${c.got.at}, stored ${c.at})`}${c.got.ram !== c.ram ? " (work RAM)" : ""}${c.got.vram !== c.vram ? " (video memory)" : ""}`,
        );
    if (write) {
      const stored = positions.map((p) => {
        const c = checked.find((x) => x.name === p.name);
        // A position whose mode, routine or map changed keeps its old entry: its route must be replayed.
        if (!c || !c.same) return p;
        return { name: p.name, frame: p.frame, kind: p.kind, at: p.at ? c.got.at : undefined, ram: c.got.ram, vram: c.got.vram };
      });
      const moved = checked.filter((c) => !c.same).length;
      if (moved) {
        console.log(
          `  ${moved} position(s) now reach a different mode, routine or map: not rewritten; replay the route with tools/play.ts`,
        );
        bad += moved;
      }
      const text = `${JSON.stringify(stored, null, 1)}\n`;
      const file = resolve(SCRIPTS, `${name}.positions.json`);
      // Only a file whose hashes changed is rewritten (a positions file without "at" keeps none).
      const old = readFileSync(file, "utf8").replace(/\r\n/g, "\n");
      if (JSON.stringify(JSON.parse(old)) !== JSON.stringify(stored)) writeFileSync(file, text);
      console.log(`  wrote hashes and ${checked.length} states`);
    } else bad += positions.length - equal;
  }
  if (bad) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
