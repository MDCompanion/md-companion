import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { line, romReader } from "../../../../tools/dev/m68kdis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import { decodeState, encodeState } from "../../../machine/src/state.ts";
import { setupObserver } from "../../../standalone/pagehost.ts";
import { findGames } from "../../library.ts";
import { localPath } from "../../shared/localdata.ts";
import { installDom } from "../../shining-force-2/test/minidom.ts";
import { mind } from "../bot/mind.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import { type Journey, ringFlags, rings } from "../journey.ts";
import { game } from "../module.ts";

const found = findGames().find((g) => g.known.game === game);
const size = { width: 600, height: 960, mm: 4 };

test("the inventory menu, save and restore agree on the eleven ring slots", { skip: !found }, () => {
  const rom = readFileSync(found!.path);
  const read = romReader(rom);
  const op = (pc: number) => line(read, pc).text;
  assert.match(op(0x2f61a), /\$0280/);
  assert.match(op(0x2fe7a), /\$0280/);
  assert.match(op(0x2f620), /FF02B2/);
  assert.match(op(0x2fe80), /FF02B2/);
  assert.match(op(0x2ca88), /FF02E2/);
  assert.match(op(0x2bd8a), /FF02E2/);
  assert.match(op(0x2ca92), /02B656/);
  assert.match(op(0x2bd94), /02B68C/);
  assert.match(op(0x2b66e), /lsr.w #3/);
  assert.match(op(0x2b6ac), /lsr.w #3/);
  const category = 0x280 / 64;
  const start = read(0xd66a8 + 10 * category);
  assert.equal(rom[0xd66a3 + 10 * category], rings.length);
  assert.equal(rings.length, 11);
  const labels = rings.map((_, i) => {
    const index = read(0xd6768 + 4 * (start + i));
    const at = 0xcd431 + 16 * index;
    return rom.toString("ascii", at, at + 8).replace(/[^a-z]/gi, "");
  });
  // Compare letters in order because the inventory shortens long labels.
  for (const [i, [name]] of rings.entries()) {
    assert.ok(labels[i].length >= 4);
    let remaining = name.toLowerCase();
    for (const letter of labels[i].toLowerCase()) {
      const index = remaining.indexOf(letter);
      assert.ok(index >= 0, name);
      remaining = remaining.slice(index + 1);
    }
  }
});

test("Mind by buttons, reload each goal and use the registered page map without a server", { skip: !found }, async () => {
  installDom();
  const rom = readFileSync(found!.path);
  const m = new Genesis(rom, { render: false, sound: true, cartridge: readCartridge(rom, game.cartridge) });
  const panels = found!.known.pagePanels!;
  assert.equal(panels, pagePanels);
  assert.deepEqual(panels.quick, { label: "Map", key: "n", panel: "map" });
  const files = new Map<string, Uint8Array>();
  const open = () =>
    setupObserver(panels, {
      rom,
      now: () => 0,
      store: {
        async get(key) {
          return files.get(key) ?? null;
        },
        async set(key, value) {
          files.set(key, value);
        },
        async keys(prefix) {
          return [...files.keys()].filter((k) => k.startsWith(prefix)).sort();
        },
      },
    });
  const observer = await open();
  const stops = new Map<string, Uint8Array>();
  const hints: Record<string, RegExp> = {
    hill: /in Mind/,
    academy: /Thalmus/,
    lesson: /Ak Thul/,
    priest: /Ak Thul/,
    tome: /tome back/,
    office: /key/,
    key: /chest/,
    map: /Warn/,
    warn: /Try Will/,
  };
  mind(m, (point) => stops.set(point, encodeState(m.snapshot())));
  assert.deepEqual([...stops.keys()], Object.keys(hints));
  const root = document.createElement("div");
  const goals = document.createElement("div");
  const held = document.createElement("div");
  const draw = (v: Journey) =>
    panels.panels[0].draw(root, v, size, { store: null, act: (action) => observer.act!(action), redraw() {}, show() {} });
  for (const [point, bytes] of [...stops].reverse()) {
    m.restore(decodeState(bytes) as never);
    observer.take(m.frame, m.ram.slice(), []);
    const v = observer.views() as Journey;
    assert.equal(v.rings, 0);
    if (point === "priest") {
      const path = localPath("states/rings-of-power/temple-priest.state");
      if (existsSync(path)) assert.deepEqual(new Uint8Array(readFileSync(path)), bytes);
    }
    assert.match(v.goal, hints[point], point);
    panels.panels[2].draw(goals, v, size);
    assert.match(goals.textContent!, hints[point]);
    panels.panels[3].draw(held, v, size);
    assert.match(held.textContent!, /Rings held · 0 \/ 11/);
    draw(v);
    assert.ok(root.querySelector("canvas"));
    assert.match(root.textContent!, new RegExp("Food " + v.status!.food));
    if (point === "warn") root.querySelectorAll("button")[4].onclick!(null as unknown as PointerEvent);
    if (point === "tome") assert.match(root.textContent!, /3 left, 5 down/);
  }
  const reopened = await open();
  reopened.take(m.frame, m.ram.slice(), []);
  const again = reopened.views() as Journey;
  assert.deepEqual(again.pin, { x: 117, y: 113 });
  assert.deepEqual(again.party, { x: 111, y: 125 });
  draw({ ...again, status: { ...again.status!, food: 123 } });
  assert.match(root.textContent!, /Food 123/);
  assert.match(root.textContent!, /6 right, 12 up/);
});

test("invented party records fill all six rows and only the party's eleven bits mark rings", () => {
  installDom();
  const ram = new Uint8Array(65536);
  const word = (a: number, value: number) => new DataView(ram.buffer).setUint16(a, value);
  word(0x2c0, 10);
  word(0x2c2, 20);
  word(0x2b4, 1);
  for (let i = 1; i <= 6; i++) {
    word(0xe82 + (i - 1) * 2, i);
    const a = 0x2b4 + i * 52;
    word(a + 26, 100 * i);
    word(a + 28, 10 + i);
    word(a + 30, 20 + i);
    word(a + 32, 30 + i);
    word(a + 34, 40 + i);
    word(a + 46, 65535);
  }
  const logic = pagePanels.open!({ rom: null, kept: {}, keep() {} });
  const view = () => logic.observe(ram);
  assert.equal(view().rings, 0);
  const party = document.createElement("div");
  pagePanels.panels[1].draw(party, view(), size);
  for (let i = 1; i <= 6; i++) {
    assert.ok(party.textContent!.includes("Member " + i + "   ·   " + 100 * i + " XP"));
    assert.ok(party.textContent!.includes(10 + i + " / " + (30 + i)));
    assert.ok(party.textContent!.includes(20 + i + " / " + (40 + i)));
  }
  const root = document.createElement("div");
  for (let i = 0; i < 11; i++) {
    ram[0x2e2] = (1 << i) & 255;
    ram[0x2e3] = 0xf8 | ((1 << i) >> 8);
    assert.equal(ringFlags(ram), 1 << i);
    assert.match(view().goal, i === 0 ? /Try Thought/ : /Try Will/);
    pagePanels.panels[3].draw(root, view(), size);
    const rows = root.querySelectorAll(".rings .stock");
    assert.equal(rows.length, 11);
    rows.forEach((row, j) => {
      assert.equal(row.textContent, rings[j][0] + (i === j ? "Collected" : rings[j][1]));
    });
  }
  word(0x2e2, 65535);
  assert.match(view().goal, /All eleven/);
  word(0x2b2, 65535);
  assert.equal(view().rings, null);
  assert.equal(view().goal, "");
});
