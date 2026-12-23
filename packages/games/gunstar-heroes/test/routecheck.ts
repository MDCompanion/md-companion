// Spoilers. Solo replay of steps 7–10, with Vitality enabled.
// node packages/games/gunstar-heroes/test/routecheck.ts <stage> [new-state-folder]
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { findGames } from "../../library.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { encodeState } from "../../../machine/src/state.ts";
import { writePatch } from "../../../machine/src/patch.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { u16 as word, u32 } from "../../shared/bytes.ts";
import { wideView } from "../wideview.ts";
import { INFINITE_VITALITY } from "../houserules.ts";
import { bossMeter, equipment, diceSquare } from "../companion/pagepanels.ts";
import { select, enter } from "../bot/opening.ts";

const stage = Number(process.argv[2]),
  folder = process.argv[3];
assert.ok([1, 2, 3, 4].includes(stage));
const file = findGames().find((g) => g.known.game.id === "gunstar-heroes")!;
const rom = new Uint8Array(readFileSync(file.path));
writePatch(rom, INFINITE_VITALITY, true);
const m = new Genesis(rom, { render: false }),
  r = m.ram;
select(m, "one", true);
enter(m, stage);
assert.equal(equipment(r)?.active, "Chaser");

// Frame counts start at the end of enter(). Short holds keep the hero
// in the middle under the plant and on the far side from Bravoo Man.
// After the first roll, each return to the board drops a new die.
// Give the throw time to settle before picking it up again.
let thrown = 0;
function maze(i: number, px: number) {
  const actor = word(r, 0xc980);
  if (i >= 48000 && actor === 0x280) return "";
  const enemy = word(r, 0xc9f0) - 128;
  let key = actor === 0x43c ? (px < 205 ? "Right+C+B" : "Left+B") : "B";
  if (i >= 16000 && actor === 0x26c) key = (enemy > px ? "Right" : "Left") + (i % 20 < 10 ? "+C" : "");
  if (i >= 28000 && actor === 0x2d0) key = i % 150 < 30 ? "Right+C" : i % 150 < 120 ? "Down+B" : "Right";
  if (word(r, 0xdf40) === 0x27c) {
    const x = word(r, 0xdf50) - 128;
    if (x >= 0 && x < 320) {
      if (Math.abs(px - x) > 10) key = px < x ? "Right" : "Left";
      else if (word(r, 0xdf54) > 308 && (word(r, 0xdf44) === 12 || (i >= 30000 && word(r, 0xdf44) === 16)) && i > thrown + 450) {
        thrown = i;
        key = "Down+B";
      } else key = "";
    }
  }
  if (thrown && i > thrown && i <= thrown + 20) return "Right+B";
  if (thrown && i > thrown + 20 && i < thrown + 500) return "";
  return key;
}
function input(t: number): [number, string] {
  const x = word(r, 0xa900),
    px = word(r, 0xa410) - 128,
    py = word(r, 0xa414) - 128;
  const right = "Right+B";
  if (stage === 2) return [10, "B"];
  if (t < (stage === 1 ? 9000 : stage === 3 ? 8000 : 2000)) return [25, stage === 4 && x === 896 ? "Up+B" : right];
  if (stage === 1 && t < 14000) return [10, word(r, 0xc980) === 32 ? (px > 175 ? "Left+B" : px < 140 ? right : "Up+B") : right];
  if (stage === 3 && t < 9000) return [10, x === 4096 ? (px > 180 ? "Left+B" : px < 135 ? right : "Up+B") : right];
  if (stage === 4 && t < 3000) return [10, t < 2400 && x === 1889 ? "Down+Right+C+B" : right];
  if (stage === 1 && t >= 33000 && x === 7872) return [10, px > 180 ? "Left+B" : px < 130 ? right : "Up+B"];
  if (stage === 1 && t >= 17000) return [10, x === 4352 && t < 29250 ? (px > 50 ? "Left+B" : right) : right];
  if (stage === 3 && t >= 25000) return [10, right];
  const i = t - (stage === 1 ? 14000 : stage === 3 ? 9000 : 3000);
  if (stage === 4 && t >= 9000) {
    const die = t - 9000;
    if (die >= 1100) return [10, maze(die - 1100, px)];
    return [10, die < 40 ? "Left" : die < 380 ? "" : die < 390 ? "Down+B" : die < 410 ? right : ""];
  }
  if (stage === 4 && i === 0) return [10, "Down+C"];
  if (stage === 4 && py < 100 && x < 2050) return [10, i % 60 === 0 ? "Down+C" : right];
  if (stage === 3 && word(r, 0xa800) !== 0x1a8 && px >= 200) return [10, "Left+B"];
  return [10, i % 60 === 0 ? "Right+B+C" : right];
}

// Repeat short windows of the same button stream on two drawing machines.
// Observe the plain object's own origin and art before the game erases its Y.
const wide = new Genesis(rom, { render: drawWide }),
  plain = new Genesis(rom, { render: drawWide });
const rr = wideRenderer(wide)!,
  pr = wideRenderer(plain)!,
  view = wideView(wide);
// Match the sprite budget on both machines, as in stages.test.ts.
// In wide mode all sprites on a line are drawn.
pr.spriteLimit = false;
rr.spriteLimit = false;
view.viewWidth = 640;
let wideFrames = 0,
  checked = 0,
  singles = 0,
  firstMeter = 0,
  meters = 0,
  squeezes = 0;
const single = new Map<number, number[]>();
plain.onExec(0x1e6e, () => single.clear());
plain.onExec(0x1f3c, () => {
  const d = plain.cpu.r,
    ram = plain.ram,
    at = (d[11] - 6) & 65535,
    p = d[13] & 65535;
  const x = ((word(ram, p + 16) + ((ram[p + 10] << 24) >> 24)) << 16) >> 16;
  assert.equal(x, (d[5] << 16) >> 16);
  single.set((at - 0xe000) / 8, [x - 128, word(ram, at) - 128, ram[at + 2], word(ram, at + 4)]);
});
m.onExec(0xf6be, () => {
  if ((m.cpu.r[13] & 65535) === 0xa400) squeezes++;
});
function compare() {
  view.beforeFrame();
  // The renderer reads the uploaded list before this frame builds its successor.
  const uploaded = new Map(single);
  wide.runFrame();
  plain.runFrame();
  if (stage === 4 && t >= 9000) assert.equal(rr.outWidth, 320);
  if (rr.mapDrawn) wideFrames++;
  if (!(checked++ % 10)) {
    assert.deepEqual(wide.ram, plain.ram);
    for (const y of [40, 120, 189]) {
      const i = (rr.top + y) * rr.outWidth + rr.left;
      const px = rr.pixels.subarray(i, i + 320),
        other = pr.pixels.subarray(y * 320, (y + 1) * 320);
      assert.deepEqual(
        px,
        other,
        JSON.stringify({
          t,
          y,
          x: px.findIndex((v, k) => v !== other[k]),
          width: rr.outWidth,
          drawn: rr.mapDrawn,
          frame: wide.frame,
          top: rr.top,
          left: rr.left,
          plain: pr.outWidth,
          cam: word(r, 0xa900),
          scene: u32(r, 0xa20e),
        }),
      );
    }
  }
  if (!rr.mapDrawn) return;
  for (const [slot, expected] of uploaded) {
    const i = slot * 4;
    if (!view.spriteSet[slot] || view.spriteEntry[i + 1] < 24) continue;
    assert.deepEqual(
      Array.from(view.spriteEntry.slice(i, i + 4), (x) => x & 65535),
      expected.map((x) => x & 65535),
      JSON.stringify({ slot, t, expected, entry: Array.from(view.spriteEntry.slice(i, i + 4)), frame: plain.frame }),
    );
    const tile = (expected[3] & 2047) * 32;
    assert.deepEqual(wide.vdp.vram.slice(tile, tile + 32), plain.vdp.vram.slice(tile, tile + 32));
    singles++;
  }
}

const marks: Record<number, string>[] = [
  {},
  { 1000: "village", 9000: "papaya", 12000: "slope", 17000: "bravoo", 34000: "pinky" },
  { 1000: "track", 4000: "shaft", 10000: "train", 18000: "seven-force", 23000: "mine-fight", 25500: "mine-last" },
  { 1000: "ship", 8000: "deck", 11000: "swapping-reg", 21000: "orange" },
  {
    750: "gunship",
    2000: "platforms",
    8000: "wall",
    9000: "dice",
    10200: "first-roll",
    24100: "phantom",
    26100: "no-gun",
    30100: "maze-fight",
    38100: "items",
    52100: "black",
  },
];
let t = 0,
  remaining = 0;
const summary: string[] = [];
while (t < [0, 39500, 29500, 27500, 62000][stage]) {
  const name = marks[stage][t];
  if (name) {
    if (stage === 4 && t >= 9000) {
      assert.notEqual(diceSquare(r), null);
      if (name === "no-gun") assert.equal(diceSquare(r), 13);
      if (name === "black") assert.equal(diceSquare(r), 18);
    }
    const snapshot = m.snapshot();
    if (
      folder &&
      ["papaya", "bravoo", "pinky", "seven-force", "swapping-reg", "orange", "gunship", "dice", "no-gun", "items", "black"].includes(name)
    ) {
      writeFileSync(join(folder, name + ".state"), encodeState(snapshot), { flag: "wx" });
      appendFileSync(
        join(folder, "README.md"),
        "- " + name + ".state — Solo stage " + stage + ", " + name.replaceAll("-", " ") + ", Chaser and Vitality on.\n",
      );
    }
    wide.restore(snapshot);
    plain.restore(snapshot);
    view.stateLoad();
    single.clear();
    remaining = 120;
    summary.push(
      name + " " + word(r, 0xa900) + "," + word(r, 0xa904) + " meter " + bossMeter(r) + (stage === 4 ? " square " + diceSquare(r) : ""),
    );
  }
  const [n, key] = input(t),
    mask = buttonMask(key);
  m.setButtons(0, mask);
  if (remaining) {
    wide.setButtons(0, mask);
    plain.setButtons(0, mask);
  }
  for (let j = 0; j < n; j++) {
    m.runFrame();
    if (remaining > 0) {
      compare();
      remaining--;
      if (!remaining) {
        assert.deepEqual(wide.ram, m.ram);
        summary[summary.length - 1] += " " + (rr.mapDrawn ? "wide" : "console");
      }
    }
    const meter = bossMeter(r),
      at = word(r, 0x80d6);
    if (meter !== null && at >= 0xa800 && at < 0xe000 && meter > 0 && meter === word(r, at + 36) + 1) {
      meters++;
      if (!firstMeter) firstMeter = meter;
    }
  }
  t += n;
  if (r[0xa208] & (1 << (stage - 1))) break;
}
console.log(
  JSON.stringify({
    stage,
    t,
    flags: r[0xa208],
    wideFrames,
    checked,
    singles,
    squeezes,
    firstMeter,
    meters,
    scene: u32(r, 0xa20e).toString(16),
    summary,
  }),
);
assert.ok(meters > 0);
if (stage === 1) {
  assert.ok(squeezes > 0);
  assert.equal(firstMeter, 1234);
}
if (stage === 2) assert.ok(singles > 0);
assert.ok(r[0xa208] & (1 << (stage - 1)));
