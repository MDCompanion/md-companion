// SPOILERS: the route from the pyramid to Begonia.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { romFileBytes } from "../../../player/archives.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { game } from "../module.ts";
import { watch } from "../artmap.ts";
import { wbLogic } from "../companion/pagepanels.ts";
import { HEARTS_NEVER_LOST } from "../houserules.ts";
import { emptyKept, wbObserver } from "../status.ts";
import { LAYER, layerBlock } from "../wideview.ts";

const found = findGames().find((entry) => entry.known.game.id === game.id);
const copy = found?.copies?.find((c) => c.extras && c.version.includes("US/Europe"));
function replay(name: string, title: string, check: (m: Genesis) => void) {
  const path = localPath(`states/${game.id}/${name}.state`);
  test(title, { skip: !copy ? "no US/Europe ROM" : !existsSync(path) && name, timeout: 180000 }, () => {
    const rom = cartridgeImage(romFileBytes(copy!.path));
    const m = new Genesis(rom, { sound: false, cartridge: readCartridge(rom, game.cartridge) });
    m.restore(decodeState(new Uint8Array(readFileSync(path))) as MachineState);
    check(m);
  });
}

type Hold = [frames: number, buttons?: string];

replay("pyramid-bridge", "Hearts Never lost: cross both belts, pass the Sphinx and get the Bracelet", (m) => {
  assert.equal(m.applyPatch(HEARTS_NEVER_LOST), "done");
  const read = wbObserver(m.rom, emptyKept());
  // Keep the same watcher through each floor change, as on the second screen.
  const panels = wbLogic({ rom: m.rom, kept: {}, keep() {} });
  const feed = watch(m, {
    push(kind, fields, data) {
      panels.event!({ frame: m.frame, kind, fields, data: Uint8Array.from(data ?? []) });
    },
  });
  const picture = () => {
    for (let i = 0; i < 150; i++) feed.afterFrame();
    const map = panels.observe(m.ram).map;
    assert.ok(map?.on && map.key);
    return map.key;
  };
  const run = (...holds: Hold[]) => {
    for (const [frames, buttons = ""] of holds) {
      m.setButtons(0, buttonMask(buttons));
      for (let i = 0; i < frames; i++) m.runFrame();
    }
  };
  function repeat(times: number, ...holds: Hold[]) {
    for (let i = 0; i < times; i++) run(...holds);
  }
  const east = (n: number) => repeat(n, [26, "Right+C"], [16, "Right"]);
  const west = (n: number) => repeat(n, [26, "Left+C"], [16, "Left"]);
  const duck = (n: number) => repeat(n, [3, "Down+B"], [9, "Down"]);
  const answer = (n: number, gap: number) => repeat(n, [3, "A"], [gap]);
  const at = (area: number, room: number, goal: RegExp) => {
    const v = read(m.snapshot().ram);
    assert.deepEqual([v.area, v.room], [area, room], `frame ${m.frame}`);
    assert.match(v.goal ?? "", goal, `frame ${m.frame} / ${v.goal}`);
    return v;
  };
  const bridges = () => [10, 22].map((y) => layerBlock(m.rom, m.ram, LAYER, 47, y));
  assert.deepEqual(bridges(), [0, 0]);
  const first = picture();
  east(8);
  run([45, "Right"], [15], [25, "C"], [65], [120, "Right"]);
  at(11, 1, /east/i);
  assert.deepEqual(bridges(), [0x23b, 0]);
  const second = picture();
  assert.notEqual(first, second);
  east(12);
  at(11, 1, /west/i);
  west(8);
  repeat(55, [3, "Left+B"], [9, "Left"]);
  repeat(3, [26, "Left+C"], [9, "Left"]);
  run([6, "Left"], [18], [25, "C"], [55]);
  assert.deepEqual(bridges(), [0x23b, 0x23b]);
  assert.notEqual(second, picture());
  at(11, 1, /spikes/);
  west(19);
  at(11, 0, /shaft/);
  assert.deepEqual(
    [16, 26].map((x) => layerBlock(m.rom, m.ram, LAYER, x, 5)),
    [0x53, 0x51],
  );
  // Exercise the observer alone on a detached copy, using the entity layout in shionAt.
  // The three desert doors share this room. Test the centre of each pair of door blocks.
  const sample = m.ram.slice();
  const view = new DataView(sample.buffer, sample.byteOffset, sample.byteLength);
  const xWord = (view.getUint16(0x9eee) - 0x3800) & 0xffff;
  for (const left of [4, 48, 90]) {
    assert.deepEqual(
      [left, left + 1].map((x) => layerBlock(m.rom, m.ram, LAYER, x, 6)),
      [0x10, 0x11],
    );
    view.setUint16(xWord, 0x1000 + (left + 1) * 16);
    assert.doesNotMatch(read(sample).goal ?? "", /shaft/);
  }
  assert.equal(layerBlock(m.rom, m.ram, LAYER, 20, 8), 0x300);
  const closed = picture();
  run([50], [11, "Right"], [16], [25, "C"], [55]);
  assert.equal(layerBlock(m.rom, m.ram, LAYER, 20, 8), 0);
  assert.notEqual(closed, picture());
  at(11, 0, /open shaft/);
  run([41, "Right"], [140]);
  at(11, 3, /right/i);
  run([240, "Right"], [26, "Right+C"], [150, "Right"], [70]);
  at(11, 4, /duck/i);
  repeat(120, [3, "Right+B"], [9, "Right"]);
  repeat(37, [26, "Right+C"], [18, "Right"], [30, "Down"]);
  at(11, 5, /feet/);
  run([110, "Right"]);
  duck(205);
  east(4);
  duck(480);
  east(6);
  duck(200);
  for (let i = 0; i < 9; i++) {
    run([26, "Right+C"], [40, "Right"]);
    duck(40);
  }
  east(8);
  duck(480);
  east(8);
  run([20], [6, "Up"], [210], [8, "Left"], [20], [10, "Up"], [240], [45, "Right"], [320]);
  at(11, 6, /four/i);
  // Only this exact replay has this question and choice order.
  answer(4, 60);
  answer(44, 50);
  for (const button of ["B", "B", "A", "B"]) {
    run([3, button], [145]);
    answer(5, 50);
    run([120]);
  }
  run([3, "B"], [145]);
  answer(20, 50);
  at(11, 8, /Star Key/);
  run([64, "Left"], [20], [6, "Up"], [180]);
  answer(8, 32);
  assert.ok(at(11, 8, /door/).items.some((i) => i.name === "Star-Key"));
  run([64, "Right"], [20], [8, "Up"], [240], [118, "Left"], [20]);
  at(11, 3, /hidden/);
  run([70, "Right"], [20], [6, "Up"], [180], [23, "Left"], [20], [5, "Up"], [175]);
  answer(15, 32);
  assert.equal(at(11, 3, /lift/).magic.length, 6);
  run([22, "Right"], [18], [6, "Up"], [185], [52], [29, "Left"], [23, "Left+C"], [2, "Left"], [130], [26, "C"], [48]);
  run([11, "Right"], [26, "Right+C"], [85, "Right"]);
  at(11, 0, /east/i);
  east(6);
  run([13, "Right"], [20], [6, "Up"], [220], [10, "Left"], [20], [10, "Up"], [225]);
  at(10, 3, /eastern/);
  run([212, "Right"], [16], [7, "Up"], [190]);
  east(6);
  run([29, "Right"], [20], [6, "Up"], [210], [11, "Left"], [20], [7, "Up"], [200]);
  at(11, 0, /Pygmy Shield/);
  run([85, "Left"], [20], [6, "Up"], [180]);
  answer(9, 30);
  assert.ok(at(11, 0, /west/i).slots[2].owned.includes("Pygmy Shield"));
  run([85, "Right"], [20], [6, "Up"], [195]);
  at(10, 3, /western/);
  west(10);
  repeat(120, [3, "Left+B"], [9, "Left"]);
  west(19);
  run([20], [107, "Left"], [16], [7, "Up"], [200]);
  at(11, 0, /rope/);
  run([68, "Right"], [12], [32, "Up+C"], [340, "Up"]);
  at(11, 1, /rope/);
  run([26, "Right+C"], [43, "Right"], [28, "Up+C"], [595, "Up"], [11, "Right"], [18], [30, "Up+C"], [620, "Up"]);
  run([8, "Right"], [12], [26, "Up+C"], [425, "Up"], [26, "Right+C"], [59, "Right"], [12], [26, "Up+C"], [600, "Up"]);
  at(11, 2, /rope/);
  run([26, "Right+C"], [59, "Right"], [12], [26, "Up+C"], [590, "Up"]);
  at(11, 8, /bird/);
  run([26, "Right+C"], [107, "Right"], [20], [26, "C"], [60]);
  repeat(4, [26, "C"], [15]);
  run([100, "Up"], [150]);
  at(12, 6, /Begonia/);
  east(60);
  at(12, 1, /Begonia/);
  east(54);
  run([36], [84, "Right"], [26, "Right+C"], [8, "Right"], [60, "Up"], [290, "Down"]);
  run([26, "Up+C"], [68, "Up"], [26, "Left+C"], [14, "Left"], [36]);
  at(12, 2, /inn/);
  run([6, "Up"], [185], [14, "Right"], [20], [6, "Up"], [160]);
  answer(2, 180);
  answer(70, 37);
  run([14, "Left"], [20], [6, "Down"], [175]);
  const rested = at(12, 2, /southeast/);
  assert.deepEqual([rested.health, rested.gold], [24, 553]);
  run([26, "Right+C"], [62, "Right"], [20], [13, "Left"], [15], [26, "Up+C"], [58, "Up"], [26, "Right+C"], [113, "Right"], [40]);
  run([69, "Left"], [20], [6, "Up"], [185], [86, "Right"], [30], [120, "Right"], [80]);
  at(12, 3, /Dragon/);
  run([130, "Right"], [6, "Up"], [130]);
  answer(50, 37);
  assert.ok(at(12, 3, /Purapril/).items.some((i) => i.name === "Bracelet"));
  run([26, "Left+C"], [54, "Left"], [26, "Left+C"], [50, "Left"], [20], [26, "Left+C"], [23, "Left"], [20], [6, "Up"], [195]);
  run([14, "Left"], [20], [6, "Up"], [190], [59, "Right"], [17], [30, "Up+C"], [160, "Up"]);
  run([124, "Left"], [12], [30, "Up+C"], [130, "Up"], [15, "Left"], [26, "Left+C"], [41, "Left"], [20], [7, "Up"], [200]);
  at(12, 4, /left door/);
  run([33, "Left"], [26, "Left+C"], [37, "Left"], [20], [6, "Up"], [190]);
  run([26, "Left+C"], [22, "Left"], [20], [7, "Up"], [230], [15, "Left"], [20], [6, "Up"], [185]);
  run([12, "Left"], [22], [7, "Up"], [230]);
  const hub = at(5, 0, /sewers/);
  assert.deepEqual([hub.shop.inside, hub.shop.house], [true, 22]);
  run([50], [12, "Down"], [220]);
  assert.equal(read(m.ram).shop.inside, true);
});
