import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { localPath } from "../../shared/localdata.ts";
import { u16 } from "../../shared/bytes.ts";
import { nextCell, useRom } from "../bot/walk.ts";
import { shopView } from "../shop.ts";

const word = (bytes: Uint8Array, at: number, v: number) => {
  bytes[at] = v >> 8;
  bytes[at + 1] = v;
};
const long = (bytes: Uint8Array, at: number, v: number) => {
  word(bytes, at, v >>> 16);
  word(bytes, at + 2, v);
};

test("shop preview replaces either hand and accounts for both slots of two-handed gear", () => {
  const ram = new Uint8Array(0x10000);
  const rom = new Uint8Array(0xc0000);
  long(rom, 0xf962, 0x12d68);
  long(rom, 0x105c8, 0x1160e);
  long(rom, 0xad7e, 0xae1c);
  // Invented records: an existing two-handed item and the new one-handed and two-handed options.
  rom.set([11, 0xc4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 100, 3, 1, 4, 2], 0x12d68 + 16);
  rom.set([12, 0xc4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 50, 2, 1, 7, 3], 0x12d68 + 32);
  rom.set([13, 0xc4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 150, 3, 1, 10, 1], 0x12d68 + 48);
  rom.set([2, 3], 0x1160e);
  ram[0xf600] = 0x10;
  word(ram, 0xf760, 5);
  word(ram, 0xde54, 0x28);
  word(ram, 0xde56, 2);
  ram[0xc021] = 1;
  ram[0xc022] = 1;
  ram[0xc038] = 0x27;
  word(ram, 0xc014, 20);
  word(ram, 0xc01c, 24);
  word(ram, 0xc01e, 12);
  long(ram, 0xc620, 100);
  const one = shopView(ram, rom)!;
  assert.equal(one.price, 50);
  assert.equal(one.affordable, true);
  assert.deepEqual(
    one.members[0].options.map((o) => [o.slot, o.replaces, o.changes.map((c) => c.after)]),
    [
      ["Right hand", ["A"], [23, 11, 20]],
      ["Left hand", ["A"], [23, 11, 20]],
    ],
  );
  ram[0xde50] = 1;
  const two = shopView(ram, rom)!;
  assert.equal(two.affordable, false);
  assert.deepEqual(
    two.members[0].options[0].changes.map((c) => c.after),
    [36, 10, 20],
  );
  word(ram, 0xde54, 0);
  assert.equal(shopView(ram, rom), null);
  word(ram, 0xde54, 0x28);
  ram[0xf600] = 0x0c;
  assert.equal(shopView(ram, rom), null);
});

const found = findGames().find((g) => g.known.game.id === "phantasy-star-2");
const state = localPath("states/phantasy-star-2/ps2_town.state");
const skip = !found || !existsSync(state) ? "needs the game cartridge and saved Paseo position" : false;

/** SPOILERS: visit Paseo's weapon and armour doors. Source: jon13doe/SEGA_ps2_disasm,
 * ps2.asm's $28864 exit list gives rectangles at (58,5) and (58,27); the actual
 * doorway quarters are (57,5) and (57,27) in the map's collision flags. The walk
 * approaches both from the south so we do not walk into the rear wall. */
function visit(y: number) {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = new Genesis(rom, { sound: false, render: false });
  m.restore(decodeState(new Uint8Array(readFileSync(state))) as MachineState);
  assert.equal(shopView(m.ram, rom), null);
  useRom(rom);
  function run(frames: number, buttons = "") {
    m.setButtons(0, buttonMask(buttons));
    for (let i = 0; i < frames; i++) m.runFrame();
  }
  const pos = () => [u16(m.ram, 0xe40a) >> 4, u16(m.ram, 0xe40e) >> 4];
  const blocked = new Set<string>();
  let goalY = y + 1;
  for (let k = 0; k < 160; k++) {
    const [x, cy] = pos();
    if (x === 57 && cy === goalY) {
      assert.notEqual(goalY, y, "the door should load the shop");
      goalY = y;
    }
    const p = nextCell(m.ram, x, cy, 57, goalY, blocked);
    assert.ok(p, "documented doorway route");
    const dir = p.x > x ? "Right" : p.x < x ? "Left" : p.y > cy ? "Down" : "Up";
    let moved = false;
    for (let h = 0; h < 90; h++) {
      run(1, dir);
      if ((m.ram[0xf600] & 0x1c) === 0x10 || pos()[0] !== x || pos()[1] !== cy || u16(m.ram, 0xe428)) {
        moved = true;
        break;
      }
    }
    run(18);
    if ((m.ram[0xf600] & 0x1c) === 0x10) break;
    if (!moved) blocked.add(`${p.x},${p.y}`);
  }
  run(200);
  assert.equal(u16(m.ram, 0xde54), 0x28, "shop list settled");
  return { m, rom, run };
}

test("live weapon shop follows the highlighted row and clears on cancel", { skip }, () => {
  const { m, rom, run } = visit(5);
  assert.equal(shopView(m.ram, rom)?.id, 86);
  const views = [];
  for (let i = 0; i < 5; i++) {
    run(3, "Down");
    run(16);
    const view = shopView(m.ram, rom);
    assert.ok(view);
    views.push(view);
  }
  assert.deepEqual(
    views.map((v) => v.id),
    [87, 88, 89, 110, 111],
  );
  assert.deepEqual(
    views.map((v) => v.price),
    [200, 180, 80, 300, 640],
  );
  assert.equal(
    views[0].members.every((member) => !member.canUse),
    true,
  );
  assert.deepEqual(
    views[2].members[1].options.map((o) => o.changes[0].difference),
    [7, 7],
  );
  assert.equal(new Set(views.map((v) => v.name)).size, 5);
  assert.equal(views[3].members[0].options[0].slot, "Both hands");
  assert.equal(views[3].members[0].options[0].changes[0].difference, 11);
  run(3, "B");
  run(20);
  assert.equal(shopView(m.ram, rom), null);
});

test("live armour shop compares a coat and both shield hand choices", { skip }, () => {
  const { m, rom, run } = visit(27);
  assert.equal(shopView(m.ram, rom)?.id, 23);
  for (let i = 0; i < 3; i++) {
    run(3, "Down");
    run(16);
  }
  const coat = shopView(m.ram, rom)!;
  assert.equal(coat.id, 45);
  assert.equal(coat.members[0].options[0].changes[1].difference, 4);
  run(3, "Down");
  run(16);
  const shield = shopView(m.ram, rom)!;
  assert.equal(shield.id, 71);
  assert.deepEqual(
    shield.members[0].options.map((o) => o.changes.slice(0, 2).map((c) => c.difference)),
    [
      [-5, 8],
      [0, 8],
    ],
  );
  run(3, "B");
  run(20);
  assert.equal(shopView(m.ram, rom), null);
});

test("a bought one-handed item changes the equipped totals by the forecast", { skip }, () => {
  const { m, rom, run } = visit(5);
  const tap = (buttons: string) => {
    run(3, buttons);
    run(40);
  };
  for (let i = 0; i < 3; i++) tap("Down");
  const preview = shopView(m.ram, rom)!;
  assert.equal(preview.id, 89);
  const expected = preview.members[1].options[0].changes.map((change) => change.after);
  // Confirm the highlighted purchase for the second member, then leave the shop.
  for (const button of ["C", "C", "C", "Down", "C", "C", "C", "B", "C"]) tap(button);
  run(200);
  // Map command menu: final entry, second member, last carried item, first hand.
  for (const button of ["C", "Up", "C", "Down", "C", "Up", "C", "C", "C"]) tap(button);
  assert.equal(m.ram[0xc061], preview.id);
  assert.deepEqual([u16(m.ram, 0xc05c), u16(m.ram, 0xc05e), u16(m.ram, 0xc054)], expected);
});
