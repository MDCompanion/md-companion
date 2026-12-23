// Hired shadowrunner reader and panel view (runners.ts, companion/runnersdraw.ts): invented RAM
// and ROM tables, then (when the ROM and runner-hired.state exist) checked against the game's own
// character screen read from video memory.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AreaTracker,
  CLIPS,
  MENTAL,
  NAME,
  PHYSICAL,
  RECORD,
  RECORD_BYTES,
  RECORD_FLAGS,
  RECORD_IN_USE,
  ROUNDS,
  panelViews,
  partyViews,
} from "../panels.ts";
import { ITEMS, ITEM_BYTES, SPELL_FIRST } from "../shops.ts";
import {
  CYBERWARE,
  FULL_NAME,
  HAND_RAZORS_TEXT,
  HIRE_TERM,
  ITEM_USES,
  NO_RUNNERS,
  RUNNER_ID_1,
  RUNNER_ID_2,
  SPURS_TEXT,
  UNARMED_TEXT,
  WEAPON_ID,
  WEAPON_SLOT,
  readRunners,
  runnersView,
} from "../runners.ts";
import { ammoLine, hireLabel, runnerDanger, runnerSummary } from "../companion/runnersdraw.ts";
import { Follower } from "../bot/follow.ts";
import { shadowrunRom, startAt, stateFile } from "../bot/run.ts";

function putStr(buf: Uint8Array, at: number, s: string, end = 0xff): void {
  for (let i = 0; i < s.length; i++) buf[at + i] = s.charCodeAt(i);
  if (end >= 0) buf[at + s.length] = end;
}

function fakeRom(): Uint8Array {
  const rom = new Uint8Array(0xd6000);
  putStr(rom, ITEMS + 0 * ITEM_BYTES, " Streetline \x80   Special  ");
  putStr(rom, ITEMS + 1 * ITEM_BYTES, " Model 101T \x80Light Pistol");
  putStr(rom, ITEMS + 11 * ITEM_BYTES, "Roomsweeper \x80  Shotgun   ");
  putStr(rom, ITEMS + 12 * ITEM_BYTES, "    Frag    \x80   Grenade  ");
  putStr(rom, ITEMS + 15 * ITEM_BYTES, "   Medkit   \x80            ");
  putStr(rom, ITEMS + (SPELL_FIRST + 1) * ITEM_BYTES, " Flame Bolt  ");
  putStr(rom, SPURS_TEXT, "   Spurs");
  putStr(rom, HAND_RAZORS_TEXT, "Hand Razors");
  putStr(rom, UNARMED_TEXT, "   Empty\x80    Hand\x80        \x80           ");
  return rom;
}

function putRunner(
  ram: Uint8Array,
  slot: 1 | 2,
  opts: {
    id: number;
    name: string;
    phys: number;
    ment: number;
    weaponSlot: number;
    weaponId: number;
    rounds: number;
    clips: number;
    hireTerm: number;
    cyber?: number;
    uses?: number;
  },
): void {
  const base = RECORD + slot * RECORD_BYTES;
  ram[base + RECORD_FLAGS] = RECORD_IN_USE;
  ram[slot === 1 ? RUNNER_ID_1 : RUNNER_ID_2] = opts.id;
  putStr(ram, base + FULL_NAME, opts.name.padEnd(13, " ").slice(0, 13));
  ram[base + PHYSICAL] = opts.phys;
  ram[base + MENTAL] = opts.ment;
  ram[base + WEAPON_SLOT] = opts.weaponSlot;
  ram[base + WEAPON_ID] = opts.weaponId;
  ram[base + ROUNDS] = opts.rounds;
  ram[base + CLIPS] = opts.clips;
  ram[base + HIRE_TERM] = opts.hireTerm;
  if (opts.cyber !== undefined) {
    ram[base + CYBERWARE] = (opts.cyber >> 8) & 0xff;
    ram[base + CYBERWARE + 1] = opts.cyber & 0xff;
  }
  if (opts.uses !== undefined && opts.weaponSlot < 8) {
    ram[base + ITEM_USES + opts.weaponSlot] = opts.uses;
  }
}

test("readRunners returns empty when no runner slot is active", () => {
  const rom = fakeRom();
  const ram = new Uint8Array(0x10000);
  ram[RUNNER_ID_1] = 0xff;
  ram[RUNNER_ID_2] = 0xff;
  assert.deepEqual(readRunners(rom, ram), []);
});

test("readRunners decodes gun, spell, grenade, non-gun item, unarmed and hire terms across both slots", () => {
  const rom = fakeRom();
  const ram = new Uint8Array(0x10000);
  putRunner(ram, 1, { id: 1, name: "    Ricky    ", phys: 10, ment: 8, weaponSlot: 0, weaponId: 1, rounds: 6, clips: 2, hireTerm: 0x00 });
  putRunner(ram, 2, {
    id: 2,
    name: "Winston Marrs",
    phys: 3,
    ment: 10,
    weaponSlot: 0xff,
    weaponId: 2,
    rounds: 89,
    clips: 4,
    hireTerm: 0xff,
  });
  assert.deepEqual(readRunners(rom, ram), [
    {
      slot: 1,
      id: 1,
      name: "Ricky",
      physical: 10,
      mental: 8,
      weapon: "Streetline (special)",
      weaponKind: "gun",
      rounds: 6,
      clips: 2,
      hire: "run",
    },
    {
      slot: 2,
      id: 2,
      name: "Winston Marrs",
      physical: 3,
      mental: 10,
      weapon: "Flame Bolt",
      weaponKind: "spell",
      rounds: null,
      clips: null,
      hire: "life",
    },
  ]);

  // Grenade uses slot count; unarmed checks cyberware spurs / hand razors.
  putRunner(ram, 1, { id: 3, name: "Trent", phys: 7, ment: 7, weaponSlot: 2, weaponId: 13, rounds: 0, clips: 0, hireTerm: 0x00, uses: 4 });
  putRunner(ram, 2, {
    id: 7,
    name: "  Two Fists  ",
    phys: 10,
    ment: 10,
    weaponSlot: 0x7f,
    weaponId: 0,
    rounds: 0,
    clips: 0,
    hireTerm: 0xff,
    cyber: 0x0008,
  });
  const two = readRunners(rom, ram);
  assert.equal(two[0].weapon, "Frag (grenade)");
  assert.equal(two[0].weaponKind, "grenade");
  assert.equal(two[0].rounds, 4);
  assert.equal(two[0].clips, null);
  assert.equal(two[1].name, "Two Fists");
  assert.equal(two[1].weapon, "Spurs");
  assert.equal(two[1].weaponKind, "unarmed");
  assert.equal(two[1].rounds, null);

  // ROM $3730: only item IDs 1..12 are guns; ID 16 (Medkit) is not a gun and carries no rounds or clips.
  putRunner(ram, 1, { id: 4, name: "Petr Uvehr", phys: 10, ment: 10, weaponSlot: 0, weaponId: 12, rounds: 8, clips: 3, hireTerm: 0x00 });
  putRunner(ram, 2, { id: 5, name: "Walking Bear", phys: 10, ment: 10, weaponSlot: 1, weaponId: 16, rounds: 9, clips: 5, hireTerm: 0x00 });
  const boundary = readRunners(rom, ram);
  assert.equal(boundary[0].weapon, "Roomsweeper (shotgun)");
  assert.equal(boundary[0].weaponKind, "gun");
  assert.equal(boundary[0].rounds, 8);
  assert.equal(boundary[0].clips, 3);
  assert.equal(boundary[1].weapon, "Medkit");
  assert.equal(boundary[1].weaponKind, "item");
  assert.equal(boundary[1].rounds, null);
  assert.equal(boundary[1].clips, null);
  assert.equal(ammoLine(boundary[1]), "");
});

test("runnersView and drawing helpers handle no game, no runner, one, two and a runner down", () => {
  const rom = fakeRom();
  const empty = new Uint8Array(0x10000);
  assert.deepEqual(panelViews(new AreaTracker(rom), empty).runners, NO_RUNNERS);
  assert.equal(runnerSummary(NO_RUNNERS), "Start a game to see this.");

  // Player present, no runners hired.
  const ram = new Uint8Array(0x10000);
  putStr(ram, RECORD + NAME, "JOSHUA    ", -1);
  const none = panelViews(new AreaTracker(rom), ram).runners;
  assert.equal(none.on, true);
  assert.deepEqual(none.runners, []);
  assert.equal(runnerSummary(none), "No runners hired.");

  // One runner healthy.
  putRunner(ram, 1, { id: 1, name: "    Ricky    ", phys: 10, ment: 10, weaponSlot: 0, weaponId: 1, rounds: 6, clips: 2, hireTerm: 0x00 });
  const one = runnersView(rom, ram);
  assert.equal(one.runners.length, 1);
  assert.equal(runnerSummary(one), "1 runner hired.");
  assert.equal(runnerDanger(one.runners[0]), false);
  assert.equal(hireLabel(one.runners[0].hire), "Single run");
  assert.equal(ammoLine(one.runners[0]), "6 rounds, 2 clips");

  // Two runners: second runner down (physical 0, mental 2), permanent hire, spell readied.
  putRunner(ram, 2, {
    id: 2,
    name: "Winston Marrs",
    phys: 0,
    ment: 2,
    weaponSlot: 0xff,
    weaponId: 2,
    rounds: 89,
    clips: 0,
    hireTerm: 0xff,
  });
  const two = panelViews(new AreaTracker(rom), ram).runners;
  assert.equal(two.runners.length, 2);
  assert.equal(runnerSummary(two), "2 runners hired.");
  assert.equal(runnerDanger(two.runners[0]), false);
  assert.equal(runnerDanger(two.runners[1]), true);
  assert.equal(hireLabel(two.runners[1].hire), "For life");
  assert.equal(ammoLine(two.runners[1]), "Spell");

  // Mental health low alone also triggers danger.
  assert.equal(runnerDanger({ physical: 10, mental: 3 }), true);
  assert.equal(runnerDanger({ physical: 4, mental: 4 }), false);
  assert.equal(ammoLine({ weaponKind: "grenade", rounds: 3, clips: null }), "3 left");
  assert.equal(ammoLine({ weaponKind: "unarmed", rounds: null, clips: null }), "Unarmed");
});

const rom = shadowrunRom();
const HIRED = stateFile("runner-hired.state");

function readPlaneAText(romBytes: Uint8Array, fw: Follower): string {
  const r16 = (a: number) => (romBytes[a] << 8) | romBytes[a + 1];
  const tileToChar = new Map<number, string>();
  for (let c = 0x20; c <= 0x7e; c++) {
    let idx = c - 0x20;
    if (idx >= 0x3d) idx -= 4;
    const t = r16(0xc1320 + idx * 2) & 0x7ff;
    if (!tileToChar.has(t)) tileToChar.set(t, String.fromCharCode(c));
  }
  const vdp = fw.machine.vdp;
  const base = (vdp.reg[2] & 0x38) << 10;
  const w = [32, 64, 32, 128][vdp.reg[16] & 3];
  const lines: string[] = [];
  for (let r = 0; r < 28; r++) {
    let line = "";
    for (let c = 0; c < 40; c++) {
      const idx = base + (r * w + c) * 2;
      const t = ((vdp.vram[idx] << 8) | vdp.vram[idx + 1]) & 0x7ff;
      line += tileToChar.get(t) ?? " ";
    }
    if (line.trim()) lines.push(line.trim());
  }
  return lines.join("\n");
}

/** Two-digit round count drawn on the game's right-hand party panel (Window plane $F000, cols 34-35, row 9 + slot * 8; ROM $3730 / $06AC46). */
function readPanelRounds(fw: Follower, slot: 0 | 1 | 2): number {
  const vdp = fw.machine.vdp;
  const baseW = (vdp.reg[3] & 0x3c) << 10;
  const row = 9 + slot * 8;
  const tile = (c: number) => ((vdp.vram[baseW + (row * 64 + c) * 2] << 8) | vdp.vram[baseW + (row * 64 + c) * 2 + 1]) & 0x7ff;
  const tens = [0x6d7, 0x6e1, 0x6e2, 0x6e3].indexOf(tile(34));
  const ones = tile(35) - 0x6d7;
  assert.ok(tens >= 0 && ones >= 0 && ones <= 9, `unexpected round tiles $${tile(34).toString(16)} $${tile(35).toString(16)}`);
  return tens * 10 + ones;
}

test("runner-hired.state matches the game's own screens for name, health, weapon, rounds, clips and single-run hire (only $00 seen)", {
  skip: !rom ? "no ROM found" : !HIRED ? "no runner-hired.state" : false,
  timeout: 60000,
}, () => {
  const fw = new Follower(startAt(rom!, HIRED!));
  fw.wait(10);
  const view = panelViews(new AreaTracker(rom!), fw.ram).runners;
  assert.equal(view.on, true);
  assert.equal(view.runners.length, 1);
  const r = view.runners[0];
  assert.equal(r.slot, 1);
  assert.equal(r.id, 1);
  // Only $00 is known for a single run, so assert the exact byte, not just < $80.
  assert.equal(fw.ram[RECORD + RECORD_BYTES + HIRE_TERM], 0x00);
  assert.equal(r.hire, "run");
  assert.equal(r.weapon, "Streetline (special)");
  assert.equal(r.weaponKind, "gun");
  assert.equal(r.rounds, 6);
  assert.equal(runnerDanger(r), false);

  // Open Ricky's character screen (C selects Ricky, Start opens the screen).
  fw.tap("C", 30);
  fw.tap("Start", 60);
  const screen = readPlaneAText(rom!, fw);
  assert.ok(screen.includes(r.name), `screen missing name ${r.name}:\n${screen}`);
  assert.ok(screen.includes(`Physical ${r.physical * 10}%`), `screen missing physical:\n${screen}`);
  assert.ok(screen.includes(`Mental   ${r.mental * 10}%`), `screen missing mental:\n${screen}`);
  for (const part of r.weapon.replace(/[()]/g, "").split(" ")) {
    assert.ok(screen.toLowerCase().includes(part.toLowerCase()), `screen missing weapon part ${part}:\n${screen}`);
  }

  // Open Ricky's Clips sub-screen (4x Left, A): Plane A shows spare clips (ROM $11B60 draws no
  // round marks on the Clips sub-screen itself), while the Window-plane party panel beside it
  // shows each member's current rounds as two digit tiles (row 9 for slot 0, row 17 for slot 1).
  for (let i = 0; i < 4; i++) fw.tap("Left", 20);
  fw.tap("A", 50);
  const clipsScreen = readPlaneAText(rom!, fw);
  assert.ok(clipsScreen.includes(`Clips  ${r.clips}`), `clips screen missing ${r.clips}:\n${clipsScreen}`);
  assert.equal(readPanelRounds(fw, 1), r.rounds);
  assert.equal(readPanelRounds(fw, 0), fw.ram[RECORD + ROUNDS]);
});

test("a hired runner's 13-letter name reads whole in the party (Status) as in the Runners panel", () => {
  const ram = new Uint8Array(0x10000);
  putStr(ram, RECORD + NAME, "JOSHUA    ", -1);
  putRunner(ram, 1, { id: 1, name: "Winston Marrs", phys: 10, ment: 10, weaponSlot: 0, weaponId: 1, rounds: 6, clips: 2, hireTerm: 0x00 });
  assert.deepEqual(
    partyViews(ram).map((v) => v.name),
    ["JOSHUA", "Winston Marrs"],
  );
  assert.equal(runnersView(fakeRom(), ram).runners[0].name, "Winston Marrs");
});
