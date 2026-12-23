// Dune's Credits Tweak as the player applies it: the player's own `tweakPatches` with the game's
// Tweaks, called before every frame on a game loaded from the saved state at the start of mission 1
// (patches are not part of saved states). The yard's first item (a slab) is started with B: with the
// Tweak on no credit is taken; turned off part way, the patch comes off and the rest is paid for, as
// on the plain game. Skipped without a ROM or the saved state.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { localPath } from "../../shared/localdata.ts";
import { tweakPatches } from "../../../player/tweakpatch.ts";
import type { PlayerState } from "../../../player/state.ts";
import { game } from "../module.ts";
import { u32 } from "../../shared/bytes.ts";

const found = findGames().find((g) => g.known.game.id === "dune");
const STATE = join(process.env.DUNE_STATES ?? localPath("states/dune"), "mission1-start.state");
const skip = found && existsSync(STATE) ? false : "no Dune ROM or no saved state";
/** The Atreides' credits (house 1's record, +$12). */
const CREDITS = 0x4d68;

test("Credits on in the player's way: a slab costs nothing; turned off, the rest is paid", { skip }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const state = decodeState(new Uint8Array(readFileSync(STATE))) as MachineState;
  const machines = [new Genesis(rom, {}), new Genesis(rom, {})];
  const settings = [{ "house.credits": "off" }, { "house.credits": "on" }] as Record<string, string>[];
  const notes: string[] = [];
  const sync = settings.map(
    (s) =>
      tweakPatches({
        state: { rom } as PlayerState,
        settings: s,
        houseRules: game.houseRules!,
        log: (t) => notes.push(t),
        say: (t) => notes.push(t),
      }).syncHouseRules,
  );
  for (const m of machines) m.restore(state);
  const run = (frames: number, press = 0) => {
    for (let i = 0; i < frames; i++)
      machines.forEach((m, k) => {
        sync[k](m);
        m.setButtons(0, i < press ? buttonMask("B") : 0);
        m.runFrame();
      });
  };
  const start = machines.map((m) => u32(m.ram, CREDITS));
  assert.deepEqual(start, [990, 990]);
  run(50, 6); // the slab is paid in four steps about 30 frames apart, 15 credits in all
  const mid = machines.map((m) => u32(m.ram, CREDITS));
  assert.ok(mid[0] < 990, `the plain game paid: 990 to ${mid[0]}`);
  assert.equal(mid[1], 990, "nothing paid with the Tweak on");
  assert.ok(machines[1].hasPatch("credits-kept") && !machines[0].hasPatch("credits-kept"));
  settings[1]["house.credits"] = "off";
  run(100);
  assert.ok(!machines[1].hasPatch("credits-kept"), "the patch came off");
  assert.equal(u32(machines[0].ram, CREDITS), 975, "the plain game paid the whole slab");
  assert.ok(u32(machines[1].ram, CREDITS) < 990, `turned off, the rest was paid: ${u32(machines[1].ram, CREDITS)}`);
  assert.deepEqual(notes, ["tweak credits: Infinite", "tweak credits: Normal"]);
});
