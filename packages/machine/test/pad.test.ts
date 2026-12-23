// The six-button pad: it counts the select line's rising edges, and starts again after about
// 1.5 ms with the line still, as a real pad does. Pure (a blank cartridge).

import { test } from "node:test";
import assert from "node:assert/strict";
import { Genesis, buttonMask } from "../src/genesis.ts";

const DATA = 0xa10003;
const CTRL = 0xa10009;
/** X on the fourth high read (the extra buttons: Z, Y, X, Mode from bit 0). */
const X = (buttonMask("X") >> 8) & 0x0f;

function pad(): Genesis {
  const m = new Genesis(new Uint8Array(0x200), { sixButton: true });
  m.write8(DATA, 0x40); // the select line high before it becomes an output, so no pulse is counted
  m.write8(CTRL, 0x40);
  return m;
}

/** The line high, low, high, low, high, then low a third time: the read where a six-button pad shows its low nibble as 0. */
function third(m: Genesis): number {
  for (let i = 0; i < 2; i++) {
    m.write8(DATA, 0x00);
    m.write8(DATA, 0x40);
  }
  m.write8(DATA, 0x00);
  return m.read8(DATA) & 0x0f;
}

test("a six-button pad answers its sequence on the third pulse, and again in the next frame", () => {
  const m = pad();
  m.setButtons(0, buttonMask("X"));
  assert.equal(third(m), 0, "the six-button sign on the third pulse");
  m.write8(DATA, 0x40);
  assert.equal(m.read8(DATA) & X, 0, "X pressed reads as 0 on the fourth high");
  // A frame later (far more than 1.5 ms) the same strobes give the same answers.
  m.runFrame();
  m.write8(DATA, 0x40);
  assert.equal(third(m), 0, "the count started again");
  m.write8(DATA, 0x40);
  assert.equal(m.read8(DATA) & X, 0);
  m.setButtons(0, 0);
  m.runFrame();
  m.write8(DATA, 0x40);
  third(m);
  m.write8(DATA, 0x40);
  assert.equal(m.read8(DATA) & X, X, "X released reads as 1");
});

test("one pulse a frame never reaches the extra buttons", () => {
  const m = pad();
  m.setButtons(0, buttonMask("Up"));
  for (let f = 0; f < 40; f++) {
    m.write8(DATA, 0x00);
    m.write8(DATA, 0x40);
    assert.equal(m.read8(DATA) & 0x01, 0, `frame ${f}: Up reads as pressed`);
    m.runFrame();
  }
});
