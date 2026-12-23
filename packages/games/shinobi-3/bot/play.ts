// Spoilers. Buttons from power-on through the forest and the cave to the samurai, for
// test/display.test.ts and the tools.
import { buttonMask, type Genesis } from "../../../machine/src/genesis.ts";
export function run(m: Genesis, n: number, b = "") {
  m.setButtons(0, buttonMask(b));
  while (n-- > 0) m.runFrame();
}
export function start(m: Genesis) {
  for (const delay of [600, 300, 300]) {
    run(m, delay);
    run(m, 5, "Start");
  }
  run(m, 1200);
}
export function forest(i: number) {
  const step = i % 100;
  return "Right" + (step % 24 < 4 ? "+B" : "") + (step % 60 < 12 ? "+C" : "");
}

// Through the checkpoint and up to the torch-lit passage before the guard.
export function approach(i: number) {
  if (i < 10150) return forest(i);
  const t = i - 7600;
  return "Right" + (t % 14 < 3 ? "+B" : "") + (t % 90 < 25 ? "+C" : "") + (t === 2900 ? "+A" : "");
}

// Keep up the short attacks through the guard's openings. Let the second
// section settle, then repeat the forest jumps up to the first gap.
export function cave(i: number) {
  if (i < 1430) return "Right" + (i % 16 < 12 ? "+B" : "");
  if (i < 1640) return "";
  return "Right" + (i % 24 < 4 ? "+B" : "") + (i % 60 < 15 ? "+C" : "");
}

// From the last frame of cave() through the two climbs to the samurai.
export function* toSamurai() {
  const right = "Right",
    jump = "Right+C",
    grab = "Right+Up+C";
  function* hold(n: number, buttons = right) {
    for (let i = 0; i < n; i++) yield buttons;
  }
  function* climb() {
    yield* hold(22, jump);
    yield* hold(4);
    yield* hold(8, jump);
    yield* hold(25, "Left+C");
    yield* hold(4, "Left");
    yield* hold(8, "Left+C");
    yield* hold(25, jump);
    yield* hold(4);
    yield* hold(35, jump);
  }
  function* attacks() {
    for (let i = 0; i < 14; i++) {
      yield* hold(12, "Right+B");
      yield* hold(4);
    }
  }
  function* leap(n: number) {
    yield* hold(30, grab);
    yield* hold(4, "Right+Up");
    yield* hold(n, grab);
  }
  // First rope and guards.
  yield* hold(14);
  yield* hold(420, grab);
  yield* hold(3, "Down");
  yield* hold(5, "Down+C");
  yield* hold(160);
  yield* hold(40, "Right+C+B");
  yield* hold(10);
  yield* hold(40, "Right+C+B");
  yield* hold(125);
  yield* hold(35, jump);
  yield* hold(5);
  yield* hold(25, "Right+B");
  yield* hold(10);
  yield* hold(35, jump);
  yield* hold(140);
  yield* hold(16, "Right+B");
  yield* hold(5);
  yield* hold(16, "Right+B");
  yield* hold(5);
  yield* hold(40, jump);
  yield* hold(10);
  yield* hold(40, jump);
  yield* hold(330);
  yield* climb();
  yield* hold(180);
  for (const n of [120, 120, 220]) {
    yield* hold(n, grab);
    if (n === 120) yield* hold(4);
  }
  for (const walk of [200, 80]) {
    for (let i = 0; i < 3; i++) {
      if (i) yield* hold(3);
      yield* hold(16, "Right+B");
    }
    yield* hold(walk);
  }
  yield* attacks();
  yield* hold(220);
  yield* climb();
  yield* hold(180, "Right+Up");
  yield* hold(60);
  yield* attacks();
  // Shield, then a running double jump and the lower rope over the last pit.
  yield* hold(5, "A");
  yield* hold(180, "");
  for (const n of [85, 85, 85, 240, 130]) {
    yield* hold(n, grab);
    yield* hold(n === 130 ? 5 : 6);
  }
  yield* hold(30, jump);
  yield* hold(60, "C");
  yield* hold(3);
  yield* hold(3, "");
  yield* hold(8);
  yield* leap(80);
  yield* hold(4);
  yield* hold(52, grab);
  yield* hold(4);
  yield* leap(100);
  yield* hold(4);
  yield* leap(90);
  yield* hold(3, "Down");
  yield* hold(6, "Down+C");
  yield* hold(150, "Right+Up");
  yield* hold(84);
}

export function* samurai() {
  for (let i = 0; i < 113; i++) yield "Right";
  for (let i = 0; i < 54; i++) yield i % 19 < 16 ? "Right+B" : "Right";
  for (let i = 0; i < 94; i++) yield i >= 30 && i < 34 ? "Right" : "Right+C";
  for (let i = 0; i < 120; i++) yield "Left";
}
