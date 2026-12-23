// Two machines for the wide view's tests. The first plays the game with the view on. The second is
// put on the same moment before every frame and runs a cartridge whose sprite builder keeps the
// pieces it would drop past the picture's edges, so its sprite table says what belongs there.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { s16, u16 } from "../../shared/bytes.ts";
import { balancedWords } from "../houserules.ts";
import { pieces } from "../objects.ts";
import { wideView } from "../wideview.ts";

export interface Release {
  name: string;
  rom: Uint8Array;
  japan: boolean;
}

/** The US/Europe and Japanese cartridges found among the local ROMs. */
export function releases(): Release[] {
  const out: Release[] = [];
  const game = findGames().find((g) => g.known.game.id === "castle-of-illusion");
  for (const copy of game?.copies ?? []) {
    if (copy.identity.support !== "supported") continue;
    const japan = /japan/i.test(copy.identity.version ?? "");
    if (out.some((r) => r.japan === japan)) continue;
    out.push({ name: japan ? "Japan" : "US/Europe", rom: cartridgeImage(new Uint8Array(readFileSync(copy.path))), japan });
  }
  return out;
}

const selector = (japan: boolean) =>
  balancedWords(
    "select",
    [{ at: japan ? 0x9ffe : 0x9f40, expect: [0x4e, 0xb9, 0, 0, 0x18, japan ? 0x82 : 0x7c], put: [0x61, 0, 0, 0x2c, 0x4e, 0x71] }],
    0x7fff0,
  );
/** Both clip tests ($1C1E and $1C34 on US/Europe) always answer "keep". */
const keepAll = (japan: boolean) =>
  balancedWords(
    "keep-all",
    [
      { at: japan ? 0x1c24 : 0x1c1e, expect: [0x0c, 0x40], put: [0x60, 0x0a] },
      { at: japan ? 0x1c40 : 0x1c3a, expect: [0x66, 0x0c], put: [0x60, 0x0c] },
    ],
    0x7fff2,
  );

export function run(g: Genesis, frames: number, buttons = ""): void {
  g.setButtons(0, buttons ? buttonMask(buttons) : 0);
  for (let i = 0; i < frames; i++) g.runFrame();
}

const starts = new Map<string, ReturnType<Genesis["snapshot"]>>();
/** A machine in room `room` (from 1), reached through the game's own room selector. */
export function inRoom(release: Release, room: number, pal = false): Genesis {
  const version = pal ? 0xe0 : release.japan ? 0x20 : 0xa0;
  const key = `${release.name} ${room} ${pal}`;
  let start = starts.get(key);
  if (!start) {
    // No picture is needed on the way there.
    const way = new Genesis(release.rom, { sound: false, version });
    assert.equal(way.applyPatch(selector(release.japan)), "done");
    run(way, 520);
    for (let i = 0; i < 2; i++) {
      run(way, 5, "Start");
      run(way, 75);
    }
    for (let i = 0; i < room; i++) {
      run(way, 1, "B");
      run(way, 1);
    }
    run(way, 2, "Start");
    run(way, 220);
    assert.equal(u16(way.ram, 0xff42), room);
    starts.set(key, (start = way.snapshot()));
  }
  const g = new Genesis(release.rom, { sound: false, version, render: drawWide });
  g.restore(start);
  return g;
}

export type Piece = [x: number, y: number, size: number, attribute: number];
const width = (p: Piece) => (((p[2] >> 2) & 3) + 1) * 8;
const height = (p: Piece) => ((p[2] & 3) + 1) * 8;

/** The chip's sprite list, counted from the console's top-left corner, without the four that hide what is behind the status bar. */
export function table(g: Genesis): Piece[] {
  const v = g.vdp.vram;
  const base = (g.vdp.reg[5] & 126) << 9;
  const out: Piece[] = [];
  let n = 0;
  for (let k = 0; k < 80; k++) {
    const at = base + n * 8;
    if (k >= 4) out.push([s16(v, at + 6) - 128, u16(v, at) - 128, v[at + 2] & 15, u16(v, at + 4)]);
    n = v[at + 3] & 127;
    if (!n) break;
  }
  return out;
}

export class Twins {
  readonly game: Genesis;
  readonly all: Genesis;
  readonly view: ReturnType<typeof wideView>;
  frame = 0;
  /** The camera of the picture on show. */
  cameraX = 0;
  cameraY = 0;

  constructor(release: Release, room: number, viewWidth = 480, viewHeight = 270) {
    this.game = inRoom(release, room);
    this.all = new Genesis(release.rom, { sound: false, version: release.japan ? 0x20 : 0xa0 });
    assert.equal(this.all.applyPatch(keepAll(release.japan)), "done");
    this.view = wideView(this.game);
    this.view.viewWidth = viewWidth;
    this.view.viewHeight = viewHeight;
    this.view.panelsAtEdges = true;
  }

  /** One frame. `carry` puts Mickey at a place first, for a look at somewhere buttons take long to reach. */
  step(buttons = "", carry?: readonly [x: number, y: number]): void {
    const { game, all } = this;
    if (carry) {
      game.ram.set([carry[0] >> 8, carry[0], 0, 0, carry[1] >> 8, carry[1], 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 0xdc10);
      game.ram[0xf347] = 0x40;
    }
    // The list the second machine built is the one it sends to the chip at this frame's start.
    const built = all.ram.slice(0xf500, 0xf780);
    all.restore(game.snapshot());
    if (this.frame > 0) all.ram.set(built, 0xf500);
    this.cameraX = s16(game.ram, 0xfa84);
    this.cameraY = s16(game.ram, 0xfa80);
    this.view.beforeFrame();
    run(game, 1, buttons);
    run(all, 1, buttons);
    this.frame++;
  }

  /** The wide view's own pieces. */
  extras(): Piece[] {
    const e = this.view.extraEntry;
    return Array.from({ length: this.view.extraCount }, (_, i) => [e[i * 4], e[i * 4 + 1], e[i * 4 + 2], e[i * 4 + 3] & 0xffff]);
  }

  /** Whether any of a piece is on the bigger picture above the status bars. */
  onPicture(p: Piece): boolean {
    const side = (this.view.viewWidth - 320) >> 1;
    const spare = this.view.viewHeight - 224;
    const top = (this.game.vdp.reg[11] & 3) !== 0 ? spare : spare >> 1;
    return p[0] + width(p) > -side && p[0] < 320 + side && p[1] + height(p) > -top && p[1] < 192 + spare - top;
  }
}

export interface Thing {
  /** Where in work RAM its line of the level's list is (plus 3), or 0. */
  entry: number;
  /** Placed by the picture's corner, not in the level. */
  fixed: boolean;
  pieces: Piece[];
}
/** The objects the game has put in its picture, by place in work RAM. */
export function objects(g: Genesis): Map<number, Thing> {
  const out = new Map<number, Thing>();
  const { ram } = g;
  const one = ram.slice();
  const made = new Int16Array(320);
  const x = s16(ram, 0xfa84);
  const y = s16(ram, 0xfa80);
  for (const [from, end] of [
    [0xe800, u16(ram, 0xf28a)],
    [0xe880, u16(ram, 0xf28e)],
  ])
    for (let p = from; p < end; p += 2) {
      const a = u16(ram, p);
      if (!a || !u16(ram, a)) continue;
      // The queue with nothing but this object.
      one.set([a >> 8, a & 255], 0xe800);
      one.set([0xe8, 0x02, 0, 0, 0xe8, 0x80], 0xf28a);
      const n = pieces(g.rom, one, made, false, { left: -1000, right: 1000, top: -1000, bottom: 1000 });
      const list = Array.from(
        { length: n },
        (_, i): Piece => [made[i * 4] + x, made[i * 4 + 1] + y, made[i * 4 + 2], made[i * 4 + 3] & 0xffff],
      );
      out.set(a, { entry: u16(ram, a + 0x24), fixed: (ram[a + 2] & 8) !== 0, pieces: list });
    }
  return out;
}

/** Whether part of a piece lies where the console does not show it: past a side, above, or behind the status bar. */
export const past = (p: Piece) => p[0] < 0 || p[0] + width(p) > 320 || p[1] < 0 || p[1] + height(p) > 192;
