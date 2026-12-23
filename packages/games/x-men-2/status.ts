// X-Men 2: Clone Wars, player 1's status for the companion panels: work RAM in, a plain view out.
// Pure.
//
// Names and addresses from the public disassembly (xmen2disasm, src/ram.asm), each checked on the
// running game by buttons. The game's globals sit at A5 - offset, A5 = $000200,
// so g_x = -off is work RAM (0x200 - off) & 0xffff.

const A5 = (off: number) => (0x200 - off) & 0xffff;
const u16 = (ram: Uint8Array, at: number) => (ram[at] << 8) | ram[at + 1];

/** Work RAM offsets ($FFxxxx on the bus). */
export const RAM = {
  /** Player 1's object (g_Player1); +$68 health now, +$9E the mutant-power meter. */
  player1: 0xeaa8,
  lives: A5(0x38a8),
  character: A5(0x3bbc),
  /** Byte: 1 while player 1's character uses the second HUD bar (g_P1HasMeter). */
  hasMeter: A5(0x18a8),
  scene: A5(0x359c),
  /** Byte: an attract demo is playing (g_DemoActive). */
  demo: A5(0x3a1a),
} as const;

/** g_P1CharIndex values, in the order of the game's character select. */
export const CHARACTERS = ["Beast", "Cyclops", "Gambit", "Nightcrawler", "Psylocke", "Wolverine", "Magneto"];

/** The meter is full at $20 (XPlayer UpdateCharge). */
export const METER_FULL = 0x20;
/** Health counts in units of $100; the HUD draws at most 9 bars. */
export const HEALTH_BARS = 9;

/**
 * The stages, by the RAM byte the game keeps each scene's number in (g_Scn*, filled at power-on by
 * Scene_RegisterAll), with our name for the place and the part. Read the bytes rather than trust
 * an order: the scene's number is whatever the game registered.
 */
const SCENES: [number, string][] = [
  [0x3b70, "Siberia"],
  [0x3b72, "Sentinel factory, outside 1"],
  [0x3b74, "Sentinel factory, outside 2"],
  [0x3b76, "Sentinel factory, coolant core"],
  [0x3b78, "Sentinel factory, escape"],
  [0x3b4a, "Avalon, outside"],
  [0x3b4c, "Avalon, inner shell"],
  [0x3b4e, "Avalon, falling room"],
  [0x3b50, "Avalon, Exodus"],
  [0x3b52, "Avalon, throne room"],
  [0x3b54, "Bani Maza, outside"],
  [0x3b56, "Bani Maza, moving blocks"],
  [0x3b58, "Bani Maza, Apocalypse"],
  [0x3b5a, "Savage Land, jungle 1"],
  [0x3b5e, "Savage Land, jungle 2"],
  [0x3b60, "Savage Land, perimeter 1"],
  [0x3b62, "Savage Land, perimeter 2"],
  [0x3b64, "Savage Land, chamber"],
  [0x3b66, "Space, maintenance shaft"],
  [0x3b68, "Space, elevator"],
  [0x3b6a, "Clone factory, floor"],
  [0x3b6c, "Clone factory, corridor"],
  [0x3b6e, "Clone factory, Brood boss"],
];

export interface XMenView {
  /** False outside a stage (Cerebro screens, character select, logos, title, attract demos). */
  on: boolean;
  stage: string;
  character: string;
  /** Health in HUD bars, 0 to HEALTH_BARS. */
  health: number;
  lives: number;
  /** 0 to METER_FULL, or -1 for a character without the second bar. */
  meter: number;
}

const OFF: XMenView = { on: false, stage: "", character: "", health: 0, lives: 0, meter: -1 };

/** HUD bars for a health value: (h - 1) >> 8, plus one; none at 0. */
export function healthBars(health: number): number {
  return health <= 0 ? 0 : Math.min(HEALTH_BARS, ((health - 1) >> 8) + 1);
}

/** The scene's name, or "" for a scene that is not a stage. */
export function sceneName(ram: Uint8Array): string {
  const scene = u16(ram, RAM.scene);
  return SCENES.find(([off]) => ram[A5(off)] === scene)?.[1] ?? "";
}

/** The view from a work-RAM snapshot. */
export function xmenView(ram: Uint8Array): XMenView {
  const stage = sceneName(ram);
  const character = CHARACTERS[ram[RAM.character]];
  const lives = u16(ram, RAM.lives);
  if (!stage || !character || ram[RAM.demo] || lives > 99) return OFF;
  const p = RAM.player1;
  const meter = ram[RAM.hasMeter] ? Math.min(METER_FULL, u16(ram, p + 0x9e)) : -1;
  return { on: true, stage, character, health: healthBars(u16(ram, p + 0x68)), lives, meter };
}
