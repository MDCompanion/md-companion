import { type EccoMapFacts, eccoMapWatch } from "../shared/eccomap.ts";
import { u16 } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";
import { ACTIVE, STAGE, LAYOUT, CAMERA_X, CAMERA_Y, stageEntry, stageTables, playing } from "./wideview.ts";

// Nonempty chunks in the opening layouts. Omit the mine's repeating
// track and the ship's independently scrolling columns.
function bounds(r: Uint8Array) {
  const stage = u16(r, STAGE);
  // Only the first row belongs to the highway. The lower entries at
  // columns 24 and 25 and the isolated last column are outside the road.
  if (stage === 16) {
    for (let i = 0; i < 26; i++) if (!r[LAYOUT + i]) return null;
    return { width: 26 * 256, height: 256, y: 0 };
  }
  if (stage !== 0 && stage !== 12) return null;
  let left = 32,
    right = 0,
    top = 32,
    bottom = 0;
  for (let j = 0; j < 32; j++)
    for (let i = 0; i < 32; i++) {
      if (!r[LAYOUT + j * 32 + i]) continue;
      left = Math.min(left, i);
      right = Math.max(right, i + 1);
      top = Math.min(top, j);
      bottom = Math.max(bottom, j + 1);
    }
  if (left !== 0 || right === 0 || bottom <= top) return null;
  return { width: right * 256, height: (bottom - top) * 256, y: top * 256 };
}
function baseY(r: Uint8Array) {
  return u16(r, STAGE) === 0 ? 512 : 0;
}
export const facts: EccoMapFacts = {
  levelSize(r) {
    const b = bounds(r);
    if (!b || b.y !== baseY(r)) return null;
    return [b.width, b.height];
  },
  camera: (r) => [u16(r, CAMERA_X), u16(r, CAMERA_Y) - baseY(r)],
  cell: (_rom, r, _layer, x, y) => stageEntry(r, x, y + (baseY(r) >> 3)),
  // The shared overview draws an arrow. Use it as a downward location marker.
  ecco(r) {
    const [cx, cy] = facts.camera(r);
    const base = r[ACTIVE] & 1 ? 0xa400 : 0xa600;
    return { x: cx + u16(r, base + 0x10) - 128, y: cy + u16(r, base + 0x14) - 128, angle: 90 };
  },
  levelKey: (r) => "gunstar-" + u16(r, STAGE) + "-" + u16(r, LAYOUT + 7 * 32) + "-" + u16(r, LAYOUT),
  inPlay: (m) => playing(m.ram) && stageTables(m) && !isDark(m) && !!facts.levelSize(m.ram),
  rockLines: 0,
};
export const watch = eccoMapWatch(facts, () => null);
