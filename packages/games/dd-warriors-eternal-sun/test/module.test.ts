// Warriors of the Eternal Sun: the Tweak fits the player's ROM; the party is read from made-up
// records; and (with the player's ROM, found by library.ts, skipped without it) buttons reach play
// with the Tweak on, where the panel shows four characters.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { patchFits, patchValid, patchesOverlap } from "../../../machine/src/patch.ts";
import { ddWarriors } from "../../catalogue/games.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { DOUBLE_EXPERIENCE, FREE_SHOPS, HOUSE_RULES } from "../houserules.ts";
import { ATTRIBUTES, CLASS, EXPERIENCE, GOLD, HP, HP_MAX, LEVEL, NAME, PARTY, RECORD_BYTES, partyView } from "../panels.ts";

const found = findGames().find((g) => g.known.game.id === "dd-warriors-eternal-sun");

test("the module is the catalogue line with one Tweak, off unless chosen", () => {
  assert.equal(game.id, ddWarriors.id);
  assert.equal(game.title, ddWarriors.title);
  assert.deepEqual(
    HOUSE_RULES.map((r) => r.id),
    ["experience"],
  );
  for (const p of [DOUBLE_EXPERIENCE, FREE_SHOPS]) assert.ok(patchValid(p, 0x100000), p.id);
  assert.equal(patchesOverlap(DOUBLE_EXPERIENCE, FREE_SHOPS), false);
});

test("the patches fit a ROM in the library", { skip: !found && "no ROM" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  for (const p of [DOUBLE_EXPERIENCE, FREE_SHOPS]) assert.ok(patchFits(rom, p), p.id);
});

test("the party is read from its records; an empty record is left out", () => {
  const ram = new Uint8Array(0x10000);
  const put = (i: number, name: string, job: number, level: number, hp: number, hpMax: number) => {
    const base = PARTY + i * RECORD_BYTES;
    ram[base + CLASS] = 0x18 | job;
    for (let k = 0; k < name.length; k++) ram[base + NAME + k] = name.charCodeAt(k);
    ram[base + LEVEL] = 0x30 | level;
    ram[base + HP] = hp;
    ram[base + HP_MAX] = hpMax;
    ram[base + GOLD + 1] = 130;
    ram.set([18, 10, 11, 16, 15, 9], base + ATTRIBUTES);
    ram[base + EXPERIENCE + 2] = 0x07;
    ram[base + EXPERIENCE + 3] = 0xd0;
  };
  put(0, "TESTER", 2, 3, 7, 10);
  put(2, "OTHER", 6, 1, 0, 5);
  assert.deepEqual(partyView(ram), [
    { name: "TESTER", job: "Fighter", level: 3, hp: 7, hpMax: 10, attributes: [18, 10, 11, 16, 15, 9], experience: 2000, gold: 130 },
    { name: "OTHER", job: "Elf", level: 1, hp: 0, hpMax: 5, attributes: [18, 10, 11, 16, 15, 9], experience: 2000, gold: 130 },
  ]);
  assert.deepEqual(partyView(new Uint8Array(0x10000)), []);
});

test("buttons reach play with the Tweak on; the panel shows four characters at level 1", {
  skip: found ? false : "no ROM found",
  timeout: 120000,
}, () => {
  const machine = new Genesis(new Uint8Array(readFileSync(found!.path)), { render: false, sound: false });
  assert.equal(machine.applyPatch(DOUBLE_EXPERIENCE), "done");
  const steps: [number, string][] = [
    [401, ""],
    [4, "Start"],
    [612, ""],
    [4, "A"],
    [116, ""],
    [4, "A"],
    [116, ""],
    [4, "A"],
    [220, ""],
  ];
  for (const [frames, button] of steps) {
    const mask = button ? buttonMask(button) : 0;
    for (let i = 0; i < frames; i++) {
      machine.setButtons(0, mask);
      machine.runFrame();
    }
  }
  const party = partyView(machine.ram);
  assert.equal(party.length, 4);
  for (const m of party) {
    assert.equal(m.level, 1);
    assert.ok(m.hp > 0 && m.hp === m.hpMax, m.name);
    assert.ok(
      m.attributes.every((v) => v >= 3 && v <= 18),
      m.name,
    );
    assert.equal(m.experience, 0);
  }
  assert.deepEqual(
    party.map((m) => m.job),
    ["Fighter", "Cleric", "Magic-User", "Thief"],
  );
});
