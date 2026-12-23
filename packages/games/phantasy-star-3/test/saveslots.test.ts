// Phantasy Star III's own save slots for the fog of war (saveslots.ts): the rules on
// invented memory built from the measured facts, then the real game by buttons (needs the ROM and
// the test position ps3_saved; skipped without them), and Phantasy Star II left as it was.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import type { FogGame } from "../../shared/fog.ts";
import { Explored } from "../../shared/explored.ts";
import { wideView as ps2WideView } from "../../phantasy-star-2/wideview.ts";
import { wideView } from "../wideview.ts";
import { AREA_BYTES, DATA_BYTES, NEAR, PIECES, SaveSlots, slotData, slotDistance, slotNearRam, slotValid } from "../saveslots.ts";
import { localPath } from "../../shared/localdata.ts";
import { drawWide } from "../../../wideview/render.ts";

const HEADER = "PHANTASY STAR3";

/** Save memory as the game leaves it after saving `ram` into `slot` (flag 0, header, the pieces). */
function saveInto(battery: Uint8Array, ram: Uint8Array, slot: number): void {
  const at = slot * AREA_BYTES;
  battery[at + 1] = 0;
  for (let i = 0; i < HEADER.length; i++) battery[at + 2 + i] = HEADER.charCodeAt(i);
  for (const [r, off, len] of PIECES) battery.set(ram.subarray(r, r + len), at + off);
}

/** Work RAM with every byte of the saved pieces made up. */
function inventedRam(seed: number): Uint8Array {
  const ram = new Uint8Array(0x10000);
  for (let i = 0; i < ram.length; i++) ram[i] = (i * 13 + seed * 101 + 7) & 0xff;
  return ram;
}

test("the game's table of what a save holds: 17 pieces, 1,803 bytes, inside an area of $800 after the checksum", () => {
  assert.equal(PIECES.length, 17);
  assert.equal(DATA_BYTES, 1803);
  for (const [, off, len] of PIECES) assert.ok(off >= 0x14 && off + len <= AREA_BYTES, `piece at ${off}`);
  // No two pieces overlap in the area.
  const used = new Uint8Array(AREA_BYTES);
  for (const [, off, len] of PIECES) for (let i = off; i < off + len; i++) used[i]++;
  assert.ok(used.every((n) => n <= 1));
});

test("a slot is finished when its flag is 0 and the header is in place; $FF (a save under way, or blank memory) is not", () => {
  const battery = new Uint8Array(0x2000).fill(0xff);
  const ram = inventedRam(1);
  assert.equal(slotValid(battery, 0), false);
  saveInto(battery, ram, 1);
  assert.equal(slotValid(battery, 1), true);
  assert.equal(slotValid(battery, 0), false);
  battery[AREA_BYTES + 1] = 0xff;
  assert.equal(slotValid(battery, 1), false, "flag $FF: under way");
  battery[AREA_BYTES + 1] = 0;
  battery[AREA_BYTES + 5] ^= 1;
  assert.equal(slotValid(battery, 1), false, "header changed");
});

test("the slot near work RAM: up to NEAR bytes may differ, and the bytes a load rewrites are not counted", () => {
  const battery = new Uint8Array(0x2000).fill(0xff);
  const ram = inventedRam(2);
  saveInto(battery, ram, 0);
  assert.equal(slotDistance(battery, ram, 0), 0);
  assert.equal(slotNearRam(battery, ram), 0);
  // The load's rewrite of the object records (44 bytes) does not count.
  for (let k = 4; k < 8; k++) ram[0xc000 + k] ^= 0xff;
  for (let r = 1; r <= 5; r++) for (let k = 4; k < 12; k++) ram[0xc000 + r * 0x80 + k] ^= 0xff;
  assert.equal(slotDistance(battery, ram, 0), 0);
  // A few bytes moved on the frame (9 and 2 were measured): still that slot.
  for (let i = 0; i < NEAR; i++) ram[0xbf00 + i] ^= 0xff;
  assert.equal(slotDistance(battery, ram, 0), NEAR);
  assert.equal(slotNearRam(battery, ram), 0);
  ram[0xbf00 + NEAR] ^= 0xff;
  assert.equal(slotNearRam(battery, ram), -1, "one more: another line of play");
  // The key is the slot's data in the table's order, from save memory.
  const data = slotData(battery, 0);
  assert.equal(data.length, DATA_BYTES);
  assert.equal(data[0], battery[PIECES[0][1]]);
});

/** What SaveSlots reads of a machine: the frame, save memory and work RAM. */
function stub(): { frame: number; battery: Uint8Array; ram: Uint8Array } {
  return { frame: 100, battery: new Uint8Array(0x2000).fill(0xff), ram: inventedRam(3) };
}

test("a save is told once, on the frame its burst ends with the slot finished (the frames measured)", () => {
  const m = stub();
  const slots = new SaveSlots(m as unknown as Genesis);
  const step = (w: number, r: number) => {
    m.frame++;
    return slots.slotEvent(w, r);
  };
  assert.equal(step(0, 0), null);
  // Frame 1: the area cleared, flag $FF, the data written.
  saveInto(m.battery, m.ram, 1);
  m.battery[AREA_BYTES + 1] = 0xff;
  assert.equal(step(3853, 101), null);
  // Frame 2: header and checksum, the backup begun (more reads than writes: not a load).
  assert.equal(step(972, 2881), null);
  // Frame 3: the backup finished, the flag cleared; a few bytes of work RAM have moved.
  m.battery[AREA_BYTES + 1] = 0;
  for (let i = 0; i < 9; i++) m.ram[0xd200 + i] ^= 1;
  assert.deepEqual(step(1096, 1112), { kind: "save", slot: 1 });
  assert.equal(step(0, 0), null);
});

test("a load is told when a burst of reads without writes reaches LOAD_READS and work RAM is near the slot; a title check alone is not", () => {
  const m = stub();
  const slots = new SaveSlots(m as unknown as Genesis);
  const step = (w: number, r: number) => {
    m.frame++;
    return slots.slotEvent(w, r);
  };
  const saved = inventedRam(4);
  saveInto(m.battery, saved, 0);
  step(0, 0);
  // The title checks the slot (2,047 reads) while work RAM is something else, a frame later the other.
  assert.equal(step(0, 2047), null);
  step(0, 0);
  assert.equal(step(0, 2047), null);
  step(0, 0);
  // The load: 2,822 reads, then 1,028 with the data in work RAM.
  assert.equal(step(0, 2822), null);
  m.ram.set(saved);
  assert.deepEqual(step(0, 1028), { kind: "load", slot: 0 });
  // A check of the same slot later, the data still in work RAM, is too short to be a load.
  step(0, 0);
  assert.equal(step(0, 2047), null);
});

test("a save into one slot is told as that slot when the other holds the same data", () => {
  const m = stub();
  const slots = new SaveSlots(m as unknown as Genesis);
  saveInto(m.battery, m.ram, 0);
  m.frame++;
  slots.slotEvent(0, 0);
  m.ram[0xd01e] ^= 1; // the new save differs by a byte; slot 0 is still within NEAR
  saveInto(m.battery, m.ram, 1);
  m.frame++;
  assert.deepEqual(slots.slotEvent(4000, 0), { kind: "save", slot: 1 });
});

test("Phantasy Star II's wide view watches its own saves with its own watcher (slotInRam -1, slotEvent given)", () => {
  const m = { rom: new Uint8Array(0x1000), ram: new Uint8Array(0x10000) } as unknown as Genesis;
  const view = ps2WideView(m);
  const game = (view.fog as unknown as { game: FogGame }).game;
  assert.equal(game.slotInRam(), -1);
  assert.equal(typeof game.slotEvent, "function");
});

const found = findGames().find((g) => g.known.game.id === "phantasy-star-3");
const SAVED = localPath("runtime/dev/ps3_saved.state");
const ready = found && existsSync(SAVED);

test("the game's own saves in slots 0 and 1 each keep their snapshot, and loading either gives back the record of that save", {
  skip: ready ? false : "no Phantasy Star III ROM or no test position ps3_saved",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const left = new Float32Array(4096);
  const right = new Float32Array(4096);
  let m = new Genesis(rom, { render: drawWide, sound: true, battery: true });
  m.restore(decodeState(new Uint8Array(readFileSync(SAVED))) as MachineState);
  let v = wideView(m);
  const ramWord = (a: number) => (m.ram[a] << 8) | m.ram[a + 1];
  const frame = (mask: number) => {
    m.setButtons(0, mask);
    v.beforeFrame();
    m.runFrame();
    m.sound!.drain(left, right);
  };
  const idle = (n: number) => {
    for (let i = 0; i < n; i++) frame(0);
  };
  const press = (b: string, hold: number) => {
    for (let i = 0; i < hold; i++) frame(buttonMask(b));
  };
  // One step is 8 pixels: hold until the leader ($C088 x, $C08A y) has moved that way.
  const go = (dir: string, n: number) => {
    const axis = dir === "Left" || dir === "Right" ? 0xc088 : 0xc08a;
    for (let k = 0; k < n; k++) {
      const start = ramWord(axis);
      let f = 0;
      while (ramWord(axis) === start && f < 40) {
        frame(buttonMask(dir));
        f++;
      }
      while ((ramWord(axis) - start) % 8 !== 0 && f < 80) {
        frame(0);
        f++;
      }
      idle(2);
    }
  };
  const door = (dir: string) => {
    const map = ramWord(0xd022);
    for (let f = 0; ramWord(0xd022) === map && f < 120; f++) frame(buttonMask(dir));
    idle(120);
  };
  // The save: the presses of scripts/save.script.json from its A at frame 17359 (the slot is
  // chosen by the C at +251; a Down at +231 moves to the second slot).
  const save = (slot: number) => {
    const before = v.fog.lastGameSave;
    press("A", 1);
    let t = 1;
    for (const c of [62, 110, 188, 251, 311, 351, 382, 425, 447, 468, 489, 510, 539]) {
      if (slot === 1 && c === 251) {
        idle(231 - t);
        press("Down", 2);
        t = 233;
      }
      idle(c - t);
      press("C", 1);
      t = c + 1;
    }
    idle(40);
    assert.notEqual(v.fog.lastGameSave, before, `a save into slot ${slot} was seen`);
    assert.equal(v.fog.lastGameSave!.slot, slot);
  };

  idle(30);
  save(0);
  const record0 = v.explored.encode();
  // Out to map 118, a walk there (more is explored), back to the same place on map 198.
  go("Down", 2);
  go("Left", 6);
  door("Down");
  go("Left", 6);
  go("Up", 1);
  go("Right", 6);
  door("Up");
  go("Up", 1);
  go("Right", 6);
  go("Up", 2);
  assert.ok(v.explored.count() > Explored.decode(record0).count(), "more was explored after the first save");
  save(1);
  const record1 = v.explored.encode();
  assert.notEqual(record1, record0);
  // Out again, then the console is switched off and on (the player hands on the snapshots).
  go("Down", 2);
  go("Left", 6);
  door("Down");
  const battery = m.battery!.slice();
  const kept = v.cartridgeSave();

  for (const [slot, want] of [
    [0, record0],
    [1, record1],
  ] as [number, string][]) {
    m = new Genesis(rom, { render: drawWide, sound: true, battery: battery.slice() });
    v = wideView(m);
    v.cartridgeLoad(kept);
    // The title, as scripts/save.script.json after its power cycle; with two saves a list of
    // slots follows (a Down for the second).
    let t = 0;
    const title: [number, string, number][] = [
      [700, "Start", 4],
      [974, "C", 3],
      [1034, "C", 3],
      [1095, "C", 3],
      [1152, "C", 3],
    ];
    if (slot === 1) title.push([1250, "Down", 2]);
    title.push([1280, "C", 3]);
    for (const [at, b, hold] of title) {
      idle(at - t);
      press(b, hold);
      t = at + hold;
    }
    idle(40);
    assert.ok(v.fog.lastGameLoad, `a load of slot ${slot} was seen`);
    assert.equal(v.fog.lastGameLoad!.slot, slot);
    assert.equal(v.fog.lastGameLoad!.found, true);
    assert.equal(v.explored.encode(), want, `the record after loading slot ${slot} is the one at its save`);
  }
});
