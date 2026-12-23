// A saved house.<id> choice still switches that tweak. The menu says Tweaks; the key does not change.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Genesis } from "../../machine/src/genesis.ts";
import { houseSettingOn, loadedHouseValue, readOutcome, settledPrompt, tweakPrompt, tweakRows } from "../player.ts";
import { houseRules as ps2Rules } from "../../games/phantasy-star-2/houserules.ts";
import { houseRules as ps4Rules } from "../../games/phantasy-star-4/houserules.ts";

test("a stored house.<id> setting still turns that tweak on", () => {
  const rom = new Uint8Array(0x800);
  rom[0x200] = 0x4e;
  const patch = { id: "encounters", edits: [{ at: 0x200, expect: [0x4e], put: [0x60] }] };
  const on = { "house.encounters": "on" };
  const off = { "house.encounters": "off" };
  assert.equal(houseSettingOn(on, "encounters"), true);
  assert.equal(houseSettingOn(off, "encounters"), false);
  assert.equal(houseSettingOn({}, "encounters"), false);
  const machine = new Genesis(rom);
  assert.equal(machine.hasPatch(patch.id), false);
  if (houseSettingOn(on, "encounters")) assert.equal(machine.applyPatch(patch), "done");
  assert.equal(machine.hasPatch(patch.id), true);
  assert.equal(machine.rom[0x200], 0x60);
  if (!houseSettingOn(off, "encounters")) assert.equal(machine.removePatch(patch.id), "done");
  assert.equal(machine.hasPatch(patch.id), false);
  assert.equal(machine.rom[0x200], 0x4e);
});

const allowed = ["off", "on", "two-thirds", "half", "third"];

test("loading a saved Half, or Half from the address, asks nothing", () => {
  assert.equal(loadedHouseValue(null, "half", allowed), "half");
  assert.equal(loadedHouseValue("half", "off", allowed), "half");
  assert.equal(loadedHouseValue(null, null, allowed), "off");
  assert.equal(loadedHouseValue("nope", null, allowed), "off");
});

test("picking Half then Yes sets rewards to x2, and No leaves rewards", () => {
  for (const rules of [ps2Rules, ps4Rules]) {
    const before = { "house.encounters": "off", "house.rewards": "off" };
    const prompt = tweakPrompt(rules, { ...before, "house.encounters": "half" }, "house.encounters", "half");
    assert.equal(prompt?.title, "Also set Battle rewards to x2? (recommended)");
    assert.equal(prompt?.key, "house.rewards");
    assert.equal(prompt?.value, "on");
    const yes = { ...before, "house.encounters": "half", [prompt!.key]: prompt!.value };
    assert.equal(yes["house.rewards"], "on");
    const no = { ...before, "house.encounters": "half" };
    assert.equal(no["house.rewards"], "off");
    assert.equal(tweakPrompt(rules, { "house.encounters": "half", "house.rewards": "on" }, "house.encounters", "half"), null);
  }
});

test("leaving the row at Half asks once about x2; steps, a return to Normal, and rewards already at x2 ask nothing", () => {
  for (const rules of [ps2Rules, ps4Rules]) {
    const order = tweakRows(rules)
      .find((row) => row.id === "house.encounters")!
      .choices.map((choice) => choice.value);
    // Half is the fourth choice. From Normal that is three steps: Off, Two thirds, then Half.
    assert.deepEqual(order.slice(0, 4), ["off", "on", "two-thirds", "half"]);
    const arrived = { key: "house.encounters", value: "off" };
    let settings = { "house.encounters": "off", "house.rewards": "off" };
    for (const value of ["on", "two-thirds", "half"]) {
      settings = { ...settings, "house.encounters": value };
      assert.equal(settledPrompt(rules, settings, null), null);
    }
    const prompt = settledPrompt(rules, settings, arrived);
    assert.equal(prompt?.title, "Also set Battle rewards to x2? (recommended)");
    assert.equal(prompt?.value, "on");
    assert.equal(settledPrompt(rules, settings, null), null);
    // Back leaves the page, and closing the menu, with the same one question.
    assert.equal(settledPrompt(rules, settings, arrived)?.title, "Also set Battle rewards to x2? (recommended)");
    settings = { ...settings, "house.encounters": "off" };
    assert.equal(settledPrompt(rules, settings, arrived), null);
    assert.equal(settledPrompt(rules, { "house.encounters": "half", "house.rewards": "on" }, arrived), null);
    assert.equal(settledPrompt(rules, { "house.rewards": "on" }, { key: "house.rewards", value: "on" }), null);
  }
});

test("Two thirds recommends x1.5 and A third recommends x3, and Off and Normal ask nothing", () => {
  for (const rules of [ps2Rules, ps4Rules]) {
    const settings = { "house.encounters": "off", "house.rewards": "off" };
    assert.equal(tweakPrompt(rules, settings, "house.encounters", "two-thirds")?.value, "x1.5");
    assert.equal(tweakPrompt(rules, settings, "house.encounters", "two-thirds")?.title, "Also set Battle rewards to x1.5? (recommended)");
    assert.equal(tweakPrompt(rules, settings, "house.encounters", "third")?.value, "x3");
    assert.equal(tweakPrompt(rules, settings, "house.encounters", "third")?.title, "Also set Battle rewards to x3? (recommended)");
    assert.equal(tweakPrompt(rules, settings, "house.encounters", "on"), null);
    assert.equal(tweakPrompt(rules, settings, "house.encounters", "off"), null);
    assert.equal(tweakPrompt(rules, { ...settings, "house.rewards": "x1.5" }, "house.encounters", "two-thirds"), null);
  }
});

test("a save that could not be read is told apart from one that was never made", () => {
  assert.equal(readOutcome(200), "bytes");
  assert.equal(readOutcome(204), "none", "nothing saved yet");
  assert.equal(readOutcome(404), "none", "no ROM");
  for (const status of [400, 403, 409, 413, 500, 503]) assert.equal(readOutcome(status), "failed", String(status));
});
