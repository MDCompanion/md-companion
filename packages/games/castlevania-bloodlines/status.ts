// US status window. The addresses were read in the code that draws it ($BCCC to $BF30) and checked
// by buttons. The two power
// meters have twenty segments. Only the player has a fixed health per segment.
import type { GameStyleView } from "../shared/gamestyle.ts";

const word = (ram: Uint8Array, at: number) => ram[at] * 256 + ram[at + 1];
const decimal = (value: number) => (value >> 4) * 10 + (value & 15);

// The icon offsets at $BE9E index the four pictures at $BEAE.
const specials = ["None", "Sacred water", "Axe", "Boomerang", "Sacred water", "Axe", "Boomerang", "Special", "Special"];

export function enemyMeter(vram: Uint8Array): number {
  let count = 0;
  for (let a = 0xb190; a < 0xb1a4; a += 2) {
    const tile = word(vram, a);
    if (tile < 0x851a || tile > 0x851c) return 0;
    count += 0x851c - tile;
  }
  return count;
}

export function status(ram: Uint8Array, enemy = 0, gameStyle?: GameStyleView | null) {
  const stage = word(ram, 0x90ec) + 1;
  const area = (word(ram, 0xfa52) === 0x8502 ? 10 : 0) + word(ram, 0xfa54) - 0x8501;
  const on =
    word(ram, 0x90d0) === 4 &&
    stage >= 1 &&
    stage <= 6 &&
    word(ram, 0xfa4e) === 0x8501 + stage &&
    word(ram, 0xfa50) === 0x851e &&
    area >= 1 &&
    area <= 18;
  return {
    on,
    stage,
    area,
    gameStyle,
    character: word(ram, 0xfb08) === 1 ? "Eric Lecarde" : "John Morris",
    health: Math.min(80, word(ram, 0x9c10)),
    enemy,
    lives: decimal(ram[0xfb2f]),
    jewels: decimal(ram[0xfb0e]),
    special: specials[ram[0x9c1f]] ?? "Unknown",
    // $BCBC counts tens. The window's last zero is fixed.
    score: (word(ram, 0xfb04) * 65536 + word(ram, 0xfb06)) * 10,
  };
}
export type Status = ReturnType<typeof status>;
