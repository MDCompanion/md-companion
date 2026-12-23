// Shadowrun: the Tweaks fit a ROM in the library; the status is read from a made-up record; and
// (with a local game file, found by library.ts, skipped without it) the patched ROM boots like the
// plain one, and a new game's first character shows on the panel.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { patchFits, patchValid } from "../../../machine/src/patch.ts";
import { shadowrun } from "../../catalogue/games.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { startAt, stateFile } from "../bot/run.ts";
import { playerAt } from "../bot/walk.ts";
import { DEBUG_MENU, FAST_WALK, HOUSE_RULES } from "../houserules.ts";
import {
  ATTRIBUTES,
  CLIPS,
  ESSENCE,
  ESSENCE_TENTHS,
  KARMA,
  MAGIC,
  MENTAL,
  NAME,
  NUYEN,
  PHYSICAL,
  RECORD,
  ROUNDS,
  statusView,
} from "../panels.ts";

const found = findGames().find((g) => g.known.game.id === "shadowrun");

test("the module is the catalogue line with two Tweaks, off unless chosen", () => {
  assert.equal(game.id, shadowrun.id);
  assert.equal(game.title, shadowrun.title);
  assert.deepEqual(
    HOUSE_RULES.map((r) => r.id),
    ["walking", "debug-menu"],
  );
  assert.ok(patchValid(FAST_WALK, 0x200000));
  assert.ok(patchValid(DEBUG_MENU, 0x200000));
});

test("the patch fits a ROM in the library", { skip: !found && "no ROM" }, () => {
  assert.ok(patchFits(new Uint8Array(readFileSync(found!.path)), DEBUG_MENU));
});

test("the status is read from the record; a blank name means no game yet", () => {
  const ram = new Uint8Array(0x10000);
  assert.equal(statusView(ram), null);
  const name = " Tester   ";
  for (let k = 0; k < 10; k++) ram[RECORD + NAME + k] = name.charCodeAt(k);
  ram[RECORD + PHYSICAL] = 7;
  ram[RECORD + MENTAL] = 10;
  ram[RECORD + ESSENCE] = 5;
  ram[RECORD + ESSENCE_TENTHS] = 9;
  ram[RECORD + KARMA] = 12;
  ram[RECORD + ROUNDS] = 11;
  ram[RECORD + CLIPS] = 10;
  ram[RECORD + MAGIC] = 0;
  ram.set([4, 3, 4, 1, 2, 4], RECORD + ATTRIBUTES);
  ram.set([0x00, 0x03, 0xd0, 0x90], NUYEN);
  assert.deepEqual(statusView(ram), {
    name: "Tester",
    physical: 7,
    mental: 10,
    essenceTenths: 59,
    karma: 12,
    nuyen: 250000,
    rounds: 11,
    clips: 10,
    magic: 0,
    attributes: [4, 3, 4, 1, 2, 4],
  });
});

function run(machine: Genesis, steps: [number, string][]): void {
  for (const [frames, button] of steps) {
    const mask = button ? buttonMask(button) : 0;
    for (let i = 0; i < frames; i++) {
      machine.setButtons(0, mask);
      machine.runFrame();
    }
  }
}

test("with the Tweak on the game boots as the plain ROM does; a new game's character shows on the panel", {
  skip: found ? false : "no ROM found",
  timeout: 240000,
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const toMenu: [number, string][] = [
    [1500, ""],
    [4, "Start"],
    [404, ""],
    [4, "Start"],
    [404, ""],
  ];
  const vram = (m: Genesis) => createHash("md5").update(m.vdp.vram).digest("hex");
  const plain = new Genesis(rom.slice(), { render: false, sound: false });
  run(plain, toMenu);
  const patched = new Genesis(rom.slice(), { render: false, sound: false });
  assert.equal(patched.applyPatch(DEBUG_MENU), "done");
  run(patched, toMenu);
  assert.equal(vram(patched), vram(plain), "the New Game / Load Game menu, drawn the same");
  run(patched, [
    [4, "A"],
    [42, ""],
    [4, "A"],
    [42, ""],
  ]);
  const s = statusView(patched.ram);
  assert.ok(s);
  assert.equal(s.name, "Joshua");
  assert.deepEqual([s.physical, s.mental, s.essenceTenths, s.karma, s.nuyen], [10, 10, 59, 0, 0]);
  assert.deepEqual(s.attributes, [4, 3, 4, 1, 2, 4]);
});

const street = stateFile("sr_o2.state");
test("the same 48 frames left toward the Jump House go 90 pixels normally and 120 at Fast, with no debug flag", {
  skip: !found || !street,
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const plain = startAt(rom, street!);
  const fast = startAt(rom, street!);
  assert.ok(patchFits(rom, FAST_WALK));
  assert.equal(fast.applyPatch(FAST_WALK), "done");
  const start = playerAt(plain.ram);
  run(plain, [[48, "Left"]]);
  run(fast, [[48, "Left"]]);
  assert.deepEqual(playerAt(plain.ram), { x: start.x - 90, y: start.y });
  assert.deepEqual(playerAt(fast.ram), { x: start.x - 120, y: start.y });
  assert.equal(fast.ram[0xe168], 0);
  assert.equal(fast.removePatch(FAST_WALK.id), "done");
  assert.deepEqual(fast.rom, plain.rom);
  // Replay the same clear stretch. Further west the route bends around a blocker.
  fast.restore(startAt(rom, street!).snapshot());
  const before = playerAt(fast.ram);
  run(fast, [[16, "Left"]]);
  assert.deepEqual(playerAt(fast.ram), { x: before.x - 30, y: before.y });
});
