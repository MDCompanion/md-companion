import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16 } from "../../shared/bytes.ts";
import { readLook } from "../gamestyle.ts";
import { writePatch } from "../../../machine/src/patch.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { equipment, diceSquare, bossMeter, status } from "../companion/pagepanels.ts";
import { DOUBLE_VITALITY } from "../houserules.ts";
import { facts } from "../map.ts";
import { game } from "../module.ts";
import { select, enter } from "../bot/opening.ts";

test("Top strip letters and digits are both required", () => {
  const rom = new Uint8Array(0x100000),
    v = new Uint8Array(65536),
    c = new Uint16Array(64);
  c[63] = 0xeee;
  rom.fill(0xff, 0xd5c1e, 0xd5c1e + 28 * 32);
  assert.equal(readLook(rom, v, c), null);
  v.fill(0xff, 0x7ed * 32, 0x7f7 * 32);
  assert.ok(readLook(rom, v, c));
});
test("Slot masks, the four meter digits and the dice board stay separate", () => {
  const mem = new Uint8Array(65536),
    data = new DataView(mem.buffer);
  mem[0xa200] = 1;
  data.setUint16(0xa284, 0x38);
  data.setUint16(0xa414, 144);
  data.setUint16(0xa46e, 8);
  data.setUint16(0xa470, 16);
  for (const [i, value] of ["", "Lightning", "Fire", "Lightning + Fire"].entries()) {
    mem[0xa472] = i;
    assert.equal(equipment(mem)?.active, value);
  }
  data.setUint16(0xa204, 12);
  data.setUint32(0xa20e, 0x1b0a6);
  data.setUint16(0x8040, 26);
  assert.equal(diceSquare(mem), null);
  data.setUint16(0xa904, 256);
  assert.equal(diceSquare(mem), 13);
  for (let i = 0; i < 4; i++) data.setUint16(0x8204 + i * 8, 0x87b5 + i);
  assert.equal(bossMeter(mem), null);
  data.setUint16(0x80c2, 24);
  assert.equal(bossMeter(mem), 123);
});
const found = findGames().find((g) => g.known.game.id === "gunstar-heroes");
test("Score agrees with the top strip, and the lettering matches the join prompt", { skip: !found }, () => {
  const rom = new Uint8Array(readFileSync(found!.path)),
    m = new Genesis(rom, { render: false });
  select(m);
  enter(m, 1);
  const v = m.vdp.vram;
  assert.deepEqual(v.slice(0x5e0 * 32, 0x5fc * 32), rom.slice(0xd5c1e, 0xd5c1e + 28 * 32));
  assert.equal(equipment(m.ram)?.active, "Force");
  m.setButtons(0, buttonMask("Right+B"));
  for (let i = 0; i < 1000; i++) m.runFrame();
  const shown = Array.from({ length: 9 }, (_, i) => u16(v, 0xd08a + 2 * i) - 0xe7ed).filter((x) => x >= 0 && x < 10);
  assert.ok(shown.length >= 3);
  assert.equal(equipment(m.ram)?.score, Number(shown.join("")));
});

for (const [name, harder, value] of [
  ["Easy", -1, 0],
  ["Normal", 0, 2],
  ["Hard", 1, 4],
  ["Expert", 2, 6],
] as const)
  for (const doubled of [false, true])
    test(`Status and Map stay through stage 1 on ${name}, starting vitality ${doubled ? 200 : 100}`, { skip: !found }, () => {
      const rom = new Uint8Array(readFileSync(found!.path));
      if (doubled) writePatch(rom, DOUBLE_VITALITY, true);
      const m = new Genesis(rom, { render: false });
      select(m, "one", false, harder);
      assert.equal(status(m.ram), null, "nothing on the weapon and stage choice");
      enter(m, 1);
      assert.equal(u16(m.ram, 0xa20a), value, "the difficulty chosen on the options screen");
      assert.equal(status(m.ram)?.vitality, doubled ? 200 : 100);
      m.setButtons(0, buttonMask("Right+B"));
      for (let i = 0; i < 1200; i++) {
        m.runFrame();
        assert.ok(status(m.ram), `Status on frame ${i}`);
        assert.ok(facts.inPlay(m), `Map on frame ${i}`);
      }
      assert.ok(status(m.ram)!.vitality < (doubled ? 185 : 100), "hits were taken on the way");
    });

test("the picture stays wide through the opening of stage 2 with the starting vitality doubled", { skip: !found }, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  writePatch(rom, DOUBLE_VITALITY, true);
  const m = new Genesis(rom, { render: drawWide });
  // The rules are asked before every frame from power-on, as the player does.
  const rules = game.wideView!(m);
  rules.viewWidth = 480;
  rules.viewHeight = 270;
  const plain = m.runFrame.bind(m);
  m.runFrame = () => {
    rules.beforeFrame();
    return plain();
  };
  select(m);
  enter(m, 2);
  assert.equal(u16(m.ram, 0xa424), 200, "the starting vitality");
  m.setButtons(0, buttonMask("Right+B"));
  let wide = 0;
  for (let i = 0; i < 1200; i++) {
    m.runFrame();
    if (wideRenderer(m)!.outWidth === 480) wide++;
  }
  assert.equal(wide, 1200);
});

test("Status and Map stay off while the title, the story and the demo run by themselves", { skip: !found }, () => {
  const m = new Genesis(new Uint8Array(readFileSync(found!.path)), { render: false });
  let demo = 0;
  for (let i = 0; i < 9000; i++) {
    m.runFrame();
    if (u16(m.ram, 0xa284) === 0x14 && m.ram[0xa200]) demo++;
    assert.equal(status(m.ram), null, `Status on frame ${i}`);
    assert.ok(!facts.inPlay(m), `Map on frame ${i}`);
  }
  assert.ok(demo > 100, `the demo played for ${demo} frames`);
});
