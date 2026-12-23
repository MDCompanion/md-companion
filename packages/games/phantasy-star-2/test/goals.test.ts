// The goal line: read from the saved positions where there is one, and from made-up work RAM for
// the steps no saved position reaches.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { localPath } from "../../shared/localdata.ts";
import { goalOf } from "../goals.ts";

const state = (name: string) => localPath(`states/phantasy-star-2/${name}.state`);
const ramOf = (name: string) => (decodeState(new Uint8Array(readFileSync(state(name)))) as MachineState).ram;

test("in Paseo the goal is Arima; at Shure's door, after Arima, it is Shure", {
  skip: !existsSync(state("ps2_shure")) && "needs the saved positions",
}, () => {
  assert.match(goalOf(ramOf("ps2_town"))!, /Arima/);
  assert.match(goalOf(ramOf("ps2_shure"))!, /^Search Shure/);
});

/** Work RAM with Rolf alone, holding `items`, and the given story bytes set. */
function made(items: number[], bytes: [number, number][] = []): Uint8Array {
  const ram = new Uint8Array(0x10000);
  ram.set(items, 0xc028);
  for (const [at, value] of bytes) ram[at] = value;
  return ram;
}

test("items and story bytes pick the step, the latest first", () => {
  assert.match(goalOf(made([0x09]))!, /Nido Tower/);
  assert.match(goalOf(made([0x7c]))!, /Teim to her father/);
  assert.match(goalOf(made([], [[0xc715, 1]]))!, /^Get the Recorder/);
  assert.match(goalOf(made([0x8a], [[0xc715, 1]]))!, /^Take the Recorder/);
  assert.match(goalOf(made([0x04], [[0xc716, 1]]))!, /Maruera Gum/);
  assert.match(
    goalOf(
      made(
        [],
        [
          [0xc734, 1],
          [0xc733, 1],
          [0xc72d, 1],
        ],
      ),
    )!,
    /\(Yellow, Blue still shut\)/,
  );
  assert.equal(
    goalOf(
      made(
        [],
        [
          [0xc734, 1],
          [0xc733, 1],
          [0xc731, 1],
          [0xc72f, 1],
          [0xc72d, 1],
        ],
      ),
    ),
    undefined,
  );
});

// The two bytes for each dam have to agree before the Army Eye scene (dam check at $81E6).
const dams = made([], [[0xc734, 1]]);
dams.fill(1, 0xc72c, 0xc734);
test("all four complete dam records start the Army Eye encounter", () => {
  assert.match(goalOf(dams)!, /Army Eyes/);
});

const steps: [string, number[], [number, number][], RegExp][] = [
  ["Paseo", [], [], /Go to Arima/],
  ["Arima visited", [], [[0xc705, 5]], /Search Shure/],
  ["Key Tube", [3], [], /Put the Key Tube/],
  ["bridge", [], [[0xc72b, 1]], /Roron/],
  ["scooter", [], [[0xc716, 1]], /tree on Uzo/],
  ["leaf", [11], [[0xc716, 1]], /inventor in Kueri/],
  ["underwater", [4], [[0xc641, 0x13]], /passage into Climatrol/],
  ["top floor", [4], [[0xc641, 0x3d]], /Neifirst/],
  [
    "Prism with another party member at home",
    [],
    [
      [0xc743, 2],
      [0xc78e, 1],
    ],
    /Bring the Aeroprism/,
  ],
  [
    "sword left behind",
    [],
    [
      [0xc744, 1],
      [0xc78f, 1],
    ],
    /Bring the Nei Sword/,
  ],
  ["Climatrol", [], [[0xc737, 1]], /Commander/],
  [
    "dam mission",
    [],
    [
      [0xc736, 1],
      [0xc737, 1],
    ],
    /Learn Musik/,
  ],
  ["Musik", [], [[0xc734, 1]], /Red, Yellow, Blue, Green/],
  ["Gaira", [], [[0xc641, 0x41]], /damage zones/],
  [
    "Gaira alarm",
    [],
    [
      [0xc641, 0x41],
      [0xc73e, 1],
    ],
    /turn north/,
  ],
  [
    "Tyler's rescue",
    [],
    [
      [0xc73f, 1],
      [0xc641, 4],
    ],
    /spaceship/,
  ],
  [
    "Skure",
    [],
    [
      [0xc73f, 1],
      [0xc641, 3],
    ],
    /Aukba/,
  ],
  ["Crevice", [], [[0xc641, 0x15]], /Keep Rolf alive/],
  [
    "mansion",
    [],
    [
      [0xc641, 0x11],
      [0xc78e, 1],
    ],
    /speak to Lutz/,
  ],
  [
    "first gift",
    [],
    [
      [0xc641, 0x11],
      [0xc743, 2],
    ],
    /Aeroprism/,
  ],
  ["Prism", [13], [[0xc78e, 1]], /Menobe, Guaron, Ikuto, Naval/],
  ["Naval first", [13, 0xd4, 0x55, 0x27], [], /Menobe, Guaron, Ikuto\./],
  ["Menobe", [13, 0x27, 0x28], [], /needed: Guaron, Ikuto, Naval/],
  ["Guaron", [13, 0x3d, 0x3e], [], /needed: Menobe, Ikuto, Naval/],
  ["Ikuto", [13, 0x6d, 0x7a], [], /needed: Menobe, Guaron, Naval/],
  ["all eight", [13, 0x27, 0x28, 0x3d, 0x3e, 0x54, 0x55, 0x6d, 0xfa], [], /Bring all eight/],
  ["second gift", [13], [[0xc744, 1]], /Take the Nei Sword/],
  ["sword equipped", [13, 0xec], [[0xc744, 1]], /send you to Noah/],
  ["Noah", [0xec], [[0xc641, 0x63]], /Dark Force/],
  [
    "trap gone",
    [0xec],
    [
      [0xc641, 0x64],
      [0xc745, 1],
    ],
    /Face Mother Brain/,
  ],
  [
    "passage open",
    [0xec],
    [
      [0xc641, 0x64],
      [0xc745, 1],
      [0xc747, 1],
    ],
    /Earthmen/,
  ],
];
for (const [name, items, bytes, expected] of steps) {
  test(`next goal after ${name}`, () => assert.match(goalOf(made(items, bytes))!, expected));
}

test("the planet and the visit to Aukba advance the field goal before meeting Lutz", () => {
  const ram = made([], [[0xc73f, 1]]);
  assert.match(goalOf(ram)!, /spaceship/);
  ram[0xc659] = 1; // planet_index is a big-endian word.
  assert.match(goalOf(ram)!, /Skure to Aukba/);
  ram[0xc70a] = 0x0a;
  assert.match(goalOf(ram)!, /Crevice to Esper Mansion/);
  ram[0xc641] = 3;
  assert.match(goalOf(ram)!, /Crevice to Esper Mansion/);
  ram[0xc743] = 2;
  assert.match(goalOf(ram)!, /Aeroprism/);
});
