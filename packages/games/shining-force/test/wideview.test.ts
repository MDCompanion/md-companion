import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { GAMES } from "../../index.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { game } from "../module.ts";
import { ForceView } from "../wideview.ts";

test("the player registers the map reader and keeps Original by default", () => {
  assert.equal(GAMES.find((g) => g.game.id === game.id)?.game, game);
  const m = new Genesis(new Uint8Array(0x180000), { render: drawWide });
  const v = game.wideView!(m);
  assert.ok(v instanceof ForceView);
  v.beforeFrame();
  assert.equal(v.scene, "console");
});
const path = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported")?.path;
for (const name of ["start", "throne", "recruits", "gate", "battle1"]) {
  const state = localPath("states/shining-force/" + name + ".state");
  test("Fill matches plane B and keeps the console centre and work RAM at " + name, { skip: !path || !existsSync(state) }, (t) => {
    const rom = cartridgeImage(readFileSync(path!));
    const make = () => {
      const m = new Genesis(rom, { sound: true, battery: true, render: drawWide });
      m.restore(decodeState(readFileSync(state)) as MachineState);
      return m;
    };
    const plain = make(),
      m = make();
    const view = new ForceView(m);
    const r = wideRenderer(m)!;
    const p = wideRenderer(plain)!;
    view.viewWidth = 448;
    view.viewHeight = 272;
    let shown = 0,
      last = 0;
    for (let i = 0; i < 220; i++) {
      const pad = name === "start" && i >= 100 && i < 108 ? buttonMask("Right") : 0;
      for (const machine of [m, plain]) machine.setButtons(0, pad);
      view.beforeFrame();
      m.runFrame();
      plain.runFrame();
      if (!r.mapDrawn) continue;
      shown++;
      last = i;
      assert.equal(view.scene, name === "battle1" ? "battle" : "town");
      if (i % 10 !== 0) continue;
      assert.equal(r.outWidth, 448);
      for (let y = 0; y < 224; y++) {
        const start: number = (r.top + y) * r.outWidth + r.left;
        assert.deepEqual(r.pixels.subarray(start, start + 256), p.pixels.subarray(y * 256, y * 256 + 256));
      }
    }
    t.diagnostic(name + " wide frames " + shown + ", last " + last);
    assert.equal(shown, name === "battle1" ? 189 : 220);
    assert.equal(last, 219);
    assert.deepEqual(m.ram, plain.ram);
    assert.ok(r.pixels.some((c, i) => i % r.outWidth < r.left && (c & 0xffffff) !== 0));
    view.forceConsole = true;
    view.beforeFrame();
    m.runFrame();
    assert.equal(r.outWidth, 256);
  });
}
