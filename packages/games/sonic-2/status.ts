// Work RAM fields from sonicretro/s2disasm, s2.constants.asm. The first
// player is the first object, even when playing with Tails.
import { u16, u32 } from "../shared/bytes.ts";
import { GAME_MODE, MODE_LEVEL, TWO_PLAYER, ZONE, layoutCell, OBJECTS, CAMERA_X, CAMERA_Y } from "./wideview.ts";
import { LIST, LIST_BYTES } from "./rings.ts";
const PLAYER_ANIMATION = 0x1c,
  PLAYER_STATUS = 0x22,
  PLAYER_ROUTINE = 0x24,
  PLAYER_AIR = 0x28;
const UNDERWATER = 1 << 6,
  DROWNING = 0x17,
  PLAYER_DEAD = 6;

const zones: Record<number, string> = {
  0: "Emerald Hill",
  4: "Metropolis",
  5: "Metropolis",
  6: "Wing Fortress",
  7: "Hill Top",
  10: "Oil Ocean",
  11: "Mystic Cave",
  12: "Casino Night",
  13: "Chemical Plant",
  14: "Death Egg",
  15: "Aquatic Ruin",
  16: "Sky Chase",
};
export const WIDTH = 144,
  HEIGHT = 72;
// A local plan, one pixel per 16×16 block. Sample all four cells so a thin
// platform survives. The four levels of shade measure ink, not collision.
export function nearby(ram: Uint8Array, x: number, y: number) {
  const left = Math.min(1024 - WIDTH, (x >> 4) - WIDTH / 2);
  const top = Math.max(0, Math.min(128 - HEIGHT, (y >> 4) - HEIGHT / 2));
  const rows: string[] = [];
  for (let j = top; j < top + HEIGHT; j++) {
    let line = "";
    for (let i = left; i < left + WIDTH; i++) {
      let density = 0;
      for (let k = 0; k < 4; k++) if (layoutCell(ram, 0, i * 2 + (k & 1), j * 2 + (k >> 1))) density++;
      line += density;
    }
    rows.push(line);
  }
  const rings = [];
  for (let a = LIST + 6; a < LIST + LIST_BYTES; a += 6) {
    if (u16(ram, a) !== 0) continue;
    const rx = u16(ram, a + 2),
      ry = u16(ram, a + 4);
    const u = rx / 16 - left,
      v = ry / 16 - top;
    if ((rx || ry) && u >= 0 && u < WIDTH && v >= 0 && v < HEIGHT) rings.push({ u, v });
  }
  // Keep the camera in the player's copy of a vertically wrapping level.
  const dy = ((u16(ram, CAMERA_Y) - y + 1024) & 2047) - 1024;
  const frame = { u: u16(ram, CAMERA_X) / 16 - left, v: (y + dy) / 16 - top };
  return { rows, rings, frame, u: x / 16 - left, v: y / 16 - top };
}
export function actView(ram: Uint8Array) {
  const zone = ram[ZONE];
  if (ram[GAME_MODE] !== MODE_LEVEL || u16(ram, TWO_PLAYER) || !zones[zone]) return null;
  const x = u16(ram, OBJECTS.base + 8),
    y = u16(ram, OBJECTS.base + 12) & 2047;
  if (!ram[OBJECTS.base] || x >= 16384) return null;
  const act = zone === 5 ? 3 : ram[ZONE + 1] + 1;
  return {
    title: zones[zone] + " " + act,
    lives: ram[0xfe12],
    rings: u16(ram, 0xfe20),
    time: ram[0xfe23] + ":" + String(ram[0xfe24]).padStart(2, "0"),
    score: u32(ram, 0xfe26) * 10,
    air: playerAir(ram),
    map: nearby(ram, x, y),
  };
}
function playerAir(ram: Uint8Array): number | null {
  const player = OBJECTS.base;
  // The countdown object refills the byte as it starts the drowning animation.
  if (
    !(ram[player + PLAYER_STATUS] & UNDERWATER) ||
    ram[player + PLAYER_ANIMATION] === DROWNING ||
    ram[player + PLAYER_ROUTINE] >= PLAYER_DEAD ||
    !ram[0xfe1e]
  )
    return null;
  return ram[player + PLAYER_AIR];
}
export type ActView = ReturnType<typeof actView>;
