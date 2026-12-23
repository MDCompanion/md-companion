// A second copy of the game that does not cut its enemies to the console's screen, for the tests: four
// branches in the sprite builders always taken, so its own list holds every piece at its true place.
// Its picture through the same wide view is what the module must draw on the game as it is.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { codeShift, LIST, LIST_SENT, LIST_SPRITES, PIECE_DONE } from "../sprites.ts";
import { wideView } from "../wideview.ts";

/** "Branch if not past the edge" in the single-sprite builders (x) and the piece builder (y, x). */
const CUTS = [0x5130, 0x51f0, 0x52ca, 0x5300];
/** The chip's sprite table in play. */
const TABLE = 0xa800;

type Moment = ReturnType<Genesis["snapshot"]>;

const word = (mem: Uint8Array, at: number) => (mem[at & 0xffff] << 8) | mem[(at + 1) & 0xffff];
const signed = (v: number) => (v << 16) >> 16;
const bytes = (p: Uint32Array) => new Uint8Array(p.buffer, p.byteOffset, p.byteLength);
const same = (a: Uint8Array, b: Uint8Array) => Buffer.compare(a, b) === 0;

/** The verified releases found on this computer. */
export function copies(): { version: string; rom: Uint8Array }[] {
  const files = findGames().find((g) => g.known.game.id === game.id)?.copies ?? [];
  return files
    .filter((c) => c.identity.support === "supported")
    .map((c) => ({ version: String(c.identity.version), rom: cartridgeImage(new Uint8Array(readFileSync(c.path))) }));
}

/** The game run with no picture and no buttons (the title's own demo) to a frame. */
export function demoAt(rom: Uint8Array, frame: number): Genesis {
  const m = new Genesis(rom, { sound: true });
  while (m.frame < frame) m.runFrame();
  return m;
}

export interface Seen {
  /** Frames whose margins were compared too. */
  compared: number;
  /** Frames left out of that, because the uncut list itself cannot be drawn as it is written. */
  leftOut: number;
  /** Frames with a piece of a larger enemy past the console's right edge. */
  pastRight: number;
}

interface Piece {
  n: number;
  x: number;
  y: number;
  size: number;
  tile: number;
}

/** The inside of the wide view that the checks look at. */
interface Inside {
  placeSprites(): void;
  spriteSet: Uint8Array;
  spriteEntry: Int16Array;
  extraCount: number;
  extraEntry: Int16Array;
}

/** Runs the copies side by side from `start` and compares picture, memory and every piece on every frame. */
export function compare(rom: Uint8Array, start: Moment, frames: number, width: number, height: number, label: string): Seen {
  const shift = codeShift(rom);
  assert.ok(shift !== null, `${label}: the sprite builders are where the module looks`);
  const uncut = rom.slice();
  for (const at of CUTS) {
    assert.equal(uncut[at + shift], 0x63, `${label}: a branch at $${at.toString(16)}`);
    uncut[at + shift] = 0x60; // always taken
  }
  const ours = new Genesis(rom, { sound: true, render: drawWide });
  const theirs = new Genesis(rom, { sound: true, render: drawWide });
  const plain = new Genesis(rom, { sound: true, render: drawWide });
  const view = wideView(ours);
  const other = wideView(theirs);
  theirs.rom = uncut; // after the module has recognised the release
  const drawn = view as unknown as Inside;
  const source = other as unknown as Inside;
  // The uncut copy is shown by its own list alone, but for the mask kept in sprite 1, which is no picture.
  source.placeSprites = () => {
    source.spriteSet[1] = word(theirs.vdp.vram, TABLE + 14) === 0 ? 1 : 0;
    source.spriteEntry[5] = 0x4000;
    // Enemies the game has not woken are in neither copy's list (see ground.test.ts for them).
    source.extraCount = drawn.extraCount;
    source.extraEntry.set(drawn.extraEntry);
  };
  // Pieces as the uncut copy writes them, by the object they belong to.
  let building = new Map<number, { cells: number; pieces: Piece[] }>();
  let onShow = building;
  let lists = 0;
  theirs.onExec(PIECE_DONE + shift, (m) => {
    const { ram } = m;
    const at = m.cpu.r[9] & 0xffff;
    const object = m.cpu.r[8] & 0xffff;
    let whole = building.get(object);
    if (!whole) building.set(object, (whole = { cells: word(ram, object + 0x1c) * word(ram, object + 0x1e), pieces: [] }));
    whole.pieces.push({
      n: (at - LIST) >> 3,
      x: signed(word(ram, at + 6)) - 128,
      y: signed(word(ram, at)) - 128,
      size: ram[at + 2] & 15,
      tile: signed(word(ram, at + 4)),
    });
  });
  theirs.onExec(LIST_SENT + shift, () => {
    onShow = building;
    building = new Map();
    lists++;
  });
  for (const m of [ours, theirs, plain]) m.restore(start);
  view.viewWidth = other.viewWidth = width;
  view.viewHeight = other.viewHeight = height;
  const seen: Seen = { compared: 0, leftOut: 0, pastRight: 0 };
  for (let f = 0; f < frames; f++) {
    view.beforeFrame();
    other.beforeFrame();
    for (const m of [ours, theirs, plain]) m.runFrame();
    if (lists < 3) continue; // the first list after a state is put in is still to be built
    const where = `${label} frame ${ours.frame}`;
    const a = wideRenderer(ours)!;
    const b = wideRenderer(theirs)!;
    const c = wideRenderer(plain)!;
    assert.ok(a.mapDrawn && b.mapDrawn, `${where}: drawn wide`);

    // The game plays the same: memory equal to a plain machine's, and to the uncut copy's but for the list.
    assert.ok(same(ours.ram, plain.ram), `${where}: work RAM with the wide view on`);
    const after = LIST + LIST_SPRITES * 8;
    assert.ok(same(ours.ram.subarray(0, LIST), theirs.ram.subarray(0, LIST)), `${where}: the uncut copy plays the same`);
    assert.ok(same(ours.ram.subarray(after), theirs.ram.subarray(after)), `${where}: the uncut copy plays the same`);

    // The console's own part, pixel for pixel.
    const left = (a.outWidth - 320) >> 1;
    const top = (a.outHeight - 224) >> 1;
    for (let y = 0; y < 224; y++) {
      const at = (top + y) * a.outWidth + left;
      assert.ok(
        same(bytes(a.pixels.subarray(at, at + 320)), bytes(c.pixels.subarray(y * 320, y * 320 + 320))),
        `${where}: console row ${y}`,
      );
    }

    // Every piece of every larger enemy: at its place, once, with its tiles, and together the whole enemy.
    let past = false;
    for (const { cells, pieces } of onShow.values()) {
      const covered = new Set<string>();
      for (const p of pieces) {
        for (let cx = 0; cx <= p.size >> 2; cx++) for (let cy = 0; cy <= (p.size & 3); cy++) covered.add(`${p.x + cx * 8},${p.y + cy * 8}`);
        if (p.x > 320) past = true;
        if (p.n >= LIST_SPRITES) continue; // past the end of the list: the console never shows it
        const { vram } = ours.vdp;
        const at = TABLE + p.n * 8;
        const own = drawn.spriteEntry.subarray(p.n * 4, p.n * 4 + 4);
        const shown = drawn.spriteSet[p.n]
          ? { n: p.n, x: own[0], y: own[1], size: own[2], tile: own[3] }
          : {
              n: p.n,
              x: signed(word(vram, at + 6)) - 128,
              y: word(vram, at) - 128,
              size: vram[at + 2] & 15,
              tile: signed(word(vram, at + 4)),
            };
        if (p.x === -127) shown.x = p.x; // the game itself moves -128 to -127; the module keeps the true place
        assert.deepEqual(shown, p, `${where}: sprite ${p.n}`);
      }
      assert.equal(covered.size, cells, `${where}: the enemy is whole, with no piece on another`);
    }
    if (past) seen.pastRight++;

    // Everything round the console's part, but for frames where the uncut list cannot be drawn as written: an x that is a
    // multiple of 512 is a mask to the chip, and the game itself moves x 0 to 1.
    let odd = false;
    for (let n = 2; n < LIST_SPRITES; n++) {
      const x = word(theirs.vdp.vram, TABLE + n * 8 + 6);
      if ((x !== 0 && (x & 0x1ff) === 0) || (x === 1 && word(theirs.vdp.vram, TABLE + n * 8) !== 0)) odd = true;
    }
    if (odd) seen.leftOut++;
    else {
      // (The middle was compared above. There the status bar can be caught half redrawn, a line apart in the two copies.)
      for (let y = 0; y < a.outHeight; y++) {
        const row = y * a.outWidth;
        const spans =
          y < top || y >= top + 224
            ? [[0, a.outWidth]]
            : [
                [0, left],
                [left + 320, a.outWidth],
              ];
        for (const [x0, x1] of spans)
          assert.ok(
            same(bytes(a.pixels.subarray(row + x0, row + x1)), bytes(b.pixels.subarray(row + x0, row + x1))),
            `${where}: row ${y} from ${x0}`,
          );
      }
      seen.compared++;
    }
  }
  return seen;
}
