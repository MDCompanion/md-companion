// Recheck local copies after changing the renderer or adding a region.
// node packages/games/crusader-of-centy/tools/copies.ts <folder> [--play | --states <directory>]
// --play replays from power on. --states reads the matching local town fixtures.
// Battery saves stay in memory; nothing is written to disk.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, type MachineState } from "../../../machine/src/genesis.ts";
import { versionRegister } from "../../../machine/src/game.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { drawWide } from "../../../wideview/render.ts";
import { cartridgeImage } from "../../romfile.ts";
import { classify } from "../../copies.ts";
import { game } from "../module.ts";
import { inTown, visit, files, press, saveGame } from "../test/visit.ts";

const [dir, mode, states] = process.argv.slice(2);
if (!dir || (mode && !["--play", "--states"].includes(mode)) || (mode === "--states" && !states))
  throw Error("Give a folder of cartridge images, optionally --play or --states followed by a fixture directory.");
let count = 0,
  wide = 0,
  verified = 0;
for (const name of readdirSync(dir).filter((n) => /\.(gen|md|bin|smd|68k)$/i.test(n))) {
  count++;
  const rom = cartridgeImage(new Uint8Array(readFileSync(join(dir, name))));
  const result = classify(rom);
  if (!result.ok || result.copy.id !== game.id || !result.copy.extras) {
    console.log("No extras", name);
    continue;
  }
  const { identity } = result.copy;
  if (identity.support === "supported") verified++;
  const version = versionRegister(game.region!(rom));
  if (mode) {
    const m = new Genesis(rom, { version, sound: true, battery: true });
    if (mode === "--states") m.restore(decodeState(new Uint8Array(readFileSync(join(states, identity.crc32 + ".state")))) as MachineState);
    else visit(m);
    assert.ok(inTown(m), name + " did not enter town");
    const scene = m.snapshot();
    const before = m.battery!.slice();
    const writes = m.batteryWrites;
    saveGame(m);
    assert.equal(m.batteryWrites - writes, 256, name);
    assert.notDeepEqual(m.battery, before, name);
    const fresh = new Genesis(rom, { version, sound: true, battery: m.battery!.slice() });
    files(fresh);
    press(fresh, "C", 1, 165);
    if (!inTown(fresh)) press(fresh, "C", 1, 180);
    assert.ok(inTown(fresh), name + " did not continue outside");
    const view = new Genesis(rom, { version, sound: true, battery: true, render: drawWide });
    view.restore(scene);
    const rules = game.wideView!(view)!;
    rules.viewWidth = 448;
    rules.viewHeight = 224;
    rules.panelsAtEdges = true;
    for (let i = 0; i < 60; i++) {
      rules.beforeFrame();
      view.runFrame();
    }
    assert.equal(view.renderer!.outWidth, 448, name);
    assert.ok(
      view.renderer!.pixels.subarray(0, 448 * 224).some((p, i) => i % 448 < 64 && !!(p & 0xffffff)),
      name,
    );
  }
  wide++;
  console.log(identity.crc32, identity.version, game.region!(rom), mode ? "town, save, reload and wide passed" : "recognised");
}
console.log({ count, wide, verified, compatible: wide - verified, other: count - wide });
