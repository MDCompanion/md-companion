// The PC host's kept records (host.ts): one that cannot be read is left as it is and never
// written over that session, even by Clear log; a missing one starts empty and is written.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCompanionHost } from "../host.ts";
import { readKept } from "../../../companion-kit/src/keep.ts";

test("an unreadable record is kept byte for byte through Clear log; a missing one is written", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sr-host-"));
  try {
    const bad = '{"runs": [{"key": "cut short';
    writeFileSync(join(dir, "runs.json"), bad);
    const warn = console.warn;
    console.warn = () => {};
    let host: ReturnType<typeof createCompanionHost>;
    try {
      assert.equal(readKept(join(dir, "runs.json")).writable, false);
      assert.deepEqual(readKept(join(dir, "none.json")), { value: null, writable: true });
      host = createCompanionHost({ rom: new Uint8Array(0x100), dataDir: dir });
    } finally {
      console.warn = warn;
    }
    const res = { writeHead() {}, end() {} } as unknown as ServerResponse;
    const handled = await host.routes({ method: "POST" } as IncomingMessage, res, new URL("http://x/companion/clearlog"));
    assert.equal(handled, true);
    assert.equal(readFileSync(join(dir, "runs.json"), "utf8"), bad, "not written over");
    assert.equal(existsSync(join(dir, "notebook.json")), true, "the notebook had no file: cleared and written");
    host.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
