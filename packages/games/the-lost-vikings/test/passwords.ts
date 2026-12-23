// Starts any level by its password, by buttons, for the checks that need more than the first room.
import assert from "node:assert/strict";
import { type Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { isDark } from "../../shared/fog.ts";
import { playing } from "../level.ts";

const ALPHABET = "BCDFGHJKLMNPQRSTVWXYZ0123456789!";

function run(m: Genesis, frames: number, mask = 0) {
  m.setButtons(0, mask);
  for (let i = 0; i < frames; i++) m.runFrame();
}

export function reachPasswordScreen(m: Genesis) {
  run(m, 240);
  for (let attempt = 0; attempt < 8; attempt++) {
    run(m, 4, buttonMask("Start"));
    run(m, 120);
    const menuSnap = m.snapshot();
    run(m, 4, buttonMask("Down"));
    run(m, 20);
    run(m, 4, buttonMask("Down"));
    run(m, 20);
    run(m, 4, buttonMask("Start"));
    run(m, 120);
    const cand = m.snapshot();
    run(m, 4, buttonMask("Up"));
    run(m, 12);
    if (m.ram[0x9a53] === 0x43) return cand;
    m.restore(menuSnap);
  }
  throw new Error("Could not reach password screen");
}

export function enterPassword(m: Genesis, pwSnap: ReturnType<Genesis["snapshot"]>, pw: string) {
  m.restore(pwSnap);
  for (let i = 0; i < 4; i++) {
    const t = ALPHABET.indexOf(pw[i]);
    assert.ok(t >= 0, `bad char ${pw[i]}`);
    const btn = t <= 16 ? "Up" : "Down";
    for (let s = 0; s < Math.min(t, 32 - t); s++) {
      run(m, 4, buttonMask(btn));
      run(m, 8);
    }
    if (i < 3) {
      run(m, 4, buttonMask("Right"));
      run(m, 8);
    }
  }
  const entered = [0x9a53, 0x9a55, 0x9a57, 0x9a59].map((a) => String.fromCharCode(m.ram[a])).join("");
  assert.equal(entered, pw);
  run(m, 4, buttonMask("Start"));
  for (let t = 0; t < 80; t++) {
    run(m, 20);
    if (playing(m) && !isDark(m)) break;
    run(m, 4, buttonMask("A"));
  }
  for (let t = 0; t < 20; t++) {
    run(m, 4, buttonMask("A"));
    run(m, 16);
  }
}
