// Spoilers for World 2 Levels 1 and 2 of The Lost Vikings (passwords LLM0 and FL0T).
// Routes follow public walkthroughs for Prehistoric 1 and 2 using only controller presses.
import { buttonMask, type Genesis } from "../../../machine/src/genesis.ts";
import { isDark } from "../../shared/fog.ts";
import { playing } from "../level.ts";

export type Step = (frames: number, buttons?: string) => void;

const ALPHABET = "BCDFGHJKLMNPQRSTVWXYZ0123456789!";

export function reachPasswordScreen(m: Genesis): ReturnType<Genesis["snapshot"]> {
  const run = (frames: number, buttons = "") => {
    m.setButtons(0, buttonMask(buttons));
    for (let i = 0; i < frames; i++) m.runFrame();
  };
  run(240);
  for (let attempt = 0; attempt < 8; attempt++) {
    run(4, "Start");
    run(120);
    const menu = m.snapshot();
    run(4, "Down");
    run(20);
    run(4, "Down");
    run(20);
    run(4, "Start");
    run(120);
    const screen = m.snapshot();
    run(4, "Up");
    run(12);
    if (m.ram[0x9a53] === 0x43) return screen;
    m.restore(menu);
  }
  throw new Error("Could not reach password screen");
}

export function enterPassword(m: Genesis, screen: ReturnType<Genesis["snapshot"]>, password: string): void {
  const run = (frames: number, buttons = "") => {
    m.setButtons(0, buttonMask(buttons));
    for (let i = 0; i < frames; i++) m.runFrame();
  };
  m.restore(screen);
  for (let i = 0; i < 4; i++) {
    const index = ALPHABET.indexOf(password[i]);
    const dir = index <= 16 ? "Up" : "Down";
    for (let s = 0; s < Math.min(index, 32 - index); s++) {
      run(4, dir);
      run(8);
    }
    if (i < 3) {
      run(4, "Right");
      run(8);
    }
  }
  run(4, "Start");
  for (let t = 0; t < 80; t++) {
    run(20);
    if (playing(m) && !isDark(m)) break;
    run(4, "A");
  }
  for (let t = 0; t < 20; t++) {
    run(4, "A");
    run(16);
  }
}

// World 2 Level 1 (LLM0): Erik runs right and jumps the first pool to take the red key.
export function takeRedKey(step: Step): void {
  step(85, "Right");
  step(36, "Right+B");
  step(30, "Right");
  step(10);
}

// From the red key ledge in LLM0, jump back to the ladder, climb up, jump the dinosaur,
// drop past the overhang and jump left over the second pool for the yellow key.
export function takeYellowKey(step: Step): void {
  step(25, "Left");
  step(36, "Left+B");
  step(5, "Left");
  step(15);
  step(80, "Up");
  step(10);
  step(5, "Right");
  step(36, "Right+B");
  step(200, "Right");
  step(20);
  step(40, "Left");
  step(36, "Left+B");
  step(25, "Left");
  step(10);
}

// From the yellow key ledge in LLM0, jump back right, headbutt the rock wall,
// jump the snail onto the far-right ladder, climb down and walk to the red lock.
export function reachRedLock(step: Step): void {
  step(25, "Right");
  step(36, "Right+B");
  step(100, "Right");
  step(50, "Left");
  step(5);
  step(28, "Right");
  step(45, "Right+A");
  step(140);
  step(30, "Right");
  step(40, "Right+B");
  step(42, "Right");
  step(5);
  step(150, "Down");
  step(10);
  step(90, "Left");
  step(10);
}

// Press Y to use the highlighted key on the adjacent lock.
export function useKey(step: Step): void {
  step(6, "Y");
  step(30);
}

// From the red lock in LLM0, walk left along the lower tunnel to the yellow lock.
export function reachYellowLock(step: Step): void {
  step(215, "Left");
  step(10);
}

// From the red key ledge in LLM0, jump back left and return to Baleog and Olaf.
export function returnToParty(step: Step): void {
  step(25, "Left");
  step(36, "Left+B");
  step(100, "Left");
  step(10);
}

// Open inventory with Mode, pick up the highlighted item with B, move to Baleog's slot,
// drop it with B and close inventory with Mode.
export function giveSlotToBaleog(step: Step): void {
  step(6, "Mode");
  step(15);
  step(6, "B");
  step(12);
  step(6, "Right");
  step(10);
  step(6, "B");
  step(12);
  step(6, "Mode");
  step(15);
}

// Open inventory with Mode, pick up the highlighted item with B, move left to the trash can,
// drop it with B and close inventory with Mode.
export function trashSelectedSlot(step: Step): void {
  step(6, "Mode");
  step(15);
  step(6, "B");
  step(12);
  step(6, "Left");
  step(10);
  step(6, "B");
  step(12);
  step(6, "Mode");
  step(15);
}

// Open the Give Up prompt with Start, choose Yes and wait for the level to reload.
export function restartLevel(m: Genesis, step: Step): void {
  step(6, "Start");
  step(15);
  step(6, "Left");
  step(15);
  step(6, "A");
  for (let t = 0; t < 40; t++) {
    step(20);
    if (playing(m) && !isDark(m)) break;
    step(4, "A");
  }
  step(10);
}

// World 2 Level 2 (FL0T): switch to Olaf, climb the left ladder, raise his shield
// and glide between the hot coals down to the blue key.
export function takeBlueKey(step: Step): void {
  step(4, "X");
  step(116);
  step(45, "Right");
  step(440, "Up");
  step(10);
  step(4, "A");
  step(10);
  step(118, "Right");
  step(20, "Left");
  step(190);
  step(35, "Left");
  step(45);
  step(45, "Right");
  step(230);
}

// From the blue key in FL0T, walk left to the nearby blue lock.
export function reachBlueLock(step: Step): void {
  step(60, "Right");
  step(10);
  step(110, "Left");
  step(10);
}
