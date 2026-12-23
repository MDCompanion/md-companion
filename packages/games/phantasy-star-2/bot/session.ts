// The pilot. It follows the segments in goals.ts by buttons only. Text, buildings and battles
// take C taps whenever the game leaves free control (C on the battle menu's first row has every
// member fight); the walk resumes when control returns. While grinding, a member under REST_SHARE
// of their hit points sends it to Paseo's hospital first.

import type { Pilot } from "../../../bot/src/runner.ts";
import { REST, REST_SHARE, SEGMENTS, type Segment } from "./goals.ts";
import {
  MODE_BUILDING,
  MODE_MAP,
  exitsOf,
  hpMaxOf,
  hpOf,
  inBattle,
  inControl,
  leaderX,
  leaderY,
  levelOf,
  mapOf,
  modeOf,
  partyOf,
  scriptedOf,
  winOf,
} from "./read.ts";
import { nextCell, useRom } from "./walk.ts";

export interface PilotOptions {
  /** First segment index. A resumed run passes the checkpoint's next goal. */
  startGoal?: number;
  /** Tests pass a short list. The route uses SEGMENTS. */
  segments?: Segment[];
  /** Share of the greatest hit points under which the party goes home to rest; 0 never. */
  restShare?: number;
}

/** Frames between two C taps out of control; a tap is three frames on. */
const TAP_EVERY = 40;
/** Frames in control before a walk acts, so a map load or a scene has settled. */
const SETTLE = 8;
/** Frames pressing toward a cell that does not change before that cell counts as blocked. */
const BLOCK_AFTER = 90;

function dir(dx: number, dy: number): string {
  if (dx > 0) return "Right";
  if (dx < 0) return "Left";
  if (dy > 0) return "Down";
  return "Up";
}

export function createPilot(
  rom: Uint8Array,
  ram: Uint8Array,
  _wait = 0,
  options: PilotOptions = {},
): Pilot & { heals: number; blocks: number; battles: number; problem: string } {
  useRom(rom);
  const segments = options.segments ?? SEGMENTS;
  const restShare = options.restShare ?? (options.segments ? 0 : REST_SHARE);
  let index = options.startGoal ?? 0;
  let point = 0;
  let back = false;
  let finished = false;
  let resting = -1;
  let tick = 0;
  /** Frames since power-on, for a script segment (the runner calls buttons() once a frame). */
  let frame = -1;
  let control = 0;
  let pressFor = 0;
  let lastCell = "";
  let lastMap = mapOf(ram);
  let seenMap = lastMap;
  let loadingFrom = -1;
  let wasBattle = false;
  let heals = 0;
  let blocks = 0;
  let battles = 0;
  let wonAtStart = 0;
  let problem = "";
  const blocked = new Set<string>();

  const segment = (): Segment => (resting >= 0 ? REST[resting] : segments[index]);
  const members = () => Math.min(partyOf(ram), 8);
  const low = () => {
    for (let i = 0; i < members(); i++) if (hpOf(ram, i) < hpMaxOf(ram, i) * restShare) return true;
    return false;
  };
  const full = () => {
    for (let i = 0; i < members(); i++) if (hpOf(ram, i) < hpMaxOf(ram, i)) return false;
    return true;
  };
  const grinding = (s: Segment) => s.untilLevel !== undefined || s.untilBattles !== undefined;
  const grindDone = (s: Segment) =>
    (s.untilLevel !== undefined && levelOf(ram) >= s.untilLevel) ||
    (s.untilBattles !== undefined && battles - wonAtStart >= s.untilBattles);

  function endSegment(): void {
    point = 0;
    back = false;
    blocked.clear();
    if (resting >= 0) {
      resting++;
      if (resting >= REST.length) resting = -1;
      return;
    }
    finished = true;
  }

  function walk(): string {
    const s = segment();
    const map = mapOf(ram);
    if (map !== lastMap) {
      blocked.clear();
      const expected = s.to === map;
      lastMap = map;
      if (expected) {
        endSegment();
        return "";
      }
      problem = `step ${s.step}: map ${map} loaded, expected ${s.to ?? s.map}`;
      return "";
    }
    if (map !== s.map) {
      problem ||= `step ${s.step}: on map ${map}, expected ${s.map}`;
      return "";
    }
    if (resting < 0 && s.rest && restShare > 0 && low()) {
      resting = 0;
      point = 0;
      return "";
    }
    // A hospital: walking into its door heals; done once every member is full again.
    if (s.hospital && full()) {
      heals++;
      endSegment();
      return "";
    }
    const cx = leaderX(ram) >> 4;
    const cy = leaderY(ram) >> 4;
    let goal = s.cells[point];
    if (goal && goal[0] === cx && goal[1] === cy) {
      if (grinding(s) && grindDone(s)) {
        endSegment();
        return "";
      }
      point += back ? -1 : 1;
      if (point >= s.cells.length || point < 0) {
        if (grinding(s)) {
          back = !back;
          point = back ? s.cells.length - 2 : 1;
          point = Math.max(0, Math.min(s.cells.length - 1, point));
        } else if (s.to === undefined) {
          endSegment();
          return "";
        }
      }
      goal = s.cells[point];
    }
    if (!goal) return "";
    const cell = `${cx},${cy}`;
    if (cell !== lastCell) {
      lastCell = cell;
      pressFor = 0;
    }
    const next = nextCell(ram, cx, cy, goal[0], goal[1], blocked);
    if (!next) {
      problem ||= `step ${s.step}: no way from ${cell} to ${goal[0]},${goal[1]} on map ${map}`;
      return "";
    }
    if (++pressFor > BLOCK_AFTER) {
      blocked.add(`${next.x},${next.y}`);
      blocks++;
      pressFor = 0;
    }
    return dir(next.x - cx, next.y - cy);
  }

  return {
    get goal() {
      return index;
    },
    get goals() {
      return segments.length;
    },
    get heals() {
      return heals;
    },
    get blocks() {
      return blocks;
    },
    get battles() {
      return battles;
    },
    get problem() {
      return problem;
    },
    buttons(): string {
      tick++;
      const battle = inBattle(ram);
      if (wasBattle && !battle) battles++;
      wasBattle = battle;
      if (problem || finished) return "";
      const playing = segments[index]?.script;
      if (playing && resting < 0) {
        if (++frame >= playing.until) finished = true;
        return playing.events.find((e) => frame >= e.at && frame < e.at + e.hold)?.buttons ?? "";
      }
      // The map number changes before the new map is loaded; its exit list pointer changes with the load.
      if (mapOf(ram) !== seenMap) {
        seenMap = mapOf(ram);
        loadingFrom = exitsOf(ram);
      }
      if (loadingFrom !== -1 && exitsOf(ram) !== loadingFrom) loadingFrom = -1;
      if (inControl(ram) && loadingFrom === -1) {
        if (++control < SETTLE) return "";
        return walk();
      }
      // A step under way: keep still and let it finish. Only a load, a script, a window or a battle
      // makes the next walk wait SETTLE frames.
      if (modeOf(ram) === MODE_MAP && winOf(ram) === 0 && !battle) {
        if (loadingFrom !== -1 || scriptedOf(ram) !== 0) control = 0;
        return "";
      }
      control = 0;
      if (tick % TAP_EVERY >= 3) return "";
      // In the hospital C answers yes and heals; once everyone is full, B says no and leaves.
      return modeOf(ram) === MODE_BUILDING && segment().hospital && full() ? "B" : "C";
    },
    done: () => finished,
    progress: () => index * 100000 + battles * 100 + point * 10 + (resting >= 0 ? 1 : 0),
    advance() {
      index++;
      finished = index >= segments.length;
      if (!finished) wonAtStart = battles;
      point = 0;
      back = false;
      blocked.clear();
    },
    facts: () =>
      `seg ${index} map ${mapOf(ram)} at ${leaderX(ram) >> 4},${leaderY(ram) >> 4} mode ${modeOf(ram)} win ${winOf(ram)} lv ${levelOf(ram)} hp ${hpOf(ram, 0)}/${hpMaxOf(ram, 0)},${hpOf(ram, 1)}/${hpMaxOf(ram, 1)} battles ${battles}${problem ? " " + problem : ""}`,
    // Any member down counts: the hospital does not revive, so the runner reloads a checkpoint.
    wiped() {
      for (let i = 0; i < members(); i++) if (hpOf(ram, i) === 0 && hpMaxOf(ram, i) > 0) return true;
      return false;
    },
    reset() {
      wasBattle = false;
      control = 0;
      pressFor = 0;
      lastMap = mapOf(ram);
      blocked.clear();
    },
    stuckNow: () => problem !== "",
    safe: () => inControl(ram) && mapOf(ram) !== REST[1].map,
  };
}
