// Makes five independent display positions from power-on: level 1 by buttons, 2 to 5 with the
// Starting level Tweak. Run with --page <electron executable> to check them in the standalone
// player.
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { encodeState } from "../../../machine/src/state.ts";
import { handleDevRequest } from "../../../standalone/cli/serve.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { startAt } from "../houserules.ts";
import { status } from "../status.ts";
import { OPENING } from "../buttons.ts";

export const id = "bart-vs-the-space-mutants";
export function opening(rom: Uint8Array, level: number, sound = false) {
  const m = new Genesis(new Uint8Array(rom), { sound });
  if (level !== 1) assert.equal(m.applyPatch(startAt(level)), "done");
  for (const [duration, key] of OPENING) {
    m.setButtons(0, key ? buttonMask(key) : 0);
    for (let i = 0; i < duration; i++) m.runFrame();
  }
  assert.equal(status(m.ram)?.level, level);
  return m;
}

if (import.meta.main) {
  const found = findGames().find((g) => g.known.game.id === id);
  assert.ok(found, "Bart ROM required");
  const root = resolve(import.meta.dirname, "../../../..");
  const dir = join(root, "local/states", id);
  mkdirSync(dir, { recursive: true });
  const rom = cartridgeImage(new Uint8Array(readFileSync(found.path)));
  const page = process.argv.indexOf("--page");
  if (page < 0 || !process.argv.includes("--reuse")) {
    for (let level = 1; level <= 5; level++) {
      const m = opening(rom, level, true);
      writeFileSync(join(dir, `level${level}.state`), encodeState(m.snapshot()));
      console.log(level, status(m.ram));
    }
    writeFileSync(
      join(dir, "README.md"),
      "Levels 1 to 5 at the first status bar, sound on. Level 1 is plain. Levels 2 to 5 use only Starting level at power-on. Recreate with node packages/games/bart-vs-the-space-mutants/tools/positions.ts.\n",
    );
  }
  if (page >= 0) {
    const server = createServer((req, res) =>
      handleDevRequest(req, res, { source: true, root, dir: root, index: join(root, "packages/standalone/index.html") }),
    );
    server.listen(8816, "127.0.0.1");
    await once(server, "listening");
    try {
      const app = spawn(process.argv[page + 1], [join(import.meta.dirname, "page.cjs"), found.path, dir], {
        windowsHide: true,
        stdio: "inherit",
        timeout: 150000,
      });
      const [code] = await once(app, "exit");
      assert.equal(code, 0);
    } finally {
      server.close();
    }
  }
}
