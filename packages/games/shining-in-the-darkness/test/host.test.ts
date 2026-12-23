// The PC host's kept settings (host.ts): a file that cannot be read is left as it is that session.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { createCompanionHost } from "../host.ts";
import { SETTINGS_FILE } from "../companion.ts";

test("a settings file the host cannot read is not written over by a change", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sitd-host-"));
  try {
    const bad = '{"unexplored": "hid';
    writeFileSync(join(dir, SETTINGS_FILE), bad);
    const warn = console.warn;
    console.warn = () => {};
    let host: ReturnType<typeof createCompanionHost>;
    try {
      host = createCompanionHost({ rom: new Uint8Array(0x100), dataDir: dir });
    } finally {
      console.warn = warn;
    }
    const req = Object.assign(Readable.from([JSON.stringify({ unexplored: "hidden" })]), { method: "POST" }) as unknown as IncomingMessage;
    const res = { writeHead() {}, end() {} } as unknown as ServerResponse;
    assert.equal(await host.routes(req, res, new URL("http://x/companion/settings")), true);
    assert.equal(readFileSync(join(dir, SETTINGS_FILE), "utf8"), bad);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
