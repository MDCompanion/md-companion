import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { localPath } from "../../shared/localdata.ts";
import { u16 } from "../../shared/bytes.ts";
import { game } from "../module.ts";
import { BRISK_WALK, QUICK_ITEMS } from "../houserules.ts";
import { wideView } from "../wideview.ts";
import { ACTOR_PASS, ActorPass } from "../actors.ts";
import { pickups, placePickups } from "../pickups.ts";
import { AREA, CAMERA_X, CARRIED, DIZZY_X, OBJECT_COUNT, helpFor, openCompanion, readObjects } from "../companion.ts";

const found = findGames().find((g) => g.known.game.id === "fantastic-dizzy");
const rom = found ? new Uint8Array(readFileSync(found.path)) : null;
const stateFile = (name: string) => localPath("states/fantastic-dizzy/" + name + ".state");
const village = localPath("runtime/dev/dizzy_village.state");
const requireState = (file: string) => (!rom ? "no ROM" : !existsSync(file) ? "no saved position" : false);
function start(file: string) {
  const machine = new Genesis(rom!, { render: drawWide });
  machine.restore(decodeState(readFileSync(file)) as MachineState);
  return machine;
}

test("all five patches balance separately and together and come off cleanly", { skip: !rom }, () => {
  const m = new Genesis(rom!);
  const sum = () => {
    let total = 0;
    for (let i = 512; i < m.rom.length; i += 2) total += u16(m.rom, i);
    return total & 65535;
  };
  const original = sum();
  assert.deepEqual(m.patchIds(), []);
  const rules = game.houseRules!;
  assert.deepEqual(
    rules.map((r) => r.id),
    ["walk", "items", "lives", "air", "puzzle-clock"],
  );
  for (const rule of rules) {
    assert.equal(m.applyPatch(rule.patch), "done");
    assert.equal(sum(), original);
    assert.equal(m.removePatch(rule.patch.id), "done");
    assert.deepEqual(m.rom, rom);
  }
  for (const rule of rules) {
    assert.equal(m.applyPatch(rule.patch), "done");
    assert.equal(sum(), original);
  }
  for (const rule of rules) assert.equal(m.removePatch(rule.patch.id), "done");
  assert.deepEqual(m.rom, rom);
});

test("walk and item slide measured from the same village position", { skip: requireState(village) }, () => {
  const run = (fast: boolean) => {
    const m = start(village);
    if (fast) {
      assert.equal(m.applyPatch(BRISK_WALK), "done");
      assert.equal(m.applyPatch(QUICK_ITEMS), "done");
    }
    m.setButtons(0, buttonMask("B"));
    let dropped = 0;
    for (let f = 1; f <= 100; f++) {
      if (f === 7) m.setButtons(0, 0);
      m.runFrame();
      if (!dropped && u16(m.ram, CARRIED[2]) === 0xffff) dropped = f;
    }
    m.setButtons(0, buttonMask("Right"));
    const from = u16(m.ram, DIZZY_X);
    for (let i = 0; i < 50; i++) m.runFrame();
    return { dropped, walk: u16(m.ram, DIZZY_X) - from };
  };
  const slow = run(false),
    fast = run(true);
  assert.ok(fast.dropped > 0 && fast.dropped < slow.dropped, JSON.stringify({ slow, fast }));
  assert.ok(slow.walk > 0 && fast.walk > slow.walk, JSON.stringify({ slow, fast }));
});

test("all objects named, and the helper distinguishes the bucket, sign and food", { skip: !rom }, () => {
  const objects = readObjects(rom);
  assert.equal(objects.length, OBJECT_COUNT);
  for (const { index } of objects) {
    const item = helpFor(index, objects, 0, "full");
    assert.doesNotMatch(item.name, /^Object /);
    assert.ok(item.help);
  }
  assert.match(helpFor(29, objects, 0, "full").name, /ham/i);
  assert.match(helpFor(44, objects, 29, "full").help, /castle/);
  assert.match(helpFor(55, objects, 0, "full").name, /bucket/i);
  assert.match(helpFor(60, objects, 0, "full").name, /sign/i);
  const stars = Array.from({ length: 50 }, (_, i) => pickups(rom!, i))
    .flat()
    .filter((p) => p.kind === 2);
  assert.equal(new Set(stars.map((p) => p.id)).size, 220);
});

test("the map follows two real star flags, the bridge and inventory across a load", {
  skip: requireState(stateFile("forest-keys")) || requireState(stateFile("across-spikes")),
}, () => {
  const logic = openCompanion({ rom, kept: {}, keep: () => {} });
  const before = start(stateFile("forest-keys")),
    after = start(stateFile("across-spikes"));
  assert.equal(logic.observe(before.ram).quests, undefined);
  logic.act({ type: "reveal", level: "full" });
  const a = logic.observe(before.ram),
    b = logic.observe(after.ram);
  assert.deepEqual([a.starsLeft, b.starsLeft], [249, 248]);
  assert.deepEqual([a.map!.stars!.length, b.map!.stars!.length], [8, 7]);
  assert.match(a.goal!, /plank.*1333/i);
  assert.match(b.goal!, /lift/);
  assert.ok(a.quests!.some((c) => c.name === "Wooden plank"));
  assert.ok(!b.quests!.some((c) => c.name === "Wooden plank"));
  assert.ok(!a.map!.lying.some((t) => t.y >= 192));
  assert.deepEqual(logic.observe(before.ram).map!.stars, a.map!.stars);
  logic.act({ type: "unexplored", value: "hidden" });
  const hidden = logic.observe(before.ram);
  assert.ok(hidden.map!.stars!.length < a.map!.stars!.length);
  assert.ok(hidden.quests!.length < a.quests!.length);
  assert.equal(hidden.starsLeft, a.starsLeft);
});

for (const [file, tip] of [
  ["minecart-practice", /Minecart/],
  ["tower-practice", /Tower/],
] as const) {
  test("practice dashboard follows " + file + " without recording a room", { skip: requireState(stateFile(file)) }, () => {
    const logic = openCompanion({ rom, kept: {}, keep: () => {} });
    const m = start(stateFile(file));
    const view = logic.observe(m.ram);
    assert.equal(view.on, false);
    assert.equal(view.map, null);
    assert.match(view.practice ?? "", tip);
    const wide = wideView(m);
    wide.viewWidth = 480;
    for (let f = 0; f < 80; f++) {
      wide.beforeFrame();
      m.runFrame();
      assert.equal(wideRenderer(m)!.outWidth, 320);
    }
  });
}

function inTable(vram: Uint8Array, entries: Int16Array, i: number) {
  for (let n = 0; n < 80; n++) {
    const p = 0xd800 + 8 * n;
    if (
      u16(vram, p + 6) === entries[i] + 128 &&
      u16(vram, p) === entries[i + 1] + 128 &&
      vram[p + 2] === entries[i + 2] &&
      u16(vram, p + 4) === (entries[i + 3] & 65535)
    )
      return true;
    if (!vram[p + 3]) break;
  }
  return false;
}
for (const [file, direction] of [
  [village, "Right"],
  [stateFile("forest-keys"), "Left"],
]) {
  test("wide view walking " + direction + ": actor and pickup predictions match the chip, bottom strip and RAM preserved", {
    skip: requireState(file),
  }, () => {
    const plain = start(file),
      wide = start(file);
    const reference = wideView(plain),
      enhanced = wideView(wide);
    for (const view of [reference, enhanced]) {
      view.viewWidth = 640;
      view.viewHeight = 270;
    }
    enhanced.panelsAtEdges = true;
    enhanced.aidOn = true;
    const pass = new ActorPass(rom!);
    plain.onExec(ACTOR_PASS, (m) => pass.draw(m));
    const list = pickups(rom!, u16(plain.ram, AREA));
    let matches = 0,
      actors = 0,
      changed = 0;
    const picks = new Int16Array(128);
    for (let f = 0; f < 145; f++) {
      const n = placePickups(picks, plain.ram, list, u16(plain.ram, CAMERA_X), true);
      const snapshot = pass.entries.slice(0, pass.count * 4);
      reference.beforeFrame();
      enhanced.beforeFrame();
      const mask = f > 75 ? buttonMask(direction) : 0;
      for (const m of [plain, wide]) {
        m.setButtons(0, mask);
        m.runFrame();
      }
      const r = wideRenderer(wide)!,
        original = wideRenderer(plain)!;
      if (!r.mapDrawn || f < 75) continue;
      for (const entries of [picks.subarray(0, 4 * n), snapshot]) {
        for (let i = 0; i < entries.length; i += 4) {
          if (entries[i] < 0 || entries[i] >= 320) continue;
          assert.ok(inTable(plain.vdp.vram, entries, i), direction + " frame " + f + " piece " + entries.slice(i, i + 4));
          if (entries === snapshot) actors++;
          else matches++;
        }
      }
      if (f % 5 !== 0) continue;
      for (let y = 0; y < 224; y++) {
        const base = (r.top + y) * 640;
        if (y < 192) {
          assert.deepEqual(r.pixels.subarray(base + 160, base + 480), original.pixels.subarray(base + 160, base + 480));
          for (let x = 0; x < 640; x++) if (r.pixels[base + x] !== original.pixels[base + x]) changed++;
        } else {
          // The strip stays on its own lines, right under the area, widened to the edges.
          const dest = base;
          for (const [x, to, length] of [
            [0, 0, 104],
            [104, 264, 128],
            [232, 552, 88],
          ]) {
            assert.deepEqual(
              r.pixels.subarray(dest + to, dest + to + length),
              original.pixels.subarray(base + 160 + x, base + 160 + x + length),
            );
          }
          // Between the pieces, the score plank's wood: columns 96-103 repeated on the left, mirrored
          // on the right (never the lives frame's black number box).
          for (let x = 104; x < 264; x++) assert.equal(r.pixels[dest + x], original.pixels[base + 160 + 96 + (x % 8)]);
          for (let x = 392; x < 552; x++) assert.equal(r.pixels[dest + x], original.pixels[base + 160 + 103 - ((x - 392) % 8)]);
        }
      }
    }
    assert.ok(actors > 0 && matches > 0 && changed > 0, JSON.stringify({ actors, matches, changed }));
    assert.deepEqual(wide.ram, plain.ram);
  });
}
