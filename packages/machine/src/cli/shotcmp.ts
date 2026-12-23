// Compares pictures drawn by our runtime with BizHawk's screenshots of the same frames.
//
//   node packages/machine/src/cli/shotcmp.ts <ours-prefix> <ref-prefix> <frame,frame,...>
//
// Reads local/shots/<ours-prefix>_<frame>.png and local/shots/<ref-prefix>_<frame>.png
// (written by run.ts --shots and record-ref.ts --shots). Prints, per frame, how many pixels
// differ, where the first ones are, and which colour pairs disagree most often. Counts and
// positions only.

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { decodePng } from "./png.ts";

const ROOT = resolve(import.meta.dirname, "../../../..");
const [oursPrefix, refPrefix, frameList] = process.argv.slice(2);
if (!frameList) {
  console.log("usage: shotcmp.ts <ours-prefix> <ref-prefix> <frame,frame,...>");
  process.exit(2);
}
const hex = (r: number, g: number, b: number) => [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
let totalPixels = 0;
let totalDiff = 0;
for (const frame of frameList.split(",")) {
  const a = resolve(ROOT, `local/shots/${oursPrefix}_${frame}.png`);
  const b = resolve(ROOT, `local/shots/${refPrefix}_${frame}.png`);
  if (!existsSync(a) || !existsSync(b)) {
    console.log(`frame ${frame}: missing file`);
    continue;
  }
  const ours = decodePng(new Uint8Array(readFileSync(a)));
  const ref = decodePng(new Uint8Array(readFileSync(b)));
  if (ours.width !== ref.width || ours.height !== ref.height) {
    console.log(`frame ${frame}: sizes differ, ours ${ours.width}x${ours.height}, reference ${ref.width}x${ref.height}`);
    continue;
  }
  let diff = 0;
  const first: string[] = [];
  const pairs = new Map<string, number>();
  const rows = new Set<number>();
  for (let i = 0; i < ours.width * ours.height; i++) {
    const o = i * 4;
    if (ours.rgba[o] !== ref.rgba[o] || ours.rgba[o + 1] !== ref.rgba[o + 1] || ours.rgba[o + 2] !== ref.rgba[o + 2]) {
      diff++;
      rows.add(Math.floor(i / ours.width));
      if (first.length < 6) first.push(`(${i % ours.width},${Math.floor(i / ours.width)})`);
      const key = `${hex(ours.rgba[o], ours.rgba[o + 1], ours.rgba[o + 2])}->${hex(ref.rgba[o], ref.rgba[o + 1], ref.rgba[o + 2])}`;
      pairs.set(key, (pairs.get(key) ?? 0) + 1);
    }
  }
  totalPixels += ours.width * ours.height;
  totalDiff += diff;
  const top = [...pairs.entries()]
    .sort((x, y) => y[1] - x[1])
    .slice(0, 6)
    .map(([k, n]) => `${k} x${n}`)
    .join(", ");
  console.log(
    `frame ${frame}: ${ours.width}x${ours.height}, ${diff} of ${ours.width * ours.height} pixels differ${diff ? `, on ${rows.size} rows, first at ${first.join(" ")}; colours ours->reference: ${top}` : ""}`,
  );
}
console.log(`total: ${totalDiff} of ${totalPixels} pixels differ (${((100 * totalDiff) / Math.max(1, totalPixels)).toFixed(3)}%)`);
