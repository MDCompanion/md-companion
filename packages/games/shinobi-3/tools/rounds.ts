// Replay the next route step from the previous saved entrance, with sound.
import assert from "node:assert/strict";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { decodeState, encodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { run } from "../bot/play.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { bands, wideView } from "../wideview.ts";
import { u16, u32 } from "../../shared/bytes.ts";
import { horseback, lift, toHorse, toLift } from "../bot/rounds.ts";
import { status, follow } from "../status.ts";

const dir = process.argv[2];
if (!dir) throw Error("Supply the folder containing samurai.state");
const rom = readFileSync(findGames().find((g) => g.known.game.id === game.id)!.path);
const m = new Genesis(rom, { sound: true, render: drawWide, cartridge: readCartridge(rom, game.cartridge) });
m.restore(decodeState(readFileSync(join(dir, "samurai.state"))) as ReturnType<typeof m.snapshot>);
assert.equal(m.frame, 21751);
for (const buttons of toHorse()) run(m, 1, buttons);
assert.equal(m.frame, 24471);
assert.deepEqual(status(m.ram), { round: 2, health: 16, max: 16, lives: 0, magic: 1, stars: 10 });
console.log(m.frame, status(m.ram));

function save(name: string, note: string) {
  if (!process.argv.includes("--save")) return;
  const path = join(dir, name + ".state");
  const bytes = encodeState(m.snapshot());
  if (existsSync(path)) {
    assert.ok(readFileSync(path).equals(bytes), name + " already exists and differs");
    return;
  }
  writeFileSync(path, bytes, { flag: "wx" });
  appendFileSync(join(dir, "README.md"), "\n- " + name + ".state — " + note + " (frame " + m.frame + ", sound on, no Tweaks).\n");
}
save("round-two", "Round two on horseback after the samurai, full health, no spare lives");
const view = wideView(m),
  renderer = wideRenderer(m)!,
  read = follow();
view.viewWidth = 640;
const cells = Buffer.from(m.vdp.vram.slice(0xc000));
let steady = 0;
function check(step: number, route: Generator<string>) {
  let wide = 0,
    drops = 0,
    frames = 0;
  for (const buttons of route) {
    view.beforeFrame();
    run(m, 1, buttons);
    const v = read(m.ram, m.frame);
    if (m.frame <= 32471) {
      assert.ok(bands(m), "scroll at " + m.frame);
      assert.ok(cells.equals(m.vdp.vram.subarray(0xc000)), "plane change at " + m.frame);
      steady++;
    }
    if (renderer.outWidth === 464) wide++;
    if (v.stats && u32(m.ram, 0x5ec2) === 0xff412e) {
      assert.equal(v.stats.round, 2);
      assert.ok(v.camera && v.trail.length, "missing position at " + m.frame);
      frames++;
      if (v.trail.at(-1)?.hit && v.trail.at(-1) !== last) drops++;
      last = v.trail.at(-1);
    }
    if (!v.camera) assert.equal(v.trail.length, 0);
    if (m.frame === 29451) {
      assert.equal(v.stats?.health, 16);
      assert.equal(v.camera?.x, 1409);
      save("golden-ninja", "Round two, mounted guard fight begins at the right edge, full health and no shuriken");
    }
    if (v.stats?.health === 0) break;
  }
  assert.ok(frames > 0 && drops > 0);
  console.log({ step, frame: m.frame, frames, wide, drops, health: status(m.ram)?.health, x: u16(m.ram, 0x414e), y: u16(m.ram, 0x4152) });
}
let last: ReturnType<typeof read>["trail"][number] | undefined;
check(7, horseback());
console.log({ steady });
assert.equal(m.ram[0x37a8], 1);
assert.equal(status(m.ram)?.health, 7);
check(8, toLift());
assert.equal(m.ram[0x37aa], 1);
assert.equal(status(m.ram)?.health, 2);
check(9, lift());
