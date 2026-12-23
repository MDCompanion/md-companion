import { u16 } from "../shared/bytes.ts";
import { axePanels, type AxePlayer } from "../shared/axestatus.ts";
export function status(ram: Uint8Array) {
  if (u16(ram, 0xdcac) < 4) return null;
  const players: AxePlayer[] = [];
  for (const [number, base] of [
    [1, 0xc7a4],
    [2, 0xc904],
  ]) {
    if (!ram[base]) continue;
    const extra = ram[base + 0x13c];
    players.push({ number, lives: extra === 255 ? 0 : extra + 1, magic: ram[base + 0x140], health: ram[base + 0x142] });
  }
  return players.length ? players : null;
}
export const pagePanels = axePanels(status, "Magic pots");
