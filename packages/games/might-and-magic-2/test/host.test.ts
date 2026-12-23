// The PC host's kept records (host.ts): one that cannot be read is left as it is and never written
// over that session; the others are written as before.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { createCompanionHost } from "../host.ts";
import { AUTOMAP_FILE } from "../views.ts";

test("an unreadable automap record is not written over by a note", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mm2-host-"));
  try {
    const bad = '{"areas": {"1": cut short';
    writeFileSync(join(dir, AUTOMAP_FILE), bad);
    const warn = console.warn;
    console.warn = () => {};
    let host: ReturnType<typeof createCompanionHost>;
    try {
      host = createCompanionHost({ rom: new Uint8Array(0x100), dataDir: dir });
    } finally {
      console.warn = warn;
    }
    const req = Object.assign(Readable.from([JSON.stringify({ area: 1, x: 2, y: 3, text: "a note" })]), {
      method: "POST",
    }) as unknown as IncomingMessage;
    const res = { writeHead() {}, end() {} } as unknown as ServerResponse;
    assert.equal(await host.routes(req, res, new URL("http://x/companion/note")), true);
    host.close();
    assert.equal(readFileSync(join(dir, AUTOMAP_FILE), "utf8"), bad, "not written over");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
