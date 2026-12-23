import { u16, u32 } from "../shared/bytes.ts";
import { panel } from "../streets-of-rage/panel.ts";
import { TWO_PLAYER_ADDR, P2_LIVES_ADDR } from "./wideview.ts";
export function status(ram: Uint8Array) {
  const lives = u16(ram, 0xef82);
  if (u16(ram, TWO_PLAYER_ADDR) || u16(ram, P2_LIVES_ADDR) !== 65535 || lives === 65535 || !u16(ram, 0xef80)) return null;
  return { lives: lives + 1, health: u16(ram, 0xef80), score: Number((u32(ram, 0xef96) >>> 8).toString(16)), special: "8 HP normally" };
}
export const pagePanels = panel(status);
