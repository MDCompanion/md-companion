// SPOILERS: this file lists Monster World IV's story goals, places, items, and hints.
//
// Plain-text story checklist evaluated against work RAM flags and per-game manual ticks/hints.
// Persistent event flags live at $FFCCCA..$FFCD29 (indexed from $FFCCAA by flag >> 3, bit flag & 7),
// area at $FFCBB2, carried items at $FFDE1A..$FFDE23, medicine at $FFDAA8, and Pepelogoo's stage
// at $FFDE2A ($FF before hatching). Goals with no permanent flag stay manual for the player to tick.

import { u16 } from "../shared/bytes.ts";
import {
  currentGoal,
  emptyGoalRecord,
  evaluateGoals,
  parseGoalRecord,
  type GoalCond,
  type GoalDef,
  type GoalRecord,
  type GoalView,
} from "../shared/goals.ts";

/** Base of the 1024-bit event flag table in work RAM; flags $100..$3FF ($FFCCCA..$FFCD29) persist in saves. */
export const FLAG_BASE = 0xccaa;
export const AREA_WORD = 0xcbb2;
export const MEDICINE_FLAG = 0xdaa8;
export const ITEMS_START = 0xde1a;
export const ITEMS_END = 0xde24;
export const PEPE_STAGE = 0xde2a;

export type MonsterWorld4Leaf =
  | { start: true }
  | { flag: number }
  | { area: number }
  | { item: number }
  | { medicine: true }
  | { pepeMin: number };

export type MonsterWorld4Cond = GoalCond<MonsterWorld4Leaf>;
export type MonsterWorld4GoalDef = GoalDef<MonsterWorld4Leaf>;

export function hasFlag(ram: Uint8Array, id: number): boolean {
  const byte = FLAG_BASE + (id >> 3);
  return byte >= 0 && byte < ram.length && ((ram[byte] >> (id & 7)) & 1) === 1;
}

export function hasCarriedItem(ram: Uint8Array, id: number): boolean {
  for (let i = ITEMS_START; i < ITEMS_END && i < ram.length; i++) {
    if (ram[i] === id) return true;
  }
  return false;
}

export function hasPepelogoo(ram: Uint8Array, minStage = 0): boolean {
  const stage = ram[PEPE_STAGE];
  return stage !== undefined && stage !== 0xff && stage >= minStage;
}

export const GOALS: readonly MonsterWorld4GoalDef[] = [
  {
    id: "father",
    group: "start",
    title: "Speak with Asha’s father",
    body: "Finish the opening talk on the clifftop above Estafan Village.",
    hint: "Walk right into Estafan Village once the conversation finishes.",
    unlock: { start: true },
    complete: { any: [{ flag: 0x110 }, { area: 1 }] },
  },
  {
    id: "mother",
    group: "start",
    title: "Get medicine from Asha’s mother",
    body: "Enter Asha’s house, climb down by the rope and speak with her mother.",
    hint: "Open the chest she offers to pack medicine for the road.",
    unlock: { done: "father" },
    complete: { any: [{ flag: 0x111 }, { medicine: true }, { flag: 0x3ec }, { area: 1 }] },
  },
  {
    id: "grandmother",
    group: "start",
    title: "Visit Grandmother for Life Drops",
    body: "Take the door beside the rope to see Grandmother and open her chest.",
    hint: "Her chest holds five Life Drops to help build extra hearts.",
    unlock: { done: "mother" },
    complete: { any: [{ flag: 0x113 }, { flag: 0x3ec }, { area: 1 }] },
  },
  {
    id: "crystal",
    group: "start",
    title: "Take the Crystal of Courage",
    body: "Leave Grandmother’s room through the left door and open the chest.",
    hint: "Carry the crystal east along Estafan Road toward the altar.",
    unlock: { done: "grandmother" },
    complete: { any: [{ flag: 0x112 }, { item: 0x1f }, { flag: 0x3ec }, { area: 1 }] },
  },
  {
    id: "raise_tower",
    group: "main",
    title: "Raise the Tower of Silence",
    body: "Travel east past the village save point to the Altar of Courage.",
    hint: "Use the Crystal of Courage at the altar to reveal the tower.",
    unlock: { done: "crystal" },
    complete: { any: [{ flag: 0x3ec }, { area: 13 }, { area: 1 }] },
  },
  {
    id: "tower_silence",
    group: "main",
    title: "Clear the Tower of Silence",
    body: "Climb the tower, defeat its guardian and claim the Genie’s lamp.",
    hint: "Summon the Genie to travel to Rapadagna City.",
    unlock: { done: "raise_tower" },
    complete: { any: [{ area: 1 }, { flag: 0x3eb }, { item: 0x1d }] },
  },
  {
    id: "hatch_pepe",
    group: "main",
    title: "Meet the Queen and hatch Pepelogoo",
    body: "Visit the Royal Palace in Rapadagna and bring the egg to the fountain.",
    hint: "Carry the companion egg to the Holy Spring in Central Square.",
    unlock: { done: "tower_silence" },
    complete: { any: [{ pepeMin: 0 }, { flag: 0x127 }, { flag: 0x10b }] },
  },
  {
    id: "earth_gate",
    group: "main",
    title: "Open the Earth Gate",
    body: "Take the Earth Medal to the Elemental Gate Hall in Rapadagna.",
    hint: "Step through the first gate to reach the path to Handera Volcano.",
    unlock: { done: "hatch_pepe" },
    complete: { any: [{ flag: 0x127 }, { area: 8 }, { area: 15 }, { flag: 0x10b }] },
  },
  {
    id: "earth_spirit",
    group: "main",
    title: "Free the Earth Spirit in Handera Volcano",
    body: "Cross the mountain path, clear Handera Volcano and rescue the spirit.",
    hint: "Use Pepelogoo to glide over gaps and weigh down switches.",
    unlock: { done: "earth_gate" },
    complete: { any: [{ flag: 0x10b }, { item: 0x2c }, { flag: 0x128 }] },
  },
  {
    id: "moon_gate",
    group: "main",
    title: "Open the Moon Gate",
    body: "Return to Rapadagna for the Moon Medal and open the second gate.",
    hint: "Upgrade Asha’s gear in town before heading for Stream Sanctuary.",
    unlock: { done: "earth_spirit" },
    complete: { any: [{ flag: 0x128 }, { area: 7 }, { area: 14 }, { flag: 0x10c }] },
  },
  {
    id: "water_spirit",
    group: "main",
    title: "Free the Water Spirit in Stream Sanctuary",
    body: "Navigate the waterways, solve the torch puzzle and defeat the boss.",
    hint: "Pepelogoo can douse flames and help with water puzzles.",
    unlock: { done: "moon_gate" },
    complete: { any: [{ flag: 0x10c }, { item: 0x2d }, { flag: 0x129 }] },
  },
  {
    id: "sun_gate",
    group: "main",
    title: "Open the Sun Gate",
    body: "Collect the Sun Medal in Rapadagna and unlock the third gate.",
    hint: "Cross the desert beyond the gate to reach the Ice Pyramid.",
    unlock: { done: "water_spirit" },
    complete: { any: [{ flag: 0x129 }, { area: 10 }, { area: 17 }, { flag: 0x10d }] },
  },
  {
    id: "ice_spirit",
    group: "main",
    title: "Free the Ice Spirit in the Ice Pyramid",
    body: "Solve all three wings of the pyramid, place the statues and win the trial.",
    hint: "Save before the Sphinx’s questions and freeze Pepelogoo as a block.",
    unlock: { done: "sun_gate" },
    complete: { any: [{ flag: 0x10d }, { item: 0x2e }, { flag: 0x12a }] },
  },
  {
    id: "wind_gate",
    group: "main",
    title: "Open the Wind Gate",
    body: "Obtain the Wind Medal in Rapadagna and open the fourth gate.",
    hint: "Ascend the cloud path to reach Sky Castle.",
    unlock: { done: "ice_spirit" },
    complete: { any: [{ flag: 0x12a }, { area: 6 }, { area: 16 }, { flag: 0x10e }] },
  },
  {
    id: "wind_spirit",
    group: "main",
    title: "Free the Wind Spirit in Sky Castle",
    body: "Cross the aerial halls of Sky Castle and rescue the final spirit.",
    hint: "Time Pepelogoo’s glides carefully across the moving platforms.",
    unlock: { done: "wind_gate" },
    complete: { any: [{ flag: 0x10e }, { flag: 0x3e8 }] },
  },
  {
    id: "enter_fort",
    group: "main",
    title: "Enter the Underground Fort",
    body: "Return to Rapadagna and follow the palace crisis into the Underground Fort.",
    hint: "Stock up on medicine and top gear before descending into the fort.",
    unlock: { done: "wind_spirit" },
    complete: { any: [{ flag: 0x3e9 }, { area: 12 }] },
  },
  {
    id: "final_boss",
    group: "main",
    title: "Defeat the final boss",
    body: "Fight through the Underground Fort and end the threat to Monster World.",
    hint: "Tick this step by hand once the ending begins.",
    unlock: { done: "enter_fort" },
    complete: null,
  },
];

export type GoalAction = { type: "tick"; id: string } | { type: "untick"; id: string } | { type: "hint"; id: string };

export interface GoalsView {
  goals: GoalView[];
  current: GoalView | null;
  done: number;
  total: number;
}

export function testLeaf(ram: Uint8Array, leaf: MonsterWorld4Leaf): boolean {
  if ("start" in leaf) return true;
  if ("flag" in leaf) return hasFlag(ram, leaf.flag);
  if ("area" in leaf) return u16(ram, AREA_WORD) === leaf.area;
  if ("item" in leaf) return hasCarriedItem(ram, leaf.item);
  if ("medicine" in leaf) return ram[MEDICINE_FLAG] !== 0;
  return hasPepelogoo(ram, leaf.pepeMin);
}

export function evaluateMonsterWorld4Goals(ram: Uint8Array, record: GoalRecord = emptyGoalRecord()): GoalsView {
  const goals = evaluateGoals(GOALS, (leaf) => testLeaf(ram, leaf), record);
  const done = goals.filter((g) => g.state === "done").length;
  return {
    goals,
    current: currentGoal(goals),
    done,
    total: GOALS.length,
  };
}

export function parseGoalAction(raw: unknown): GoalAction | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { type?: unknown; id?: unknown };
  if (typeof r.id !== "string" || !GOALS.some((g) => g.id === r.id)) return null;
  if (r.type === "tick" || r.type === "untick" || r.type === "hint") {
    return { type: r.type, id: r.id };
  }
  return null;
}

export class GoalTracker {
  private rec: GoalRecord;

  constructor(kept?: unknown) {
    this.rec = parseGoalRecord(kept);
  }

  record(): GoalRecord {
    return { done: [...this.rec.done], undone: [...this.rec.undone], hints: [...this.rec.hints] };
  }

  apply(action: GoalAction): boolean {
    if (action.type === "tick") {
      const had = this.rec.done.includes(action.id);
      const hadU = this.rec.undone.includes(action.id);
      if (had && !hadU) return false;
      if (!had) this.rec.done.push(action.id);
      this.rec.undone = this.rec.undone.filter((x) => x !== action.id);
      return true;
    }
    if (action.type === "untick") {
      const def = GOALS.find((g) => g.id === action.id);
      const hadD = this.rec.done.includes(action.id);
      const hadU = this.rec.undone.includes(action.id);
      this.rec.done = this.rec.done.filter((x) => x !== action.id);
      if (def?.complete !== null && !hadU) {
        this.rec.undone.push(action.id);
        return true;
      }
      return hadD;
    }
    if (this.rec.hints.includes(action.id)) {
      this.rec.hints = this.rec.hints.filter((x) => x !== action.id);
    } else {
      this.rec.hints.push(action.id);
    }
    return true;
  }

  view(ram: Uint8Array): GoalsView {
    return evaluateMonsterWorld4Goals(ram, this.rec);
  }
}
