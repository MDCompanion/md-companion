// Spoilers. Run directly to check the room selector (optional argument: Japanese ROM path), outside the unit suite.
// The hidden Options selector is documented at https://github.com/Darhkfox/MickeyAndDonaldCollection
// The original menu still accepts Start and translates the selected index to stage and room.
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16 } from "../../shared/bytes.ts";
import { balancedWords } from "../houserules.ts";
import { pieces } from "../objects.ts";
import { status } from "../status.ts";
import { wideView, planeMismatches } from "../wideview.ts";

const japan = process.argv[2];
const path = japan ?? findGames().find((g) => g.known.game.id === "castle-of-illusion" && g.identity.version === "US/Europe (dump)")?.path;
assert.ok(path, "Requires a verified cartridge");
const rom = cartridgeImage(new Uint8Array(readFileSync(path)));
if (japan) assert.equal(createHash("sha1").update(rom).digest("hex"), "0679162757f375751a677fd05195c9248abc84f0");
const g = new Genesis(rom, { sound: true, render: drawWide });
// Call the dormant B/A selector at $9F6E instead of updating menu animations.
// This is confined to the test machine. The ROM file and player never change.
assert.equal(
  g.applyPatch(
    balancedWords(
      "select",
      [
        {
          at: japan ? 0x9ffe : 0x9f40,
          expect: [0x4e, 0xb9, 0, 0, 0x18, japan ? 0x82 : 0x7c],
          put: [0x61, 0, 0, 0x2c, 0x4e, 0x71],
        },
      ],
      0x7fff0,
    ),
  ),
  "done",
);

function run(n: number, button = "") {
  g.setButtons(0, button ? buttonMask(button) : 0);
  for (let i = 0; i < n; i++) g.runFrame();
}

run(520);
for (let i = 0; i < 2; i++) {
  run(5, "Start");
  run(75);
}
const menu = g.snapshot();
const decoded = new Int16Array(1024);
function matches() {
  const count = pieces(rom, g.ram, decoded, false);
  const v = g.vdp.vram;
  const table = (g.vdp.reg[5] & 126) << 9;
  let found = 0;
  for (let n = 0; n < 80; n++) {
    const at = table + n * 8;
    for (let i = 0; i < count * 4; i += 4) {
      if (
        decoded[i] === (u16(v, at + 6) & 511) - 128 &&
        decoded[i + 1] === (u16(v, at) & 511) - 128 &&
        decoded[i + 2] === v[at + 2] &&
        (decoded[i + 3] & 65535) === u16(v, at + 4)
      ) {
        found++;
        break;
      }
    }
    if (!v[at + 3]) break;
  }
  return found;
}

const plain = new Genesis(rom, { sound: true, render: drawWide });
const farStages = new Set<number>();
assert.equal(status(g.ram), null);
for (let room = 0; room <= 27; room++) {
  g.restore(menu);
  for (let i = 0; i < room; i++) {
    run(1, "B");
    run(1);
  }
  run(2, "Start");
  if (room === 0) {
    // Index zero goes through the introduction and the first hall door.
    run(75);
    run(5, "Start");
    run(180);
    for (let step = 0; step < 30; step++) {
      run(25, "Right");
      run(10, "Up");
      run(30);
      if (u16(g.ram, 0xfa88)) break;
    }
  }
  run(220);
  if (room === 0) assert.deepEqual(status(g.ram), { stage: 1, lives: 3, power: 3, gems: 0 });
  const view = wideView(g);
  view.viewWidth = 480;
  view.panelsAtEdges = true;
  const renderer = wideRenderer(g)!;
  let wide = 0,
    far = 0,
    same = 0,
    badA = 0,
    badB = 0;
  for (let frame = 0; frame < (room === 3 ? 500 : 235); frame++) {
    view.beforeFrame();
    const button = frame > 60 ? "Right" : "";
    const checkBar = frame === 60 && view.scene === "level";
    if (checkBar) {
      plain.restore(g.snapshot());
      plain.setButtons(0, 0);
      plain.runFrame();
    }
    const stage = u16(g.ram, 0xff44) + 1;
    const compare =
      frame > 60 &&
      !farStages.has(stage) &&
      view.extraCount > 0 &&
      view.scene === "level" &&
      view.extraEntry.subarray(0, view.extraCount * 4).some((x, i) => i % 4 === 0 && x >= -80 && x < 400);
    const before = compare ? g.snapshot() : null;
    run(1, button);
    if (before && renderer.mapDrawn) {
      const withObjects = renderer.pixels.slice();
      g.restore(before);
      view.extraCount = 0;
      run(1, button);
      for (let y = 0; y < 192; y++)
        for (let x = 0; x < 480; x++) {
          const i = y * 480 + x;
          if (renderer.pixels[i] === withObjects[i]) continue;
          assert.ok(x < 80 || x >= 400);
          farStages.add(stage);
        }
    }
    if (checkBar) {
      const original = wideRenderer(plain)!;
      for (let y = 192; y < 224; y++)
        for (let x = 0; x < 320; x++) {
          assert.equal(renderer.pixels[y * 480 + x + (x < 160 ? 0 : 160)], original.pixels[y * 320 + x]);
        }
    }
    if (frame < 60 || !renderer.mapDrawn) continue;
    wide++;
    badA = Math.max(badA, planeMismatches(g, 0));
    badB = Math.max(badB, planeMismatches(g, 1));
    same = Math.max(same, matches());
    for (let i = 0; i < view.extraCount * 4; i += 4) {
      if (view.extraEntry[i] >= -80 && view.extraEntry[i] < 400) far++;
    }
  }
  const s = status(g.ram);
  assert.ok(s);
  assert.equal(u16(g.ram, 0xff42), room);
  console.log(room, s.stage, wide, badA, badB, same, far, farStages.has(s.stage));
  assert.equal(wide, room === 8 || room === 27 ? 0 : room === 3 ? 440 : 175);
  if (wide) assert.ok(same > 0);

  assert.equal(badA + badB, 0);
}
assert.deepEqual([...farStages], [1, 2, 3, 4, 5]);

// Toyland's first arrow. Jump onto the raised blocks and walk into the arrow.
// Route reference: https://gamefaqs.gamespot.com/genesis/586094-castle-of-illusion-starring-mickey-mouse/faqs/65753
g.restore(menu);
for (let i = 0; i < 7; i++) {
  run(1, "B");
  run(1);
}
run(2, "Start");
run(265);
run(245, "Right");
run(38, "Right+C");
// The Japanese layout has a second step at X 407.
if (japan) {
  run(30, "Right");
  run(38, "Right+C");
}
run(japan ? 260 : 330, "Right");
const upside = wideView(g);
upside.viewWidth = 480;
for (let i = 0; i < 120; i++) {
  upside.beforeFrame();
  run(1, "Right");
  assert.equal(g.ram[0x9801], 1);
  if (i < 50) continue;
  assert.ok(wideRenderer(g)!.mapDrawn);
  assert.equal(planeMismatches(g, 0), 0);
  assert.equal(planeMismatches(g, 1), 0);
}
console.log("Toyland inverted: 70 moving frames");
