// The readers behind the Map and Battle panels: the doors' short names and the Battle rewards Tweak's
// multiplier.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mapName } from "../mapnames.ts";
import { doorLabel, rewardScale } from "../screen.ts";

const numberOf = (name: string): number => {
  for (let n = 0; n < 0x1b0; n++) if (mapName(n) === name) return n;
  throw new Error(`no map named ${name}`);
};

test("a door's short name: the shop, the inn, a floor, the way back; none for a plain house", () => {
  const piata = numberOf("Piata");
  assert.equal(doorLabel(piata, numberOf("Piata Inn")), "Inn");
  assert.equal(doorLabel(piata, numberOf("Piata Item Shop")), "Items");
  assert.equal(doorLabel(numberOf("Mile"), numberOf("Mile Weapon Shop")), "Weapons");
  assert.equal(doorLabel(piata, numberOf("Piata House 1")), null);
  assert.equal(doorLabel(piata, 0), "Exit", "the field");
  assert.equal(doorLabel(numberOf("Academy Basement"), numberOf("Academy Basement B1")), "B1");
  assert.equal(doorLabel(numberOf("Academy Basement"), numberOf("Piata Academy near Basement")), "Exit");
  assert.equal(doorLabel(numberOf("Piata Inn"), piata), "Exit");
});

test("the Battle rewards Tweak's multiplier is read from the running ROM's hook", () => {
  const rom = new Uint8Array(0x4000);
  assert.equal(rewardScale(rom), 1, "no hook: the original rewards");
  rom.set([0x4e, 0xb9, 0x00, 0x2f, 0xff, 0x40], 0x303c);
  assert.equal(rewardScale(rom), 2);
  rom[0x3041] = 0x60;
  assert.equal(rewardScale(rom), 1.5);
  rom[0x3041] = 0x90;
  assert.equal(rewardScale(rom), 3);
  rom[0x3041] = 0x10;
  assert.equal(rewardScale(rom), null, "a hook we do not know: no reward is shown");
});
