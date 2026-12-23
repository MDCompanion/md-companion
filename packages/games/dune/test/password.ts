// Reaching a later mission the way a player does: the game's ENTER PASSWORD screen, buttons only.
import { buttonMask } from "../../../machine/src/genesis.ts";
import type { Genesis } from "../../../machine/src/genesis.ts";
import { frontScreen } from "../frontend.ts";
import { playLayout } from "../wideview.ts";

export function run(m: Genesis, frames: number, button = "", each?: () => void): void {
  for (let i = 0; i < frames; i++) {
    m.setButtons(0, button ? buttonMask(button) : 0);
    m.runFrame();
    each?.();
  }
}

/** Presses for a password on the password screen: rows A-J, K-T, then U-Z, back, forward, END (nine). */
function passwordPresses(word: string): [string, number][] {
  const out: [string, number][] = [];
  const step = (b: string) => out.push([b, 2], ["", 16]);
  let at = 0;
  for (const ch of word) {
    const to = ch.charCodeAt(0) - 65;
    const [r0, c0, r1, c1] = [Math.floor(at / 10), at % 10, Math.floor(to / 10), to % 10];
    const rows = () => {
      for (let i = r0; i !== r1; i += Math.sign(r1 - r0)) step(r1 > r0 ? "Down" : "Up");
    };
    const cols = () => {
      for (let i = c0; i !== c1; i += Math.sign(c1 - c0)) step(c1 > c0 ? "Right" : "Left");
    };
    // The last row is one short: leave it up or down first, enter it across first.
    if (r0 === 2) rows(), cols();
    else cols(), rows();
    step("A");
    at = to;
  }
  return out; // the box then stands on END by itself
}

/**
 * From a battlefield (the saved state at the start of mission 1): Start, ENTER PASSWORD, the word,
 * A through the mentat and PROCEED; returns once the new mission is in play and its sprites are built.
 * False if the mentat's question never came.
 */
export function enterPassword(m: Genesis, word: string): boolean {
  run(m, 30);
  run(m, 4, "Start");
  run(m, 90);
  for (let i = 0; i < 5; i++) run(m, 2, "Down"), run(m, 12);
  run(m, 3, "A");
  run(m, 90);
  for (const [b, n] of passwordPresses(word)) run(m, n, b);
  run(m, 30);
  run(m, 2, "A");
  // The old battlefield shows again for a moment; then the mentat talks: A through it, PROCEED.
  for (let k = 0; k < 40 && frontScreen(m)?.kind !== "question"; k++) run(m, 2, "A"), run(m, 150);
  if (frontScreen(m)?.kind !== "question") return false;
  run(m, 2, "A");
  let f = 0;
  while (!playLayout(m) && f++ < 3000) run(m, 1);
  run(m, 120); // the game builds no sprites for its first frames of play
  return true;
}
