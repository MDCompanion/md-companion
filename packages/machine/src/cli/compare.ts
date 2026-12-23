// Compares our runtime's per-frame work RAM against the BizHawk reference.
//
//   node packages/machine/src/cli/compare.ts <name> [--shift K] [--align W] [--ignore-stack] [--list N] [--at F] [--from F] [--to F] [--hashes]
//
// Reads  local/runtime/<name>.ref.bin and <name>.run.bin (64 KB per frame), and the .regs files
//        if present.
// Prints, per run of frames, how many RAM bytes differ and the first differing addresses; then
//        which addresses account for the differences. Addresses and counts only, never contents
//        (use --at F to see the differing byte values of one frame while debugging).
//
// --shift K compares our frame f with reference frame f+K (to tell "late by K frames" from "wrong").
// --align W, for every frame of ours, finds the reference frame within +-W that matches best.

import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../../../..");
const SIZE = 0x10000;
const name = process.argv[2];
if (!name) {
  console.log("usage: compare.ts <name> [--shift K] [--align W] [--list N] [--at F] [--from F] [--to F]");
  process.exit(2);
}
const argOf = (key: string) => {
  const i = process.argv.indexOf(`--${key}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const shift = Number(argOf("shift") ?? 0);
const listN = Number(argOf("list") ?? 8);
const base = resolve(ROOT, "local/runtime", name);
const hex = (v: number, n = 6) => v.toString(16).toUpperCase().padStart(n, "0");
const addr = (offset: number) => `$FF${hex(offset, 4)}`;

// --hashes: long runs keep one hash per frame instead of the RAM itself.
if (process.argv.includes("--hashes")) {
  const lines = (p: string) =>
    readFileSync(p, "utf8")
      .trim()
      .split(/\r?\n/)
      .map((l) => l.trim().toUpperCase());
  const a = lines(`${base}.run.hashes`);
  const b = lines(`${base}.ref.hashes`);
  const n = Math.min(a.length, b.length);
  let same = 0;
  let first = -1;
  for (let f = 0; f < n; f++) {
    if (a[f] === b[f]) same++;
    else if (first < 0) first = f;
  }
  console.log(
    `frames compared by hash: ${n}   identical work RAM: ${same} (${((100 * same) / Math.max(1, n)).toFixed(1)}%)   first difference: ${first < 0 ? "none" : `frame ${first}`}`,
  );
  if (existsSync(`${base}.ref.regs`) && existsSync(`${base}.run.regs`)) {
    const regs = (p: string) =>
      lines(p)
        .slice(1)
        .map((l) => l.split(" ").slice(1).join(" "));
    const ra = regs(`${base}.run.regs`);
    const rb = regs(`${base}.ref.regs`);
    let sameRegs = 0;
    for (let f = 0; f < n; f++) if (ra[f] === rb[f]) sameRegs++;
    console.log(`frame ends where all 18 CPU registers match: ${sameRegs} of ${n}`);
  }
  process.exit(0);
}

class Frames {
  readonly count: number;
  private readonly fd: number;
  private readonly cache = new Map<number, Uint8Array>();
  constructor(path: string) {
    this.count = Math.floor(statSync(path).size / SIZE);
    this.fd = openSync(path, "r");
  }
  get(frame: number): Uint8Array {
    let buf = this.cache.get(frame);
    if (!buf) {
      buf = new Uint8Array(SIZE);
      readSync(this.fd, buf, 0, SIZE, frame * SIZE);
      if (this.cache.size > 64) this.cache.delete(this.cache.keys().next().value!);
      this.cache.set(frame, buf);
    }
    return buf;
  }
  close(): void {
    closeSync(this.fd);
  }
}

function diffCount(a: Uint8Array, b: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < SIZE; i++) if (a[i] !== b[i]) n++;
  return n;
}

const ref = new Frames(`${base}.ref.bin`);
const run = new Frames(`${base}.run.bin`);
const from = Number(argOf("from") ?? 0);
const to = Math.min(Number(argOf("to") ?? Infinity), run.count, ref.count - shift);
console.log(
  `reference frames: ${ref.count}   our frames: ${run.count}   comparing frames ${from}-${to - 1}${shift ? ` with shift ${shift}` : ""}`,
);

const at = argOf("at");
if (at !== undefined) {
  const f = Number(at);
  const a = run.get(f);
  const b = ref.get(f + shift);
  let shown = 0;
  for (let i = 0; i < SIZE && shown < 200; i++) {
    if (a[i] !== b[i]) {
      console.log(`${addr(i)}  ours ${hex(a[i], 2)}  reference ${hex(b[i], 2)}`);
      shown++;
    }
  }
  console.log(`frame ${f}: ${diffCount(a, b)} bytes differ`);
  process.exit(0);
}

const align = argOf("align");
if (align !== undefined) {
  const w = Number(align);
  let lastLine = "";
  let start = from;
  for (let f = from; f <= to; f++) {
    let line = "";
    if (f < to) {
      let best = Infinity;
      let bestK = 0;
      for (let k = -w; k <= w; k++) {
        const g = f + k;
        if (g < 0 || g >= ref.count) continue;
        const d = diffCount(run.get(f), ref.get(g));
        if (d < best || (d === best && Math.abs(k) < Math.abs(bestK))) {
          best = d;
          bestK = k;
        }
      }
      line = `best match is reference frame f${bestK >= 0 ? "+" : ""}${bestK}`;
    }
    if (line !== lastLine) {
      if (lastLine) console.log(`frames ${start}-${f - 1}: ${lastLine}`);
      lastLine = line;
      start = f;
    }
  }
  process.exit(0);
}

// Per-frame counts, printed as runs of frames with the same count and first addresses.
const perAddress = new Uint32Array(SIZE);
const firstFrame = new Int32Array(SIZE).fill(-1);
let identical = 0;
let worst = 0;
let worstFrame = 0;
let total = 0;
let firstDiffFrame = -1;
let lastKey = "";
let runStart = from;
const counts: number[] = [];
for (let f = from; f <= to; f++) {
  let key = "";
  if (f < to) {
    const a = run.get(f);
    const b = ref.get(f + shift);
    let n = 0;
    const firsts: string[] = [];
    for (let i = 0; i < SIZE; i++) {
      if (a[i] !== b[i]) {
        n++;
        perAddress[i]++;
        if (firstFrame[i] < 0) firstFrame[i] = f;
        if (firsts.length < listN) firsts.push(addr(i));
      }
    }
    counts.push(n);
    total += n;
    if (n === 0) identical++;
    else if (firstDiffFrame < 0) firstDiffFrame = f;
    if (n > worst) {
      worst = n;
      worstFrame = f;
    }
    key = n === 0 ? "identical" : `${n} bytes differ, first at ${firsts.join(" ")}`;
  }
  if (key !== lastKey) {
    if (lastKey) console.log(`frames ${runStart}-${f - 1}: ${lastKey}`);
    lastKey = key;
    runStart = f;
  }
}

const compared = to - from;
console.log("");
console.log(`frames compared: ${compared}`);
console.log(`frames with identical work RAM: ${identical} (${((100 * identical) / Math.max(1, compared)).toFixed(1)}%)`);
console.log(`first frame with any difference: ${firstDiffFrame < 0 ? "none" : firstDiffFrame}`);
console.log(`worst frame: ${worstFrame} with ${worst} bytes (${((100 * worst) / SIZE).toFixed(2)}% of RAM)`);
console.log(`mean bytes differing per frame: ${(total / Math.max(1, compared)).toFixed(1)}`);
const sorted = [...counts].sort((x, y) => x - y);
console.log(`median bytes differing per frame: ${sorted[Math.floor(sorted.length / 2)] ?? 0}`);

// Which addresses carry the differences, as contiguous ranges.
interface Range {
  start: number;
  end: number;
  frames: number;
  first: number;
}
const ranges: Range[] = [];
for (let i = 0; i < SIZE; i++) {
  if (!perAddress[i]) continue;
  const last = ranges[ranges.length - 1];
  if (last && i - last.end <= 2) {
    last.end = i;
    last.frames = Math.max(last.frames, perAddress[i]);
    last.first = Math.min(last.first, firstFrame[i]);
  } else {
    ranges.push({ start: i, end: i, frames: perAddress[i], first: firstFrame[i] });
  }
}
let distinct = 0;
for (let i = 0; i < SIZE; i++) if (perAddress[i]) distinct++;
console.log(`distinct addresses that ever differ: ${distinct}, in ${ranges.length} ranges`);
ranges.sort((x, y) => y.frames - x.frames);
for (const r of ranges.slice(0, Number(argOf("ranges") ?? 30))) {
  console.log(
    `  ${addr(r.start)}-${addr(r.end)}  (${r.end - r.start + 1} bytes)  differs in up to ${r.frames} frames, first at frame ${r.first}`,
  );
}

if (existsSync(`${base}.ref.regs`) && existsSync(`${base}.run.regs`)) {
  const load = (p: string) =>
    readFileSync(p, "utf8")
      .trim()
      .split(/\r?\n/)
      .slice(1)
      .map((l) => l.split(" ").slice(1));
  const a = load(`${base}.run.regs`);
  const b = load(`${base}.ref.regs`);
  let samePc = 0;
  let sameAll = 0;
  let n = 0;
  let firstPcDiff = -1;
  for (let f = from; f < to && f < a.length && f + shift < b.length; f++) {
    n++;
    if (a[f][0] === b[f + shift][0]) samePc++;
    else if (firstPcDiff < 0) firstPcDiff = f;
    if (a[f].join(" ") === b[f + shift].join(" ")) sameAll++;
  }
  console.log(
    `frame ends where the program counter matches: ${samePc} of ${n}; all 18 registers match: ${sameAll} of ${n}; first PC mismatch at frame ${firstPcDiff}`,
  );
}
ref.close();
run.close();
