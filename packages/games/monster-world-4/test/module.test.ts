import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import { Genesis, type MachineState } from "../../../machine/src/genesis.ts";
import { versionRegister } from "../../../machine/src/game.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { GAMES, gameFor } from "../../index.ts";
import { rank } from "../../identify.ts";
import { MAIN, localPath } from "../../shared/localdata.ts";
import { game } from "../module.ts";
import { pagePanels } from "../pagepanels.ts";
import { observer } from "../panels.ts";
import { inventory } from "../status.ts";
import { u16, u32 } from "../../shared/bytes.ts";

const dir = join(MAIN, "genesis-roms", "Monster World IV");
const copies = existsSync(dir)
  ? readdirSync(dir)
      .filter((name) => /\.(gen|md|bin)$/i.test(name))
      .map((name) => {
        const rom = new Uint8Array(readFileSync(join(dir, name)));
        const identity = game.identify(rom);
        return { rom, identity, version: identity.version };
      })
  : [];

function memory(): PanelStore {
  const records = new Map<string, Uint8Array>();
  return {
    async get(k) {
      return records.get(k) ?? null;
    },
    async set(k, v) {
      records.set(k, v);
    },
    async keys(prefix) {
      return [...records.keys()].filter((k) => k.startsWith(prefix));
    },
  };
}

test("one registered module, three panels and no map, inventory or goals at power on", async () => {
  assert.equal(GAMES.find((g) => g.game === game)?.pagePanels, pagePanels);
  assert.deepEqual(
    pagePanels.panels.map((p) => p.id),
    ["map", "inventory", "goals"],
  );
  assert.equal(game.identify(new Uint8Array(0x200000)).support, "not-this-game");
  const o = await observer(memory());
  o.take(0, new Uint8Array(65536), []);
  assert.deepEqual(o.views(), { map: null, bag: null, goals: null });
});

test("recognises the local Japanese, translated and reissued cartridges by contents", { skip: !copies.length }, (t) => {
  const hashes = new Set<string>();
  for (const { rom, identity } of copies) {
    assert.equal(gameFor(rom).known.game, game);
    assert.equal(identity.support, "supported");
    if (!hashes.has(identity.sha1)) {
      const m = new Genesis(rom, { sound: true, version: versionRegister(game.region?.(rom)) });
      m.onExec(0x31a2, () => assert.fail(`Region refusal on ${identity.version}`));
      play(m, 0, 440);
      assert.ok(
        m.vdp.cram.some((c) => c !== 0),
        identity.version ?? "unlit title",
      );
    }
    hashes.add(identity.sha1);
    if (identity.version === "Official English (Genesis Mini)") assert.equal(rank(identity, game.region?.(rom)), 2);
  }
  t.diagnostic(`${copies.length} copies, ${hashes.size} distinct hashes`);
});

function restore(rom: Uint8Array, file: string) {
  const m = new Genesis(rom, { sound: true, version: versionRegister(game.region?.(rom)) });
  m.restore(decodeState(new Uint8Array(readFileSync(file))) as MachineState);
  return m;
}
function play(m: Genesis, buttons: number, frames: number) {
  m.setButtons(0, buttons);
  for (let i = 0; i < frames; i++) m.runFrame();
}

const mini = "Official English (Genesis Mini)";
for (const [name, version] of [
  ["village-japan", "Japan"],
  ["village-fan", "Fan English 1.02"],
  ["village-mini", mini],
]) {
  const file = localPath(`states/monster-world-4/${name}.state`);
  const copy = copies.find((c) => c.version === version);
  test(`${version}: ground follows the camera, the door separates rooms, marks survive reopening`, {
    skip: !copy || !existsSync(file),
  }, async () => {
    const rom = copy!.rom;
    assert.equal(versionRegister(game.region?.(rom)), version === mini ? 0xa0 : 0x20);
    const m = restore(rom, file);
    const store = memory();
    const o = await observer(store, () => 0);
    const take = () => {
      o.take(0, m.ram, []);
      o.take(1, m.ram, []);
      return o.views();
    };
    const { map, bag } = take();
    assert.deepEqual(bag, {
      hearts: 3,
      capacity: 3,
      red: 3,
      blue: 0,
      drops: 0,
      gold: 0,
      sword: "Starter",
      shield: "Basic",
      armor: "Traveller",
      medicine: false,
      carried: [],
    });
    assert.equal(map?.name, "Estafan Village");
    assert.equal(map?.x, 25);
    assert.equal(map?.cells.replaceAll(" ", "").length, 17 * 13);
    assert.equal(map?.cells[7 * 128], "#");
    assert.equal(map?.cells[24], " ");
    play(m, 8, 172);
    play(m, 0, 12);
    const street = take().map!;
    assert.equal(street.x, 371);
    assert.equal(street.left, 243);
    assert.equal(street.cells[7 * 128], "#");
    assert.notEqual(street.cells[24], " ");
    play(m, 1, 8);
    play(m, 0, 165);
    const house = take().map!;
    assert.equal(house.name, "Asha’s house");
    assert.equal(house.x, street.x);
    assert.equal(house.cells[7 * 128], " ");
    assert.notEqual(house.cells, street.cells);
    o.close?.();
    const reopened = await observer(store);
    reopened.take(2, restore(rom, file).ram, []);
    assert.equal(reopened.views().map?.cells, street.cells);
  });
}

const official = copies.find((c) => c.version === mini);
const drops = localPath("states/monster-world-4/grandmother.state");
const menu = localPath("states/monster-world-4/crystal-menu.state");
test("the title demonstration never adds ground to the record", { skip: !official }, async () => {
  const m = new Genesis(official!.rom, { sound: true });
  const store = memory();
  const o = await observer(store);
  play(m, 0, 1050);
  assert.ok(u16(m.ram, 0xda74) > 0);
  // Even the title demo has a real inventory. Cross-check the reader against
  // the separate figures drawn above it before checking that the panels hide it.
  const demo = inventory(m.ram)!;
  assert.equal(demo.gold, 765);
  assert.equal(demo.gold, u32(m.ram, 0xda8c));
  assert.equal(demo.drops, u16(m.ram, 0xda8a));
  assert.equal(demo.hearts, m.ram[0xda84] + m.ram[0xda86]);
  assert.equal(demo.capacity, m.ram[0xda85] + m.ram[0xda87]);
  assert.deepEqual([demo.red, demo.blue, demo.sword, demo.armor], [5, 2, "Khan", "Warrior"]);
  o.take(1050, m.ram, []);
  play(m, 0, 5);
  o.take(1055, m.ram, []);
  assert.equal(o.views().map, null);
  assert.equal(o.views().bag, null);
  assert.deepEqual(await store.keys(""), []);
});
test("from Grandmother to the crystal, compare the live item screen and a restored menu", {
  skip: !official || !existsSync(drops) || !existsSync(menu),
}, async () => {
  const rom = official!.rom;
  const m = restore(rom, drops);
  const o = await observer(memory());
  o.take(0, m.ram, []);
  assert.equal(o.views().map?.name, "Grandmother’s room");
  assert.equal(o.views().bag?.drops, 5);
  assert.equal(o.views().bag?.medicine, true);
  assert.deepEqual(o.views().bag?.carried, []);
  play(m, 4, 104);
  play(m, 0, 12);
  play(m, 2, 8);
  play(m, 0, 180);
  play(m, 4, 136);
  play(m, 0, 16);
  play(m, 1, 6);
  play(m, 0, 80);
  for (let n = 0; n < 8; n++) {
    play(m, 32, 5);
    play(m, 0, 65);
  }
  play(m, 128, 5);
  play(m, 0, 80);
  for (const state of [m, restore(rom, menu)]) {
    o.take(1, state.ram, []);
    assert.equal(o.views().map?.name, "Asha’s house");
    assert.deepEqual(o.views().bag?.carried, ["Crystal of courage"]);
    assert.equal(o.views().bag?.medicine, true);
    assert.equal(o.views().bag?.drops, 5);
    assert.deepEqual([...state.ram.slice(0xdadc, 0xdae1)], [0, 8, 16, 254, 28]);
    assert.deepEqual(state.ram.slice(0xdae6, 0xdaf0), state.ram.slice(0xde1a, 0xde24));
  }
});
