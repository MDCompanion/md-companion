import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { Genesis, type MachineState } from "../../../machine/src/genesis.ts";
import { versionRegister } from "../../../machine/src/game.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { localPath, MAIN } from "../../shared/localdata.ts";
import { cartridgeImage } from "../../romfile.ts";
import { contrast } from "../../shared/gamestyle.ts";
import { region, identify } from "../builds.ts";
import { openCompanion, party, comboTable, empty } from "../animals.ts";
import { menuStyle, watch } from "../gamestyle.ts";
import { press } from "./visit.ts";

// Mock observer input only. No machine or game memory involved.
function sample(a: number, b: number, cursor = 0, slot = -1) {
  const r = new Uint8Array(65536),
    v = new DataView(r.buffer);
  v.setUint16(0xfe60, 8);
  v.setUint16(0xac00, cursor ? 0 : 1);
  v.setUint16(0xfe76, 1);
  v.setUint32(
    0xfe6e,
    [6, 7, 8, 10].filter((id) => id !== a && id !== b).reduce((n, id) => n | (1 << id), 7),
  );
  v.setUint16(0xfe72, a);
  v.setUint16(0xfe74, b);
  v.setUint16(0xb648, cursor);
  v.setUint16(0xb646, Number(slot >= 0));
  v.setUint16(0xb64e, slot);
  return r;
}
test("show only tried combinations still in this party and narrow by the slot being replaced", () => {
  const rom = new Uint8Array(0x32700),
    t = rom.subarray(0x32538);
  for (const [i, j, n] of [
    [1, 2, 1],
    [2, 5, 4],
    [10, 15, 13],
    [2, 3, 2],
  ])
    t[i * 16 + j] = t[j * 16 + i] = n;
  const logic = openCompanion({ rom, kept: {}, keep() {} });
  const event = (kind: string, animals = "1") => logic.event!({ kind, fields: { animals }, frame: 0, data: new Uint8Array(0) });
  assert.deepEqual(logic.observe(new Uint8Array(65536)), empty);
  logic.observe(sample(7, 10), 8);
  assert.equal(logic.observe(sample(7, 10), 10).current?.action, "Run at triple speed");
  event("panel_refresh");
  assert.deepEqual(logic.observe(sample(7, 10, 8), 11).choices, []);
  assert.equal(logic.observe(sample(7, 8), 11).current?.action, "");
  assert.deepEqual(logic.observe(sample(7, 10, 8), 11).choices, []);
  event("panel_refresh", "0");
  logic.observe(sample(7, 8), 11);
  logic.observe(sample(7, 8), 12);
  event("panel_refresh");
  assert.equal(logic.observe(sample(7, 10, 8, 1), 13).choices[0]?.action, "Stronger fire throw");
  assert.deepEqual(logic.observe(sample(7, 10, 8, 0), 14).choices, []);
  assert.deepEqual(logic.observe(sample(7, 10), 7).choices, []);
  logic.observe(sample(7, 8), 8);
  logic.observe(sample(7, 8), 9);
  event("jump");
  assert.deepEqual(logic.observe(sample(7, 10), 10).choices, []);
  logic.observe(sample(7, 8));
  logic.observe(sample(7, 8));
  assert.ok(logic.observe(sample(7, 10)).choices.length);
  const lost = sample(7, 10);
  lost[0xfe70] &= ~1;
  assert.deepEqual(logic.observe(lost).choices, []);
  assert.deepEqual(logic.observe(sample(7, 10)).choices, []);
  for (const [a, b] of [
    [7, 8],
    [8, 10],
    [6, 7],
    [7, 10],
  ]) {
    logic.observe(sample(a, b));
    logic.observe(sample(a, b));
  }
  assert.equal(logic.observe(sample(7, 10)).choices.length, 2);
  event("panel_refresh");
  assert.equal(logic.observe(sample(7, 10, 8)).choices.length, 2);
  assert.equal(logic.observe(sample(7, 10, 8, 0)).choices[0].action, "Throw fire and Run faster");
});
test("the combo font must contain all capitals with no unexpected ink", () => {
  const vram = new Uint8Array(65536),
    cram = new Uint16Array(64);
  const v = new DataView(vram.buffer);
  v.setUint16(0x2a80, 0xc0c2);
  v.setUint16(0x2d00, 0xc0d3);
  cram[46] = 0x442;
  cram[47] = 0xeee;
  vram.fill(0xef, 0x41 * 32, 0x5b * 32);
  assert.ok(menuStyle(vram, cram));
  vram[0x42 * 32] = 0;
  assert.equal(menuStyle(vram, cram), null);
});
test("Moa gives no implied upgrade for a plain pairing", () => {
  const rom = new Uint8Array(0x32700),
    t = rom.subarray(0x32538);
  t[18] = t[33] = 1;
  t[37] = t[82] = 4;
  t[175] = t[250] = 13;
  const logic = openCompanion({ rom, kept: {}, keep() {} });
  logic.observe(sample(7, 11));
  assert.equal(logic.observe(sample(7, 11)).current?.action, "Ride over hazards");
});
const dir = join(MAIN, "genesis-roms", "Crusader of Centy");
test("cartridge table, slot cursor and living menu theme on every available town fixture", { skip: !existsSync(dir) }, () => {
  let n = 0;
  for (const file of readdirSync(dir).filter((f) => /\.(gen|md|bin|smd)$/i.test(f))) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(join(dir, file))));
    const id = identify(rom);
    if (id.support === "not-this-game") continue;
    const t = comboTable(rom);
    assert.ok(t, id.crc32);
    assert.equal(t[35], 2);
    assert.equal(t[53], 0);
    const path = process.env.CENTY_TOWN
      ? join(process.env.CENTY_TOWN, id.crc32 + ".state")
      : localPath("states/crusader-of-centy/town-" + id.crc32 + ".state");
    if (!existsSync(path)) continue;
    const m = new Genesis(rom, { version: versionRegister(region(rom)) });
    m.restore(decodeState(new Uint8Array(readFileSync(path))) as MachineState);
    assert.deepEqual(party(m.ram)?.ids, []);
    const events: string[] = [];
    const watcher = watch(m, {
      push(kind) {
        events.push(kind);
      },
    });
    for (let i = 0; i < 190; i++) {
      press(m, "");
      watcher.afterFrame();
    }
    assert.ok(events.includes("game_style"), id.crc32);
    assert.ok(m.ram[0xac01]);
    press(m, "Start", 1, 100);
    const style = menuStyle(m.vdp.vram, m.vdp.cram);
    assert.ok(style, id.crc32);
    assert.ok(contrast(style.back, style.text) > 4.5);
    assert.equal(party(m.ram)?.cursor, 0);
    press(m, "Right", 1, 20);
    assert.equal(party(m.ram)?.cursor, 1);
    n++;
  }
  console.log("Opening menus checked", n);
});
