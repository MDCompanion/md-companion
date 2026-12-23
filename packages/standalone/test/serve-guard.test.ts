// The folder server answers 400 for a broken escape and 403 for a foreign Host, and importing it
// does not listen.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handleDevRequest } from "../cli/serve.ts";

const SPARE = [8813, 8814, 8815, 8816, 8817, 8818];

function listen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    let at = 0;
    const tryPort = (): void => {
      const port = SPARE[at];
      if (port === undefined) {
        reject(new Error("no spare port in 8813-8818"));
        return;
      }
      const onError = (e: NodeJS.ErrnoException): void => {
        server.off("listening", onListen);
        if (e.code === "EADDRINUSE") {
          at += 1;
          tryPort();
        } else reject(e);
      };
      const onListen = (): void => {
        server.off("error", onError);
        resolve(port);
      };
      server.once("error", onError);
      server.once("listening", onListen);
      server.listen(port, "127.0.0.1");
    };
    tryPort();
  });
}

function ask(port: number, path: string, host: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ hostname: "127.0.0.1", port, path, agent: false, headers: { host } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    req.end();
  });
}

test("a broken escape is 400 and a foreign host is refused", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sfc-dev-"));
  writeFileSync(join(dir, "index.html"), "<p>ok</p>");
  const server = createServer((req, res) => handleDevRequest(req, res, { source: false, root: dir, dir, index: join(dir, "index.html") }));
  const port = await listen(server);
  try {
    const bad = await ask(port, "/%", `127.0.0.1:${port}`);
    assert.equal(bad.status, 400);
    assert.equal(bad.body, "bad path");
    const foreign = await ask(port, "/", "evil.example");
    assert.equal(foreign.status, 403);
    const ok = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(ok.status, 200);
    assert.equal(await ok.text(), "<p>ok</p>");
    const local = await ask(port, "/", `localhost:${port}`);
    assert.equal(local.status, 200);
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
  }
});
