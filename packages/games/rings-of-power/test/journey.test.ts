import { installDom } from "../../shining-force-2/test/minidom.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { pagePanels, paint, overview } from "../companion/pagepanels.ts";
import { bearing } from "../journey.ts";
test("an overview fits even the farthest pair of visited squares and their markers", () => {
  for (const span of [1, 25, 1023]) {
    const { cell, centre, zoomed } = overview({ x0: 0, y0: 4, x1: span, y1: span + 4 }, 300, 200);
    assert.ok(cell > 0 && !zoomed);
    assert.equal(centre.x, span / 2);
    assert.equal(centre.y, span / 2 + 4);
    assert.ok(cell * span + 24 <= 200);
  }
});
const found = findGames().find((g) => g.known.game.id === game.id);
test("opening journey, party, checklist and way back after reopening", { skip: !found }, () => {
  const rom = readFileSync(found!.path);
  const m = new Genesis(rom, { sound: true, cartridge: readCartridge(rom, game.cartridge) });
  const kept: Record<string, unknown> = {};
  const open = () =>
    pagePanels.open!({
      rom,
      kept,
      keep(name, value) {
        kept[name] = structuredClone(value);
      },
    });
  const o = open();
  assert.equal(o.observe(m.ram).on, false);
  const run = (n: number, b = "") => {
    m.setButtons(0, b ? buttonMask(b) : 0);
    while (n-- > 0) m.runFrame();
    return o.observe(m.ram);
  };
  run(2200);
  run(6, "Start");
  run(94);
  run(6, "Down");
  run(30);
  run(6, "Start");
  const start = run(3620 - m.frame);
  assert.deepEqual(start.members, [{ slot: 1, xp: 0, health: 20, power: 1000, maxHealth: 20, maxPower: 1000 }]);
  assert.deepEqual(start.party, { x: 111, y: 125 });
  o.act!("pin");
  o.act!(1);
  const after = run(70, "Up");
  assert.ok(after.status!.food < 2000);
  const again = open();
  const v = again.observe(m.ram);
  assert.deepEqual(v, after);
  assert.equal(v.done[1], true);
  assert.equal(bearing(v.party!, v.pin!), "2 down");
  assert.equal(bearing(v.pin!, v.pin!), "Here");
  const drawn: number[][] = [];
  const canvas = {
    width: 400,
    height: 300,
    getContext: () => ({
      fillRect: (...a: number[]) => drawn.push(a),
      beginPath() {},
      stroke() {},
      arc: (...a: number[]) => drawn.push(a),
    }),
  };
  paint(canvas as unknown as HTMLCanvasElement, v, 16, v.party!);
  assert.deepEqual(drawn.at(-1)?.slice(0, 2), [200, 150]);
  assert.deepEqual(drawn.at(-2), [195, 177, 10, 10]);
  installDom();
  const contents = [/2 down/, /1000 \/ 1000/, /Ak Thul/, /Rings held/, /Food/];
  for (const [i, p] of [...pagePanels.panels, pagePanels.margin!].entries()) {
    const root = document.createElement("div");
    p.draw(root, v, { width: i === 4 ? 150 : 1280, height: 960, mm: 4 });
    assert.match(root.textContent!, contents[i]);
    if (i === 0) {
      const buttons = root.querySelectorAll("button");
      buttons[1].onclick!(null as unknown as PointerEvent);
      buttons[0].onclick!(null as unknown as PointerEvent);
      buttons[2].onclick!(null as unknown as PointerEvent);
      buttons[3].onclick!(null as unknown as PointerEvent);
      assert.equal(buttons[3].textContent, "Overview");
    }
  }
  again.act!("clear");
  again.act!(1);
  assert.equal(open().observe(m.ram).pin, null);
  assert.equal(open().observe(m.ram).done[1], false);
});
