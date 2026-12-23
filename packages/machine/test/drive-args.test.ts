// The driver's command line: --rom and the other options are options, never buttons.

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDriveArgs } from "../src/cli/drive-args.ts";

test("--rom takes the next word as a path and is not a step", () => {
  const a = parseDriveArgs(["--rom", "genesis-roms/other.gen", "wait:60", "A:3", "shot:title"]);
  assert.equal(a.rom, "genesis-roms/other.gen");
  assert.deepEqual(a.steps, ["wait:60", "A:3", "shot:title"]);
});

test("options may come anywhere, in any order", () => {
  const a = parseDriveArgs(["Start:5", "--state", "local/a.state", "--no-sound", "--rom", "x.gen", "--battery", "local/b.bin", "shot:end"]);
  assert.deepEqual(a, { rom: "x.gen", state: "local/a.state", battery: "local/b.bin", sound: false, steps: ["Start:5", "shot:end"] });
});

test("without options every word is a step and the configured ROM is used", () => {
  const a = parseDriveArgs(["Up+A:10", "reset", "bench:100"]);
  assert.deepEqual(a, { sound: true, steps: ["Up+A:10", "reset", "bench:100"] });
  assert.equal(a.rom, undefined);
});

test("an option with no value is an error, not a silent step", () => {
  assert.throws(() => parseDriveArgs(["wait:10", "--rom"]), /--rom needs a value/);
});
