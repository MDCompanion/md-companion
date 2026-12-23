// Holding the rewind key or button: the picture runs backwards through the history (rewind.ts)
// and the game carries on from the moment shown when it is let go.

import type { Genesis, MachineState } from "../machine/src/genesis.ts";
import type { AudioOutput } from "./audio.ts";
import { REWIND_EVERY, rewindLabel, rewindSpeed } from "./rewind.ts";
import type { RewindHistory } from "./rewind.ts";
import type { PlayerState } from "./state.ts";

export interface RewindParts {
  state: PlayerState;
  history: RewindHistory;
  audio: AudioOutput;
  /** Where a frame's sound is drained to (and thrown away) while rewinding. */
  audioL: Float32Array;
  audioR: Float32Array;
  /** Wall-clock length of one frame for the console's region. */
  frameMs: () => number;
  syncWorldZoom: (immediate?: boolean) => boolean;
  layoutChanged: () => void;
  /** What goes with putting the machine at another moment, before and after. */
  jumpingFrom: () => void;
  afterJump: (tag: string) => void;
  /** Nothing held while rewinding reaches the game until it is let go and pressed again. */
  releaseInput: () => void;
  showBadge: () => void;
  say: (text: string, ms?: number) => void;
  log: (text: string) => void;
}

export function rewindControl(parts: RewindParts) {
  const {
    state,
    history,
    audio,
    audioL,
    audioR,
    frameMs,
    syncWorldZoom,
    layoutChanged,
    jumpingFrom,
    afterJump,
    releaseInput,
    showBadge,
    say,
    log,
  } = parts;
  /** When the key went down, the frame the game was at then, game frames owed, and whether the picture has moved back yet. */
  let rewindStart = 0;
  let rewindFrom = 0;
  let rewindOwed = 0;
  let rewindMoved = false;
  let rewindOffSaid = 0;
  /** The key or button was pressed with Rewind off: say where to turn it on, not every time. */
  const rewindIsOff = () => {
    if (performance.now() - rewindOffSaid < 10000) return;
    rewindOffSaid = performance.now();
    say("Rewind is off. Turn it on in Game > Speed and rewind.", 5000);
  };
  /** The key went down: from here on the picture runs backwards. */
  const startRewind = () => {
    if (!state.machine) return;
    jumpingFrom();
    state.rewinding = true;
    rewindStart = performance.now();
    rewindFrom = state.machine.frame;
    rewindOwed = 0;
    rewindMoved = false;
    audio.clear();
    log(`rewind: started at frame ${state.machine.frame}, ${history.size} snapshots held`);
    showBadge();
  };

  /**
   * One display frame of rewinding: steps back through the history as far as the time passed
   * at the rewind's speed asks, puts the machine at that snapshot and runs one frame from there
   * to draw it (through the normal path, so every filter and the bigger picture apply). That
   * frame is given no buttons, its sound is thrown away and nothing of it goes to the companion
   * or the battery file. Returns true when there is a new picture to show.
   */
  const rewindStep = (m: Genesis, elapsed: number): boolean => {
    if (!history.size) return false;
    rewindOwed += (elapsed * rewindSpeed(performance.now() - rewindStart)) / frameMs();
    let moved = !rewindMoved; // the first step shows the newest snapshot
    while (rewindOwed >= REWIND_EVERY && history.stepBack()) {
      rewindOwed -= REWIND_EVERY;
      moved = true;
    }
    if (rewindOwed >= REWIND_EVERY) rewindOwed = 0; // at the oldest snapshot: wait there
    if (!moved) return false;
    m.restore(history.restore() as MachineState);
    rewindMoved = true;
    if (state.wideView) {
      state.wideView.forceConsole = false;
      state.wideView.beforeFrame();
      if (syncWorldZoom(true)) layoutChanged();
    }
    const dirty = m.batteryDirty;
    m.setButtons(0, 0);
    m.runFrame();
    m.batteryDirty = dirty; // whatever the game wrote in that frame is undone by the next step or kept by play
    if (m.sound) m.sound.drain(audioL, audioR);
    return true;
  };

  /** The key was let go: the game carries on from the moment shown; what was rewound over is gone. */
  function finishRewind(): void {
    if (!state.rewinding) return;
    state.rewinding = false;
    if (rewindMoved && state.machine && history.frame !== null) {
      afterJump(history.tag);
      log(
        `rewind: went back ${rewindLabel(rewindFrom - history.frame).slice(1)} to frame ${history.frame}; ${history.size} snapshots left`,
      );
    }
    releaseInput();
    showBadge();
  }
  return {
    rewindIsOff,
    startRewind,
    rewindStep,
    finishRewind,
    /** How far back the picture is, as the badge says it. */
    label: () => rewindLabel(rewindFrom - (rewindMoved && history.frame !== null ? history.frame : rewindFrom)),
  };
}
