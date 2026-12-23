// Spoilers for the opening of The Lost Vikings.
// Genesis manual, Quick Start (https://segaretro.org/images/7/7d/The_Lost_Vikings_MD_US_Manual.pdf#page=5).
// Press Start through the introduction and accept the default one-player new game.
// Stop in the first room, without moving any Viking.
import { type Genesis, buttonMask } from "../../../machine/src/genesis.ts";

export function enterRoom(machine: Genesis): void {
  const run = (frames: number, mask = 0) => {
    machine.setButtons(0, mask);
    for (let i = 0; i < frames; i++) machine.runFrame();
  };
  run(300);
  for (const wait of [120, 120, 240, 120, 240, 120, 120, 300]) {
    run(4, buttonMask("Start"));
    run(wait - 4);
  }
  // Advance the opening conversation.
  for (let i = 0; i < 12; i++) {
    run(4, buttonMask("A"));
    run(20);
  }
  run(120);
}

// First obstacle, https://www.thonky.com/the-lost-vikings/world-1-level-1
// Erik jumps the beam to collect the food. Walking instead costs him all his health.
export function crossLaser(step: (frames: number, buttons?: string) => void) {
  step(20, "Right");
  step(24, "Right+B");
  step(18, "Right");
  step(48);
}
