// What the wide view draws round the console's picture, against the game's own routines run beside it:
// every piece of every object, in pictures taller than the console's too; after a loaded state and
// while going back; and waiting placements, up to the frame the game makes them. Buttons only, from power-on.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { s16, u16 } from "../../shared/bytes.ts";
import { waiting } from "../objects.ts";
import { type QuackShotWideView, wideView } from "../wideview.ts";
import { type Place, file, flyTo } from "./flights.ts";

const skip = file ? false : "no QuackShot ROM found";

/** Right, then left, with jumps and shots. */
const keysAt = (f: number, turn: number) =>
  buttonMask([f < turn ? "Right" : "Left", ...(f % 50 < 12 ? ["C"] : []), ...(f % 16 < 3 ? ["B"] : [])]);

/** The first place where two arrays differ, or -1. (A failed deepEqual on arrays this long takes gigabytes for its report.) */
function firstDifference(a: Uint8Array, b: Uint8Array): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return i;
  return -1;
}

/** One number for a picture, so that none has to be kept. */
function checksum(pixels: Uint32Array): number {
  let h = 0x811c9dc5;
  for (const v of pixels) h = Math.imul(h ^ v, 0x01000193);
  return h >>> 0;
}

interface Piece {
  /** The placement the object came from, or 0. */
  p: number;
  /** Place on the console's picture, size and attribute, as one word. */
  key: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The game's sprite builder on a copy of the work RAM, with neither of its two range tests able to drop a piece. */
class WholeBuilder {
  private readonly machine: Genesis;
  constructor(original: Uint8Array) {
    const all = original.slice();
    all.set([0x7a, 0x00, 0x4e, 0x75], 0x9bb8);
    all.set([0x7a, 0x00, 0x4e, 0x75], 0x9bce);
    this.machine = new Genesis(all);
  }
  build(live: Uint8Array): Piece[] {
    const { cpu, ram } = this.machine;
    ram.set(live);
    cpu.r[15] = 0xfffffee0 | 0;
    ram.fill(0, 0xfee0, 0xfee4);
    cpu.setSR(0x2700);
    cpu.pc = 0x99a0;
    const pieces: Piece[] = [];
    let from = 4;
    let p = 0;
    const flush = () => {
      for (; from < ram[0xee40]; from++) {
        const at = 0xf300 + from * 8;
        const [x, y, size] = [s16(ram, at + 6) - 128, s16(ram, at) - 128, ram[at + 2]];
        pieces.push({ p, x, y, w: ((size >> 2) + 1) * 8, h: ((size & 3) + 1) * 8, key: [x, y, size, s16(ram, at + 4)].join() });
      }
    };
    for (let steps = 0; cpu.pc !== 0; steps++) {
      assert.ok(steps < 90000, "the builder returns");
      if (cpu.pc === 0x9a26) {
        flush();
        const made = u16(ram, (cpu.r[8] & 0xffff) + 0x2e);
        p = made >= 0x8000 ? made - 3 : 0;
      }
      cpu.step();
    }
    flush();
    return pieces;
  }
}

const shown = (rules: QuackShotWideView) => {
  const pieces: string[] = [];
  for (let i = 0; i < rules.extraCount; i++) {
    const [x, y, size, attribute] = rules.extraEntry.subarray(i * 4, i * 4 + 4);
    const piece = { x, y, w: ((size >> 2) + 1) * 8, h: ((size & 3) + 1) * 8 };
    if (inMargins(piece, rules.viewWidth, rules.viewHeight)) pieces.push([x, y, size, attribute].join());
  }
  return pieces;
};

/** Whether any of a piece is in the margins of a picture of this size. */
function inMargins({ x, y, w, h }: Pick<Piece, "x" | "y" | "w" | "h">, width: number, height: number): boolean {
  const mx = (width - 320) >> 1;
  const my = (height - 224) >> 1;
  if (x + w <= -mx || x >= 320 + mx || y + h <= -my || y >= 224 + my) return false;
  return x < 0 || y < 0 || x + w > 320 || y + h > 224;
}

/** Steps a wide machine; `each` gets what the game built for the picture about to be shown. */
function walk(
  m: Genesis,
  size: readonly [number, number],
  frames: number,
  turn: number,
  each: (f: number, rules: QuackShotWideView, built: Piece[]) => void,
): QuackShotWideView {
  const rules = wideView(m);
  [rules.viewWidth, rules.viewHeight] = size;
  const whole = new WholeBuilder(m.rom);
  let built: Piece[] = [];
  // Just before the builder's call, a place the wide view itself does not watch.
  m.onExec(0x961e, (g) => {
    built = whole.build(g.ram);
  });
  for (let f = 0; f < frames; f++) {
    rules.beforeFrame();
    if (rules.scene === "level") each(f, rules, built);
    m.setButtons(0, keysAt(f, turn));
    m.runFrame();
  }
  return rules;
}

test("every piece of every object is in the margins, above and below the console's picture too", { skip }, () => {
  for (const [place, size, some] of [
    ["South Pole", [480, 270], 100],
    ["Duckburg", [640, 360], 50],
    ["Egypt", [960, 540], 50],
  ] as const) {
    const m = flyTo(place);
    let checked = 0;
    let tall = 0;
    const plain = new Genesis(m.rom, { render: drawWide });
    plain.restore(m.snapshot());
    walk(m, size, 700, 420, (f, rules, built) => {
      const have = new Set(shown(rules));
      for (const piece of built) {
        // The console's own list holds what lies up to 32 pixels past its picture.
        if (!inMargins(piece, size[0], size[1]) || (piece.x >= -32 && piece.x < 320 && piece.y >= -32 && piece.y < 224)) continue;
        assert.ok(have.has(piece.key), `${place}: piece ${piece.key} at frame ${f}`);
        checked++;
        if (piece.y < -32 || piece.y >= 224) tall++;
      }
    });
    for (let f = 0; f < 700; f++) {
      plain.setButtons(0, keysAt(f, 420));
      plain.runFrame();
    }
    assert.equal(firstDifference(m.ram, plain.ram), -1, `${place}: work RAM`);
    console.log(place, "pieces past the console's list", checked, "above or below", tall);
    assert.ok(checked > 200 && tall > some, place);
  }
});

test("far pieces stay while the game holds its picture for longer than a frame", { skip }, () => {
  const m = flyTo("South Pole");
  const keys = (f: number) => m.setButtons(0, keysAt(f % 1200, 900));
  for (let f = 0; f < 1480; f++) {
    keys(f);
    m.runFrame();
  }
  const rules = wideView(m);
  [rules.viewWidth, rules.viewHeight] = [640, 360];
  let loops = 0;
  // The object loop: not reached in a frame the game is still busy in.
  m.onExec(0x95d4, () => {
    loops++;
  });
  let held = 0;
  let last: string[] = [];
  let busy = false;
  for (let f = 1480; f < 1620; f++) {
    keys(f);
    loops = 0;
    rules.beforeFrame();
    const now = shown(rules);
    if (busy && rules.scene === "level" && last.length > 0) {
      held++;
      assert.deepEqual(now, last, `frame ${f}`);
    }
    last = now;
    m.runFrame();
    busy = loops === 0;
  }
  assert.ok(held > 20, `${held} frames held`);
});

test("going back and loading: the same far pieces and picture as when the frame was first shown", { skip }, () => {
  for (const [place, size] of [
    ["Duckburg", [640, 360]],
    ["Mexico", [480, 270]],
    ["Egypt", [480, 270]],
  ] as const) {
    const m = flyTo(place);
    const kept: { frame: number; state: ReturnType<Genesis["snapshot"]>; pieces: string[]; picture: number }[] = [];
    const rules = wideView(m);
    [rules.viewWidth, rules.viewHeight] = size;
    let some = 0;
    for (let f = 0; f < 460; f++) {
      const state = f % 9 === 0 ? m.snapshot() : undefined;
      rules.beforeFrame();
      m.setButtons(0, keysAt(f, 260));
      m.runFrame();
      if (state && rules.scene === "level")
        kept.push({ frame: f, state, pieces: shown(rules).sort(), picture: checksum(wideRenderer(m)!.pixels) });
    }
    // The rewind: back to a kept moment, one frame shown, and further back.
    for (let last = kept.pop(); last; last = kept.pop()) {
      m.restore(last.state);
      rules.beforeFrame();
      m.setButtons(0, 0);
      m.runFrame();
      assert.deepEqual(shown(rules).sort(), last.pieces, `${place}: back at frame ${last.frame}`);
      assert.equal(checksum(wideRenderer(m)!.pixels), last.picture, `${place}: the picture back at frame ${last.frame}`);
      some += last.pieces.length;
    }
    assert.ok(some > 30, `${place}: ${some} far pieces seen on the way back`);
  }
});

/**
 * The one kind whose first frame is excepted: the South Pole's gunman ($7F, routine at $DE1E). Measured there: the game
 * makes him facing away from Donald (attribute $AC70) and turns him in his second frame ($A470: bit 11, mirrored).
 */
const TURNING = new Set([0x7f]);

/** Every placement of the area's grid: its address and place. */
function placements(ram: Uint8Array): { p: number; kind: number; x: number; y: number }[] {
  const index = 0x8000 + u16(ram, 0x8000);
  const all = [];
  for (let i = 0; i < ram[0x8002] * ram[0x8003]; i++) {
    const id = ram[0x8004 + i];
    if (!id) continue;
    const group = index + u16(ram, index + 2 * (id - 1));
    for (let p = group + 1; p < group + 1 + (ram[group] + 1) * 9; p += 9)
      all.push({ p, kind: ram[p + 1], x: u16(ram, p + 7), y: u16(ram, p + 5) });
  }
  return all;
}

test("waiting enemies and items stand in the margin until the game makes them, with the same pieces, at both edges", { skip }, () => {
  const kinds = new Set<number>();
  const exceptions = new Map<string, number>();
  const from = { left: 0, right: 0 };
  for (const place of ["Mexico", "Viking Ship", "South Pole", "Maharajah"] as Place[]) {
    const m = flyTo(place);
    const before = new Map<number, { live: boolean; frames: number }>();
    let last = new Set<string>();
    const turning: { p: number; turned: string; f: number }[] = [];
    walk(m, [640, 224], 1500, 900, (f, rules, built) => {
      const left = u16(m.ram, 0x8524);
      const top = u16(m.ram, 0x8520);
      const area = (key: string) => {
        const [x, y, ...rest] = key.split(",").map(Number);
        return [x + left, y + top, ...rest].join();
      };
      const now = new Set(shown(rules).map(area));
      // A frame later the same object has that very part where it waited.
      for (const { p, turned, f: made } of turning.splice(0)) {
        assert.equal(f, made + 1);
        assert.ok(
          built.some((b) => b.p === p && area(b.key) === turned),
          `${place} at frame ${f}: the object did not turn back to ${turned}`,
        );
      }
      for (const { p, kind, x, y } of placements(m.ram)) {
        const own = built.filter((piece) => piece.p === p);
        // Made by the game, and its first picture built.
        const live = (m.ram[p + 3] & 1) !== 0 && own.length > 0;
        const was = before.get(p);
        const near = Math.abs(x - left - 160) < 320 && !live;
        const stands =
          near && [...now].some((k) => Math.abs(Number(k.split(",")[0]) - x) < 48 && Math.abs(Number(k.split(",")[1]) - y) < 80);
        // Seen waiting for a while, then made by the game: its first pieces are the ones that were there.
        if (live && was && !was.live && was.frames >= 20) {
          const first = own.filter((piece) => inMargins(piece, 640, 224));
          for (const piece of first) {
            if (last.has(area(piece.key))) continue;
            // The one exception (TURNING): the same part waited turned round, about the object's own x.
            const [px, py, size, attribute] = area(piece.key).split(",").map(Number);
            const turned = [2 * x - px - piece.w, py, size, ((attribute ^ 0x800) << 16) >> 16].join();
            assert.ok(TURNING.has(kind) && last.has(turned), `${place}, kind ${kind} at frame ${f}: ${piece.key}`);
            turning.push({ p, turned, f });
            exceptions.set(place, (exceptions.get(place) ?? 0) + 1);
          }
          if (first.length > 0) {
            kinds.add(kind);
            from[x - left < 160 ? "left" : "right"]++;
          }
        }
        before.set(p, { live, frames: stands ? (was?.frames ?? 0) + 1 : 0 });
      }
      last = now;
    });
    assert.equal(turning.length, 0, `${place}: a part still to be seen turned at the end of the walk`);
  }
  console.log("parts turned round in their first frame:", JSON.stringify([...exceptions]));
  console.log("kinds handed over:", [...kinds].map((k) => k.toString(16)).join(), from);
  for (const kind of [0x0b, 0x45, 0x52, 0x7e, 0x7f]) assert.ok(kinds.has(kind), `kind ${kind.toString(16)}`);
  assert.ok(from.left > 0 && from.right > 0);
});

test("a beaten enemy does not come back while its place is in the picture; one left behind waits again", { skip }, () => {
  // One row of 20 squares, one enemy (kind 3) in the third, at 300, 160.
  const ram = new Uint8Array(65536);
  const put = (at: number, value: number) => {
    ram[at] = value >> 8;
    ram[at + 1] = value & 0xff;
  };
  put(0x8f34, 1);
  put(0x8000, 24);
  ram[0x8002] = 20;
  ram[0x8003] = 1;
  ram[0x8004 + 2] = 1;
  put(0x8018, 2);
  const p = 0x801b;
  ram[p + 1] = 3;
  ram[p + 2] = 1;
  put(p + 5, 160);
  put(p + 7, 300);
  const { rom } = flyTo("Duckburg");
  const out = new Int16Array(80 * 4);
  const hidden = new Set<number>();
  const seen = (camera: number) => {
    put(0x8524, camera);
    put(0x852c, camera);
    return waiting(rom, ram, 960, out, 0, 224, hidden);
  };
  ram[p + 3] = 1;
  assert.equal(seen(200), 0, "the game draws it itself");
  ram[p + 3] = 0; // beaten
  assert.equal(seen(210), 0);
  assert.equal(seen(400), 0, "its column is left behind, its place still in the left margin");
  assert.equal(seen(1200), 0, "its place has left the picture");
  assert.equal(seen(500), 4, "on the way back the game would make it again: there it stands");
  ram[p + 3] = 1;
  assert.equal(seen(300), 0);
  ram[p + 3] = 0;
  hidden.delete(p); // taken away for its distance, not beaten
  assert.equal(seen(500), 4);
});
