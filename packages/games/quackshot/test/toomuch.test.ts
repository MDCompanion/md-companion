// Nothing in the margins too early, too much or in the wrong order. A thing may wait there only if the
// game then makes it in that very place, outside the console's picture, and shows it as it waited;
// what comes from behind Donald, what flies in and what the game hides stay out. Each walk is run twice:
// alone, to learn when the game makes each thing, and with the wide view. Buttons only, from power-on.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { s16, u16 } from "../../shared/bytes.ts";
import { wideView } from "../wideview.ts";
import { type Place, file, flyTo } from "./flights.ts";

const skip = file ? false : "no QuackShot ROM found";
type Step = [frames: number, keys: string];
const KEYS: Record<string, string> = { R: "Right", L: "Left", C: "C", B: "B", D: "Down" };
const times = (n: number, steps: Step[]): Step[] => Array.from({ length: n }, () => steps).flat();
/** Stand, walk, hop, long jumps and shots to the right, then the same way back. */
const THERE_AND_BACK: Step[] = [
  [90, ""],
  [130, "R"],
  [22, "RC"],
  [60, "R"],
  [4, "B"],
  [30, ""],
  [4, "B"],
  [40, "R"],
  [8, "C"],
  [40, ""],
  ...times(9, [
    [28, "RC"],
    [47, "R"],
    [3, "RB"],
    [9, "R"],
  ]),
  [70, ""],
  ...times(6, [
    [25, "LC"],
    [62, "L"],
    [3, "LB"],
    [14, "L"],
  ]),
];

/** Kinds of placement: goods to pick up, and the barrels of the Viking Ship. */
const PICKUP = 0x68;
const BARREL = 0xa3;

interface Piece {
  /** The placement its object came from, or 0. */
  p: number;
  /** x and y in the area, size, attribute. */
  at: [number, number, number, number];
}

/** The game's sprite builder on a copy of the work RAM, unable to drop a piece. */
function wholeBuilder(rom: Uint8Array): (live: Uint8Array) => Piece[] {
  const all = rom.slice();
  all.set([0x7a, 0x00, 0x4e, 0x75], 0x9bb8);
  all.set([0x7a, 0x00, 0x4e, 0x75], 0x9bce);
  const { cpu, ram } = new Genesis(all);
  return (live) => {
    ram.set(live);
    cpu.r[15] = 0xfffffee0 | 0;
    ram.fill(0, 0xfee0, 0xfee4);
    cpu.setSR(0x2700);
    cpu.pc = 0x99a0;
    const [left, top] = corner(ram);
    const pieces: Piece[] = [];
    let from = 4;
    let p = 0;
    const flush = () => {
      for (; from < ram[0xee40]; from++) {
        const at = 0xf300 + from * 8;
        pieces.push({ p, at: [s16(ram, at + 6) - 128 + left, s16(ram, at) - 128 + top, ram[at + 2], s16(ram, at + 4)] });
      }
    };
    for (let steps = 0; cpu.pc !== 0 && steps < 90000; steps++) {
      if (cpu.pc === 0x9a26) {
        flush();
        const made = u16(ram, (cpu.r[8] & 0xffff) + 0x2e);
        p = made >= 0x8000 ? made - 3 : 0;
      }
      cpu.step();
    }
    flush();
    return pieces;
  };
}

/** The area's place at the top-left of the console's picture. */
const corner = (ram: Uint8Array): [number, number] => [u16(ram, 0x8524) - s16(ram, 0x8f86), u16(ram, 0x8520) - s16(ram, 0x8f88)];

/** The address of every placement in the area's grid. */
function placements(ram: Uint8Array): number[] {
  const index = 0x8000 + u16(ram, 0x8000);
  const all: number[] = [];
  for (let i = 0; i < ram[0x8002] * ram[0x8003]; i++) {
    const id = ram[0x8004 + i];
    if (!id) continue;
    const group = index + u16(ram, index + 2 * (id - 1));
    for (let p = group + 1; p < group + 1 + (ram[group] + 1) * 9; p += 9) all.push(p);
  }
  return all;
}

/** What the game makes in a walk: for each placement, the frames and all the pieces there in the frame after. */
type Made = Map<number, { frame: number; rest: Piece[] }[]>;

function alone(start: Genesis, keys: number[]): Made {
  const m = new Genesis(start.rom, {});
  m.restore(start.snapshot());
  const whole = wholeBuilder(m.rom);
  const made: Made = new Map();
  let built: Piece[] = [];
  m.onExec(0x961e, (g) => {
    built = whole(g.ram);
  });
  let last = new Set<number>();
  for (let f = 0; f < keys.length; f++) {
    m.setButtons(0, keys[f]);
    m.runFrame();
    const now = new Set(built.map((b) => b.p));
    for (const p of now) {
      if (!p) continue;
      const all = made.get(p) ?? [];
      made.set(p, all);
      const rest = built; // with the parts it makes itself, which carry no placement
      if (!last.has(p)) all.push({ frame: f + 1, rest });
      else if (all.at(-1)?.frame === f) all[all.length - 1].rest = rest;
    }
    last = now;
  }
  return made;
}

/** Counts of what is wrong in the margins over a walk at one size. */
function look(start: Genesis, keys: number[], made: Made, width: number, height: number) {
  const m = new Genesis(start.rom, { render: drawWide });
  m.restore(start.snapshot());
  const whole = wholeBuilder(m.rom);
  const rules = wideView(m);
  [rules.viewWidth, rules.viewHeight] = [width, height];
  let built: Piece[] = [];
  m.onExec(0x961e, (g) => {
    built = whole(g.ram);
  });
  const wrong = { missing: 0, cut: 0, vanished: 0, elsewhere: 0, unlike: 0, uncovered: 0 };
  const seen = { waiting: 0, thenMade: 0 };
  const cuts = new Map<string, number>();
  let before = new Set<string>();
  for (let f = 0; f < keys.length; f++) {
    rules.beforeFrame();
    if (rules.scene === "level") {
      const r = wideRenderer(m)!;
      const [left, top] = corner(m.ram);
      const place = ([x, y, size]: readonly number[]) => {
        const [x0, y0] = [x - left, y - top];
        const [x1, y1] = [x0 + ((size >> 2) + 1) * 8, y0 + ((size & 3) + 1) * 8];
        const inside = x0 >= 0 && y0 >= 0 && x1 <= 320 && y1 <= 224;
        return {
          shown: !inside && x1 > -r.left && x0 < 320 + r.right && y1 > -r.top && y0 < 224 + r.bottom,
          over: x1 > 0 && x0 < 320 && y1 > 0 && y0 < 224,
          listed: x0 >= -32 && x0 < 320 && y0 >= -32 && y0 < 224,
        };
      };
      const list = Array.from({ length: rules.extraCount }, (_, i) => {
        const [x, y, size, attribute] = rules.extraEntry.subarray(i * 4, i * 4 + 4);
        return [x + left, y + top, size, attribute];
      });
      const have = new Set(list.map(String));
      const own = new Set(built.map((b) => String(b.at)));
      for (const b of built) if (place(b.at).shown && !place(b.at).listed && !have.has(String(b.at))) wrong.missing++;
      const now = new Set<string>();
      const grid = placements(m.ram);
      for (const at of list) {
        const key = String(at);
        if (own.has(key) || !place(at).shown) continue;
        now.add(key);
        seen.waiting++;
        // The game takes up to two frames to show what it makes as the camera reaches a square.
        const cut = place(at).over ? (cuts.get(key) ?? 0) + 1 : 0;
        cuts.set(key, cut);
        if (cut > 2) wrong.cut++;
        // What the game next makes of the placements hereabouts, as it looks from its second frame on:
        // this piece is among it, here. Nothing can be said while one of them is not made again in this walk.
        const near = grid.filter((p) => Math.abs(u16(m.ram, p + 7) - at[0]) <= 48 && Math.abs(u16(m.ram, p + 5) - at[1]) <= 80);
        const next = near.map((p) => made.get(p)?.find((a) => a.frame >= f)?.rest);
        const like = next.flatMap((rest) => rest?.filter((b) => b.at[2] === at[2] && b.at[3] === at[3]) ?? []);
        if (like.length > 0) {
          seen.thenMade++;
          if (!like.some((b) => Math.abs(b.at[0] - at[0]) <= 2 && Math.abs(b.at[1] - at[1]) <= 2)) wrong.elsewhere++;
        } else if (next.length > 0 && next.every(Boolean)) wrong.unlike++;
      }
      for (const key of before) if (!now.has(key) && !own.has(key) && place(key.split(",").map(Number)).shown) wrong.vanished++;
      before = now;
      // Goods the game keeps behind a barrel: the barrel comes before them, in this list or in the console's own.
      for (const { p, at: goods } of built) {
        if (!p || m.ram[p + 1] !== PICKUP || !place(goods).shown || place(goods).listed) continue;
        const at = list.findIndex((e) => String(e) === String(goods));
        for (const barrel of made.keys()) {
          const [x, y] = [u16(m.ram, barrel + 7), u16(m.ram, barrel + 5)];
          if (m.ram[barrel + 1] !== BARREL || goods[0] < x || goods[0] >= x + 32 || goods[1] < y || goods[1] >= y + 32) continue;
          const whole = [x, y, 15, 0];
          if (place(whole).listed || list.slice(0, at).some((e) => e[0] === x && e[1] === y && e[2] === 15)) continue;
          wrong.uncovered++;
        }
      }
    } else {
      before = new Set();
    }
    m.setButtons(0, keys[f]);
    m.runFrame();
  }
  return { wrong, seen };
}

test("nothing waits in the margins that the game does not then make there, whole and as it waited", { skip }, () => {
  const faults: string[] = [];
  const keys = THERE_AND_BACK.flatMap(([n, held]) => Array<number>(n).fill(buttonMask([...held].map((k) => KEYS[k]))));
  for (const [place, frames, sizes] of [
    // A vulture that comes from behind, listed three squares to the right of its place.
    [
      "Mexico",
      1120,
      [
        [480, 270],
        [525, 270],
        [466, 266],
        [752, 288],
      ],
    ],
    // On the way back an archer and goods behind barrels.
    [
      "Viking Ship",
      1580,
      [
        [480, 270],
        [525, 270],
      ],
    ],
  ] as [Place, number, [number, number][]][]) {
    const start = flyTo(place);
    const walk = keys.slice(0, frames);
    const made = alone(start, walk);
    for (const [width, height] of sizes) {
      const { wrong, seen } = look(start, walk, made, width, height);
      console.log(place, width, height, JSON.stringify(wrong), JSON.stringify(seen));
      if (Object.values(wrong).some((n) => n > 0)) faults.push(`${place} at ${width} by ${height}: ${JSON.stringify(wrong)}`);
      assert.ok(seen.waiting > 100 && seen.thenMade > 50, `${place} at ${width} by ${height}: ${JSON.stringify(seen)}`);
    }
  }
  assert.deepEqual(faults, []);
});
