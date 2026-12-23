// Runs the user's ROM with sound on and writes what it plays to a WAV file, with statistics.
//
//   node packages/machine/src/cli/wav.ts --frames 1500
//       [--script file.json]     button script (see src/script.ts); also sets the frame count
//       [--rom file.gen]         this cartridge instead of romPath in local/config.json
//       [--state file.state]     start from a saved state instead of power-on
//       [--out local/sound/x.wav]   16-bit stereo; must be inside local/ (default local/sound/out.wav)
//       [--rate 48000]           samples per second
//       [--window 300]           frames per row of the activity table
//       [--low-pass 5000]        output low-pass corner in Hz (default: the console's; 0: none)
//       [--only fm1]            isolate fm1 through fm6, dac or psg
//       [--bench]                write no file, print speed only
//
// It prints numbers only: how often the game's sound program wrote to each group of FM
// registers, key-on events, tone-chip and sample writes, timer overflows, loudness, and how the
// Z80 behaved. The WAV is game audio: it stays in local/ (gitignored).

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { Genesis } from "../genesis.ts";
import type { MachineState } from "../genesis.ts";
import { masksPerFrame } from "../script.ts";
import type { InputScript } from "../script.ts";
import { decodeState } from "../state.ts";

const ROOT = resolve(import.meta.dirname, "../../../..");

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const cfg = JSON.parse(readFileSync(resolve(ROOT, "local/config.json"), "utf8"));
const rom = new Uint8Array(readFileSync(arg("rom") ?? cfg.romPath));

const scriptPath = arg("script");
const script: InputScript | null = scriptPath ? JSON.parse(readFileSync(resolve(ROOT, scriptPath), "utf8")) : null;
const frames = Number(arg("frames") ?? script?.frames ?? 600);
const masks = script ? masksPerFrame(script) : null;
const rate = Number(arg("rate") ?? 48000);
const windowFrames = Number(arg("window") ?? 300);

const outPath = resolve(ROOT, arg("out") ?? "local/sound/out.wav");
const inLocal = relative(resolve(ROOT, "local"), outPath);
if (inLocal.startsWith("..") || isAbsolute(inLocal)) {
  console.error("--out must be inside local/ (the audio is game data and must stay out of the repository)");
  process.exit(1);
}

const bench = process.argv.includes("--bench");
const lowPass = arg("low-pass");
const machine = new Genesis(rom, { sound: { sampleRate: rate, lowPassHz: lowPass === undefined ? undefined : Number(lowPass) } });
const statePath = arg("state");
if (statePath) {
  const decoded = decodeState(new Uint8Array(readFileSync(resolve(ROOT, statePath)))) as MachineState | { machine: MachineState };
  machine.restore("machine" in decoded ? decoded.machine : decoded);
}
const sound = machine.sound!;
const ym = sound.ym.stats;
if (process.argv.includes("--only")) {
  const source = ["fm1", "fm2", "fm3", "fm4", "fm5", "fm6", "dac", "psg"].indexOf(arg("only") ?? "");
  if (source < 0) throw new Error("--only expects fm1 through fm6, dac or psg");
  sound.ym.outputMask = 1 << source;
  sound.psgLevel = source === 7 ? 1 : 0;
}

const left = new Float32Array(4096);
const right = new Float32Array(4096);
let pcm = new Int16Array(Math.ceil(((frames + 2) * rate) / 59) * 2);
let samples = 0;
let peak = 0;
let sumSquares = 0;
let silent = 0;

const sum = (a: Uint32Array, from: number, to: number) => {
  let n = 0;
  for (let i = from; i < to; i++) n += a[i];
  return n;
};
const fmWrites = () => sum(ym.writes, 0, 512);

interface Mark {
  fm: number;
  keyOns: number;
  psg: number;
  dac: number;
  timerA: number;
  timerB: number;
  instructions: number;
  squares: number;
  samples: number;
}
const mark = (): Mark => ({
  fm: fmWrites(),
  keyOns: ym.keyOns,
  psg: sound.psg.writes,
  dac: ym.dacWrites,
  timerA: ym.timerAOverflows,
  timerB: ym.timerBOverflows,
  instructions: sound.z80.instructions,
  squares: sumSquares,
  samples,
});
const rows: string[] = [];
let last = mark();
let lastFrame = 0;
const closeWindow = (frame: number) => {
  const now = mark();
  const n = now.samples - last.samples;
  const rms = n ? Math.sqrt((now.squares - last.squares) / (2 * n)) : 0;
  rows.push(
    [
      `${lastFrame}-${frame - 1}`.padEnd(13),
      String(now.fm - last.fm).padStart(9),
      String(now.keyOns - last.keyOns).padStart(8),
      String(now.psg - last.psg).padStart(8),
      String(now.dac - last.dac).padStart(8),
      String(now.timerA - last.timerA).padStart(8),
      String(now.timerB - last.timerB).padStart(8),
      String(now.instructions - last.instructions).padStart(12),
      rms.toFixed(4).padStart(8),
    ].join(" "),
  );
  last = now;
  lastFrame = frame;
};

const t0 = performance.now();
let ran = 0;
for (let f = 0; f < frames; f++) {
  if (masks) machine.setButtons(0, f < masks.length ? masks[f] : 0);
  machine.runFrame();
  ran++;
  for (;;) {
    const n = sound.drain(left, right);
    if (n === 0) break;
    if (bench) continue;
    if ((samples + n) * 2 > pcm.length) {
      const bigger = new Int16Array(pcm.length * 2);
      bigger.set(pcm);
      pcm = bigger;
    }
    for (let i = 0; i < n; i++) {
      const l = left[i];
      const r = right[i];
      const al = Math.abs(l);
      const ar = Math.abs(r);
      if (al > peak) peak = al;
      if (ar > peak) peak = ar;
      sumSquares += l * l + r * r;
      const il = Math.round(l * 32767);
      const ir = Math.round(r * 32767);
      if (il === 0 && ir === 0) silent++;
      pcm[(samples + i) * 2] = il;
      pcm[(samples + i) * 2 + 1] = ir;
    }
    samples += n;
  }
  if ((f + 1) % windowFrames === 0 || f === frames - 1) closeWindow(f + 1);
  if (machine.cpu.halted) break;
}
const seconds = (performance.now() - t0) / 1000;

if (bench) {
  console.log(
    `frames run: ${ran}   speed with sound on: ${(ran / seconds).toFixed(0)} frames per second (${(ran / seconds / 59.92).toFixed(1)} times real time)`,
  );
  process.exit(0);
}

const data = new Uint8Array(pcm.buffer, 0, samples * 4);
const wav = new Uint8Array(44 + data.length);
const view = new DataView(wav.buffer);
const tag = (at: number, text: string) => {
  for (let i = 0; i < 4; i++) wav[at + i] = text.charCodeAt(i);
};
tag(0, "RIFF");
view.setUint32(4, 36 + data.length, true);
tag(8, "WAVE");
tag(12, "fmt ");
view.setUint32(16, 16, true);
view.setUint16(20, 1, true); // PCM
view.setUint16(22, 2, true); // stereo
view.setUint32(24, rate, true);
view.setUint32(28, rate * 4, true);
view.setUint16(32, 4, true);
view.setUint16(34, 16, true);
tag(36, "data");
view.setUint32(40, data.length, true);
wav.set(data, 44);
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, wav);

const z = sound.z80;
const s = sound.stats;
console.log(
  `frames run: ${ran}   speed: ${(ran / seconds).toFixed(0)} frames per second (${(ran / seconds / 59.92).toFixed(1)} times real time)`,
);
console.log(`wrote ${relative(ROOT, outPath)}: ${samples} stereo samples at ${rate} Hz (${(samples / rate).toFixed(2)} s)`);
console.log("");
console.log("Z80");
console.log(`  instructions run            ${z.instructions}`);
console.log(`  interrupts accepted         ${z.interrupts}`);
console.log(`  resets by the 68000         ${s.z80Resets}`);
console.log(`  HALT executed               ${s.halts} times, ${s.haltedCycles} cycles spent halted`);
console.log(
  `  instructions outside RAM    ${s.pcOutsideRam}${s.pcOutsideRam ? "   <-- the program left its RAM (ran away, or runs from the cartridge)" : "   (never ran away)"}`,
);
console.log(`  bank register writes        ${s.bankWrites}`);
console.log(`  cartridge bytes read        ${s.romReads}   (other bank-window reads: ${s.otherBankReads})`);
console.log(
  `  state at the end            PC $${z.pc.toString(16).padStart(4, "0")}, ${z.halted ? "halted" : "running"}, interrupts ${z.iff1 ? "enabled" : "disabled"}, mode ${z.im}, ${sound.running ? "clock running" : "stopped by the 68000"}`,
);
console.log("");
console.log("FM chip (YM2612)");
console.log(`  register writes, total      ${fmWrites()}`);
const groups: [number, string][] = [
  [0x2, "$20-$2F  oscillator, timers, key, sample"],
  [0x3, "$30-$3F  detune and multiple"],
  [0x4, "$40-$4F  total level"],
  [0x5, "$50-$5F  key scaling and attack"],
  [0x6, "$60-$6F  amplitude modulation and decay"],
  [0x7, "$70-$7F  sustain rate"],
  [0x8, "$80-$8F  sustain level and release"],
  [0x9, "$90-$9F  SSG-EG"],
  [0xa, "$A0-$AF  frequency"],
  [0xb, "$B0-$BF  algorithm, feedback, panning"],
];
for (const [g, name] of groups) {
  const a = sum(ym.writes, g * 16, g * 16 + 16);
  const b = sum(ym.writes, 256 + g * 16, 256 + g * 16 + 16);
  console.log(`    ${name.padEnd(42)} part 1: ${String(a).padStart(7)}   part 2: ${String(b).padStart(7)}`);
}
const one = (reg: number) => ym.writes[reg];
console.log(
  `    of the $20 group: $22 oscillator ${one(0x22)}, $24-$26 timer values ${one(0x24) + one(0x25) + one(0x26)}, $27 timer control ${one(0x27)}, $28 key ${one(0x28)}, $2A sample ${one(0x2a)}, $2B sample switch ${one(0x2b)}`,
);
console.log(`  key-on events               ${ym.keyOns}   (key-off writes ${ym.keyOffs}, operators switched on ${ym.operatorKeyOns})`);
console.log(`  sample (DAC) writes         ${ym.dacWrites}`);
console.log(`  timer A overflows           ${ym.timerAOverflows}`);
console.log(`  timer B overflows           ${ym.timerBOverflows}`);
console.log(`  status reads                ${ym.statusReads}   (found busy: ${ym.busyReads})`);
console.log(
  `  features switched on        oscillator ${ym.lfoEnables}, channel-3 mode ${ym.ch3ModeWrites}, CSM ${ym.csmWrites}, SSG-EG ${ym.ssgEnables}`,
);
console.log("");
console.log("Tone chip (SN76489)");
console.log(`  bytes written               ${sound.psg.writes}   (from the 68000: ${machine.counts.get("sound: PSG write") ?? 0})`);
console.log("");
console.log("Output");
console.log(
  `  peak level                  ${peak.toFixed(4)} of full scale (${peak > 0 ? (20 * Math.log10(peak)).toFixed(1) : "-inf"} dB)`,
);
const rms = samples ? Math.sqrt(sumSquares / (2 * samples)) : 0;
console.log(`  RMS level                   ${rms.toFixed(4)} (${rms > 0 ? (20 * Math.log10(rms)).toFixed(1) : "-inf"} dB)`);
console.log(`  silent samples              ${samples ? ((100 * silent) / samples).toFixed(1) : "0"}% (both sides exactly zero as 16-bit)`);
console.log("");
console.log(`Activity per ${windowFrames} frames`);
console.log("frames        FM writes  key-ons PSG wr.  DAC wr.  timer A  timer B Z80 instruct.      RMS");
for (const row of rows) console.log(row);
if (machine.cpu.halted) console.log(`68000 HALTED: ${machine.cpu.haltReason}`);
