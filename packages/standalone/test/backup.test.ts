// The saves file (backup.ts): what one copy exports, a fresh copy imports whole, with its times;
// no ROM or game list travels, and a file that is not ours, or would write outside the saves, is refused.

import { test } from "node:test";
import assert from "node:assert/strict";
import { MemoryStore } from "../routes.ts";
import { encodeState, STATE_VERSION } from "../../machine/src/state.ts";
import { copyOnce } from "../desktop.ts";
import { panelSetup } from "../pagehost.ts";
import { BACKUP_FORMAT, backupClashes, backupFileName, backupGames, keptKey, makeBackup, readBackup, restoreBackup } from "../backup.ts";

const big = new Uint8Array(300_000).map((_, i) => (i * 7) & 0xff); // larger than a saved state

test("backup transfers states from other versions byte for byte, with or without checksums", async () => {
  const source = new MemoryStore();
  for (const [file, version] of [
    ["state0", 1],
    ["auto0", STATE_VERSION + 1],
    ["exit", 1],
  ] as const) {
    const bytes = encodeState({ machine: { ram: new Uint8Array([1, 2, 3]) } });
    new DataView(bytes.buffer, bytes.byteOffset).setUint32(4, version, true);
    await source.set(`save/g/${file}.bin`, bytes, 1000);
  }
  const backup = await makeBackup(source, {});
  for (const checksums of [true, false]) {
    if (!checksums) for (const file of Object.values(backup.files)) file.crc32 = undefined;
    const target = new MemoryStore();
    const result = await restoreBackup(target, readBackup(JSON.stringify(backup)), () => {});
    assert.deepEqual(result, { files: 3, settings: 0, failed: [] });
    for (const key of await source.keys("")) assert.deepEqual(await target.get(key), await source.get(key));
  }
  const current = encodeState({ machine: { ram: new Uint8Array([1, 2, 3]) } });
  await source.set("save/g/state1.bin", current.subarray(0, current.length - 1));
  await assert.rejects(makeBackup(source, {}), /could not be read/);
});

test("desktop migration keeps the disk usable after a failed copy and retries missing files only", async () => {
  const disk = new MemoryStore();
  const old = new MemoryStore();
  const unavailable = async () => {
    throw new Error("old profile unavailable");
  };
  assert.equal(await copyOnce(unavailable, disk), false);
  assert.equal(await disk.get("meta/desktop-copied"), null);
  const key = "save/g/battery.bin";
  await old.set(key, new Uint8Array([1]));
  await old.set("save/h/exit.bin", new Uint8Array([2]));
  const failed = { keys: old.keys.bind(old), get: async (k: string) => (k === key ? null : old.get(k)) };
  assert.equal(await copyOnce(failed, disk), false);
  assert.equal(await disk.get("meta/desktop-copied"), null);
  assert.deepEqual((await disk.get("save/h/exit.bin"))?.bytes, new Uint8Array([2]));
  await disk.set("save/h/exit.bin", new Uint8Array([3]));
  assert.equal(await copyOnce(old, disk), true);
  assert.deepEqual((await disk.get(key))?.bytes, new Uint8Array([1]));
  assert.deepEqual((await disk.get("save/h/exit.bin"))?.bytes, new Uint8Array([3]));
  assert.ok(await disk.get("meta/desktop-copied"));
  assert.equal(await copyOnce(unavailable, disk), true, "no need to reopen a migrated profile");
});

test("a changed battery byte in valid base64 fails the checksum before any restore", async () => {
  const key = "save/g/battery.bin";
  const store = new MemoryStore();
  await store.set(key, new Uint8Array([1]));
  const backup = await makeBackup(store, {});
  const file = backup.files[key];
  assert.equal(typeof file.crc32, "number");
  file.data = btoa("\x02");
  assert.throws(() => readBackup(JSON.stringify(backup)), /damaged/);
  assert.deepEqual((await restoreBackup(store, backup, () => {})).failed, [key]);
  assert.deepEqual((await store.get(key))?.bytes, new Uint8Array([1]));
  backup.files[key] = { savedAt: 1, data: btoa("\x01") };
  assert.equal(readBackup(JSON.stringify(backup)).files[key].data, "AQ==");
});

test("a bad last file prevents the import from overwriting earlier files or settings", async () => {
  const key = "save/g/state0.bin";
  const store = new MemoryStore();
  await store.set(key, new Uint8Array([1]));
  const b = await makeBackup(store, { zoom: "1" });
  await store.set(key, new Uint8Array([2]));
  for (const data of ["", "bad!", "AB==", btoa("SFRS")]) {
    b.files["save/g/state1.bin"] = { savedAt: 1, data };
    assert.throws(() => readBackup(JSON.stringify(b)), /damaged/);
    const result = await restoreBackup(store, b, () => assert.fail("settings changed"));
    assert.deepEqual(result, { files: 0, settings: 0, failed: ["save/g/state1.bin"] });
    assert.deepEqual((await store.get(key))?.bytes, new Uint8Array([2]));
  }
  await store.set(key, new Uint8Array());
  await assert.rejects(makeBackup(store, {}), /could not be read/);
});

test("desktop migration preserves existing saves and skips ROMs even when there are several copies", async () => {
  const original = await oldCopy();
  const dest = new MemoryStore();
  await original.set("rom/dune/copy", new Uint8Array([3]));
  const key = "save/dune/state0.bin";
  await dest.set(key, new Uint8Array([2]));
  await copyOnce(original, dest);
  assert.deepEqual((await dest.get(key))?.bytes, new Uint8Array([2]));
  assert.deepEqual(await dest.keys("rom/"), []);
  assert.deepEqual(await dest.keys("game/"), []);
  assert.ok(await dest.get("companion/starflight/seen.json"));
  assert.ok(await dest.get("meta/desktop-copied"));
});

test("a broken companion record stays intact while healthy records can still be saved", async () => {
  const writes: string[] = [];
  let warnings = 0;
  const setup = await panelSetup(
    {
      keys: async () => ["map.json"],
      get: async () => new TextEncoder().encode("{"),
      set: async (key) => {
        writes.push(key);
      },
      unreadable: () => warnings++,
    },
    null,
  );
  setup.keep("map.json", {});
  setup.keep("history.json", {});
  assert.deepEqual(writes, ["history.json"]);
  assert.equal(warnings, 1);
});

async function oldCopy(): Promise<MemoryStore> {
  const s = new MemoryStore();
  let t = 1_700_000_000_000;
  s.now = () => (t += 1000);
  await s.set("rom/dune", new Uint8Array([1, 2, 3]));
  await s.set("game/dune", new Uint8Array([4]));
  await s.set("meta/hidden/sonic", new Uint8Array([1]));
  await s.set("save/dune/state0.bin", big);
  await s.set("save/dune/thumb0.png", new Uint8Array([9, 9]));
  await s.set("save/phantasy-star-4/battery.bin", new Uint8Array(8192).fill(0x5a));
  await s.set("save/phantasy-star-4/auto1.bin", new Uint8Array([0, 255]));
  await s.set("companion/starflight/seen.json", new TextEncoder().encode('{"a":1}'));
  await s.set("log/run-1/0001.txt", new TextEncoder().encode("line"));
  return s;
}

test("an export imports into a fresh copy with every save, its time and the settings; no ROM, game list or device record", async () => {
  const from = await oldCopy();
  const made = await makeBackup(from, { "sfp.dune.view": "fill", "psc.lastGame": "dune" }, new Date(2026, 11, 7));
  const text = JSON.stringify(made);
  const backup = readBackup(text);
  assert.deepEqual(backupGames(backup), ["dune", "phantasy-star-4", "starflight"]);

  const to = new MemoryStore();
  const settings: Record<string, string> = {};
  const said = await restoreBackup(to, backup, (k, v) => void (settings[k] = v));
  assert.deepEqual(said, { files: 6, settings: 2, failed: [] });
  assert.deepEqual(settings, { "sfp.dune.view": "fill", "psc.lastGame": "dune" });
  assert.deepEqual(
    await to.keys(""),
    (await from.keys("")).filter((k) => /^(save|companion|log)\//.test(k)),
  );
  for (const key of await to.keys("")) {
    const a = (await from.get(key))!;
    const b = (await to.get(key))!;
    assert.deepEqual(b.bytes, a.bytes, key);
    assert.equal(b.savedAt, a.savedAt, `${key} keeps its time`);
  }
  assert.equal(await to.get("rom/dune"), null);
  assert.equal(await to.get("game/dune"), null);
});

test("an import replaces files of the same name, keeps the rest, and says how many it replaces", async () => {
  const backup = readBackup(JSON.stringify(await makeBackup(await oldCopy(), {})));
  const to = new MemoryStore();
  await to.set("save/dune/state0.bin", new Uint8Array([1]));
  await to.set("save/dune/state5.bin", new Uint8Array([5]));
  assert.equal(await backupClashes(to, backup), 1);
  await restoreBackup(to, backup, () => {});
  assert.deepEqual((await to.get("save/dune/state0.bin"))!.bytes, big);
  assert.deepEqual((await to.get("save/dune/state5.bin"))!.bytes, new Uint8Array([5]));
});

test("a file that is not a saves file, is from a newer build, or names a place outside the saves is refused", () => {
  assert.throws(() => readBackup("not json"), /not a saves file/);
  assert.throws(() => readBackup('{"format":"other","version":1}'), /not a saves file/);
  assert.throws(() => readBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 2, files: {} })), /newer version/);
  for (const key of ["rom/dune", "game/dune", "meta/desktop-copied", "save/../rom/x", "save//x", "save/a\\b", "C:/save/x"]) {
    assert.equal(keptKey(key), false, key);
    assert.throws(
      () => readBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 1, files: { [key]: { savedAt: 1, data: "" } } })),
      /damaged/,
      key,
    );
  }
  assert.ok(keptKey("save/dune/state0.bin"));
});

test("a store that refuses a write (it throws, the PC program's too) is counted as failed, not as written", async () => {
  const backup = readBackup(JSON.stringify(await makeBackup(await oldCopy(), {})));
  const store = new MemoryStore();
  const refusing = {
    ...store,
    keys: store.keys.bind(store),
    get: store.get.bind(store),
    delete: store.delete.bind(store),
    set: async () => {
      throw new Error("could not save");
    },
  };
  const said = await restoreBackup(refusing, backup, () => {});
  assert.equal(said.files, 0);
  assert.equal(said.failed.length, 6);
});

test("the file is named by the day it was made", () => {
  assert.equal(backupFileName(new Date(2026, 11, 7, 23, 5)), "md-companion-saves-2026-12-07.json");
});
