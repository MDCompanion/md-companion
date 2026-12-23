// What to do when a step does not change the leader's cell.

export interface Blocker {
  /** Frames to stand still first, in case the other person walks off. */
  waitLimit: number;
  /** Sidesteps to try after the wait. */
  stepLimit: number;
  waited: number;
  steps: number;
}

export function freshBlocker(waitLimit = 90, stepLimit = 4): Blocker {
  return { waitLimit, stepLimit, waited: 0, steps: 0 };
}

/**
 * `moved` is true when the cell changed since the last call.
 * "wait" stands still. "around" tries another cell. "stuck" is the limit.
 */
export function noteBlock(blocker: Blocker, moved: boolean): "clear" | "wait" | "around" | "stuck" {
  if (moved) {
    blocker.waited = 0;
    blocker.steps = 0;
    return "clear";
  }
  blocker.waited++;
  if (blocker.waited <= blocker.waitLimit) return "wait";
  if (blocker.steps < blocker.stepLimit) {
    blocker.steps++;
    return "around";
  }
  return "stuck";
}
