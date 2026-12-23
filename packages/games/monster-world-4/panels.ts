import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import { u16 } from "../shared/bytes.ts";
import { Explored, viewCells } from "../shared/explored.ts";
import { Keeper } from "../shared/keptmap.ts";
import { GoalTracker, parseGoalAction, type GoalsView } from "./goals.ts";
import { inventory, room } from "./status.ts";

type Room = NonNullable<ReturnType<typeof room>>;
export type MapView = Room & { cells: string };
export type Views = { map: MapView | null; bag: ReturnType<typeof inventory>; goals: GoalsView | null };
const RECORD = "seen.rooms";
const GOALS_RECORD = "goals.json";

// One symbol per 16-pixel block. A space is unseen. Classify on the host so
// neither the level layout nor off-screen block properties go to the panel.
function terrain(ram: Uint8Array, r: Room, seen: Explored) {
  const marks = seen.grid(r.key)?.cells;
  let cells = "";
  for (let y = 0; y < r.height; y++)
    for (let x = 0; x < r.width; x++) {
      if (!marks?.[y * r.width + x]) {
        cells += " ";
        continue;
      }
      const id = u16(ram, 2 * (y * r.stride + x)) & 1023;
      const flag = ram[0x6000 + id];
      cells += flag === 1 ? "#" : flag === 2 ? "|" : flag !== 0 ? "+" : id === 0 ? "." : ":";
    }
  return cells;
}

function readJson(bytes: Uint8Array | null): unknown {
  if (!bytes) return null;
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

export async function observer(store: PanelStore, now: () => number = Date.now): Promise<PageObserver<Views>> {
  const saved = await store.get(RECORD).catch(() => null);
  const seen = Explored.decode(saved ? new TextDecoder().decode(saved) : null);
  const keptGoals = await store.get(GOALS_RECORD).catch(() => null);
  const goals = new GoalTracker(readJson(keptGoals));
  const keeper = new Keeper(
    {
      now,
      keep(value) {
        void store.set(RECORD, new TextEncoder().encode(String(value))).catch(() => {});
      },
    },
    () => seen.version,
    () => seen.encode(),
  );
  let current: Views = { map: null, bag: null, goals: null };
  let previous: number | null = null;
  let lastRam: Uint8Array | null = null;
  return {
    take(_frame, ram) {
      if (!ram) return;
      const r = room(ram);
      const bag = r ? inventory(ram) : null;
      if (!r || !bag) {
        current = { map: null, bag: null, goals: null };
        previous = null;
        lastRam = null;
        return;
      }
      // The same camera can look into different rooms. Let the new script
      // finish replacing its blocks before recording a visit.
      if (r.playing && previous === r.key) {
        const rect = viewCells(r.left, r.top, r.width * 2, r.height * 2, 256, 224);
        if (rect) seen.mark(r.key, r.width, r.height, { x0: rect.x0 >> 1, y0: rect.y0 >> 1, x1: rect.x1 >> 1, y1: rect.y1 >> 1 });
        keeper.tick();
      }
      previous = r.key;
      lastRam = ram;
      current = { map: { ...r, cells: terrain(ram, r, seen) }, bag, goals: goals.view(ram) };
    },
    act(action) {
      if (!action || typeof action !== "object") return;
      const parsed = parseGoalAction((action as { goals?: unknown }).goals);
      if (!parsed || !goals.apply(parsed)) return;
      void store.set(GOALS_RECORD, new TextEncoder().encode(JSON.stringify(goals.record()))).catch(() => {});
      if (lastRam && current.goals) {
        current = { ...current, goals: goals.view(lastRam) };
      }
    },
    views: () => current,
    close: () => keeper.flush(),
  };
}
