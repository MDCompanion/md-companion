// The options screen's capitals stay in video memory through play: code c at tile $760 + c (ASCII),
// colour 1 of palette line 3 on clear, with no box. The shared reader gets them with nine empty
// tiles of that line as a frame, in a private copy. "!" is left out: play reuses its tile.
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { steadyStyleWatch, type GameStyleFacts, type GameStyleView, readUnframedStyle } from "../shared/gamestyle.ts";
import { layout } from "./level.ts";

export const alienStyle: GameStyleFacts = {
  fontTile: 0x760,
  lastCode: 0x5a,
  charOf: (code) => (code >= 0x22 ? String.fromCharCode(code) : ""),
  textColour: 1,
  backColour: 0,
  // One stray pixel each in "0" and "5".
  shadowColours: [5, 12],
  frameTiles: Array.from({ length: 9 }, (_, i) => 0x100 + i),
};

export function readAlienStyle(source: Uint8Array, cram: Uint16Array): GameStyleView | null {
  return readUnframedStyle(alienStyle, source, cram, 3);
}

// A level fades in, so a look is sent once its letters' colours have held for two readings in a row.
export function styleWatch(machine: Genesis, feed: WatchFeed): GameWatch {
  return steadyStyleWatch(machine, feed, readAlienStyle, { ready: () => !!layout(machine.ram) });
}
