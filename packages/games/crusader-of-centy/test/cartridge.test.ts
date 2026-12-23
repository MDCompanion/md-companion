import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { MAIN, localPath } from "../../shared/localdata.ts";
import { cartridgeImage } from "../../romfile.ts";
import { identify, region, FACTS } from "../builds.ts";
import { classify } from "../../copies.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { Genesis, type MachineState } from "../../../machine/src/genesis.ts";
import { versionRegister } from "../../../machine/src/game.ts";
import { drawWide } from "../../../wideview/render.ts";
import { game } from "../module.ts";
import { saveGame, inTown, files, press } from "./visit.ts";

const dir = join(MAIN, "genesis-roms", "Crusader of Centy");
const copies = existsSync(dir)
  ? readdirSync(dir)
      .filter((n) => /\.(gen|md|bin|smd)$/i.test(n))
      .map((n) => join(dir, n))
  : [];
const read = (p: string) => cartridgeImage(new Uint8Array(readFileSync(p)));
const found = copies.map((p) => ({ p, id: identify(read(p)) })).filter((c) => c.id.support !== "not-this-game");
test("all measured cartridge programs are distinct and the known releases use the right console", () => {
  assert.equal(new Set(FACTS.builds!.map((b) => b.core)).size, 15);
  assert.equal(Object.keys(FACTS.verified).length, 6);
});
test("known headers and translations survive renaming, changed code and incorrect battery mapping do not get extras", {
  skip: !found.length,
}, () => {
  for (const { p, id } of found) {
    const rom = read(p),
      copy = classify(rom);
    assert.ok(copy.ok && copy.copy.id === game.id && copy.copy.extras, id.crc32);
    assert.ok(region(rom));
    if (id.support !== "supported") continue;
    const header = Buffer.from(rom);
    header[0x120] ^= 1;
    const before = Buffer.from(header);
    assert.equal(identify(header).support, "known-unverified");
    assert.equal(region(header), region(rom));
    assert.deepEqual(header, before);
    header[0x1b0] = 0;
    assert.equal(identify(header).support, "not-this-game");
    rom[0x204] ^= 1;
    assert.equal(identify(rom).support, "not-this-game");
  }
});
for (const { id, p } of found
  .filter((c) => c.id.version === "US" || c.id.version === "Europe")
  .filter((c) => c.id.support === "supported")) {
  const path = localPath("states/crusader-of-centy/town-" + id.crc32 + ".state");
  test(id.version + " status sprites move as a group and the display option restores the middle", { skip: !existsSync(path) }, () => {
    const rom = read(p);
    const m = new Genesis(rom, { version: versionRegister(region(rom)), render: drawWide, sound: true, battery: true });
    m.restore(decodeState(new Uint8Array(readFileSync(path))) as MachineState);
    const v = game.wideView!(m)!;
    v.viewWidth = 448;
    v.viewHeight = 224;
    const draw = (edges: boolean, n: number) => {
      v.panelsAtEdges = edges;
      for (let i = 0; i < n; i++) {
        v.beforeFrame();
        m.runFrame();
      }
      const renderer = m.renderer!;
      assert.equal(renderer.outWidth, 448);
      return renderer.pixels.slice();
    };
    const start = m.snapshot();
    const left = draw(true, 56);
    const end = m.ram.slice();
    m.restore(start);
    const normal = draw(false, 56);
    assert.deepEqual(m.ram, end);
    const changes = [0, 0, 0, 0];
    for (let i = 0; i < 448 * 224; i++)
      if (normal[i] !== left[i]) {
        const x = i % 448;
        assert.ok(i < 448 * 36);
        if (x < 64) changes[0]++;
        else if (x <= 176) changes[1]++;
        else if (x < 300) changes[2]++;
        else changes[3]++;
      }
    assert.ok(changes.every((n) => n > 0));
  });
  test(id.version + " town save continues outside on another machine", { skip: !existsSync(path) }, () => {
    const rom = read(p),
      version = versionRegister(region(rom));
    const m = new Genesis(rom, { version, sound: true, battery: true });
    m.restore(decodeState(new Uint8Array(readFileSync(path))) as MachineState);
    assert.ok(inTown(m));
    const before = m.battery!.slice();
    saveGame(m);
    assert.notDeepEqual(m.battery, before);
    const r = new Genesis(rom, { version, sound: true, battery: m.battery!.slice() });
    files(r);
    press(r, "C", 1, 165);
    if (!inTown(r)) press(r, "C", 1, 180);
    assert.ok(inTown(r));
  });
}
