// The server lists the ROM folders on a page load, then serves other paths from the list it kept.

import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import { test } from "node:test";
import { gameListPasses } from "../../games/library.ts";
import { handlePlayerRequest } from "../server.ts";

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
        } else {
          reject(e);
        }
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

async function get(port: number, path: string): Promise<number> {
  const res = await fetch(`http://127.0.0.1:${port}${path}`);
  await res.arrayBuffer();
  return res.status;
}

test("one page load then 100 other requests lists the ROM folders once; a second page load lists them again", async () => {
  const server = createServer((req, res) => {
    void handlePlayerRequest(req, res);
  });
  const port = await listen(server);
  try {
    assert.equal(await get(port, "/"), 200);
    for (let i = 0; i < 50; i++) assert.equal(await get(port, "/favicon.ico"), 204);
    for (let i = 0; i < 50; i++) assert.equal(await get(port, "/game.js"), 200);
    const afterFirst = gameListPasses();
    assert.equal(await get(port, "/index.html"), 200);
    const afterSecond = gameListPasses();
    console.log(`listings after one page load and 100 other requests: ${afterFirst}`);
    console.log(`listings after a second page load: ${afterSecond}`);
    assert.equal(afterFirst, 1);
    assert.equal(afterSecond, 2);
  } finally {
    server.close();
    await once(server, "close");
  }
});
