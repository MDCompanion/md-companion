// The playthrough bot's runner. It names no game. A pilot, supplied by the game, chooses the
// buttons each frame. This file runs the machine, records the buttons in the project's script
// format, saves checkpoints, and stops when a goal makes no progress or the machine sits still.

import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buttonMask } from "../../machine/src/genesis.ts";
import type { InputScript, ScriptEvent } from "../../machine/src/script.ts";

/** What the runner needs from a machine. The Genesis wrapper in host.ts satisfies it. */
export interface Host {
  frame: number;
  ram: Uint8Array;
  setButtons(mask: number): void;
  runFrame(): void;
  /** Bytes that restore this exact moment. */
  take(): Uint8Array;
  put(bytes: Uint8Array): void;
}

/**
 * One goal's pilot. `buttons` is "" when nothing is held. `progress` is the goal's own measure:
 * the runner calls the goal stuck when it stays the same. `done` means the goal is finished.
 */
export interface Pilot {
  readonly goal: number;
  readonly goals: number;
  buttons(): string;
  done(): boolean;
  progress(): number;
  advance(): void;
  /** A short line of numbers for the log and for a stop. */
  facts(): string;
  /** True when the party has been defeated and the run should reload a checkpoint. */
  wiped(): boolean;
  /** After a reload, so the pilot forgets a battle it was in the middle of. */
  reset(): void;
  /** The pilot's own limit, shorter than the frame counter. Absent when it has none. */
  stuckNow?(): boolean;
  /**
   * False while a reload to this moment would be no use (a battle, a menu). A periodic
   * checkpoint waits until it is true. Absent means always.
   */
  safe?(): boolean;
}

export interface RunOptions {
  /** Frames a goal's progress may sit still before the run stops. */
  stuckFrames: number;
  /** Frames the work RAM may sit still before the run stops. */
  hungFrames: number;
  /** A checkpoint after this many frames, and at every goal. 0 skips the periodic ones. */
  checkpointEvery: number;
  /** Stop here even if goals remain. */
  maxFrames: number;
  /** Where checkpoint files go. Absent in the unit tests, which keep checkpoints in memory. */
  dir?: string;
  /** Frames to wait, buttons released, after reloading a checkpoint. */
  wipeWait: number;
  /** Reloads before the run stops. */
  wipeTries: number;
  /** Called when a goal finishes, with its number, the frame, and the pilot's facts. */
  onGoal?: (goal: number, frame: number, facts: string) => void;
  /** Called when a lost battle reloads a checkpoint: the frame of the loss, the checkpoint's frame, the pilot's facts. */
  onWipe?: (frame: number, checkpointFrame: number, facts: string) => void;
  /** Buttons already recorded, when the run continues from a checkpoint. */
  initialEvents?: ScriptEvent[];
}

export interface StopReport {
  reason: "done" | "stuck" | "hung" | "max" | "wiped";
  goal: number;
  frame: number;
  facts: string;
  wipes: number;
}

export interface RunResult {
  stop: StopReport;
  script: InputScript;
  checkpoints: number;
  /** The latest checkpoint's bytes, so a caller can resume without reading the file back. */
  lastCheckpoint: Uint8Array | null;
}

const DEFAULTS: RunOptions = {
  stuckFrames: 240,
  hungFrames: 300,
  checkpointEvery: 3000,
  maxFrames: 200_000,
  wipeWait: 30,
  wipeTries: 3,
};

/** Folds work RAM into one number, so a machine that sits still can be told from one that moves. */
export function stamp(ram: Uint8Array): number {
  let s = 0;
  for (let i = 0; i < ram.length; i += 4) s = (Math.imul(s, 33) + ram[i]) >>> 0;
  return s;
}

/** Records held buttons as script events, joining a hold that continues the previous one. */
export class Recorder {
  events: ScriptEvent[] = [];
  note(frame: number, buttons: string): void {
    if (!buttons) return;
    const last = this.events[this.events.length - 1];
    if (last && last.buttons === buttons && last.at + last.hold === frame) last.hold++;
    else this.events.push({ at: frame, hold: 1, buttons });
  }
  script(frames: number): InputScript {
    return { frames, events: this.events };
  }
}

interface Checkpoint {
  frame: number;
  goal: number;
  bytes: Uint8Array;
  events: ScriptEvent[];
}

/**
 * Runs until the pilot's goals are done, or the run is stuck, hung, or out of frames.
 * Only the buttons drive the machine; its memory is never written.
 */
export function run(host: Host, pilot: Pilot, options: Partial<RunOptions> = {}): RunResult {
  const opt = { ...DEFAULTS, ...options };
  const rec = new Recorder();
  if (opt.initialEvents) rec.events = opt.initialEvents.map((e) => ({ ...e }));
  let checkpoints = 0;
  let lastProgress = pilot.progress();
  let stillProgress = 0;
  let lastStamp = stamp(host.ram);
  let stillStamp = 0;
  let wipes = 0;
  let last = null as Checkpoint | null; // set inside save()
  let due = false;
  const started = host.frame;

  const save = (why: string): void => {
    const bytes = host.take();
    const events = rec.events.map((e) => ({ ...e }));
    last = { frame: host.frame, goal: pilot.goal, bytes, events };
    checkpoints++;
    if (opt.dir) {
      mkdirSync(opt.dir, { recursive: true });
      const stem = resolve(opt.dir, `${why}-${host.frame}`);
      writeFileSync(`${stem}.state`, bytes);
      writeFileSync(`${stem}.json`, JSON.stringify({ frame: host.frame, goal: pilot.goal, script: rec.script(host.frame) }));
    }
  };

  const stop = (reason: StopReport["reason"]): RunResult => ({
    stop: { reason, goal: pilot.goal, frame: host.frame, facts: pilot.facts(), wipes },
    script: rec.script(host.frame),
    checkpoints,
    lastCheckpoint: last ? last.bytes : null,
  });

  save("start");
  while (host.frame - started < opt.maxFrames) {
    if (pilot.stuckNow?.()) return stop("stuck");
    if (pilot.wiped()) {
      if (!last || wipes >= opt.wipeTries) return stop("wiped");
      wipes++;
      opt.onWipe?.(host.frame, last.frame, pilot.facts());
      host.put(last.bytes);
      rec.events = last.events.map((e) => ({ ...e }));
      pilot.reset();
      lastProgress = pilot.progress();
      stillProgress = 0;
      for (let i = 0; i < opt.wipeWait; i++) {
        rec.note(host.frame, "");
        host.setButtons(0);
        host.runFrame();
      }
      lastStamp = stamp(host.ram);
      stillStamp = 0;
      continue;
    }
    if (pilot.done()) {
      const finished = pilot.goal;
      save(`goal-${finished}`);
      opt.onGoal?.(finished, host.frame, pilot.facts());
      pilot.advance();
      lastProgress = pilot.progress();
      stillProgress = 0;
      if (pilot.goal >= pilot.goals) return stop("done");
      continue;
    }
    const buttons = pilot.buttons();
    rec.note(host.frame, buttons);
    host.setButtons(buttons ? buttonMask(buttons) : 0);
    host.runFrame();
    const progress = pilot.progress();
    stillProgress = progress === lastProgress ? stillProgress + 1 : 0;
    lastProgress = progress;
    const now = stamp(host.ram);
    stillStamp = now === lastStamp ? stillStamp + 1 : 0;
    lastStamp = now;
    if (stillStamp >= opt.hungFrames) return stop("hung");
    if (stillProgress >= opt.stuckFrames) return stop("stuck");
    // A checkpoint taken in the middle of a lost battle would reload into the same loss.
    if (opt.checkpointEvery > 0 && host.frame % opt.checkpointEvery === 0) due = true;
    if (due && (pilot.safe?.() ?? true)) {
      due = false;
      save("frame");
    }
  }
  return stop(pilot.goal >= pilot.goals ? "done" : "max");
}
