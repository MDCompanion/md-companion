import { u16 } from "../shared/bytes.ts";
import { axePanels, type AxePlayer } from "../shared/axestatus.ts";

export function status(ram: Uint8Array) {
  if (u16(ram, 0x1fec) < 4) return null;
  const players: AxePlayer[] = [];
  for (const [number, base] of [
    [1, 0x7f4],
    [2, 0x898],
  ]) {
    const lives = ram[base + 0x8c];
    if (lives) players.push({ number, lives, health: ram[base + 0x4a], magic: ram[base + 0x8e] });
  }
  return players.length ? players : null;
}
export const pagePanels = axePanels(status, "Magic books");
