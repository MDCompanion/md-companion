import { test } from "node:test";
import assert from "node:assert/strict";
import { RAM, routeGoal } from "../status.ts";

const { area, items, owned, usesFull } = RAM;
const steps: [string, ...[number, number][]][] = [
  ["first stump"],
  ["beach", [area, 1], [usesFull, 3]],
  ["high west door", [items + 10, 1], [area, 12]],
  ["left door", [RAM.room, 4]],
  ["tower", [area, 5], [RAM.room, 0]],
  ["shallows", [area, 4]],
  ["ice seal", [area, 14], [RAM.room, 6]],
  ["Shabo", [items + 10, 0], [RAM.hotta, 8]],
  ["Blue Gem", [owned + 3, 0x80]],
  ["Gold Gem", [items + 7, 1]],
  ["Ice Bomber", [items + 6, 1]],
  ["other dragon socket", [items + 6, 0], [RAM.doors, 4]],
  ["central door", [items + 7, 0], [RAM.doors, 12]],
  ["Pygmy set", [items + 8, 1]],
  ["rainbow", [owned, 0x80], [owned + 1, 0x80], [owned + 2, 0x80]],
  ["Tyrant Dragon", [RAM.form, 0x10]],
  ["smith", [items + 9, 1], [RAM.form, 0]],
  ["Elder Dragon", [items + 8, 0], [items + 9, 0], [RAM.smith, 0x20]],
  ["Return to Begonia's smith", [RAM.smith, 0x60]],
  ["Nightmare Castle", [owned, 0x81]],
  ["Legend Armor", [owned + 3, 0x81]],
  ["Legend Shield", [owned + 1, 0x81]],
  ["Demon King", [owned + 2, 0x81]],
];

const progress = new Uint8Array(65536);
for (const [hint, ...changes] of steps) {
  for (const [address, value] of changes) progress[address] = value;
  const ram = progress.slice();
  test(`Status points to ${hint}`, () => {
    const goal = routeGoal(new Uint8Array(), ram);
    assert.ok(goal?.includes(hint), goal);
    if (hint === "Demon King") assert.match(goal ?? "", /four rematches.*BioMeka/);
  });
}

test("placing the Blue Gem first leaves the Gold Gem socket", () => {
  const ram = new Uint8Array(65536);
  ram[RAM.doors] = 8;
  ram[items + 6] = 1;
  assert.match(routeGoal(new Uint8Array(), ram) ?? "", /Gold Gem in the other/);
});
