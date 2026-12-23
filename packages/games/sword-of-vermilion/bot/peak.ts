// Spoilers for Peak Cave and the road to Parma, after Mike's RPG Center
// (mikesrpgcenter.com/vermilion/walkthrough.html) and TheStarbird's guide
// (gamefaqs.gamespot.com/genesis/586515-sword-of-vermilion/faqs/47330).
import assert from "node:assert/strict";
import { buttonMask, type Genesis } from "../../../machine/src/genesis.ts";
import { u16 } from "../../shared/bytes.ts";
import { GAMEPLAY_STATE, POS_X, POS_Y, WISDOM } from "../panels.ts";

// Replays from two known positions. Turns count towards encounters too.
// In each fight hold a direction until the game starts restoring the field.
function driver(m: Genesis, escapes: [string, number?, string?][]) {
  const state = () => u16(m.ram, GAMEPLAY_STATE);
  function hold(key: string, n: number) {
    m.setButtons(0, key ? buttonMask(key) : 0);
    for (let i = 0; i < n; i++) m.runFrame();
  }
  function press(key: string, n = 4, rest = 36) {
    hold(key, n);
    hold("", rest);
    if (![0x18, 0x19, 0x1a, 15, 16].includes(state())) return;
    const move = escapes.shift();
    assert.ok(move, "Unexpected encounter on the route");
    const [side, lead = 0, first = ""] = move;
    let active = 0;
    for (let i = 0; i < 1200 && state() !== 17; i++) hold(state() === 16 ? (active++ < lead ? first : side) : "", 1);
    assert.equal(state(), 17, "Failed to escape");
    hold("", 240);
  }
  function walk(...legs: (number | "L" | "R")[]) {
    for (const leg of legs) {
      if (typeof leg === "number") for (let i = 0; i < leg; i++) press("Up");
      else press(leg === "L" ? "Left" : "Right");
    }
  }
  function at(step: number, mode: number, x: number, y: number) {
    const town = mode === 2;
    assert.deepEqual([state(), u16(m.ram, town ? 0xc606 : POS_X), u16(m.ram, town ? 0xc608 : POS_Y)], [mode, x, y], "Route step " + step);
  }
  return { press, walk, at };
}

export function toPeak(m: Genesis) {
  const { walk, press, at } = driver(m, [["Right"]]);
  at(3, 19, 8, 13);
  walk(7, "R", 1, "L", 8);
  at(3, 19, 7, 12);
  walk(1);
  press("", 384);
  at(3, 22, 7, 12);
}

export function toParma(m: Genesis, check: (point: string) => void) {
  const { walk, press, at } = driver(m, [
    ["Right"],
    ["Right"],
    ["Right"],
    ["Left"], // Peak, outbound
    ["Left+Up"],
    ["Right"],
    ["Right", 14],
    ["Left"], // back to Wyclif
    ["Left"],
    ["Right"],
    ["Right"],
    ["Right"],
    ["Right"],
    ["Left", 18, "Left+Down"],
    ["Right"],
  ]);
  const open = () => {
    press("C");
    for (let i = 0; i < 3; i++) press("Down");
    press("C");
  };
  at(4, 22, 7, 12);
  walk("R", "R", 1, "R", 2, "R", 2, "L", 4, "L", 2, "L", 2);
  press("", 140);
  at(4, 22, 11, 11);
  open();
  press("", 350);
  press("C", 4, 60);
  check("open");
  press("C", 4, 60);
  for (let i = 0; i < 3; i++) press("Down");
  press("Right");
  press("C");
  press("", 350);
  press("C", 4, 60);
  assert.equal(m.ram[0xc8b0], 255, "Step 4: Take");
  check("map");
  walk("R", "R", 2, "L", 2);
  at(5, 22, 13, 9);
  open();
  press("", 300);
  walk(6, "L", 5, "L", 2, "R", 2, "R", 1, "L", 1, "R", 2, "L", 3, "L", 2);
  press("", 180);
  at(5, 22, 2, 4);
  check("elder");
  press("C");
  press("C");
  press("", 400);
  for (let i = 0; i < 9; i++) press("C", 4, 50);
  assert.equal(m.ram[WISDOM], 255, "Step 5: Ring of Wisdom");
  check("wisdom");

  walk("R", "R", 2, "R", 3, "R", 2, "L", 1, "R", 1, "L", 2, "L", 2, "R", 5, "R", 4);
  at(6, 22, 13, 7);
  open();
  press("", 300);
  walk(6, "R", 4, "R", 2, "L", 2, "L", 2);
  press("", 300);
  at(6, 19, 7, 12);
  check("outside");
  walk("R", "R", 8, "R", 1, "L", 8);
  press("", 300);
  at(6, 2, 13, 43);
  check("wyclif");
  press("Up", 40, 16);
  press("Left", 144, 16);
  press("Up", 128, 16);
  press("Right", 16, 16);
  at(7, 2, 5, 33);
  press("C");
  press("C");
  press("", 320);
  press("C", 4, 50);
  assert.equal(m.ram[0xc861], 255, "Step 7: Parma map");
  check("road");
  press("Left", 16, 16);
  press("Down", 128, 16);
  press("Right", 144, 16);
  press("Down", 64, 16);
  press("", 300);
  walk(7, "R", 6, "R", 14, "R", 6, "L", 3, "R", 4, "L", 5);
  check("north");
  walk("R", 6, "L", 10, "R", 3, "L", 9, "R", 2, "L", 6);
  press("", 300);
  at(8, 2, 30, 38);
  assert.equal(u16(m.ram, 0xc126), 1, "Step 8: Parma");
  check("parma");
}
