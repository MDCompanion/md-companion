// Dune's Status panel: the reader on the saved states at the start of mission 1, Atreides mission 5
// and Harkonnen mission 9 (skipped without them), and its layout on invented views.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { decodeState } from "../../../machine/src/state.ts";
import { localPath } from "../../shared/localdata.ts";
import { STATUS_OFF, readStatus } from "../status.ts";
import type { DuneStatusView } from "../status.ts";
import { statusLayout } from "../companion/statuspanel.ts";
import type { DuneViews } from "../artmap.ts";

const DIR = process.env.DUNE_STATES ?? localPath("states/dune");
const ram = (name: string): Uint8Array | null => {
  const file = join(DIR, `${name}.state`);
  return existsSync(file) ? (decodeState(new Uint8Array(readFileSync(file))) as { ram: Uint8Array }).ram : null;
};
const summary = (s: DuneStatusView) =>
  s.houses.map((h) => `${h.name}${h.mine ? "*" : ""} ${h.credits} ${h.powerUsed}/${h.powerMade} ${h.units} ${h.buildings}`);

test("mission 1: the quota, the Atreides' credits and yard, the Ordos soldiers", {
  skip: !ram("mission1-start") && "no saved state",
}, () => {
  const s = readStatus(ram("mission1-start")!, true);
  assert.equal(s.quota, 1000);
  assert.deepEqual(summary(s), ["Atreides* 990 0/0 5 1", "Ordos 0 0/0 13 0"]);
  assert.equal(readStatus(ram("mission1-start")!, false), STATUS_OFF, "off the battlefield");
});

test("missions 5 and 9: no quota; the other house's power, units and buildings; sandworms apart", {
  skip: !ram("harkonnen-mission9") && "no saved state",
}, () => {
  const five = readStatus(ram("atreides-mission5")!, true);
  assert.equal(five.quota, 0);
  assert.deepEqual(summary(five), ["Atreides* 1500 0/0 8 1", "Ordos 1000 285/500 18 22"]);
  const nine = readStatus(ram("harkonnen-mission9")!, true);
  assert.deepEqual(summary(nine), ["Harkonnen* 2500 0/0 11 1", "House 4 4010 580/800 25 32"]);
  assert.equal(nine.sandworms, 2);
});

test("the layout: quota line, the player's row first, power short in its own colour", () => {
  const status: DuneStatusView = {
    on: true,
    quota: 2700,
    sandworms: 1,
    houses: [
      { house: 1, name: "Atreides", mine: true, credits: 1200, powerMade: 100, powerUsed: 150, units: 7, buildings: 3 },
      { house: 2, name: "Ordos", mine: false, credits: 200, powerMade: 100, powerUsed: 75, units: 10, buildings: 6 },
    ],
  };
  const l = statusLayout({ status } as DuneViews);
  assert.equal(l.quota, "Spice quota: 2700 credits (you have 1200)");
  assert.deepEqual(
    l.rows.map((r) => [r.name, r.power, r.short]),
    [
      ["Atreides", "150 / 100", true],
      ["Ordos", "75 / 100", false],
    ],
  );
  assert.equal(l.note, "Sandworms: 1");
  assert.equal(statusLayout({ status: STATUS_OFF } as DuneViews).note, "Shown on the battlefield.");
});
