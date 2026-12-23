// Phantasy Star II's own save slots for the fog of war (saveslots.ts): the rules on invented
// memory built from the measured facts, then the real game by buttons (needs the ROM, the test
// position ps2_town and a local copy of the save script, local/runtime/ps2save.script.json; skipped
// without them).

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { Explored } from "../../shared/explored.ts";
import { wideView } from "../wideview.ts";
import {
  AREA_BYTES,
  CHECKSUM,
  DATA_BYTES,
  IN_USE,
  PIECES,
  SLOT_CHOSEN,
  SLOTS,
  SaveSlots,
  slotChecksum,
  slotData,
  slotDistance,
  slotKeyBytes,
  slotNearRam,
  slotValid,
} from "../saveslots.ts";
import { localPath } from "../../shared/localdata.ts";
import { drawWide } from "../../../wideview/render.ts";

/** Save memory as the game leaves it after saving `ram` into `slot`: the slot and its backup, in use, checksum. */
function saveInto(battery: Uint8Array, ram: Uint8Array, slot: number): void {
  ram[0xc69c] = 0xff;
  ram[0xc69d] = 0xff;
  let sum = 0;
  const area = new Uint8Array(AREA_BYTES);
  for (const [r, off, len] of PIECES) area.set(ram.subarray(r, r + len), off);
  for (let i = 0; i < CHECKSUM; i++) sum = (sum + area[i]) & 0xffff;
  ram[0xc69e] = sum >> 8;
  ram[0xc69f] = sum & 0xff;
  area[CHECKSUM] = sum >> 8;
  area[CHECKSUM + 1] = sum & 0xff;
  battery.set(area, slot * AREA_BYTES);
  battery.set(area, (slot + SLOTS) * AREA_BYTES);
}

/** Save memory as the game leaves it on a first power-on: every area empty (data 0, not in use, checksum 0 and right). */
function blankMemory(): Uint8Array {
  const battery = new Uint8Array(0x2000);
  // A fixed text follows the checksum (not summed); one invented byte of it stands for it here.
  for (let s = 0; s < 2 * SLOTS; s++) battery[s * AREA_BYTES + 0x3a0] = 0x41;
  return battery;
}

/** Work RAM of a game in progress: mostly zero, as early in the game, with a few bytes set. */
function inventedRam(seed: number): Uint8Array {
  const ram = new Uint8Array(0x10000);
  for (let i = 0; i < 31; i++) ram[0xc000 + ((i * 37 + seed * 11) % 0x200)] = (i + seed) & 0xff || 1;
  ram[0xc6a0] = 0x41;
  return ram;
}

test("a slot holds 1,024 bytes of work RAM in three pieces that fill its area; four slots, then their backups", () => {
  assert.equal(DATA_BYTES, 1024);
  assert.equal(
    PIECES.reduce((n, p) => n + p[2], 0),
    DATA_BYTES,
  );
  const used = new Uint8Array(AREA_BYTES);
  for (const [, off, len] of PIECES) for (let i = off; i < off + len; i++) used[i]++;
  assert.ok(used.every((n) => n === 1));
  assert.equal(SLOTS * AREA_BYTES * 2, 0x2000);
  // The in-use byte and the checksum are in the last piece (work RAM $C69C, $C69E).
  assert.equal(PIECES[2][0] + IN_USE - PIECES[2][1], 0xc69c);
  assert.equal(PIECES[2][0] + CHECKSUM - PIECES[2][1], 0xc69e);
});

test("a slot counts only when in use and its checksum is right; an empty slot near work RAM is not taken", () => {
  const battery = blankMemory();
  const ram = inventedRam(1);
  for (let s = 0; s < SLOTS; s++) assert.equal(slotValid(battery, s), false, `empty slot ${s}`);
  // Early in a game work RAM is within some 30 bytes of an empty slot: still not a slot in work RAM.
  assert.ok(slotDistance(battery, ram, 0) <= 40);
  assert.equal(slotNearRam(battery, ram), -1);
  saveInto(battery, ram, 2);
  assert.equal(slotValid(battery, 2), true);
  assert.equal(slotChecksum(battery, 2), (battery[2 * AREA_BYTES + CHECKSUM] << 8) | battery[2 * AREA_BYTES + CHECKSUM + 1]);
  assert.equal(slotNearRam(battery, ram), 2);
  battery[2 * AREA_BYTES + 5] ^= 1;
  assert.equal(slotValid(battery, 2), false, "checksum wrong");
  battery[2 * AREA_BYTES + 5] ^= 1;
  battery[2 * AREA_BYTES + IN_USE] = 0;
  assert.equal(slotValid(battery, 2), false, "not in use");
});

test("work RAM must equal the slot exactly; the slot named at $FFDEBC comes first when two hold the same", () => {
  const battery = blankMemory();
  const ram = inventedRam(2);
  saveInto(battery, ram, 1);
  saveInto(battery, ram, 3);
  assert.equal(slotDistance(battery, ram, 1), 0);
  assert.equal(slotNearRam(battery, ram), 1, "nothing named: the first");
  ram[SLOT_CHOSEN + 1] = 3;
  assert.equal(slotNearRam(battery, ram), 3);
  ram[SLOT_CHOSEN + 1] = 2; // names an empty slot: the others are looked at
  assert.equal(slotNearRam(battery, ram), 1);
  ram[0xc010] ^= 0xff;
  assert.equal(slotNearRam(battery, ram), -1, "one byte differs: another line of play");
  const data = slotData(battery, 1);
  assert.equal(data.length, DATA_BYTES);
  assert.equal(data[0x200], battery[AREA_BYTES + 0x200]);
});

test("the snapshot's key is the slot's data and its number: two slots holding the same bytes keep two snapshots", () => {
  const battery = blankMemory();
  const ram = inventedRam(5);
  saveInto(battery, ram, 0);
  saveInto(battery, ram, 1);
  assert.deepEqual(slotData(battery, 0), slotData(battery, 1));
  const k0 = slotKeyBytes(battery, 0);
  const k1 = slotKeyBytes(battery, 1);
  assert.equal(k0.length, DATA_BYTES + 1);
  assert.notDeepEqual(k0, k1);
  assert.deepEqual(new SaveSlots({ battery } as unknown as Genesis).slotBytes(1), k1);
});

/** What SaveSlots reads of a machine: the frame, save memory and work RAM. */
function stub(): { frame: number; battery: Uint8Array; ram: Uint8Array } {
  return { frame: 100, battery: blankMemory(), ram: inventedRam(3) };
}

test("a save is told on its frame (2,048 writes and the menu's 40 reads), with the slot it wrote", () => {
  const m = stub();
  const slots = new SaveSlots(m as unknown as Genesis);
  const step = (w: number, r: number) => {
    m.frame++;
    return slots.slotEvent(w, r);
  };
  assert.equal(step(0, 0), null);
  assert.equal(step(0, 40), null, "the menu lists the slots");
  step(0, 0);
  m.ram[SLOT_CHOSEN + 1] = 2;
  assert.equal(step(0, 1), null, "the chosen slot's in-use byte");
  step(0, 0);
  saveInto(m.battery, m.ram, 2);
  assert.deepEqual(step(2048, 40), { kind: "save", slot: 2 });
  assert.equal(step(0, 0), null);
});

test("a first power-on writes every slot (8,192 writes over three frames) and raises no event", () => {
  const m = stub();
  m.battery.fill(0xff);
  m.ram = new Uint8Array(0x10000);
  const slots = new SaveSlots(m as unknown as Genesis);
  m.frame++;
  slots.slotEvent(0, 0);
  const blank = blankMemory();
  for (const [w, r, upTo] of [
    [2811, 4, 0x0b00],
    [3222, 2, 0x1b00],
    [2159, 2, 0x2000],
  ] as const) {
    m.battery.set(blank.subarray(0, upTo));
    m.frame++;
    assert.equal(slots.slotEvent(w, r), null);
  }
});

test("a title-screen check alone raises no event; the load (1,025 reads) does", () => {
  const m = stub();
  const slots = new SaveSlots(m as unknown as Genesis);
  const step = (w: number, r: number) => {
    m.frame++;
    return slots.slotEvent(w, r);
  };
  const saved = inventedRam(4);
  saveInto(m.battery, saved, 0);
  // Power-on: work RAM is not the slot (about 30 bytes differ).
  m.ram = new Uint8Array(0x10000);
  step(0, 0);
  assert.equal(step(0, 384), null, "the text after each checksum");
  step(0, 0);
  assert.equal(step(0, 1857), null, "the slot and its backup read for the checksum");
  step(0, 0);
  for (let i = 0; i < 3; i++) assert.equal(step(0, 2), null, "the other slots' in-use bytes");
  step(0, 0);
  assert.equal(step(0, 40), null, "the list");
  step(0, 0);
  m.ram.set(saved);
  assert.deepEqual(step(0, 1025), { kind: "load", slot: 0 });
  // The save menu's list later, the slot's data still in work RAM: too few reads to be a load.
  step(0, 0);
  assert.equal(step(0, 40), null);
});

const found = findGames().find((g) => g.known.game.id === "phantasy-star-2");
const TOWN = localPath("runtime/dev/ps2_town.state");
const SCRIPT = localPath("runtime/ps2save.script.json");
const ready = found && existsSync(TOWN) && existsSync(SCRIPT);

test("the game's own saves in two slots each keep their snapshot, and loading either gives back the record of that save", {
  skip: ready ? false : "no Phantasy Star II ROM, no test position ps2_town or no script ps2save",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const script = JSON.parse(readFileSync(SCRIPT, "utf8")) as { frames: number; events: { at: number; hold: number; buttons: string }[] };
  const left = new Float32Array(4096);
  const right = new Float32Array(4096);
  let m = new Genesis(rom, { render: drawWide, sound: true, battery: true });
  m.restore(decodeState(new Uint8Array(readFileSync(TOWN))) as MachineState);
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
  /** The script's presses between its frames `from` and `to`, played from now on, with extra presses. */
  const play = (from: number, to: number, extra: { at: number; hold: number; buttons: string }[] = []) => {
    const masks = new Uint16Array(to - from);
    for (const e of [...script.events, ...extra]) {
      if (e.buttons === "reset") continue;
      for (let f = Math.max(e.at, from); f < Math.min(e.at + e.hold, to); f++) masks[f - from] |= buttonMask(e.buttons);
    }
    for (let i = 0; i < masks.length; i++) frame(masks[i]);
  };
  // Hold a direction until the leader ($FFE40A x, $FFE40E y) has moved `n` pixels that way and stopped.
  const go = (dir: string, n: number) => {
    const axis = dir === "Left" || dir === "Right" ? 0xe40a : 0xe40e;
    const start = ramWord(axis);
    for (let f = 0; Math.abs(ramWord(axis) - start) < n && f < 4 * n; f++) frame(buttonMask(dir));
    idle(20);
  };
  // In the script the door is entered at frame 6590 (the game's mode becomes the building's, $10),
  // the slot list is read at 7029, the save made at 7516, the position ps2_saved is at 7776, and
  // after it two C presses lead out.
  const DOOR = 6590;
  const out = () => {
    for (let k = 0; k < 2; k++) {
      idle(60);
      frame(buttonMask("C"));
      idle(2);
    }
    idle(120);
    assert.equal(m.ram[0xf600], 0x0c, "back on the map");
  };

  // Save into slot 0 as the script does, from the town position.
  assert.equal(m.frame, 5868);
  play(5868, 7776);
  assert.equal(v.fog.lastGameSave?.slot, 0, "a save into slot 0 was seen");
  const record0 = v.explored.encode();
  out();
  // More of the town: down, right, down, then back to the door.
  const x = ramWord(0xe40a);
  const y = ramWord(0xe40e);
  go("Down", 32);
  go("Right", 192);
  go("Down", 64);
  go("Up", 64);
  go("Left", 192);
  go("Up", 32);
  assert.deepEqual([ramWord(0xe40a), ramWord(0xe40e)], [x, y], "back at the door");
  assert.ok(v.explored.count() > Explored.decode(record0).count(), "more was explored after the first save");
  // In at the door, then the script's save with a Down on the slot list: slot 1.
  for (let f = 0; m.ram[0xf600] !== 0x10 && f < 60; f++) frame(buttonMask("Up"));
  assert.equal(m.ram[0xf600], 0x10, "in the building");
  const before = v.fog.lastGameSave;
  play(DOOR + 1, 7776, [{ at: 7048, hold: 3, buttons: "Down" }]);
  assert.notEqual(v.fog.lastGameSave, before, "a second save was seen");
  assert.equal(v.fog.lastGameSave?.slot, 1);
  const record1 = v.explored.encode();
  assert.notEqual(record1, record0);
  out();
  go("Down", 32);
  const battery = m.battery!.slice();
  const kept = v.cartridgeSave();
  // Only walking between the two saves: the two slots hold the same bytes (hence the slot number in the key).
  assert.deepEqual(slotData(battery, 0), slotData(battery, 1));

  for (const [slot, want] of [
    [0, record0],
    [1, record1],
  ] as [number, string][]) {
    // The console switched off and on (the player hands on the snapshots); the title as the
    // script after its power cycle. The title checks each slot in use 30 frames apart: with two,
    // the presses after the checks come 30 frames later. A Down on the list of slots for slot 1.
    m = new Genesis(rom, { render: drawWide, sound: true, battery: battery.slice() });
    v = wideView(m);
    v.cartridgeLoad(kept);
    const extra = slot ? [{ at: 9098, hold: 3, buttons: "Down" }] : [];
    const masks = new Uint16Array(9230 - 7776);
    for (const e of [...script.events, ...extra]) {
      if (e.buttons === "reset" || e.at < 7776) continue;
      const at = e.at > 8900 ? e.at + 30 : e.at;
      for (let f = at; f < Math.min(at + e.hold, 9230); f++) masks[f - 7776] |= buttonMask(e.buttons);
    }
    // Up to the frame of the last press (the load follows it), the title's checks of both slots
    // (1,857 reads each, no writes) have raised no event.
    const last = 9142 + 30 - 7776;
    for (let i = 0; i < last; i++) frame(masks[i]);
    assert.equal(v.fog.lastGameLoad as unknown, null, "the title's checks are not loads"); // unknown: frame() below changes it, so it must not be narrowed to null
    for (let i = last; i < masks.length; i++) frame(masks[i]);
    assert.ok(v.fog.lastGameLoad, `a load of slot ${slot} was seen`);
    assert.equal(v.fog.lastGameLoad!.slot, slot);
    assert.equal(v.fog.lastGameLoad!.found, true);
    assert.equal(v.explored.encode(), want, `the record after loading slot ${slot} is the one at its save`);
  }
});
