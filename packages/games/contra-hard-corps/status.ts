// Contra: Hard Corps panels (US release only): what the second screen shows, for each player and for the weapon in hand.
// Reads work RAM only (never writes it); no page code. Probotector (Europe) and unidentified
// cartridges show a US-only notice instead, because Probotector has different characters.

import type { PanelLogic, PanelSetup } from "../../companion-kit/src/pagepanels.ts";
import { u16 } from "../shared/bytes.ts";
import { wish, wished } from "./buttons.ts";
import { BOMB, CHOOSES, DEMO, GAME_STEP, HEROES, hitOf, identify, inPicture, PLAYERS, RAM, type Way, wayOf } from "./facts.ts";
import type { WeaponsView } from "./pages.ts";
import { panel } from "./panel.ts";

export { DEMO, GAME_STEP } from "./facts.ts";

/**
 * The steps between a game's start and its end. $09-$0C and $13 load (the character choice is in $0A), $0D plays, $0E
 * leaves a stage, $10 is the game over and $0F the continue screen. All others are the title,
 * its menus, the way back from a demo ($15) or an ending ($14, $17).
 */
const IN_GAME = new Set([0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f, 0x10, 0x13]);
/** $FA48 on the title, menus, character choice and briefing. */
export const STAGE_MENUS = 0x3000;

/** $FA15 / $FA35 on the US release, each seen on the character screen (0 to 3 presses of Right). */
export const CHARACTERS = ["Ray", "Sheena", "Brad Fang", "Browny"] as const;

/** The game's own weapon boxes and their bits in $FA0F: box A holds either of two weapons, never both. */
const BOXES = [
  { box: "A", bits: 0b00011 },
  { box: "B", bits: 0b00100 },
  { box: "C", bits: 0b01000 },
  { box: "D", bits: 0b10000 },
] as const;
/** $FA0E when the bomb is in hand. */
const BOMB_SLOT = 5;

/** Shown whenever the cartridge is Probotector or not positively identified as the US release. */
export const US_ONLY_NOTE = "Status is currently available for the US version only.";

export interface PlayerStatus {
  player: 1 | 2;
  character: string;
  /** Lives as the game's own screen counts them: those after the one in play, so 0 on the last. */
  lives: number;
  /** The filled weapon boxes, the one in hand marked. */
  weapons: { box: string; held: boolean }[];
  bombs: { count: number; held: boolean };
}

export type StatusView = { scene: "play"; players: PlayerStatus[]; continues: number } | { scene: "other"; note: string };

/** True only for the verified US release. The app gives the panel the stored file, which Tweaks never change. */
export function isUsCartridge(rom: Uint8Array | null | undefined): boolean {
  if (!rom) return false;
  const id = identify(rom);
  return id.support === "supported" && id.version === "US";
}

function player(ram: Uint8Array, n: 1 | 2): PlayerStatus | null {
  const base = n === 1 ? 0 : 0x20;
  const lives = ram[RAM.p1Lives + base];
  if (lives === 0) return null;
  const owned = ram[RAM.p1Weapons + 1 + base];
  const slot = ram[RAM.p1Weapons + base];
  const index = ram[RAM.p1Character + base];
  return {
    player: n,
    character: CHARACTERS[index] ?? `Character ${index + 1}`,
    lives: lives - 1,
    weapons: BOXES.filter((b) => owned & b.bits).map((b) => ({ box: b.box, held: (b.bits & (1 << slot)) !== 0 })),
    bombs: { count: ram[RAM.p1Bombs + base], held: slot === BOMB_SLOT },
  };
}

/** The view for one snapshot. It keeps nothing, so a loaded state or Rewind is right at once. */
export function status(ram: Uint8Array): StatusView {
  const step = u16(ram, GAME_STEP);
  const stage = u16(ram, RAM.stage);
  // Ending the game on the continue screen sets the stage back before the step changes.
  const ended = (step === 0x0f || step === 0x10) && stage === STAGE_MENUS;
  if (ram[DEMO] !== 0 || !IN_GAME.has(step) || stage === 0 || ended) {
    return { scene: "other", note: "Start a game to see each player." };
  }
  if (stage === STAGE_MENUS) return { scene: "other", note: "Enter a stage." };
  const players = [player(ram, 1), player(ram, 2)].filter((p): p is PlayerStatus => p !== null);
  if (players.length === 0) return { scene: "other", note: "Out of lives." };
  return { scene: "play", players, continues: Math.max(0, u16(ram, RAM.continuesWord) - 1) };
}

/** What the other pages show; a copy that is not the US release has none of it. */
export interface Pages {
  /** The heroes under the players' marks while one is chosen, or null. */
  choosing: number[] | null;
  weapons: WeaponsView | null;
  way: Way | null;
  /** The player asked for the ways through the game. */
  ways: boolean;
}
export type View = StatusView & { pages?: Pages };
export type Action = { weapon: number } | { ways: boolean };

/** The player's answer to "Show the ways", kept between sessions. */
const KEPT = "ways.json";
const HERO_STEP = 0x0a;

function choosing(ram: Uint8Array): number[] | null {
  if (ram[DEMO]) return null;
  const step = u16(ram, GAME_STEP);
  const players = [0, 0x20].filter((_, n) =>
    step === HERO_STEP ? ram[PLAYERS] & (1 << n) || n === 0 : step === 0x0d && ram[CHOOSES + _] === 3,
  );
  return players.length ? players.map((base) => ram[RAM.p1Character + base] & 3) : null;
}

export function weapons(ram: Uint8Array, rom: Uint8Array, wanted: number): WeaponsView | null {
  // Player 1, or player 2 where they play on alone.
  const base = [0, 0x20].find((b) => ram[RAM.p1Lives + b] > 0);
  if (base === undefined) return null;
  const hero = ram[RAM.p1Character + base] & 3;
  const both = (ram[PLAYERS] & 3) === 3;
  const hand = ram[RAM.p1Weapons + base];
  return {
    hero,
    hand,
    wanted: wanted === hand ? -1 : wanted,
    held: ram[RAM.p1Weapons + 1 + base],
    bombs: ram[RAM.p1Bombs + base],
    both,
    hits: [...HEROES[hero].weapons.map((w) => hitOf(rom, w, both)), hitOf(rom, BOMB, both)],
    ...inPicture(ram),
    taps: base === 0,
  };
}

/** Opens the panels' logic for a cartridge: live only on the verified US release. */
export function openStatus({ rom, kept, keep }: PanelSetup): PanelLogic<View> {
  if (!rom || !isUsCartridge(rom)) {
    const unsupported: View = { scene: "other", note: US_ONLY_NOTE };
    return { observe: () => unsupported };
  }
  let ways = kept[KEPT] === true;
  let asked = -1;
  let wanted = -1;
  return {
    observe(ram) {
      const v = status(ram);
      return {
        ...v,
        pages: {
          choosing: choosing(ram),
          weapons: v.scene === "play" ? weapons(ram, rom, wanted) : null,
          way: ram[DEMO] ? null : wayOf(ram),
          ways,
        },
      };
    },
    act(action) {
      const a = action as Partial<{ weapon: number; ways: boolean }> | null;
      if (typeof a?.weapon === "number") asked = wanted = a.weapon;
      if (typeof a?.ways === "boolean") {
        ways = a.ways;
        keep(KEPT, ways);
      }
    },
    // Nothing is pressed here: fire has to be let go for a moment, and only the game's own button mapping can do that.
    pad(ram) {
      if (asked >= 0) wish(ram, asked);
      asked = -1;
      wanted = wished(ram);
      return 0;
    },
  };
}

export const pagePanels = panel(openStatus);
