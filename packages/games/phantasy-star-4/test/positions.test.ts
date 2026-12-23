// Each button script in scripts/ still reaches its test positions from power-on.
// Needs a ROM in the library (local/config.json); skipped without it. To keep `npm test` short, it
// replays only the shortest script; `node packages/games/phantasy-star-4/tools/sweep.ts` replays all.

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadRom, readScript, replay, scriptNames } from "../tools/sweep.ts";

const rom = loadRom();
const names = scriptNames();

test("every script has positions with frames, structure words and hashes", () => {
  assert.ok(names.length > 0, "no scripts in scripts/");
  for (const name of names) {
    const { script, positions } = readScript(name);
    assert.ok(positions.length > 0, `${name}: no positions`);
    for (const p of positions) {
      assert.ok(p.frame <= script.frames, `${name}/${p.name}: past the end of the script`);
      assert.match(p.ram ?? "", /^[0-9a-f]{64}$/, `${name}/${p.name}: no work-RAM hash`);
      assert.match(p.vram ?? "", /^[0-9a-f]{64}$/, `${name}/${p.name}: no video-memory hash`);
    }
  }
});

const shortest = names.map((name) => ({ name, frames: readScript(name).script.frames })).sort((a, b) => a.frames - b.frames)[0];

test(`the shortest script (${shortest?.name ?? "none"}) reaches each of its positions from power-on (only it, to keep the run short; tools/sweep.ts checks all)`, {
  skip: rom ? false : "no ROM: local/config.json or the ROM it names is absent",
}, () => {
  const { script, positions } = readScript(shortest.name);
  const checked = replay(rom!, script, positions);
  assert.equal(checked.length, positions.length);
  for (const c of checked) assert.ok(c.equal, `${shortest.name}/${c.name} at frame ${c.frame} differs`);
});
