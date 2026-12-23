// The buttons a companion presses on a snapshot that stands still, for the tests of the Map panel.
// Not a test file itself.

import type { openCompanion } from "../views.ts";

export const NOTHING_HELD = { buttons: 0, any: false };

/** What Tap to walk presses over the first 30 frames, each press once, by its name. */
export function frameWalk(logic: ReturnType<typeof openCompanion>, ram: Uint8Array): string[] {
  const names: Record<number, string> = { 1: "Up", 4: "Left", 8: "Right" };
  const out: string[] = [];
  for (let f = 0; f < 30; f++) {
    const name = names[logic.pad(ram, NOTHING_HELD)];
    if (name && out.at(-1) !== name) out.push(name);
  }
  return out;
}
