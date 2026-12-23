// Spoilers. Buttons from the samurai on: the ride on the horse and the way to and up the lift, for
// test/display.test.ts and tools/rounds.ts.
function* hold(frames: number, buttons = "") {
  for (let i = 0; i < frames; i++) yield buttons;
}

// From the same entrance as the damage check in samurai(). A second
// direction press starts a run. Double jump over each return charge.
export function* toHorse() {
  yield* hold(85, "Right");
  yield* hold(3);
  function* slash(side: string, approach: number, attack: number) {
    yield* hold(3, side);
    yield* hold(3);
    yield* hold(approach, side);
    yield* hold(attack, side + "+B");
  }
  function* dodge(side: string) {
    yield* hold(30, side + "+C");
    yield* hold(4, side);
    yield* hold(52, side + "+C");
    yield* hold(38);
  }
  yield* slash("Right", 15, 15);
  yield* hold(94);
  yield* dodge("Right");
  yield* slash("Left", 62, 12);
  yield* hold(84);
  yield* dodge("Left");
  yield* slash("Right", 76, 12);
  yield* hold(84);
  yield* dodge("Right");
  yield* slash("Left", 76, 12);
  yield* hold(1694);
}

// On the horse, release attack before jumping. The timings are from
// round two's entrance with sound on. The guard appears after 4,980 frames.
export function* horseback() {
  function* ride(frames: number, start: number, jumps: number[]) {
    for (let i = 0; i < frames; i++) {
      const jump = jumps.some((at) => i >= at && i < at + 54);
      const attack = i >= start && i % 16 < 13 && !jumps.some((at) => i >= at - 35 && i < at + 5);
      yield "Right" + (attack ? "+B" : "") + (jump ? "+C" : "");
    }
  }
  yield* ride(4350, 450, [1640, 2810, 3700]);
  yield* ride(1850, 0, [665, 1540]);
  yield* ride(2000, 0, [410, 1290]);
  yield* hold(220);
}

// Step 8. Use the shield before the soldiers, then keep low under the
// raised platforms until the last pair of jumps by the lift entrance.
export function* toLift() {
  function* runUp(frames: number) {
    yield* hold(3, "Right");
    yield* hold(3);
    yield* hold(frames, "Right");
  }
  function* slash() {
    yield* runUp(18);
    yield* hold(16, "Right+B");
    yield* hold(29, "Right");
  }
  function* leap() {
    yield* runUp(9);
    yield* hold(30, "Right+C");
    yield* hold(4, "Right");
    yield* hold(68, "Right+C");
    yield* hold(8, "Right");
  }
  yield* hold(5, "A");
  yield* hold(160);
  for (let i = 0; i < 5; i++) {
    yield* slash();
    yield* leap();
    yield* leap();
  }
  for (let i = 0; i < 7; i++) yield* slash();
  yield* leap();
  yield* leap();
  yield* slash();
}

// Step 9. No shuriken left. Block and jump the first volleys.
export function* lift() {
  for (const delay of [510, 160, 162]) {
    yield* hold(delay, "B");
    yield* hold(30, "C");
    yield* hold(4);
    yield* hold(64, "C");
  }
}
