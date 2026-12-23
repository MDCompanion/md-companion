// The playthrough log by URL: the player's server
// (files in a scratch folder) and the page's stand-in (chunks in a memory store, IndexedDB in the
// page) answer every request alike, and 10,000 appended lines read back byte for byte after a
// restart, from both, and through the companion kit's page log. Invented lines only.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHUNK, PageShelf } from "../../companion-kit/src/pagelog.ts";
import { createPlayRoutes } from "../../player/routes.ts";
import { MemoryStore, answer, companionStore, tellingStore } from "../routes.ts";

const GAME = "starflight";
const enc = (s: string) => new TextEncoder().encode(s);

/** The player's server routes over a scratch folder, on a free port of the loopback. */
async function serve(dir: string): Promise<{ base: string; close(): Promise<void> }> {
  const routes = createPlayRoutes(null, dir);
  const server = createServer(async (req, res) => {
    if (!(await routes(req, res, new URL(req.url ?? "/", "http://127.0.0.1")))) {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
    }
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => new Promise((done) => server.close(() => done())),
  };
}

/** An answer as the page reads it; the times the routes stamp (`t`, `createdAt`) only as "there". */
function seen(status: number, type: string | null, body: Uint8Array): string {
  const text = new TextDecoder()
    .decode(body)
    .replace(/"t":\d+/g, '"t":"t"')
    .replace(/"createdAt":"[^"]+"/g, '"createdAt":"c"');
  return `${status} ${(type ?? "").split(";")[0]} ${text}`;
}

const line = (seq: number, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    schema: 1,
    campaign: "a",
    session: "s",
    source: "page",
    seq,
    t: 1_700_000_000_000 + seq,
    type: "text_line",
    id: `rom:${seq}`,
    text: `LINE ${seq}`,
    ...extra,
  });

const STEPS: { method: string; path: string; body?: string }[] = [
  { method: "GET", path: "/companion/playthroughs" },
  { method: "GET", path: "/companion/log?p=a" },
  { method: "GET", path: "/companion/log" },
  { method: "POST", path: "/companion/log?p=a", body: "not json\n" },
  { method: "POST", path: "/companion/log?p=a", body: '{"type":"x"}\n' },
  { method: "POST", path: "/companion/log?p=a", body: "[1]\n" },
  { method: "POST", path: "/companion/log?p=a", body: "\n\n" },
  { method: "GET", path: "/companion/log?p=a" },
  { method: "POST", path: "/companion/log?p=a&label=Captain%20A&tagged=1", body: [line(1), line(2)].join("\n") + "\n" },
  // A line with no `t` is given one; a CRLF line is kept without its CR.
  { method: "POST", path: "/companion/log?p=a", body: '{"type":"lead_added","seq":3,"x":1,"y":2}\r\n' + line(4) },
  { method: "GET", path: "/companion/log?p=a" },
  { method: "POST", path: "/companion/log?p=b%23two", body: line(1, { campaign: "b#two" }) + "\n" },
  { method: "GET", path: "/companion/log?p=b%23two" },
  { method: "GET", path: "/companion/playthroughs" },
  { method: "PUT", path: "/companion/log?p=a", body: line(9) },
];

test("the server's files and the page's chunks answer every log request alike", async () => {
  const dir = mkdtempSync(join(tmpdir(), "psc-companionlog-"));
  const server = await serve(dir);
  const store = new MemoryStore();
  try {
    for (const step of STEPS) {
      const body = step.body === undefined ? undefined : enc(step.body);
      const res = await fetch(server.base + step.path, { method: step.method, body });
      const fromServer = seen(res.status, res.headers.get("content-type"), new Uint8Array(await res.arrayBuffer()));
      const url = new URL(step.path, "http://x");
      const a = await answer(store, GAME, { method: step.method, path: url.pathname, query: url.searchParams, body: body ?? null });
      assert.ok(a, step.path);
      assert.equal(seen(a.status, a.type || null, a.body ?? new Uint8Array(0)), fromServer, `${step.method} ${step.path}`);
      // so that the two playthroughs' createdAt differ and sort alike
      if (step.method === "POST") await new Promise((done) => setTimeout(done, 5));
    }
  } finally {
    await server.close();
  }
  // Where each keeps them: one folder per playthrough beside the game's saves; the kit's page log keys.
  assert.deepEqual(
    (await store.keys(`companion/${GAME}/log/a/`)).map((k) => k.slice(`companion/${GAME}/`.length)),
    ["log/a/events/000000", "log/a/meta"],
  );
  assert.ok(readdirSync(dir, { recursive: true }).some((f) => String(f).endsWith("events.jsonl")));
});

test("10,000 appended lines read back byte for byte after a restart, from both, and through the page log", async () => {
  const dir = mkdtempSync(join(tmpdir(), "psc-companionlog-"));
  const store = new MemoryStore();
  const all: string[] = [];
  let server = await serve(dir);
  try {
    let seq = 0;
    for (let batch = 1; seq < 10_000; batch = ((batch * 7 + 3) % 97) + 1) {
      const lines: string[] = [];
      for (let i = 0; i < batch && seq < 10_000; i++) lines.push(line(++seq, { text: `LINE ${seq} ${"x".repeat(seq % 50)}` }));
      all.push(...lines);
      const body = enc(lines.join("\n") + "\n");
      const res = await fetch(`${server.base}/companion/log?p=long&label=Long`, { method: "POST", body });
      assert.equal(res.status, 200);
      const a = await answer(store, GAME, {
        method: "POST",
        path: "/companion/log",
        query: new URLSearchParams("p=long&label=Long"),
        body,
      });
      assert.equal(a!.status, 200);
    }
    await server.close();
    // The restart: new routes over the same folder; the stand-in keeps nothing between calls.
    server = await serve(dir);
    const want = all.join("\n") + "\n";
    const fromServer = await (await fetch(`${server.base}/companion/log?p=long`)).text();
    assert.equal(fromServer, want);
    const a = await answer(new MemoryStore(), GAME, {
      method: "GET",
      path: "/companion/log",
      query: new URLSearchParams("p=long"),
      body: null,
    });
    assert.equal(a!.status, 404, "another store has no such playthrough");
    const fromPage = new TextDecoder().decode(
      (await answer(store, GAME, { method: "GET", path: "/companion/log", query: new URLSearchParams("p=long"), body: null }))!.body!,
    );
    assert.equal(fromPage, want);
    // Whole chunks of CHUNK lines but the last, as the kit's page log writes them.
    const chunks = await store.keys(`companion/${GAME}/log/long/events/`);
    assert.equal(chunks.length, Math.ceil(10_000 / CHUNK));
    // And the kit's page log reads the same lines from the same keys.
    const shelf = await PageShelf.load(companionStore(store, GAME), { later: null });
    const log = shelf.open("long");
    assert.equal(log.events.length, 10_000);
    assert.equal(log.events.map((e) => JSON.stringify(e)).join("\n") + "\n", want);
    assert.deepEqual(
      shelf.list().map((m) => [m.key, m.label]),
      [["long", "Long"]],
    );
  } finally {
    await server.close();
  }
});

test("a companion record the store refuses is told once, and still fails for its writer", async () => {
  const memory = new MemoryStore();
  let full = false;
  const store = {
    get: (key: string) => memory.get(key),
    keys: (prefix: string) => memory.keys(prefix),
    delete: (key: string) => memory.delete(key),
    async set(key: string, bytes: Uint8Array) {
      if (full) throw new Error("no room");
      await memory.set(key, bytes);
    },
  };
  let told = 0;
  const kept = tellingStore(companionStore(store, GAME), () => told++);
  await kept.set("notes.json", enc("{}"));
  assert.equal(told, 0);
  assert.deepEqual(await kept.keys(""), ["notes.json"]);
  full = true;
  await assert.rejects(kept.set("notes.json", enc("[1]")));
  await assert.rejects(kept.set("more.json", enc("[2]")));
  assert.equal(told, 1);
  assert.deepEqual(new TextDecoder().decode((await kept.get("notes.json"))!), "{}");
});

test("a save the store refuses is answered as an error, not as saved", async () => {
  const store = new MemoryStore();
  store.set = async () => {
    throw new Error("no room");
  };
  await assert.rejects(
    answer(store, GAME, { method: "PUT", path: "/save/battery", query: new URLSearchParams(), body: new Uint8Array([1, 2]) }),
  );
});
