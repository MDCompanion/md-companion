// Starflight: the soft-landing Tweak (houserules.ts). First on cartridges of our own: the patch is the
// speed check's branch, at each revision's place, and a ROM without those bytes refuses it. Then, with
// the ROMs in the library and a local saved state at the landing-site map (skipped without them),
// on the real game, pressing buttons only: A chooses Land, then no button at all. Without the Tweak
// the ship bounces twice and loses 40 armour; with it the ship stops at the first touch, no damage.
// Holding A still takes the ship back to orbit.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { patchFits } from "../../../machine/src/patch.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { REV00, REV01 } from "../addresses.ts";
import { game } from "../module.ts";
import { HOUSE_RULES, SOFT_LANDING, softLandingFor } from "../houserules.ts";
import { SurfaceTerrain } from "../terrain.ts";
import { SurfaceMapper } from "../surfacemap.ts";
import { ownRom00, ownRomFile } from "./ownfiles.ts";

const CHECK = [0x0c, 0x50, 0x00, 0x18, 0x6d, 0x00, 0x00, 0x18];
/** The check and the bounce after it (`subi.w #$18,(a0)`), as both revisions have them. */
const CHECK_SUBI = [...CHECK, 0x04, 0x50, 0x00, 0x18];

/** The start-up check: the sum of longs from 0 to `end` ($0F3CCC in revision 00, $0FFFB0 in 01), the header's sum at $18C left out. */
function longSum(rom: Uint8Array, end = 0xf3ccc): number {
  let sum = 0;
  for (let at = 0; at < Math.min(rom.length, end); at += 4)
    if (at !== 0x18c) sum = (sum + ((rom[at] << 24) | (rom[at + 1] << 16) | (rom[at + 2] << 8) | rom[at + 3])) >>> 0;
  return sum;
}

/** A cartridge of our own with the speed check at `at` and the given header serial. */
function cart(at: number, serial: string, words = CHECK): Uint8Array {
  const rom = new Uint8Array(0x10000);
  for (let i = 0; i < 14; i++) rom[0x180 + i] = i < serial.length ? serial.charCodeAt(i) : 0x20;
  rom.set(words, at);
  return rom;
}

test("the Tweak: one rule, off by default, the speed check's blt.w made bra.w, at each revision's place", () => {
  assert.equal(game.houseRules, HOUSE_RULES);
  assert.deepEqual(
    HOUSE_RULES.map((r) => [r.id, r.normal, r.changed]),
    [["landing", "Normal", "Safe"]],
  );
  assert.equal(REV01.rom.LANDING_SPEED_CHECK, 0x74fe);
  assert.equal(REV00.rom.LANDING_SPEED_CHECK, 0x74c0);
  assert.deepEqual(SOFT_LANDING.edits, [
    { at: 0x74fe, expect: CHECK, put: [0x0c, 0x50, 0x00, 0x18, 0x60, 0x00, 0x00, 0x18] },
    { at: 0x7506, expect: [0x04, 0x50, 0x00, 0x18], put: [0x11, 0x50, 0x00, 0x18] },
  ]);
  const rev01 = cart(0x74fe, "GM T-50216 -01", CHECK_SUBI);
  const rev00 = cart(0x74c0, "GM T-50216 -00", CHECK_SUBI);
  assert.equal(softLandingFor(rev01).edits[0].at, 0x74fe);
  assert.equal(softLandingFor(rev00).edits[0].at, 0x74c0);
  assert.equal(softLandingFor(rev00).id, SOFT_LANDING.id);
  assert.ok(patchFits(rev01, softLandingFor(rev01)));
  assert.ok(patchFits(rev00, softLandingFor(rev00)));
  // Revision 01's patch on revision 00, or a ROM whose bytes differ: refused, nothing changed.
  assert.equal(patchFits(rev00, SOFT_LANDING), false);
  // Both revisions add up their ROM at power-on and stop on a blank screen when the sum is wrong.
  for (const [plain, at, end] of [
    [rev00, 0x74c0, 0xf3ccc],
    [rev01, 0x74fe, 0xfffb0],
  ] as const) {
    const patched = plain.slice();
    for (const e of softLandingFor(plain).edits) patched.set(e.put, e.at);
    assert.equal(longSum(patched, end), longSum(plain, end), "the patch keeps the sum of longs");
    assert.deepEqual([...patched.subarray(at, at + 8)], [0x0c, 0x50, 0x00, 0x18, 0x60, 0x00, 0x00, 0x18]);
  }
  assert.equal(patchFits(cart(0x74fe, "GM T-50216 -01", [0x0c, 0x50, 0x00, 0x20, 0x6d, 0x00, 0x00, 0x18]), SOFT_LANDING), false);
});

// ------------------------------------------------------------------ with local game files

const file = ownRomFile();
const rom = file ? cartridgeImage(file) : null;
const START = join(localPath("runtime/dev"), "starflight_landing_site_select.state");

test("both ROMs in the library take the patch at their own place", {
  skip: !rom && "no verified Starflight revision 01 ROM in the ROM folders",
}, () => {
  assert.ok(patchFits(rom!, softLandingFor(rom!)));
  const rom00 = ownRom00();
  if (rom00) {
    assert.equal(softLandingFor(rom00).edits[0].at, 0x74c0);
    assert.ok(patchFits(rom00, softLandingFor(rom00)));
    assert.equal(patchFits(rom00, SOFT_LANDING), false, "revision 01's place is something else in revision 00");
  }
});

for (const [name, own] of [
  ["revision 00", ownRom00],
  ["revision 01", () => rom],
] as const)
  test(`${name} with Safe landing on starts from power-on as it does without`, {
    skip: !own() && `no verified Starflight ${name} ROM in the ROM folders`,
  }, () => {
    const plain = own()!;
    const patched = plain.slice();
    for (const e of softLandingFor(plain).edits) patched.set(e.put, e.at);
    const ram: Uint8Array[] = [];
    for (const r of [plain, patched]) {
      const m = new Genesis(r, { battery: true });
      for (let f = 0; f < 600; f++) m.runFrame();
      ram.push(m.ram.slice());
    }
    assert.deepEqual(ram[1], ram[0], "work RAM differs from the plain game's at frame 600");
  });

interface Landing {
  hits: number;
  armour: number;
  touchdown: number;
  altitude: number;
  speed: number;
  location: number;
  death: number;
  /** The fastest the ship was falling when it reached the ground. */
  impact: number;
}

/** From the landing-site map: A (Land) for 6 frames, then `held` for `frames` frames. */
function land(patched: boolean, held: number, frames: number): Landing & { armourBefore: number } {
  const m = new Genesis(rom!, { render: false, cartridge: readCartridge(rom!, game.cartridge), battery: true });
  m.restore(decodeState(new Uint8Array(readFileSync(START))) as MachineState);
  const a = REV01.ram;
  const word = (at: number) => (m.ram[at] << 8) | m.ram[at + 1];
  const signed = (v: number) => (v << 16) >> 16;
  if (patched) {
    let result = m.applyPatch(softLandingFor(m.rom));
    for (let i = 0; result === "busy" && i < 4; i++) {
      m.runFrame();
      result = m.applyPatch(softLandingFor(m.rom));
    }
    assert.equal(result, "done");
  }
  const armourBefore = word(a.ARMOUR);
  let hits = 0,
    impact = 0;
  for (let f = 0; f < 6 + frames; f++) {
    m.setButtons(0, f < 6 ? buttonMask("A") : held);
    m.runFrame((cpu) => {
      if (cpu.pc === REV01.rom.DAMAGE_ROUTINE) hits++;
      // The touchdown: the altitude has just gone below 0, the speed is the fall.
      if (cpu.pc === REV01.rom.LANDING_SPEED_CHECK - 10) impact = Math.min(impact, signed(word(a.DESCENT_SPEED)));
    });
  }
  return {
    hits,
    armourBefore,
    armour: word(a.ARMOUR),
    touchdown: word(a.TOUCHDOWN),
    altitude: word(a.ALTITUDE),
    speed: signed(word(a.DESCENT_SPEED)),
    location: m.ram[a.LOCATION_CLASS + 1],
    death: m.ram[a.DEATH_CAUSE],
    impact,
  };
}

const skipDrive = !rom
  ? "no verified Starflight revision 01 ROM in the ROM folders"
  : !existsSync(START)
    ? "no developer position landing_site_select"
    : false;

test("no button after Land: the original game bounces the ship twice and takes 40 armour; with the Tweak it stops at the first touch, unharmed", {
  skip: skipDrive,
}, () => {
  const plain = land(false, 0, 600);
  assert.equal(plain.hits, 2, "two hard touchdowns");
  assert.equal(plain.armour, plain.armourBefore - 40);
  assert.ok(plain.impact <= -24, `the first touch was fast: ${plain.impact}`);
  assert.deepEqual([plain.touchdown, plain.altitude, plain.speed, plain.location, plain.death], [1, 0, 0, 4, 0], "down in the end, alive");

  const soft = land(true, 0, 600);
  assert.equal(soft.hits, 0, "no damage");
  assert.equal(soft.armour, soft.armourBefore);
  assert.equal(soft.impact, plain.impact, "the same fall: the descent itself is unchanged");
  assert.deepEqual([soft.touchdown, soft.altitude, soft.speed, soft.location, soft.death], [1, 0, 0, 4, 0], "down, on the surface, alive");
});

test("with the Tweak, holding A still lifts the ship back to orbit, as in the original", { skip: skipDrive }, () => {
  const plain = land(false, buttonMask("A"), 900);
  const soft = land(true, buttonMask("A"), 900);
  assert.equal(plain.location, 2, "back in the star system");
  assert.equal(soft.location, 2);
  assert.equal(soft.hits, 0);
});

test("while the ship comes in to land the wide view's ground is the game's zoomed-out ground", {
  skip: !rom
    ? "no verified Starflight revision 01 ROM in the ROM folders"
    : !existsSync(START) && "no developer position landing_site_select",
}, () => {
  const m = new Genesis(rom!, { render: false, cartridge: readCartridge(rom!, game.cartridge), battery: true });
  m.restore(decodeState(new Uint8Array(readFileSync(START))) as MachineState);
  for (let f = 0; f < 300; f++) {
    m.setButtons(0, f < 6 ? buttonMask("A") : 0);
    m.runFrame();
  }
  const t = new SurfaceTerrain(m);
  assert.ok(t.update());
  assert.ok(t.zoomed, "zoomed out 300 frames after Land");
  // Plane A as the game drew it (scroll 0 then) against the terrain source, one row of 40 cells.
  const vram = m.vdp.vram,
    base = (m.vdp.reg[2] & 0x38) << 10,
    row = 10;
  for (let k = 0; k < 40; k++) {
    const at = base + (row * 64 + k) * 2;
    assert.equal(t.tile((t.worldX >> 3) + k, (t.worldY >> 3) + row), (vram[at] << 8) | vram[at + 1], `cell ${k}`);
  }
});

test("after landing the map takes the day's colours once and does not follow the evening's fade", {
  skip: !rom
    ? "no verified Starflight revision 01 ROM in the ROM folders"
    : !existsSync(START) && "no developer position landing_site_select",
}, () => {
  // Measured from this position: the palette brightens about 60 to 150 frames after Land and dims
  // in steps of 44 frames from about 1,190.
  const m = new Genesis(rom!, { render: false, cartridge: readCartridge(rom!, game.cartridge), battery: true });
  m.restore(decodeState(new Uint8Array(readFileSync(START))) as MachineState);
  const mapper = new SurfaceMapper(rom!);
  const made: number[] = [];
  for (let f = 0; f < 1400; f++) {
    m.setButtons(0, f < 6 ? buttonMask("A") : 0);
    m.runFrame();
    if (f % 4 === 0 && mapper.update(m.ram.slice())) made.push(f);
  }
  assert.ok(made.length >= 1, "a picture was made");
  assert.ok(
    made.every((f) => f < 1000),
    `pictures made at frames ${made.join(", ")}`,
  );
  assert.ok(mapper.view, "the map is still shown");
});
