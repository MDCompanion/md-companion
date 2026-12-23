// A button script: which pad buttons are held on which frames. Pure.
//
// The same script drives both our runtime and the BizHawk reference, so that the two can be
// compared frame for frame. Frame 0 is the first frame after power-on.

import { buttonMask } from "./genesis.ts";

export interface ScriptEvent {
  /** First frame on which the buttons are held. */
  at: number;
  /** Number of frames they stay held. */
  hold: number;
  /** For example "A" or "Up+A". */
  buttons: string;
}

export interface InputScript {
  /** Total number of frames to run. */
  frames: number;
  events: ScriptEvent[];
}

/**
 * Builds a script from relative steps, the way the dev harness's press() works:
 * each step waits `wait` frames, then holds `buttons` for `hold` frames.
 */
export function buildScript(steps: { wait: number; buttons?: string; hold?: number }[], tail = 0): InputScript {
  const events: ScriptEvent[] = [];
  let frame = 0;
  for (const step of steps) {
    frame += step.wait;
    if (step.buttons) {
      const hold = step.hold ?? 3;
      events.push({ at: frame, hold, buttons: step.buttons });
      frame += hold;
    }
  }
  return { frames: frame + tail, events };
}

/** Pad bit mask for every frame of the script. */
export function masksPerFrame(script: InputScript): Uint16Array {
  const masks = new Uint16Array(script.frames);
  for (const e of script.events) {
    const mask = buttonMask(e.buttons);
    for (let f = e.at; f < e.at + e.hold && f < script.frames; f++) masks[f] |= mask;
  }
  return masks;
}

/** The button names held on each frame, for the BizHawk side ("" when none). */
export function namesPerFrame(script: InputScript): string[] {
  const names: string[] = new Array(script.frames).fill("");
  for (const e of script.events) {
    for (let f = e.at; f < e.at + e.hold && f < script.frames; f++) {
      names[f] = names[f] ? `${names[f]}+${e.buttons}` : e.buttons;
    }
  }
  return names;
}
