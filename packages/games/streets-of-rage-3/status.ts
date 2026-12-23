import { u16, u32 } from "../shared/bytes.ts";
import { panel } from "../streets-of-rage/panel.ts";
import { P1_STATE_ADDR, P2_STATE_ADDR, P2_INACTIVE, PLAY_MODE } from "./wideview.ts";
export function status(ram: Uint8Array) {
  const lives = u16(ram, 0xdf8a);
  if (u16(ram, 0xfb00) !== PLAY_MODE || !u16(ram, P1_STATE_ADDR) || u16(ram, P2_STATE_ADDR) !== P2_INACTIVE || lives === 65535) return null;
  const meter = u16(ram, 0xf616);
  return {
    lives: lives + 1,
    health: ram[0xdf6c],
    score: u32(ram, 0xdf80),
    special: meter >= 128 ? "Ready" : Math.floor((meter * 100) / 128) + "%",
  };
}
export const pagePanels = panel(status);
