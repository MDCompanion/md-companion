// An enemy's weak and strong points are found out, never given: what the party learns by landing an
// element on a kind of enemy, and what the battle view shows before and after.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { drawWide } from "../../../wideview/render.ts";
import { Explored } from "../../shared/explored.ts";
import { localPath } from "../../shared/localdata.ts";
import { u16 } from "../../shared/bytes.ts";
import { battleOf } from "../battle.ts";
import { ENEMY_ID_AT, factOf, factsField, factsFrom, HitWatch } from "../discovery.ts";
import { WideView } from "../wideview.ts";
import { loadRom } from "../tools/sweep.ts";

test("an explored record keeps facts: in its text, in a copy, and a record with none is stored as before", () => {
  const e = new Explored();
  e.mark(3, 10, 10, { x0: 0, y0: 0, x1: 2, y1: 2 });
  const plain = e.encode();
  assert.equal(plain.includes("f:"), false);
  assert.equal(e.learn(factOf(30, 1)), true);
  assert.equal(e.learn(factOf(30, 1)), false);
  e.learn(factOf(1, 3));
  const back = Explored.decode(e.encode());
  assert.deepEqual(back.factList(), [factOf(1, 3), factOf(30, 1)]);
  assert.equal(back.count(3), 9);
  assert.deepEqual(e.copy().factList(), e.factList());
  assert.deepEqual(Explored.decode(plain).factList(), []);
  assert.deepEqual([...factsFrom(factsField(e.factList()))], e.factList());
});

// Invented battle memory: member 1 attacks with bare hands (force), one enemy of kind 7 in the first enemy place.
function battleRam(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  const w16 = (a: number, v: number) => {
    ram[a] = v >> 8;
    ram[a + 1] = v & 0xff;
  };
  w16(0xef00, 20); // battle mode
  w16(0x4106, 5); // the round is fought
  w16(0x4142, 1); // member 1 acts
  ram[0x4146] = 1; // a plain attack
  w16(0x4400 + 6, 0xf500); // member 1's record
  w16(0x4400 + 5 * 0x40, 1); // an enemy in the first place
  w16(0x4400 + 5 * 0x40 + 6, 0x4200);
  w16(0x4200 + ENEMY_ID_AT, 7);
  w16(0x4200 + 0x0e, 40); // its HP
  ram.fill(0xff, 0x4150, 0x4159); // nobody hit yet
  return ram;
}
const rom = new Uint8Array(0x300000);

test("a hit that lands teaches its element for that kind of enemy; a miss, a jump in time or the menu teach nothing", () => {
  const ram = battleRam();
  const learnt: number[] = [];
  const watch = new HitWatch();
  const step = (jumped = false) => watch.step(rom, ram, jumped, (f) => learnt.push(f));
  step();
  step();
  assert.deepEqual(learnt, [], "nothing happened");
  ram[0x4155] = 0xff; // missed: hit byte stays $FF and HP stays
  step();
  assert.deepEqual(learnt, []);
  ram[0x420f] = 30; // HP drops while member 1 acts
  step(true); // ...but on a jump in time: what memory held before is unknown
  assert.deepEqual(learnt, []);
  ram[0x420f] = 20;
  step();
  assert.deepEqual(learnt, [factOf(7, 1)]);
  // An attack that lands and does nothing (the hit byte turns from $FF to 0) teaches too.
  learnt.length = 0;
  ram[0x4155] = 0;
  step();
  assert.deepEqual(learnt, [factOf(7, 1)]);
  // While commands are chosen the same bytes are the item list: nothing is learnt from them.
  learnt.length = 0;
  ram[0x4107] = 2;
  step();
  ram[0x4155] = 0xff;
  step();
  ram[0x4107] = 5;
  ram[0x4155] = 0;
  step();
  assert.deepEqual(learnt, []);
});

const realRom = loadRom();
const BATTLE = localPath("runtime/dev/ps4_battle_field.state");
const noData = !realRom ? "no ROM: local/config.json or the ROM it names is absent" : !existsSync(BATTLE) ? "no battle position" : false;

test("in a real battle the weak points stay hidden until a hit lands, and a rewind hides them again", { skip: noData }, () => {
  const m = new Genesis(realRom!, { render: drawWide });
  const s = decodeState(readFileSync(BATTLE)) as { machine?: unknown };
  m.restore((s.machine ?? s) as Parameters<Genesis["restore"]>[0]);
  const view = new WideView(m);
  const r = m.ram;
  const frame = () => {
    view.beforeFrame();
    m.runFrame();
  };
  const press = (b: string, wait: number) => {
    m.setButtons(0, b ? buttonMask(b) : 0);
    for (let i = 0; i < 4; i++) frame();
    m.setButtons(0, 0);
    for (let i = 0; i < wait; i++) frame();
  };
  const known = (f: number) => view.explored.knows(f);
  press("", 20);
  const start = m.snapshot();
  press("C", 20);
  for (let g = 0; g < 30 && u16(r, 0x4106) < 5; g++) {
    // The first member's plain attack is under the cursor: no forecast, every element unknown.
    if (g === 0) {
      press("C", 20);
      const asked = battleOf(realRom!, r, known);
      assert.ok(asked.foes.length > 0);
      for (const foe of asked.foes) {
        assert.ok(foe.elements.every((e) => e.level === null));
        assert.equal(foe.hit, undefined);
      }
      continue;
    }
    press("C", 20);
  }
  for (let i = 0; i < 1500 && u16(r, 0x4106) >= 5; i++) frame();
  // The plain attacks landed: force is known on the kinds that were hit, and nothing else is.
  const facts = view.explored.factList();
  assert.ok(facts.length > 0, "a hit was learnt");
  assert.ok(
    facts.every((f) => (f & 15) === 1),
    "only force (plain attacks) is known",
  );
  const after = battleOf(realRom!, r, known);
  for (const foe of after.foes) for (const e of foe.elements) if (e.element !== "force") assert.equal(e.level, null);
  // A rewind to before the round forgets it all.
  m.restore(start);
  frame();
  frame();
  assert.deepEqual(view.explored.factList(), []);
});
