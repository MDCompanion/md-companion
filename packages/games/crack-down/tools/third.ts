// Spoilers. Check the status readings in acts two and three.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { decodeState, encodeState } from "../../../machine/src/state.ts";
import { localPath } from "../../shared/localdata.ts";
import { u16 } from "../../shared/bytes.ts";
import { file } from "../bot/play.ts";
import { INFINITE_CREDITS, INFINITE_LIVES, INVINCIBLE } from "../houserules.ts";
import { readStatus } from "../artmap.ts";
export const second = localPath("states/crack-down/act-two.state");
export function thirdAct() {
  const rom = new Uint8Array(readFileSync(file)),
    m = new Genesis(rom);
  m.restore(decodeState(readFileSync(second)) as MachineState);
  assert.equal(m.applyPatch(INFINITE_LIVES), "done");
  assert.equal(m.applyPatch(INFINITE_CREDITS), "done");
  const { go, hold } = walker(m);
  go("Right", 88);
  go("Down", 80);
  go("Right", 128);
  go("Down", 128);
  hold("", 80);
  assert.equal(readStatus(m.ram, rom)?.remaining, 2);
  go("Right", 224);
  go("Down", 144);
  go("Right", 264);
  hold("", 80);
  assert.equal(readStatus(m.ram, rom)?.remaining, 1);
  go("Right", 352);
  go("Up", 112);
  go("Right", 368);
  hold("", 80);
  assert.deepEqual(
    readStatus(m.ram, rom)?.exits.map((e) => [e.x, e.y]),
    [
      [488, 32],
      [488, 192],
    ],
  );
  go("Right", 464);
  go("Up", 40);
  go("Right", 490);
  hold("", 600);
  const s = readStatus(m.ram, rom);
  assert.ok(s);
  assert.deepEqual([s.act, s.remaining, s.lives, s.credits], [3, 3, 4, 4]);
  return m;
}

// Buttons only: hold a direction, firing now and then, until one coordinate reaches its goal.
export function walker(m: Genesis, afterFrame: () => void = () => {}) {
  const r = m.ram;
  function hold(key: string, n: number) {
    m.setButtons(0, key ? buttonMask(key.split("+")) : 0);
    for (let i = 0; i < n; i++) {
      m.runFrame();
      afterFrame();
    }
  }
  function go(k: string, goal: number) {
    const axis = k === "Right" || k === "Left" ? 0x3006 : 0x3008,
      dir = k === "Up" || k === "Left" ? -1 : 1;
    let f = 0;
    while ((goal - u16(r, axis)) * dir > 0 && f < 1600) {
      hold(k + (f % 35 === 3 ? "+B" : ""), 1);
      f++;
    }
    assert.ok(f < 1600, "Stalled going " + k + " to " + goal);
  }
  return { go, hold };
}

// The third act's three marks, each followed by the count the game keeps.
// Never hurt keeps a stray shot from knocking the player off the line.
export function clearThird(m: Genesis, visit: (remaining: number) => void = () => {}, afterFrame?: () => void) {
  assert.equal(m.applyPatch(INVINCIBLE), "done");
  const { go, hold } = walker(m, afterFrame);
  const legs: [string, number][][] = [
    [
      ["Right", 48],
      ["Down", 120],
      ["Right", 113],
      ["Down", 225],
      ["Right", 145],
      ["Up", 175],
      ["Right", 177],
      ["Down", 224],
      ["Right", 192],
    ],
    [
      ["Right", 209],
      ["Up", 127],
      ["Left", 182],
      ["Up", 63],
      ["Left", 145],
      ["Up", 15],
      ["Right", 273],
      ["Down", 225],
      ["Right", 288],
    ],
    [
      ["Right", 305],
      ["Up", 208],
      ["Right", 332],
      ["Up", 152],
      ["Right", 440],
      ["Up", 120],
      ["Right", 472],
      ["Down", 128],
    ],
  ];
  for (const leg of legs) {
    for (const [k, goal] of leg) go(k, goal);
    hold("", 80);
    visit(readStatus(m.ram, m.rom)!.remaining);
  }
}
if (import.meta.main) {
  const m = thirdAct();
  if (process.argv[2]) writeFileSync(process.argv[2], encodeState(m.snapshot()), { flag: "wx" });
  console.log("Act three", readStatus(m.ram, m.rom));
}
