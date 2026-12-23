// Spoilers for Mind. Follows the GameFAQs walkthrough, part one
// (gamefaqs.gamespot.com/genesis/586420-rings-of-power/faqs/13940/walkthrough), on the original
// cartridge with sound enabled.
import assert from "node:assert/strict";
import { buttonMask, type Genesis } from "../../../machine/src/genesis.ts";
import { u16 } from "../../shared/bytes.ts";
import { X, Y } from "../panels.ts";

// One entry is either a wait in frames or a button chord held for that many frames.
const lectureHall =
  "Left120 55 Left200 50 Down145 40 Right12 35 Down105 35 Left330 25 Down42 30 Left270 35 Up133 32 Down45 30 Left84 30 Up166 30 Left14 33 Up126 30";
export function mind(m: Genesis, stop: (point: string) => void) {
  assert.equal(m.frame, 0);
  assert.deepEqual(m.patchIds(), []);
  function play(steps: string) {
    for (const step of steps.split(" ")) {
      const [, pad, frames] = /^([A-Za-z+]*)(\d+)$/.exec(step)!;
      m.setButtons(0, pad ? buttonMask(pad) : 0);
      for (let i = 0; i < Number(frames); i++) m.runFrame();
    }
  }
  function at(step: number, x: number, y: number, indoors = false) {
    assert.deepEqual([u16(m.ram, indoors ? 0x2f4 : X), u16(m.ram, indoors ? 0x2f6 : Y)], [x, y], "Mind route step " + step);
  }
  // 1 and 2. Use the same opening as the saved positions.
  play("2200 Start6 94 Down6 30 Start6 1278");
  at(1, 111, 125);
  stop("hill");
  play("Up70 Down60 48");
  at(2, 111, 125);
  // 3. At the academy, approach the lecture hall around the west end of the benches.
  play("Right180 24 Up120 Right120 24 Left30 Up150 25 Right60 Up65 45 Left112 30 Up12 36 Up24 35 Left32 30");
  at(3, 117, 113);
  play("B10 245");
  at(3, 29, 16, true);
  stop("academy");
  play(lectureHall);
  at(3, 8, 17, true);
  play("Right+C15 110 C8 380 C8 1400 C9 280 C9 280 C9 280 C9 280 C9 280 C9 280");
  assert.equal(m.ram[0xc33a] & 15, 3, "Step 3: lesson");
  stop("lesson");
  // 4. Pay the tax collector, cross the square and face the priest.
  play("B8 190 C8 180 A10 75 C10 210 A10 230 Right125 84");
  assert.equal(u16(m.ram, 0x2de), 850);
  play("Up75 34 Right125 35 Up55 25 Left100 40 Right22 25 Up46 30 B10 250");
  at(4, 120, 108);
  play("Down135 30 Up53 20");
  at(4, 5, 4, true);
  stop("priest");
  play("Up+C14 135 A9 120 A9 120 A9 120");
  assert.ok(m.ram[0xc345] & 64, "Step 4: tome");
  stop("tome");
  play("C10 150 A10 125 Up150 70 Right45 28 Down75 30 Left130 40 Down43 30 Left32 35 B9 245");
  at(4, 29, 16, true);
  play(lectureHall);
  at(4, 8, 17, true);
  play("Right+C15 120 A9 110 A9 110 A9 110 A9 110 A9 110 A9 110");
  assert.equal(m.ram[0xc33a] & 15, 11, "Step 4: assignment");
  // 5. The key is next to the bed. Open the chest before walking over to Warn.
  play("C10 120 A10 125 Up258 42 Left40 28 Up146 25");
  at(5, 6, 4, true);
  stop("office");
  play("Left40 30 Up33 30 Left12 27 Up+B14 145");
  assert.ok(m.ram[0xc33e] & 1, "Step 5: key");
  stop("key");
  play("A10 50 Right82 35 Up+B12 155");
  assert.ok(m.ram[0xc340] & 64, "Step 5: map");
  stop("map");
  play("A10 100 Right100 30 Right+B10 150");
  assert.ok(m.ram[0x316] & 4, "Step 5: Warn");
  stop("warn");
}
