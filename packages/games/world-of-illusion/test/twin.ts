// Two machines for the wide view's tests. The first plays the game with the view on. The second is
// put on the same moment before every frame and runs a cartridge whose sprite builder keeps the
// pieces it would drop past the picture's edges, so its sprite table says what belongs there.
// Rooms are opened on a test cartridge, as in `rooms.ts`: its new-game operands name another
// entrance. Nothing is written to the game's memory. Spoilers: rooms are named by stage.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide } from "../../../wideview/render.ts";
import { findGames, withCopy } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { s16, u16 } from "../../shared/bytes.ts";
import { balancedWords } from "../houserules.ts";
import { wideView } from "../wideview.ts";

export interface Release {
  name: string;
  rom: Uint8Array;
  /** Where the code after the start-up lies, against the US cartridge. */
  shift: number;
  /** The version register of the consoles it runs on, by their pictures a second. */
  consoles: readonly (readonly [hz: number, version: number])[];
}

const ABOUT: Record<string, Pick<Release, "shift" | "consoles">> = {
  US: { shift: 0, consoles: [[60, 0xa0]] },
  Europe: {
    shift: -4,
    consoles: [
      [60, 0xa0],
      [50, 0xe0],
    ],
  },
  Japan: {
    shift: -118,
    consoles: [
      [60, 0x20],
      [50, 0x60],
    ],
  },
};

/** The verified cartridges among the local ROMs. */
export function releases(): Release[] {
  const found = findGames().find((g) => g.known.game.id === "world-of-illusion");
  if (!found) return [];
  const copies = (found.copies ?? [found]).map((_, i) => withCopy(found, i));
  return Object.entries(ABOUT).flatMap(([name, about]) => {
    const copy = copies.find((c) => c.identity.support === "supported" && c.identity.version === `${name} (dump)`);
    return copy ? [{ name, rom: cartridgeImage(new Uint8Array(readFileSync(copy.path))), ...about }] : [];
  });
}

export function run(g: Genesis, frames: number, buttons = ""): void {
  g.setButtons(0, buttons ? buttonMask(buttons) : 0);
  for (let i = 0; i < frames; i++) g.runFrame();
}

/** Both clip tests ($BBC6 and $BBE4 in the US cartridge) always answer "keep". */
function keepAll(rom: Uint8Array) {
  const test = [0x08, 0x28, 0x00, 0x05, 0x00, 0x0c, 0x66, 0x0c];
  const words = [];
  for (let at = 0xb000; at < 0xc000; at += 2)
    if (test.every((v, i) => rom[at + i] === v)) words.push({ at: at + 6, expect: [0x66, 0x0c], put: [0x60, 0x0c] });
  assert.equal(words.length, 2);
  return balancedWords("keep-all", words, 0xffff2);
}

/** The test cartridge's start, and the chunks the area before it would have left behind. */
function startAt(release: Release, stage: number, entry: number, player: number) {
  const d = release.shift;
  let set = 0;
  if (stage === 2 && entry >= 2 && entry <= 11) set = 0x1413;
  if (stage === 2 && (entry === 13 || entry === 14)) set = 0x1615;
  if (stage === 4 && (entry === 2 || entry === 3)) set = 0x2a29;
  if (stage === 5 && entry >= 6 && entry <= 10) set = 0x3837;
  const setup = { US: 0x9d9c, Europe: 0x9d98, Japan: 0x9afc }[release.name] ?? 0;
  const call = { US: 0x1fc4, Europe: 0x1fc0, Japan: 0x1fc8 }[release.name] ?? 0;
  const address = [0, 0, setup >> 8, setup & 255];
  const words = [
    {
      at: 0x21ff8 + d,
      expect: [0, 1, 255, 218, 66, 120, 255, 222, 66, 120, 255, 224],
      put: [0, stage, 255, 218, 33, 252, 0, entry, 0, 0, 255, 222],
    },
    { at: 0x20f54 + d, expect: [17, 248, 168, 90], put: [17, 252, 0, player] },
  ];
  if (set)
    words.push(
      { at: call, expect: [0x4e, 0xb9, ...address], put: [0x4e, 0xb9, 0, 15, 255, 0] },
      { at: 0xfff00, expect: Array(14).fill(255), put: [0x20, 0x3c, set >> 8, set & 255, 0, 0, 0x4e, 0x4e, 0x4e, 0xf9, ...address] },
    );
  return balancedWords("start", words, 0xffff0);
}

type Moment = ReturnType<Genesis["snapshot"]>;
const menus = new Map<string, Moment>();
const starts = new Map<string, Moment>();

/** A machine at the first frame of play in a room. Player 1 is Mickey, 0 Donald. */
export function inRoom(release: Release, stage: number, entry: number, player = 1, version = release.consoles[0][1]): Genesis {
  const options = { sound: false, version };
  const console = `${release.name} ${version}`;
  const key = `${console} ${stage}.${entry} ${player}`;
  let start = starts.get(key);
  if (!start) {
    let menu = menus.get(console);
    if (!menu) {
      const g = new Genesis(release.rom, options);
      run(g, 240);
      for (let i = 0; i < 13; i++) {
        run(g, 5, i % 2 ? "C" : "Start");
        run(g, 55);
      }
      run(g, 140);
      run(g, 4, "C");
      run(g, 40);
      menus.set(console, (menu = g.snapshot()));
    }
    const g = new Genesis(release.rom, options);
    g.restore(menu);
    assert.equal(g.applyPatch(startAt(release, stage, entry, player)), "done");
    run(g, 4, "Start");
    for (let i = 0; i < 900 && u16(g.ram, 0xffd0) !== 3; i++) run(g, 1);
    assert.deepEqual([u16(g.ram, 0xffd0), u16(g.ram, 0xffda), u16(g.ram, 0xffde)], [3, stage, entry]);
    starts.set(key, (start = g.snapshot()));
  }
  const g = new Genesis(release.rom, { ...options, render: drawWide });
  g.restore(start);
  return g;
}

export type Piece = [x: number, y: number, size: number, attribute: number];
const width = (p: Piece) => (((p[2] >> 2) & 3) + 1) * 8;
const height = (p: Piece) => ((p[2] & 3) + 1) * 8;
/** Whether part of a piece lies outside the console's picture. */
export const past = (p: Piece) => p[0] < 0 || p[0] + width(p) > 320 || p[1] < 0 || p[1] + height(p) > 224;

/** The chip's sprite list, counted from the console's top-left corner, without the ten of the status display. */
export function table(g: Genesis): Piece[] {
  const v = g.vdp.vram;
  const base = (g.vdp.reg[5] & 126) << 9;
  const out: Piece[] = [];
  let n = 0;
  for (let k = 0; k < 80; k++) {
    const at = base + n * 8;
    if (n >= 10) out.push([s16(v, at + 6) - 128, u16(v, at) - 128, v[at + 2] & 15, u16(v, at + 4)]);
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
  /** The camera of the picture on show, and whether the game had finished it in time. */
  cameraX = 0;
  cameraY = 0;
  finished = true;

  constructor(release: Release, game: Genesis, viewWidth: number, viewHeight: number, version = release.consoles[0][1]) {
    this.game = game;
    this.all = new Genesis(release.rom, { sound: false, version });
    assert.equal(this.all.applyPatch(keepAll(release.rom)), "done");
    this.view = wideView(game);
    this.view.viewWidth = viewWidth;
    this.view.viewHeight = viewHeight;
    this.view.panelsAtEdges = true;
  }

  step(buttons = ""): void {
    const { game, all } = this;
    // The list the second machine built is the one it sends to the chip at this frame's start.
    const built = all.ram.slice(0xf300, 0xf530);
    all.restore(game.snapshot());
    if (this.frame > 0) all.ram.set(built, 0xf300);
    this.cameraX = s16(game.ram, 0x8510);
    this.cameraY = s16(game.ram, 0x8538);
    this.finished = game.ram[0xfc60] === 1;
    this.view.beforeFrame();
    run(game, 1, buttons);
    run(all, 1, buttons);
    this.frame++;
  }

  /** The wide view's own pieces. */
  extras(): Piece[] {
    const { extraEntry: e, extraCount } = this.view.map;
    return Array.from({ length: extraCount }, (_, i) => [e[i * 4], e[i * 4 + 1], e[i * 4 + 2], e[i * 4 + 3] & 0xffff]);
  }

  /** Whether any of a piece is on the bigger picture. */
  onPicture(p: Piece): boolean {
    const side = (this.view.viewWidth - 320) >> 1;
    const top = (this.view.viewHeight - 224) >> 1;
    return p[0] + width(p) > -side && p[0] < 320 + side && p[1] + height(p) > -top && p[1] < 224 + top;
  }
}
