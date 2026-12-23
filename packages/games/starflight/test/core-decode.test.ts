import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { decodeGameState, decodeStardate, gameImage, RamView, REV01, screenFromStack } from "../core/index.ts";
import { ownRomPath, ROOT } from "./ownfiles.ts";

function blankRam(): Uint8Array {
  return new Uint8Array(0x10000);
}
function put(ram: Uint8Array, addr: number, bytes: number[]): void {
  ram.set(bytes, addr & 0xffff);
}
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

test("stardate decodes packed-decimal fields and matches the game's hour count", () => {
  const ram = blankRam();
  put(ram, REV01.dateHourBcd.addr, [0x04, 0x03, 0x01, 0x20]); // 04:03-01-4620
  const d = decodeStardate(new RamView(ram))!;
  assert.equal(d.text, "04:03-01-4620");
  assert.equal(d.hoursElapsed, 52);
  put(ram, REV01.dateHourBcd.addr, [0x23, 0x30, 0x12, 0x21]); // last hour of 4621
  assert.equal(decodeStardate(new RamView(ram))!.hoursElapsed, 2 * 8640 - 1);
  put(ram, REV01.dateHourBcd.addr, [0x1a, 0x01, 0x01, 0x20]); // not valid packed decimal
  assert.equal(decodeStardate(new RamView(ram)), null);
});

test("a synthetic snapshot decodes ship, crew and stations", () => {
  const ram = blankRam();
  put(ram, REV01.locationClass.addr, [0, 3]);
  put(ram, REV01.coordX.addr, [0, 130, 0, 101]);
  put(ram, REV01.dateHourBcd.addr, [0x03, 0x01, 0x01, 0x20]);
  put(ram, REV01.balance.addr, [0x00, 0x00, 0xa5, 0xa0]);
  put(ram, REV01.fuelTenths.addr, [0, 175]);
  put(ram, REV01.engineClass.addr, [1, 1, 1, 1, 0, 2, 0, 139, 0, 3]);
  put(ram, REV01.shipName.addr, ascii("TESTSHIP"));
  put(ram, REV01.crewCount.addr, [2]);
  put(ram, REV01.crewSkills.addr, [50, 30, 30, 30, 30, 50, 150, 100, 0, 20]);
  put(ram, REV01.crewVitality.addr, [100, 90]);
  put(ram, REV01.crewRace.addr, [0, 4]);
  put(ram, REV01.crewNames.addr, ascii("ONE     TWO     "));
  put(ram, REV01.stationAssignments.addr, [1, 2, 0, 0, 0]);
  put(ram, REV01.lineBuffer.addr, [...ascii("A LINE"), 0xff]);

  const s = decodeGameState(ram);
  assert.equal(s.location.class, "hyperspace");
  assert.deepEqual(s.location.galaxy, { x: 130, y: 101 });
  assert.equal(s.stardate!.text, "03:01-01-4620");
  assert.deepEqual(
    { ...s.ship },
    {
      name: "TESTSHIP",
      captain: "",
      balance: 42400,
      fuel: 17.5,
      engineClass: 1,
      shieldClass: 1,
      armorClass: 1,
      weaponId: 1,
      cargoPods: 2,
      massTons: 139,
      acceleration: 3,
      // Hold room is 50 a cargo pod; nothing else of these is set in the snapshot.
      holdRoom: 100,
      holdUsed: 0,
      armorPoints: 0,
      shieldPoints: 0,
      systems: [0, 0, 0, 0, 0, 0],
    },
  );
  assert.equal(s.crew.length, 2);
  assert.equal(s.crew[1].race, "Android");
  assert.equal(s.crew[1].skills.navigation, 150);
  assert.equal(s.crew[0].station, "scienceOfficer");
  assert.equal(s.crew[1].station, "navigator");
  assert.equal(s.text.currentLine, "A LINE");
  // Anything not "confirmed" must be visible to the UI as such.
  assert.equal(s.confidence.balance, "confirmed");
  assert.equal(s.confidence.coordX, "probable");
});

test("the location class is its low byte: $FF in the high byte (a game loaded from a save slot, or the title menu listing saves) changes nothing", () => {
  const ram = blankRam();
  put(ram, REV01.locationClass.addr, [0xff, 2]);
  assert.equal(decodeGameState(ram).location.class, "system");
  put(ram, REV01.locationClass.addr, [0xff, 0]);
  assert.equal(decodeGameState(ram).location.class, "title");
});

test("the title screen yields no ship, crew or date", () => {
  const s = decodeGameState(blankRam());
  assert.equal(s.location.class, "title");
  assert.equal(s.ship, null);
  assert.equal(s.stardate, null);
  assert.deepEqual(s.crew, []);
});

test("screen lookup tolerates one stale stack entry between frames", () => {
  assert.equal(screenFromStack([0x006e44, 0x013130]), "starport.corridor");
  assert.equal(screenFromStack([0x006e44, 0x013154, 0x013e58]), "starport.operations");
  assert.equal(screenFromStack([0x00b41c, 0x000346]), "flight");
  assert.equal(screenFromStack([0x123456]), null);
});

// Compares local fixtures (the gitignored fixtures/starflight/) with their recorded states; skipped
// without them.
const root = resolve(ROOT, "fixtures/starflight");
const ramDir = resolve(root, "ram");
const romPath = ownRomPath();
const names = existsSync(ramDir) ? readdirSync(ramDir).filter((f) => f.endsWith(".ram")) : [];
test("golden: local fixtures decode to their recorded GameState", { skip: names.length === 0 || !romPath }, () => {
  const rom = gameImage(new Uint8Array(readFileSync(romPath!)));
  for (const f of names) {
    const expected = JSON.parse(readFileSync(resolve(root, "expected", f.replace(/\.ram$/, ".json")), "utf8"));
    const actual = JSON.parse(JSON.stringify(decodeGameState(new Uint8Array(readFileSync(resolve(ramDir, f))), rom)));
    assert.deepEqual(actual, expected, `fixture ${f}`);
  }
});

test("a planet's richness: its mineral number less this landing's digs, only on the surface of that planet, never below 0", async () => {
  const { richnessNow } = await import("../core/ram/decode.ts");
  const m = { numbers: [80, 35, 5], bio: [0, 0, 0], digTens: 7, landedPlace: 1 };
  assert.equal(richnessNow(m, 1, true), 28);
  assert.equal(richnessNow(m, 1, false), 35); // after leaving the game has already taken them off the word
  assert.equal(richnessNow(m, 0, true), 80);
  assert.equal(richnessNow({ ...m, landedPlace: 2 }, 2, true), 0);
  assert.equal(richnessNow(m, 3, true), null);
});
