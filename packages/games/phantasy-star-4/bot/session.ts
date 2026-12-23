// The pilot. It follows the segments in goals.ts. Text and battle take over whenever
// the game leaves free control; the walk resumes, or the segment ends, when control returns.

import type { Pilot } from "../../../bot/src/runner.ts";
import { freshBlocker, noteBlock } from "../../../bot/src/block.ts";
import { healTarget } from "../../../bot/src/heal.ts";
import { HEAL_BELOW, HEAL_SHARE, HEALERS, SEGMENTS, type Segment } from "./goals.ts";
import {
  actorList,
  actorRow,
  actorTarget,
  campCursor,
  campTarget,
  cursorOf,
  facing,
  hpMaxOf,
  hpOf,
  inBattle,
  inControl,
  leaderX,
  leaderY,
  levelOf,
  mapOf,
  menuOf,
  modeOf,
  partyOf,
  phaseOf,
  routineOf,
  rowOf,
  stepping,
  tpOf,
  waitingOf,
  winOf,
  RECORD,
  RECORD_BYTES,
  TECHS_AT,
} from "./read.ts";
import { nextCell, useRom } from "./walk.ts";

function dir(dx: number, dy: number): string {
  if (dx > 0) return "Right";
  if (dx < 0) return "Left";
  if (dy > 0) return "Down";
  return "Up";
}

export interface PilotOptions {
  /** Current hit points under this, and under the maximum, use the healing action. */
  healBelow?: number;
  /** First segment index. A resumed run passes the checkpoint's next goal. */
  startGoal?: number;
  /** Tests pass a short list. The route uses SEGMENTS. */
  segments?: Segment[];
  /** When set, every actor confirms this command-row index instead of attacking. */
  commandRow?: number;
  /** Share of a member's maximum under which they are healed, when that is above healBelow. */
  healShare?: number;
  /**
   * No healing until the first reload after a lost battle. Weakens the party by play only, so a
   * run can show a loss, the reload and the step finished after it.
   */
  weakUntilWipe?: boolean;
}

/** Frames between the starts of two battle taps. A tap is three frames on. */
const TAP_EVERY = 24;

export function createPilot(
  rom: Uint8Array,
  ram: Uint8Array,
  wait: number,
  options: PilotOptions = {},
): Pilot & { heals: number; blocks: number; battles: number } {
  useRom(rom);
  const segments = options.segments ?? SEGMENTS;
  const healBelow = options.healBelow ?? HEAL_BELOW;
  const healShare = options.healShare ?? (options.healBelow === undefined ? HEAL_SHARE : 0);
  let commandRow = options.commandRow;
  let healOff = options.weakUntilWipe === true;
  let index = options.startGoal ?? 0;
  let point = 0;
  let started = index > 0 || options.segments !== undefined;
  let controlRun = 0;
  let stable = 0;
  let lastSig = "";
  let everPressed = false;
  let hold = 0;
  let holdName = "";
  let arrived = false;
  let arrivedFor = 0;
  let sceneSeen = false;
  let fought = false;
  let fightGap = 0;
  let lastCursor = -1;
  let wipeRun = 0;
  let moved = false;
  let sameFor = 0;
  let lastCell = "";
  let loadTick = 0;
  let faced = false;
  let loadSeen = false;
  let settle = 0;
  let heals = 0;
  let battles = 0;
  let wasBattle = false;
  let blocks = 0;
  let gaveUp = false;
  /** The restore the actor now choosing will cast: list entry and target cursor. */
  let battleHeal: { entry: number; target: number; slot: number } | null = null;
  /** A restore that was confirmed: the party place it aims at and the points it had then. */
  let castSlot = -1;
  let castHp = 0;
  let healPhase = 0;
  let healPause = 0;
  let healTick = 0;
  let healSpent = 0;
  let healWho = -1;
  let healHp = 0;
  let healMember = 2;
  let healTries = 0;
  let closeMenu = false;
  let joined = false;
  let restSeen = false;
  let textPage = 0;
  let textGap = 0;
  let partyAt = "";
  const blocker = freshBlocker(90, 4);
  const blockedCells = new Set<string>();

  let lockX = 0;
  let lockY = 0;
  const settled = () => {
    const x = leaderX(ram);
    const y = leaderY(ram);
    if ((x & 15) === 0 && (y & 15) === 0) {
      lockX = x >> 4;
      lockY = y >> 4;
    }
    return { x: lockX, y: lockY };
  };
  const sig = () => `${modeOf(ram)}:${routineOf(ram)}:${mapOf(ram)}:${winOf(ram)}`;
  /** Every member who has a maximum is at that maximum. */
  const hpFull = (): boolean => {
    const hp = hpOf(ram);
    const max = hpMaxOf(ram);
    return hp.length > 0 && hp.every((h, i) => max[i] === 0 || h >= max[i]);
  };

  const text = (): string => {
    if (modeOf(ram) === 0 || modeOf(ram) === 8 || modeOf(ram) === 16) return "";
    if (textGap > 0) {
      textGap--;
      if (textGap > 0) return "";
      textPage++;
      holdName = "C";
      hold = 2;
      stable = 0;
      lastSig = sig();
      return "C";
    }
    const now = sig();
    if (now !== lastSig) {
      lastSig = now;
      stable = 0;
      hold = 0;
      return "";
    }
    stable++;
    if (hold > 0) {
      hold--;
      return holdName;
    }
    const need = modeOf(ram) === 4 ? (everPressed ? 20 : 20 + wait) : 40;
    if (stable < need) return "";
    if (modeOf(ram) === 4) {
      everPressed = true;
      holdName = "Start";
      hold = 3;
      stable = 0;
      return "Start";
    }
    if (modeOf(ram) === 12 && (routineOf(ram) !== 0 || winOf(ram) !== 0)) {
      const choose = segments[index]?.choose;
      if (choose?.includes(textPage)) {
        holdName = "Down";
        hold = 2;
        textGap = 6;
        stable = 0;
        return "Down";
      }
      if (choose) textPage++;
      holdName = "C";
      hold = 2;
      stable = 0;
      return "C";
    }
    return "";
  };

  /** The party place of a member who can cast the restore now, or -1. */
  const healerSlot = (): number => {
    const party = partyOf(ram);
    const hp = hpOf(ram);
    const tp = tpOf(ram);
    for (let i = 0; i < party.length; i++) {
      const h = HEALERS.find((x) => x.member === party[i]);
      if (h && hp[i] > 0 && tp[i] >= h.cost) return i;
    }
    return -1;
  };

  /** The restore for the actor at `phase`, or null when that actor attacks. */
  const chooseBattleHeal = (phase: number): { entry: number; target: number; slot: number } | null => {
    const party = partyOf(ram);
    if (phase >= party.length) return null;
    const h = HEALERS.find((x) => x.member === party[phase]);
    if (healOff || !h || (tpOf(ram)[phase] ?? 0) < h.cost) return null;
    const slot = healTarget(hpOf(ram), hpMaxOf(ram), healBelow, healShare);
    if (slot < 0) return null;
    const techs = ram.subarray(RECORD + h.member * RECORD_BYTES + TECHS_AT, RECORD + h.member * RECORD_BYTES + TECHS_AT + 16);
    const entry = techs.filter((id) => id !== 0 && id < h.technique).length;
    return { entry, target: party[slot], slot };
  };

  const fight = (): string => {
    if (modeOf(ram) !== 20) return "";
    const cur = cursorOf(ram);
    const menu = menuOf(ram);
    fightGap++;
    // A held button is ignored. Three frames on, then a gap.
    if (fightGap % TAP_EVERY >= 3) return "";
    if (menu === 3) {
      if (cur !== 0) {
        if (lastCursor === cur) return "C";
        lastCursor = cur;
        return "Up";
      }
      lastCursor = -1;
      return "C";
    }
    lastCursor = -1;
    // Each actor has its own command row, list and target cursor, at 2 * phase on from the
    // first actor's. They move only while their own menu is waiting.
    const waiting = waitingOf(ram);
    const phase = phaseOf(ram);
    if (waiting === 5) {
      battleHeal = commandRow === undefined ? chooseBattleHeal(phase) : null;
      const want = commandRow ?? (battleHeal ? 1 : 0);
      const row = actorRow(ram, phase);
      if (row < want) return "Right";
      if (row > want) return "Left";
      return "C";
    }
    if (waiting === 8) {
      if (!battleHeal) return commandRow === undefined ? "B" : "C";
      const at = actorList(ram, phase);
      if (at < battleHeal.entry) return "Down";
      if (at > battleHeal.entry) return "Up";
      return "C";
    }
    if (waiting === 13 && battleHeal) {
      const at = actorTarget(ram, phase);
      if (at < battleHeal.target) return "Right";
      if (at > battleHeal.target) return "Left";
      castSlot = battleHeal.slot;
      castHp = hpOf(ram)[castSlot] ?? 0;
      battleHeal = null;
      return "C";
    }
    return "C";
  };

  const stopHeal = (): string => {
    healPhase = 0;
    healWho = -1;
    closeMenu = winOf(ram) !== 0;
    return closeMenu ? "B" : "";
  };

  const healButtons = (): string => {
    healTick++;
    if (++healSpent > 600) return stopHeal();
    if (healPause > 0) {
      healPause--;
      return "";
    }
    const win = winOf(ram);
    const cur = campCursor(ram);
    if (healPhase === 1) {
      if (win < 3) {
        if (healTick > 80) return stopHeal();
        return "";
      }
      healPhase = 2;
      healPause = 24;
      healTick = 0;
      return "";
    }
    if (healPhase === 2) {
      if (healTick > 200) return stopHeal();
      if (cur >> 8 === 1) {
        healPhase = 3;
        healPause = 8;
        return "C";
      }
      healPhase = 20;
      return "Down";
    }
    if (healPhase === 20) {
      healPhase = 2;
      healPause = 16;
      return "";
    }
    if (healPhase === 3) {
      if (win < 4) {
        if (healTick > 80) return stopHeal();
        return "";
      }
      healPhase = 4;
      healPause = 24;
      healTick = 0;
      return "";
    }
    if (healPhase === 4) {
      if (healTick > 200) return stopHeal();
      if ((cur & 0xff) === healMember) {
        healPhase = 5;
        healPause = 8;
        return "C";
      }
      healPhase = 21;
      return "Down";
    }
    if (healPhase === 21) {
      healPhase = 4;
      healPause = 16;
      return "";
    }
    if (healPhase === 5) {
      if (win < 5) {
        if (healTick > 60) {
          // This member's list did not open.
          return stopHeal();
        }
        return "";
      }
      healPhase = 6;
      healPause = 20;
      healTick = 0;
      return "";
    }
    if (healPhase === 6) {
      healPhase = 60;
      return "C";
    }
    if (healPhase === 60) {
      if (win < 6) {
        if (healTick > 80) return stopHeal();
        return "";
      }
      healPhase = 7;
      healPause = 16;
      healTick = 0;
      return "";
    }
    if (healPhase === 7) {
      if (healTick > 200) return stopHeal();
      if (campTarget(ram) === healWho) {
        healPhase = 8;
        healPause = 8;
        return "C";
      }
      healPhase = 22;
      return "Down";
    }
    if (healPhase === 22) {
      healPhase = 7;
      healPause = 16;
      return "";
    }
    if (healPhase === 8) {
      const now = hpOf(ram)[healWho] ?? 0;
      if (now > healHp) {
        heals++;
        healPhase = 9;
        return "B";
      }
      if (healTick > 220) {
        healPhase = 9;
        return "B";
      }
      return "";
    }
    if (win !== 0) {
      if (healTick % 24 < 3) return "B";
      return "";
    }
    healPhase = 0;
    healWho = -1;
    return "";
  };

  const walk = (): string => {
    const seg = segments[index];
    if (!seg || stepping(ram)) return "";
    if ((leaderX(ram) & 15) !== 0 || (leaderY(ram) & 15) !== 0) return "";
    if (mapOf(ram) !== seg.map) {
      if (moved) arrived = true;
      return "";
    }
    const at = settled();
    if (!joined) {
      joined = true;
      let best = 0;
      let bestD = Number.POSITIVE_INFINITY;
      for (let i = 0; i < seg.cells.length; i++) {
        const d = Math.abs(at.x - seg.cells[i][0]) + Math.abs(at.y - seg.cells[i][1]);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      point = best;
    }
    const id = `${at.x},${at.y}`;
    if (id === lastCell) sameFor++;
    else {
      lastCell = id;
      sameFor = 0;
      noteBlock(blocker, true);
    }
    while (point < seg.cells.length && at.x === seg.cells[point][0] && at.y === seg.cells[point][1]) point++;
    if (point >= seg.cells.length) {
      if (seg.untilBattle || seg.untilLevel !== undefined) {
        arrivedFor++;
        if (arrivedFor < 90) {
          if (seg.talk && arrivedFor > 8 && arrivedFor % 40 < 3) return "C";
          return "";
        }
        // Walk the line again. Standing still here is not a block.
        point = 0;
        arrivedFor = 0;
        sameFor = 0;
        lastCell = "";
        noteBlock(blocker, true);
        return "";
      } else {
        arrived = true;
        arrivedFor++;
        if (seg.talk) {
          // The last corner can leave the leader facing the wrong way. One press turns
          // them; if the next cell is a person, the step does not happen.
          if (!faced && facing(ram) !== 4) {
            faced = true;
            return "Up";
          }
          if (loadTick++ % 40 < 3) return "C";
        }
        return "";
      }
    }
    if (sameFor > 0 && sameFor < 8) return "";
    const [gx, gy] = seg.cells[point];
    let dx = Math.sign(gx - at.x);
    let dy = Math.sign(gy - at.y);
    if (dx !== 0 && dy !== 0) {
      if (Math.abs(gx - at.x) >= Math.abs(gy - at.y)) dy = 0;
      else dx = 0;
    }
    if (sameFor >= 8) {
      const intoGoal = at.x + dx === gx && at.y + dy === gy;
      if (!intoGoal) {
        const decision = noteBlock(blocker, false);
        if (decision === "wait") return "";
        if (decision === "around") {
          blocks++;
          blockedCells.add(`${at.x + dx},${at.y + dy}`);
          // Give the side step its frames before the next decision.
          sameFor = 0;
        }
        if (decision === "stuck") {
          gaveUp = true;
          return "";
        }
      }
      const step = nextCell(ram, at.x, at.y, gx, gy, blockedCells);
      if (step) {
        dx = Math.sign(step.x - at.x);
        dy = Math.sign(step.y - at.y);
      } else if (!intoGoal) {
        gaveUp = true;
        return "";
      }
    }
    if (dx === 0 && dy === 0) return "";
    moved = true;
    return dir(dx, dy);
  };

  /** A door named a map, and a different one has loaded. */
  const wrongMap = (): boolean => {
    const seg = segments[index];
    if (!seg || !started) return false;
    const map = mapOf(ram);
    if (map === seg.map) return false;
    if (seg.to === undefined) return seg.door === true;
    return map !== seg.to;
  };

  return {
    get goal() {
      return index;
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
    goals: segments.length,
    buttons() {
      const battle = inBattle(ram);
      if (battle && !wasBattle) battles++;
      wasBattle = battle;
      if (modeOf(ram) === 8 && arrived) loadSeen = true;
      if (castSlot >= 0) {
        // A restore confirmed in battle counts when that member's points rise.
        if ((hpOf(ram)[castSlot] ?? 0) > castHp) {
          heals++;
          castSlot = -1;
        } else if (!battle) castSlot = -1;
      }
      if (battle || !inControl(ram)) {
        // Standing through a battle or a scene is not a block: the walk starts its count again.
        lastCell = "";
        sameFor = 0;
      }
      if (battle) {
        if (healPhase) healPhase = 0;
        if (segments[index]?.untilBattle || segments[index]?.hurtBreak) fought = true;
        return fight();
      }
      if (!started) {
        if (inControl(ram) && mapOf(ram) === 19) controlRun++;
        else controlRun = 0;
        if (controlRun < 8) return text();
        started = true;
      }
      // The camp list is a window, so free control is false while a heal is being chosen.
      if (healPhase) {
        const mode = modeOf(ram);
        if (mode === 0 || mode === 4 || mode === 8) healPhase = 0;
        else return healButtons();
      }
      // A heal that gives up still has to close the window. One B is not enough.
      if (closeMenu) {
        if (winOf(ram) === 0 && routineOf(ram) === 0) closeMenu = false;
        else if (modeOf(ram) === 12) {
          healTick++;
          if (healTick % 24 < 3) return "B";
          return "";
        } else closeMenu = false;
      }
      if (!inControl(ram)) {
        if (arrived && routineOf(ram) === 12) sceneSeen = true;
        const seg = segments[index];
        if (seg?.rest && routineOf(ram) === 24) restSeen = true;
        if (seg?.rest && restSeen && hpFull()) {
          // A held button is ignored, so B is three frames on and then a gap, until the window closes.
          const tap = loadTick++ % 24;
          return tap < 3 ? "B" : "";
        }
        if (seg?.rest && arrived) {
          // The counter accepts C on a fixed gap. Waiting for the window to sit still never gets there.
          if (hold > 0) {
            hold--;
            return holdName;
          }
          if (loadTick++ % 40 < 3) {
            holdName = "C";
            hold = 2;
            return "C";
          }
          return "";
        }
        return text();
      }
      if (settle > 0) {
        settle--;
        return "";
      }
      if (healPhase === 0) {
        const who = healTarget(hpOf(ram), hpMaxOf(ram), healBelow, healShare);
        const caster = healerSlot();
        if (!healOff && who >= 0 && caster >= 0 && healTries < 3) {
          healWho = who;
          healHp = hpOf(ram)[who];
          healMember = caster;
          healPhase = 1;
          healTick = 0;
          healSpent = 0;
          healTries++;
          return "A";
        }
      } else return healButtons();
      return walk();
    },
    done() {
      const seg = segments[index];
      if (!seg) return true;
      if (!started || !inControl(ram) || healPhase) return false;
      if (seg.untilLevel !== undefined) {
        const levels = levelOf(ram);
        const hp = hpOf(ram);
        const max = hpMaxOf(ram);
        const dead = hp.some((h, i) => max[i] > 0 && h <= 0);
        if (seg.hurtBreak && dead) return true;
        if (levels.length > 0 && levels.every((n) => n >= seg.untilLevel!)) return true;
        const hurt = hp.some((h, i) => max[i] > 0 && h > 0 && h * 2 < max[i]);
        if (seg.hurtBreak && fought && hurt) return true;
        return false;
      }
      if (seg.untilBattle) return fought;
      if (seg.arrive) {
        const at = settled();
        return at.x === seg.arrive[0] && at.y === seg.arrive[1];
      }
      if (seg.rest) return restSeen && hpFull();
      if (seg.choose) {
        if (!partyAt) partyAt = partyOf(ram).join(",");
        return sceneSeen && partyOf(ram).join(",") !== partyAt;
      }
      if (seg.talk) return sceneSeen;
      if (wrongMap()) return false;
      if (!arrived) return false;
      if (mapOf(ram) !== seg.map) {
        if (seg.to === undefined) return seg.door ? false : loadSeen;
        return loadSeen && mapOf(ram) === seg.to;
      }
      if (seg.door) return false;
      // A named door is not done by standing on the near side of it.
      if (seg.to !== undefined) return false;
      return arrivedFor >= 8;
    },
    progress() {
      if (healPhase) return index * 100000 + healPhase * 1000 + (healTick % 400);
      if (modeOf(ram) === 8) return loadTick++;
      if (inBattle(ram)) return phaseOf(ram) * 1000 + cursorOf(ram) * 10 + rowOf(ram) + (fightGap % TAP_EVERY);
      if (!inControl(ram)) return modeOf(ram) * 100000 + routineOf(ram) * 100 + winOf(ram) + mapOf(ram);
      const at = settled();
      const seg = segments[index];
      const target = seg?.cells[Math.min(point, Math.max(0, (seg?.cells.length ?? 1) - 1))];
      const dist = target ? Math.abs(at.x - target[0]) + Math.abs(at.y - target[1]) : 0;
      return index * 100000 + point * 1000 + (500 - dist) + blocker.steps;
    },
    advance() {
      const seg = segments[index];
      const levels = levelOf(ram);
      const met = (n: number) => levels.length > 0 && levels.every((v) => v >= n);
      const dead = hpOf(ram).some((h, i) => hpMaxOf(ram)[i] > 0 && h <= 0);
      if (seg?.untilLevel !== undefined && seg.restNext !== undefined && dead) index = seg.restNext;
      else if (seg?.untilLevel !== undefined && seg.then !== undefined && met(seg.untilLevel)) index = seg.then;
      else if (seg?.untilLevel !== undefined && seg.restNext !== undefined && !met(seg.untilLevel)) index = seg.restNext;
      else if (seg?.backTo !== undefined && segments[seg.backTo]?.untilLevel !== undefined && !met(segments[seg.backTo].untilLevel!))
        index = seg.backTo;
      else index++;
      point = 0;
      arrived = false;
      arrivedFor = 0;
      sceneSeen = false;
      fought = false;
      moved = false;
      hold = 0;
      faced = false;
      loadSeen = false;
      settle = 8;
      gaveUp = false;
      blockedCells.clear();
      noteBlock(blocker, true);
      healTries = 0;
      closeMenu = false;
      joined = false;
      restSeen = false;
      textPage = 0;
      textGap = 0;
      partyAt = "";
    },
    facts() {
      const step = segments[index]?.step;
      const stepText = step === undefined ? "" : ` step ${step}`;
      return `mode ${modeOf(ram)} routine ${routineOf(ram)} map ${mapOf(ram)} x ${leaderX(ram)} y ${leaderY(ram)} lv ${levelOf(ram).join(",")}${stepText} heals ${heals} blocks ${blocks}`;
    },
    wiped() {
      if (modeOf(ram) !== 20) {
        wipeRun = 0;
        return false;
      }
      const hp = hpOf(ram);
      const max = hpMaxOf(ram);
      const live = hp.filter((_, i) => max[i] > 0);
      if (live.length > 0 && live.every((h) => h === 0)) wipeRun++;
      else wipeRun = 0;
      return wipeRun >= 30;
    },
    stuckNow() {
      return gaveUp || wrongMap();
    },
    safe() {
      return inControl(ram) && healPhase === 0 && !closeMenu;
    },
    reset() {
      point = 0;
      arrived = false;
      arrivedFor = 0;
      sceneSeen = false;
      fought = false;
      moved = false;
      faced = false;
      loadSeen = false;
      lastCursor = -1;
      fightGap = 0;
      wipeRun = 0;
      hold = 0;
      healPhase = 0;
      battleHeal = null;
      castSlot = -1;
      gaveUp = false;
      closeMenu = false;
      joined = false;
      restSeen = false;
      // A reload is a new fight. Stop forcing a command row, so the party attacks, and heal again.
      commandRow = undefined;
      healOff = false;
    },
  };
}
