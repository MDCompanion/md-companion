// The Tweak start check's judgement, on made-up runs (the check itself needs real ROMs).

import { test } from "node:test";
import assert from "node:assert/strict";
import { faults, flatness, type Run } from "./tweakcheck.ts";

const run = (over: Partial<Run> = {}): Run => ({ vectors: new Map([[32, 5]]), halted: "", flat: 0.6, ram: new Uint8Array(100), ...over });

test("a Tweak that starts as the plain game passes", () => {
  assert.deepEqual(faults(run(), run({ ram: new Uint8Array(100).fill(1, 0, 10) })), []);
});

test("a new exception, a halt, a blank picture or far work RAM each fail", () => {
  assert.equal(
    faults(
      run(),
      run({
        vectors: new Map([
          [32, 9],
          [4, 1],
        ]),
      }),
    ).length,
    1,
  );
  assert.equal(faults(run(), run({ halted: "double bus fault" })).length, 1);
  assert.equal(faults(run(), run({ flat: 1 })).length, 1);
  assert.equal(faults(run({ flat: 1 }), run({ flat: 1 })).length, 0, "a plain game that is blank too is not the Tweak's doing");
  assert.equal(faults(run(), run({ ram: new Uint8Array(100).fill(1, 0, 40) })).length, 1);
});

test("flatness is the share of the commonest colour", () => {
  assert.equal(flatness(new Uint32Array([1, 1, 1, 2])), 0.75);
});
