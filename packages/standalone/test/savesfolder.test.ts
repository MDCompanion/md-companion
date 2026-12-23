// The saves folder kept in step with the app's store: newer wins both ways, nothing is deleted,
// a refused key stays out, time played keeps the larger total, and with no folder nothing changes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MemoryStore } from "../routes.ts";
import { encodeState } from "../../machine/src/state.ts";
import {
  RECORDS_KEY,
  SEEN_KEY,
  SkippedSaves,
  bridgeFolder,
  folderBridge,
  folderKey,
  gameKeys,
  mirrorStore,
  recordsText,
  savesFolderOn,
  syncFolder,
  withSavesFolder,
} from "../savesfolder.ts";
import type { FolderBridge, PlayedRecords, SavesFolder } from "../savesfolder.ts";
import { PLAYED_KEY } from "../timeplayed.ts";

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array | null | undefined) => (b ? new TextDecoder().decode(b) : null);

/** A folder in memory, with a clock for the files' times, that counts what was done to it. */
class FakeFolder implements SavesFolder {
  files = new Map<string, { bytes: Uint8Array; savedAt: number }>();
  now = 10_000;
  reads = 0;
  writes: string[] = [];
  async list() {
    return [...this.files].map(([key, f]) => ({ key, savedAt: f.savedAt }));
  }
  async read(key: string) {
    this.reads++;
    return this.files.get(key)?.bytes.slice() ?? null;
  }
  async write(key: string, bytes: Uint8Array) {
    this.writes.push(key);
    this.files.set(key, { bytes: bytes.slice(), savedAt: this.now });
  }
  put(key: string, text: string, savedAt: number) {
    this.files.set(key, { bytes: enc(text), savedAt });
  }
}

function played(initial: string | null = null): PlayedRecords & { text: string | null } {
  const p = {
    text: initial,
    read: () => p.text,
    write: (t: string) => {
      p.text = t;
    },
  };
  return p;
}

function storeAt(t: number): MemoryStore {
  const s = new MemoryStore();
  s.now = () => t;
  return s;
}

test("an older state can sync in both directions and stay in sync after restart", async () => {
  const store = storeAt(1000);
  const folder = new FakeFolder();
  const old = encodeState({ machine: { ram: new Uint8Array([11]) } });
  new DataView(old.buffer, old.byteOffset).setUint32(4, 1, true);
  await store.set("save/a/state0.bin", old);
  await folder.write("save/b/exit.bin", old);
  await syncFolder(store, folder, null);
  assert.deepEqual((await store.get("save/b/exit.bin"))?.bytes, old);
  assert.deepEqual(await folder.read("save/a/state0.bin"), old);
  assert.deepEqual(await syncFolder(store, folder, null), { taken: [], sent: [] });
});

test("an unchanged folder timestamp cannot hide a newer local save after a missed mirror", async () => {
  const store = storeAt(8000);
  const folder = new FakeFolder();
  const key = "save/g/state0.bin";
  folder.put(key, "old", 100);
  await syncFolder(store, folder, null);
  await store.set(key, enc("new"));
  await syncFolder(store, folder, null);
  assert.equal(dec(await folder.read(key)), "new");
  folder.put(key, "", 15000);
  folder.put("save/other/state2.bin", "whole", 16000);
  await assert.rejects(syncFolder(store, folder, null), /Unreadable/);
  assert.equal(dec((await store.get("save/other/state2.bin"))?.bytes), "whole");
  assert.equal(dec((await store.get(key))?.bytes), "new");
});

test("a skipped state allows continued mirroring while a failed folder listing does not", async () => {
  const store = storeAt(1);
  const folder = new FakeFolder();
  folder.put("save/bad/exit.bin", "", 100);
  await assert.rejects(syncFolder(store, folder, null), SkippedSaves);
  await mirrorStore(store, folder).set("save/g/battery.bin", enc("kept"));
  assert.equal(dec(await folder.read("save/g/battery.bin")), "kept");
  folder.list = async () => {
    throw new Error("provider offline");
  };
  await assert.rejects(syncFolder(store, folder, null), /provider offline/);
});

test("a failed mirror cannot roll back a deliberately restored older save", async () => {
  const store = storeAt(8000);
  const folder = new FakeFolder();
  const key = "save/g/state0.bin";
  folder.put(key, "before", 5000);
  await syncFolder(store, folder, null);
  const write = folder.write.bind(folder);
  folder.write = async () => {};
  await mirrorStore(store, folder).set(key, enc("restored"), 1000);
  await syncFolder(store, folder, null);
  folder.write = write;
  await syncFolder(store, folder, null);
  assert.equal(dec((await store.get(key))?.bytes), "restored");
  assert.equal(dec(await folder.read(key)), "restored");
});

test("only a game's saves and companion records go to the folder; refused keys stay out", () => {
  assert.ok(folderKey("save/phantasy-star-4/state0.bin"));
  assert.ok(folderKey("companion/starflight/automap.json"));
  for (const bad of [
    "log/x/1.jsonl",
    "rom/x.md",
    "meta/desktop-copied",
    "game/x",
    "save/../x",
    "save/a/../b",
    "save/a\\b",
    "save/c:/x",
    "save//x",
    RECORDS_KEY,
  ])
    assert.equal(folderKey(bad), false, bad);
});

test("with no folder the store is the very same object: nothing changes for a player who never turns it on", () => {
  const store = new MemoryStore();
  assert.equal(withSavesFolder(store, null), store);
  assert.equal(savesFolderOn({}), null, "no bridge: no folder");
  const off: FolderBridge = { savesFolderName: () => "", pickSavesFolder() {}, forgetSavesFolder() {}, savesWrite: () => true };
  assert.equal(savesFolderOn({ megadriveApp: off }), null, "a bridge with no folder picked: no folder");
  assert.equal(folderBridge({ megadriveApp: { secondScreen() {} } }), null, "an app built before the folder");
});

test("every save written also goes to the folder, never a refused key, and a failing folder never fails the save", async () => {
  const store = new MemoryStore();
  const folder = new FakeFolder();
  const mirrored = mirrorStore(store, folder);
  await mirrored.set("save/g/state0.bin", enc("A"));
  await mirrored.set("log/g/run.jsonl", enc("L"));
  await mirrored.set("meta/x", enc("M"));
  assert.deepEqual(folder.writes, ["save/g/state0.bin"]);
  await mirrored.delete("save/g/state0.bin");
  assert.ok(folder.files.has("save/g/state0.bin"), "nothing is deleted from the folder");
  const broken: SavesFolder = { list: async () => [], read: async () => null, write: async () => Promise.reject(new Error("gone")) };
  await mirrorStore(store, broken).set("save/g/battery.bin", enc("B"));
  assert.equal(dec((await store.get("save/g/battery.bin"))?.bytes), "B");
});

test("newer wins both ways, files only on one side are copied, nothing is deleted", async () => {
  const store = storeAt(5_000);
  const folder = new FakeFolder();
  await store.set("save/g/state0.bin", enc("old here"), 1_000); // the folder's is newer
  folder.put("save/g/state0.bin", "new on the PC", 2_000);
  await store.set("save/g/state1.bin", enc("new here"), 3_000); // ours is newer
  folder.put("save/g/state1.bin", "old on the PC", 1_000);
  folder.put("companion/g/map.json", "only on the PC", 1_500);
  await store.set("save/h/battery.bin", enc("only here"), 4_000);
  folder.put("log/g/run.jsonl", "refused", 9_000);
  folder.put("save/../escape", "refused", 9_000);
  const r = await syncFolder(store, folder, null);
  assert.deepEqual(r.taken.sort(), ["companion/g/map.json", "save/g/state0.bin"]);
  assert.deepEqual(r.sent.sort(), ["save/g/state1.bin", "save/h/battery.bin"]);
  assert.equal(dec((await store.get("save/g/state0.bin"))?.bytes), "new on the PC");
  assert.equal((await store.get("save/g/state0.bin"))?.savedAt, 2_000, "taken in with the folder's time");
  assert.equal(dec(folder.files.get("save/g/state1.bin")?.bytes), "new here");
  assert.equal(dec(folder.files.get("save/h/battery.bin")?.bytes), "only here");
  assert.equal(await store.get("log/g/run.jsonl"), null, "a refused key stays out");
  assert.equal(await store.get("save/../escape"), null);
  assert.equal(folder.files.size, 6, "nothing deleted from the folder");
});

test("a second sync reads nothing it already knows, and the app's own writes are not taken back", async () => {
  const store = storeAt(5_000);
  const folder = new FakeFolder();
  folder.put("save/g/state0.bin", "pc", 2_000);
  await syncFolder(store, folder, null);
  // The app saves through the mirror: the folder's copy gets a later time than the store's.
  store.now = () => 6_000;
  folder.now = 6_400;
  await mirrorStore(store, folder).set("save/g/state1.bin", enc("duo"));
  folder.reads = 0;
  folder.writes = [];
  const r = await syncFolder(store, folder, null);
  assert.deepEqual(r, { taken: [], sent: [] });
  assert.equal(folder.reads, 1, "only the app's new file is compared, once");
  folder.reads = 0;
  await syncFolder(store, folder, null);
  assert.equal(folder.reads, 0, "then nothing at all");
  assert.ok(await store.get(SEEN_KEY));
});

test("a file time kept to the second (an older card) does not send the same file again and again", async () => {
  const store = storeAt(7_900);
  const folder = new FakeFolder();
  folder.now = 7_000; // the card rounds the time down
  await mirrorStore(store, folder).set("save/g/battery.bin", enc("same"));
  folder.writes = [];
  const r = await syncFolder(store, folder, null);
  assert.deepEqual(r.sent, []);
  assert.deepEqual(folder.writes, []);
});

test("the running game is left out while it runs, and taken in at its next start", async () => {
  const store = storeAt(1_000);
  const folder = new FakeFolder();
  await store.set("save/g/battery.bin", enc("duo"), 1_000);
  folder.put("save/g/battery.bin", "pc", 2_000);
  folder.put("save/h/battery.bin", "pc h", 2_000);
  const r = await syncFolder(store, folder, null, gameKeys("g"));
  assert.deepEqual(r.taken, ["save/h/battery.bin"]);
  assert.equal(dec((await store.get("save/g/battery.bin"))?.bytes), "duo");
  await syncFolder(store, folder, null);
  assert.equal(dec((await store.get("save/g/battery.bin"))?.bytes), "pc");
});

test("time played keeps the larger total for each game, both ways, in the PC program's records.json", async () => {
  const store = new MemoryStore();
  const folder = new FakeFolder();
  folder.put(RECORDS_KEY, recordsText(JSON.stringify({ a: 100, b: 50 })), 1_000);
  const mine = played(JSON.stringify({ a: 40, c: 10 }));
  await syncFolder(store, folder, mine);
  assert.deepEqual(JSON.parse(mine.text!), { a: 100, b: 50, c: 10 });
  const pc = JSON.parse(dec(folder.files.get(RECORDS_KEY)?.bytes)!) as Record<string, string>;
  assert.deepEqual(JSON.parse(pc[PLAYED_KEY]), { a: 100, b: 50, c: 10 });
  assert.match(dec(folder.files.get(RECORDS_KEY)?.bytes)!, /^\{\n {2}"psc\.timePlayed": /, "the PC program's layout");
  folder.writes = [];
  await syncFolder(store, folder, mine);
  assert.deepEqual(folder.writes, [], "unchanged totals are not written again");
  assert.equal(await store.get(RECORDS_KEY), null, "records.json is not a store key");
});

test("the bridge folder reads by the app's paths and writes base64 through the bridge", async () => {
  const written: [string, string][] = [];
  const bridge: FolderBridge = {
    savesFolderName: () => "Saves",
    pickSavesFolder() {},
    forgetSavesFolder() {},
    savesWrite: (key, b64) => {
      written.push([key, b64]);
      return !key.startsWith("log/");
    },
  };
  const asked: string[] = [];
  const get = (async (url: string) => {
    asked.push(url);
    if (url === "/__saves/list") return new Response(JSON.stringify([{ key: "save/g/a.bin", savedAt: 5 }, { key: 3 }]));
    if (url.startsWith("/__saves/file?key=save%2Fg%2Fa.bin")) return new Response(new Uint8Array([1, 2]));
    return new Response(null, { status: 404 });
  }) as unknown as typeof fetch;
  const folder = bridgeFolder(bridge, get);
  assert.deepEqual(await folder.list(), [{ key: "save/g/a.bin", savedAt: 5 }]);
  assert.deepEqual(await folder.read("save/g/a.bin"), new Uint8Array([1, 2]));
  assert.equal(await folder.read("save/g/none.bin"), null);
  await folder.write("save/g/a.bin", new Uint8Array([0xff, 0, 7]));
  assert.deepEqual(written, [["save/g/a.bin", "/wAH"]]);
  await assert.rejects(folder.write("log/x", new Uint8Array([1])));
  assert.ok(savesFolderOn({ megadriveApp: bridge }));
});
