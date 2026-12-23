import { test } from "node:test";
import assert from "node:assert/strict";
import { PageShelf } from "../src/pagelog.ts";

test("a write the page's store refuses is tried again, and later flushes still write", async () => {
  const kept = new Map<string, Uint8Array>();
  let full = true;
  const store = {
    async get(key: string) {
      return kept.get(key) ?? null;
    },
    async set(key: string, bytes: Uint8Array) {
      if (full) throw new Error("no room");
      kept.set(key, bytes);
    },
    async keys(prefix: string) {
      return [...kept.keys()].filter((k) => k.startsWith(prefix)).sort();
    },
  };
  const shelf = await PageShelf.load(store, { now: () => 0, later: null });
  const log = shelf.open("game");
  log.append({ type: "seen", id: "a" }, "s1", "page");
  await shelf.flush(); // refused: storage full
  assert.equal(kept.size, 0);
  full = false;
  log.append({ type: "seen", id: "b" }, "s1", "page");
  await shelf.flush();
  const again = await PageShelf.load(store, { later: null });
  assert.deepEqual(
    again.open("game").events.map((e) => e.id),
    ["a", "b"],
  );
});
