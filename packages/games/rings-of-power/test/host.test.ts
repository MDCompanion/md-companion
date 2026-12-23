// The PC host's kept explored map (host.ts): a file that cannot be read is left as it is that session.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCompanionHost } from "../host.ts";
import { FOOD, GOLD, HEALTH, WATER, X, Y } from "../panels.ts";

test("an explored map the host cannot read is not written over by play or by closing", () => {
  const dir = mkdtempSync(join(tmpdir(), "rop-host-"));
  try {
    const bad = '{"cells": [1, 2';
    writeFileSync(join(dir, "explored.json"), bad);
    const warn = console.warn;
    console.warn = () => {};
    let host: ReturnType<typeof createCompanionHost>;
    try {
      host = createCompanionHost({ rom: new Uint8Array(0x100), dataDir: dir });
    } finally {
      console.warn = warn;
    }
    const ram = new Uint8Array(0x10000);
    const put = (at: number, v: number) => ((ram[at] = v >> 8), (ram[at + 1] = v & 0xff));
    for (const [at, v] of [
      [X, 0x6f],
      [Y, 0x7d],
      [HEALTH, 20],
      [GOLD, 1000],
      [FOOD, 2000],
      [WATER, 1990],
    ])
      put(at, v);
    for (let f = 0; f < 3; f++) host.sink.deliver({ frame: 100 + f * 100, ram, events: [] });
    host.close();
    assert.equal(readFileSync(join(dir, "explored.json"), "utf8"), bad);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
