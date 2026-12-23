import { test } from "node:test";
import assert from "node:assert/strict";
import { readStatus, ROOM, SPIRITS_MET } from "../panels.ts";
import { statusLines } from "../companion/pagepanels.ts";

// The last two numbers are the story byte and the mask left by its scene.
const steps: [string, number, number, number?, number?][] = [
  ["north", 0x001b, 0],
  ["red key", 1, 0],
  ["ogre", 1, 0],
  ["ogre", 4, 0],
  ["Water Shrine", 1, 0, 0x0dbc, 1],
  ["crab", 0x0100, 0],
  ["bubble", 1, 1],
  ["Fire Shrine", 0x0201, 1],
  ["swamp monster", 0x0204, 1],
  ["Melt", 1, 3],
  ["board the ship", 0x0300, 3],
  ["gargoyles", 0x0400, 3, 0x0dbc, 0x40],
  ["levers", 0x000c, 3, 0x0dc6, 0x80],
  ["climb the mountain", 0x000b, 3, 0x0dc7, 0x80],
  ["caterpillar", 0x0015, 3, 0x0dbd, 8],
  ["dragon", 0x0700, 3, 0x0dc4, 1],
  ["Forest Shrine", 1, 7],
  ["mage", 0x0a00, 7],
  ["throne room", 1, 15],
  ["bars", 0x0900, 15],
  ["exchange", 1, 15, 0x0dc6, 1],
  ["central eye", 0x0b0f, 15, 0x0dc6, 1],
  ["lost world", 0x0c00, 15, 0x0dc6, 1],
  ["follow him", 0x0c14, 15],
  ["Agito", 0x0c15, 15],
  ["ending", 0x1200, 15],
  ["north", 0x001b, 0x8f],
  ["red key", 1, 0x8f],
  ["ogre", 4, 0x8f],
  ["Water Shrine", 0x1b, 0x8f, 0x0dbc, 1],
  ["bubble", 4, 0x8f, 0x0dbc, 9],
  ["Melt", 4, 0x8f, 0x0dbf, 8],
  ["gargoyles", 4, 0x8f, 0x0dbc, 0x49],
  ["Forest Shrine", 4, 0x8f, 0x0dc3, 0x80],
  ["throne room", 4, 0x8f, 0x0dbe, 0x10],
  ["exchange", 4, 0x8f, 0x0dc6, 1],
  ["Fire Shrine", 0x0201, 0x8f],
  ["swamp monster", 0x0204, 0x8f],
];
for (const [hint, room, spirits, flag, mask] of steps) {
  test(`Next in room ${room.toString(16)} with spirits ${spirits}: ${hint}`, () => {
    const ram = new Uint8Array(65536);
    ram[ROOM] = room >> 8;
    ram[ROOM + 1] = room;
    ram[SPIRITS_MET] = spirits;
    if (flag && mask) ram[flag] = mask;
    const line = statusLines(readStatus(ram, [])).goal;
    assert.ok(line.startsWith("Next: ") && line.includes(hint), line);
  });
}
