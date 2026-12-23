// The player's server refuses a foreign Host or Origin, hides internal errors, and a save stays
// with the game the request started as.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPlayRoutes, dataFolder } from "../routes.ts";
import { handlePlayerRequest } from "../server.ts";
import { playerGameList } from "../archives.ts";
import { saveGames } from "./savegames.ts";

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

function close(server: Server): Promise<void> {
  return new Promise((done) => server.close(() => done()));
}

function ask(
  port: number,
  opts: { method?: string; path: string; host: string; origin?: string; site?: string; body?: string },
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        hostname: "127.0.0.1",
        port,
        agent: false,
        method: opts.method ?? "GET",
        path: opts.path,
        headers: {
          host: opts.host,
          ...(opts.origin ? { origin: opts.origin } : {}),
          ...(opts.site ? { "Sec-Fetch-Site": opts.site } : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
      },
    );
    req.on("error", reject);
    req.end(opts.body);
  });
}

describe("server guards", { concurrency: false }, () => {
  test("a foreign host or origin is refused, and a bad path does not publish the error", async () => {
    const server = createServer((req, res) => void handlePlayerRequest(req, res));
    const port = await listen(server);
    try {
      const foreign = await ask(port, { path: "/favicon.ico", host: "evil.example" });
      assert.equal(foreign.status, 403);
      const post = await ask(port, {
        method: "POST",
        path: "/log",
        host: `127.0.0.1:${port}`,
        origin: "http://evil.example",
        body: "nope",
      });
      assert.equal(post.status, 403);
      const get = await ask(port, { path: "/favicon.ico", host: `127.0.0.1:${port}`, origin: "http://evil.example" });
      assert.equal(get.status, 204);
      const bad = await ask(port, { path: "http://[", host: `127.0.0.1:${port}` });
      assert.equal(bad.status, 500);
      assert.equal(bad.body, "server error");
      const again = await ask(port, { path: "/favicon.ico", host: `localhost:${port}` });
      assert.equal(again.status, 204);
    } finally {
      await close(server);
    }
  });

  test("the player accepts writes only from its exact HTTP origin", async () => {
    const server = createServer((req, res) => void handlePlayerRequest(req, res));
    const port = await listen(server);
    try {
      const host = "127.0.0.1:" + port;
      const path = "/guard-check";
      for (const origin of [
        undefined,
        "null",
        "https://" + host,
        "http://localhost:" + port,
        "http://" + host + "/path",
        "http://127.0.0.1:1",
      ]) {
        const answer = await ask(port, { host, origin, path, method: "PUT" });
        assert.equal(answer.status, 403, String(origin));
      }
      assert.equal((await ask(port, { host, path, site: "same-site" })).status, 403);
      assert.equal((await ask(port, { host, path, origin: "http://example.invalid" })).status, 403);
      assert.equal((await ask(port, { host, path, method: "POST", origin: "http://" + host, site: "cross-site" })).status, 403);
      for (const name of [host, "localhost:" + port]) {
        const result = await ask(port, { host: name, path, method: "PUT", origin: "http://" + name, site: "same-origin" });
        assert.equal(result.status, 404);
      }
      const response = await fetch("http://" + host + "/favicon.ico");
      assert.equal(response.headers.get("cross-origin-resource-policy"), "same-origin");
      assert.match(response.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/);
    } finally {
      await close(server);
    }
  });

  test("a save stays with the game the request began with, and a missing owner is refused after hello", async () => {
    const library = playerGameList();
    const found = library.length >= 2 ? library : saveGames(2);
    assert.ok(found.length >= 2, "two games are needed");
    const idA = found[0].known.game.id;
    const idB = found[1].known.game.id;
    const dir = mkdtempSync(join(tmpdir(), "md-server-guard-"));
    const routes = createPlayRoutes(null, dir, () => found);
    const server = createServer((req, res) => {
      void routes(req, res, new URL(req.url ?? "/", "http://127.0.0.1")).then((handled) => {
        if (!handled) {
          res.writeHead(404);
          res.end();
        }
      });
    });
    const port = await listen(server);
    const file = (id: string, name: string) => join(dataFolder(dir, id), name);
    try {
      const held = httpRequest({
        hostname: "127.0.0.1",
        port,
        agent: false,
        method: "PUT",
        path: "/save/state0",
        headers: {
          host: `127.0.0.1:${port}`,
          cookie: `psc-game=${idA}`,
          "content-type": "application/octet-stream",
          "content-length": "1",
        },
      });
      const done = new Promise<number>((resolve, reject) => {
        held.on("response", (res) => {
          res.resume();
          res.on("end", () => resolve(res.statusCode ?? 0));
        });
        held.on("error", reject);
      });
      held.flushHeaders();
      await new Promise((r) => setTimeout(r, 50));
      const other = await fetch(`http://127.0.0.1:${port}/save/slots`, { headers: { cookie: `psc-game=${idB}` } });
      assert.equal(other.status, 200);
      held.end(Buffer.from([7]));
      assert.equal(await done, 200);
      assert.deepEqual(readFileSync(file(idA, "state0.bin")), Buffer.from([7]));
      assert.equal(existsSync(file(idB, "state0.bin")), false);

      const hello = (await (await fetch(`http://127.0.0.1:${port}/native/hello`, { headers: { cookie: `psc-game=${idA}` } })).json()) as {
        owner: string;
      };
      const wrongGame = await fetch(`http://127.0.0.1:${port}/save/state1`, {
        method: "PUT",
        body: new Uint8Array([9]),
        headers: { cookie: `psc-game=${idB}`, "x-sf-owner": hello.owner },
      });
      assert.equal(wrongGame.status, 409);
      assert.equal(existsSync(file(idB, "state1.bin")), false);
      const refused = await fetch(`http://127.0.0.1:${port}/save/state1`, {
        method: "PUT",
        body: new Uint8Array([3]),
        headers: { cookie: `psc-game=${idA}` },
      });
      assert.equal(refused.status, 403);
      assert.equal(existsSync(file(idA, "state1.bin")), false);
      const slots = await fetch(`http://127.0.0.1:${port}/save/slots`);
      assert.equal(slots.status, 200);
      const kept = await fetch(`http://127.0.0.1:${port}/save/state1`, {
        method: "PUT",
        body: new Uint8Array([3]),
        headers: { cookie: `psc-game=${idA}`, "x-sf-owner": hello.owner },
      });
      assert.equal(kept.status, 200);
      assert.deepEqual(readFileSync(file(idA, "state1.bin")), Buffer.from([3]));

      // A write that fails (here its temporary file cannot be made) answers 500 and leaves the old save whole.
      mkdirSync(file(idA, `state1.bin.${process.pid}.tmp`));
      const failed = await fetch(`http://127.0.0.1:${port}/save/state1`, {
        method: "PUT",
        body: new Uint8Array([4, 4]),
        headers: { cookie: `psc-game=${idA}`, "x-sf-owner": hello.owner },
      });
      assert.equal(failed.status, 500);
      assert.deepEqual(readFileSync(file(idA, "state1.bin")), Buffer.from([3]));
    } finally {
      await close(server);
    }
  });
});
