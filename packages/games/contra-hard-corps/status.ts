// Contra: Hard Corps Status panel (US release only): what the second screen shows for each player.
// Reads work RAM only (never writes it); no page code. Probotector (Europe) and unidentified
// cartridges show a US-only notice instead, because Probotector has different characters.

import type { PanelLogic, PanelSetup } from "../../companion-kit/src/pagepanels.ts";
import { u16 } from "../shared/bytes.ts";
import { RAM, identify } from "./module.ts";
import { panel } from "./panel.ts";

/** The game's main step, a word every change of scene sets (ROM $69E): $0D is play, see IN_GAME. */
export const GAME_STEP = 0xa002;
/** 1 while a demo plays, 2 as it ends, 0 in a game. */
export const DEMO = 0xa008;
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
    return { scene: "other", note: "Title or demo: start a game to see each player." };
  }
  if (stage === STAGE_MENUS) return { scene: "other", note: "The status shows when the stage starts." };
  const players = [player(ram, 1), player(ram, 2)].filter((p): p is PlayerStatus => p !== null);
  if (players.length === 0) return { scene: "other", note: "Out of lives." };
  return { scene: "play", players, continues: Math.max(0, u16(ram, RAM.continuesWord) - 1) };
}

/** Opens the Status panel logic for a cartridge: live status only on the verified US release. */
export function openStatus(setup: PanelSetup): PanelLogic<StatusView> {
  if (isUsCartridge(setup.rom)) return { observe: status };
  const unsupported: StatusView = { scene: "other", note: US_ONLY_NOTE };
  return { observe: () => unsupported };
}

export const pagePanels = panel(openStatus);
