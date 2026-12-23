import { test } from "node:test";
import assert from "node:assert/strict";
import { pagePanels, status } from "../status.ts";

test("Status waits for a stage and reads both timer layouts in decimal", () => {
  const read = pagePanels.views!();
  for (const delta of [0, -2]) {
    const ram = new Uint8Array(65536);
    const words = new DataView(ram.buffer);
    assert.equal(read(ram, 0), null);
    words.setUint16(0xabb2 + delta, delta ? 50 : 60);
    words.setUint16(0xabb8 + delta, 56);
    words.setUint16(0xaac6, 3);
    words.setUint16(0xaac8, 5);
    words.setUint16(0xabae + delta, 0x159);
    assert.deepEqual(read(ram, 1), { lives: 3, energy: 5, timer: "1:59" });
    words.setUint16(0xabae + delta, 0x005);
    assert.equal(status(ram)?.timer, "0:05");
    words.setUint16(0xabae + delta, 0x060);
    assert.equal(status(ram), null);
  }
});
