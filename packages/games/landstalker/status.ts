// Current room only. See the US disassembly (code/include/ram.inc), Player_X,
// Player_HeightmapOffset and g_HeightMap. The player points at the actual floor
// word underfoot. Refuse mismatched coordinates during a change of room.
import { u16 } from "../shared/bytes.ts";
import { ROOM } from "./wideview.ts";

const FLOOR = 0xd192;
const SIDE = 74;
export function roomView(ram: Uint8Array) {
  const x = ram[0x5400],
    y = ram[0x5401],
    room = u16(ram, ROOM);
  const ptr = u16(ram, 0x5428);
  const health = ram[0x543e] + 1,
    max = ram[0x547e] + 1;
  // The upper-left HUD tile has priority in the opening movie. The normal
  // strip begins with the same tile without priority, including at the cave.
  if (!room || x >= SIDE || y >= SIDE || ptr !== FLOOR + 2 * (y * SIDE + x) || u16(ram, 0x1c00) !== 0x66b4 || health > max || max === 256)
    return null;
  const rows: string[] = [];
  for (let row = 0; row < SIDE; row++) {
    let line = "";
    for (let col = 0; col < SIDE; col++) {
      const cell = ram[FLOOR + 2 * (row * SIDE + col)];
      line += cell & 0x40 ? " " : (cell & 15).toString(16);
    }
    rows.push(line);
  }
  return { guide: guide(ram, room), room, x, y, health, max, gold: u16(ram, 0x120e), rows };
}
export type RoomView = ReturnType<typeof roomView>;

// Same axes as the screen. Keep the plan flat so a high ledge never hides a lower one.
export function diamond(x: number, y: number) {
  return { u: x - y, v: x + y };
}
export function roomPlan(view: NonNullable<RoomView>) {
  const points = [];
  for (const [y, row] of view.rows.entries())
    for (let x = 0; x < row.length; x++) {
      if (row[x] !== " ") points.push({ ...diamond(x, y), level: Number.parseInt(row[x], 16) });
    }
  const player = diamond(view.x, view.y);
  const us = [player.u, ...points.map((p) => p.u)],
    vs = [player.v, ...points.map((p) => p.v)];
  const left = Math.min(...us),
    top = Math.min(...vs);
  return { points, player, left, top, width: 2 * (Math.max(...us) - left) + 6, height: Math.max(...vs) - top + 4 };
}

// Direction of travel on the outbound trip, not a story flag. These are
// the last floor cells at the doors or the take-off for the raft.
// See bot/village.ts and the room crossing checks in test/village.test.ts.
const waypoints: Record<number, [number, number, string]> = {
  149: [17, 31, "Use the gap down-left. Jump up the narrow steps."],
  151: [18, 22, "Pass beside the chest and jump up the steps."],
  153: [18, 34, "Cross the trenches. Turn down-left at the high corner."],
  155: [26, 33, "Follow the lower left passage."],
  157: [24, 25, "Carry the box up two steps. Drop it against the ledge and jump on it."],
  144: [13, 15, "Run up-right and jump at the end."],
  146: [29, 31, "Follow the high path down-right, then turn down-left."],
  159: [25, 49, "Run down-left and jump for the raft."],
};
function guide(ram: Uint8Array, room: number) {
  const goal = waypoints[room];
  if (!goal) return null;
  const [x, y, hint] = goal;
  const col = ram[0x5480],
    row = ram[0x5481],
    type = ram[0x54bb];
  const name = room === 151 && type === 18 ? "Chest" : room === 157 && type === 22 ? "Box" : null;
  const item =
    name && col < SIDE && row < SIDE && u16(ram, 0x54a8) === FLOOR + 2 * (row * SIDE + col) ? { name, ...diamond(col, row) } : null;
  return { target: diamond(x, y), hint, item };
}
