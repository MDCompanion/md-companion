import { u16, u32 } from "../shared/bytes.ts";
import { panel } from "./panel.ts";
import { MODE_ADDR, MODE_PLAY, PLAYERS_ADDR } from "./wideview.ts";
export function status(ram: Uint8Array) {
  if (u16(ram, MODE_ADDR) !== MODE_PLAY || ram[PLAYERS_ADDR] !== 1) return null;
  return {
    lives: ram[0xff20],
    health: ram[0xb833],
    score: Number(u32(ram, 0xff08).toString(16)),
    special: ram[0xff21] === 1 ? "1 police call" : ram[0xff21] + " police calls",
  };
}
export const pagePanels = panel(status);
