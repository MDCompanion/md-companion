// Saves moving between Android (IndexedDB key store) and the PC program (the portable Saves
// folder): save states, the game's own save (battery RAM, big-cartridge switched RAM, serial
// EEPROM), companion records, playthrough logs and time played. Each moves both ways by Export /
// Import saves (backup.ts) and by raw files, then loads and plays on identically.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { FileStore, STORE_BYTES_MAX, safeBytes, safeKey } from "../../../apps/desktop/files.ts";
import { openPortable, PageStore } from "../../../apps/desktop/portable.ts";
import { findGames } from "../../games/library.ts";
import { cartridgeImage } from "../../games/romfile.ts";
import { readCartridge } from "../../machine/src/cartridge.ts";
import { BUTTONS, Genesis } from "../../machine/src/genesis.ts";

const BTN = {
  DOWN: 1 << BUTTONS.indexOf("Down"),
  LEFT: 1 << BUTTONS.indexOf("Left"),
  RIGHT: 1 << BUTTONS.indexOf("Right"),
  C: 1 << BUTTONS.indexOf("C"),
  A: 1 << BUTTONS.indexOf("A"),
  START: 1 << BUTTONS.indexOf("Start"),
};
import type { MachineState } from "../../machine/src/genesis.ts";
import { decodeState, encodeState } from "../../machine/src/state.ts";
import { makeBackup, readBackup, restoreBackup } from "../backup.ts";
import { copyOnce, folderRoms } from "../desktop.ts";
import { MemoryStore, answer, companionStore } from "../routes.ts";
import type { KeyStore } from "../routes.ts";
import { PLAYED_KEY, mergePlayed } from "../timeplayed.ts";
import { RECORDS_KEY, folderKey, syncFolder } from "../savesfolder.ts";
import type { SavesFolder } from "../savesfolder.ts";

/** Async KeyStore matching the PC program's preload/main IPC bridge over FileStore. */
function desktopStore(savesDir: string): KeyStore {
  const files = new FileStore(savesDir);
  const disk: KeyStore = {
    async get(key) {
      const safe = safeKey(key);
      return safe ? files.get(safe) : null;
    },
    async set(key, bytes, savedAt) {
      const safe = safeKey(key);
      const body = safeBytes(bytes, STORE_BYTES_MAX);
      if (!safe || !body) throw new Error("could not save");
      files.set(safe, body, typeof savedAt === "number" && Number.isFinite(savedAt) && savedAt > 0 ? savedAt : undefined);
    },
    async delete(key) {
      const safe = safeKey(key);
      if (safe) files.delete(safe);
    },
    async keys(prefix) {
      if (prefix.includes("..") || prefix.includes("\\")) return [];
      return files.keys(prefix);
    },
  };
  return folderRoms(disk, { listRoms: async () => [], readRom: async () => null });
}

async function req(store: KeyStore, gameId: string, method: string, path: string, body: Uint8Array | null = null, query = "") {
  const res = await answer(store, gameId, { method, path, query: new URLSearchParams(query), body });
  assert.ok(res, `${method} ${path} must be handled`);
  return res;
}

/** Deterministic button script for 240 frames (4 seconds) of play after a load. */
function playScript(machine: Genesis, frames = 240): void {
  for (let f = 0; f < frames; f++) {
    let buttons = 0;
    if (f >= 10 && f < 20) buttons |= BTN.START;
    if (f >= 40 && f < 90) buttons |= BTN.RIGHT;
    if (f >= 90 && f < 130) buttons |= BTN.DOWN | BTN.A;
    if (f >= 150 && f < 190) buttons |= BTN.LEFT | BTN.C;
    if (f >= 200 && f < 210) buttons |= BTN.START;
    machine.setButtons(0, buttons);
    machine.runFrame();
  }
}

function advanceOpening(machine: Genesis, frames = 180): void {
  for (let f = 0; f < frames; f++) {
    machine.setButtons(0, f % 60 >= 50 && f % 60 < 56 ? BTN.START : 0);
    machine.runFrame();
  }
}

function freshPortable(): { root: string; savesDir: string; store: KeyStore; pageStore: PageStore } {
  const root = mkdtempSync(join(tmpdir(), "md-saves-move-pc-"));
  const portable = openPortable(root);
  return { root, savesDir: portable.dirs.saves, store: desktopStore(portable.dirs.saves), pageStore: new PageStore(portable) };
}

/** The PC program's Saves folder as the Android app sees its synced copy: the same files, by the same layout. */
function pcFolder(savesDir: string): SavesFolder {
  const files = new FileStore(savesDir);
  return {
    async list() {
      return files
        .keys("")
        .filter((key) => folderKey(key) || key === RECORDS_KEY)
        .map((key) => ({ key, savedAt: files.get(key)!.savedAt }));
    },
    async read(key) {
      return files.get(key)?.bytes ?? null;
    },
    async write(key, bytes) {
      files.set(key, bytes);
    },
  };
}

function copyRawFromDisk(savesDir: string, keys: string[], to: KeyStore): Promise<void> {
  return (async () => {
    for (const key of keys) {
      const diskPath = join(savesDir, ...key.split("/"));
      await to.set(key, new Uint8Array(readFileSync(diskPath)));
    }
  })();
}

function copyRawToDisk(from: KeyStore, keys: string[], savesDir: string): Promise<void> {
  return (async () => {
    for (const key of keys) {
      const entry = await from.get(key);
      assert.ok(entry, `missing raw key ${key}`);
      const diskPath = join(savesDir, ...key.split("/"));
      mkdirSync(dirname(diskPath), { recursive: true });
      writeFileSync(diskPath, entry.bytes);
    }
  })();
}

interface GameCase {
  id: string;
  kind: string;
  companionFile: string;
}

const CASES: GameCase[] = [
  { id: "phantasy-star-4", kind: "big cartridge with switched battery RAM", companionFile: "ps4-settings.json" },
  { id: "wonder-boy-in-monster-world", kind: "serial EEPROM cartridge", companionFile: "progress.json" },
  { id: "might-and-magic-2", kind: "standard battery RAM cartridge", companionFile: "automap.json" },
];

const library = findGames();

for (const c of CASES) {
  const found = library.find((g) => g.known.game.id === c.id);

  test(`save states, battery/EEPROM and companion records move both ways between Android and PC (${c.id}: ${c.kind})`, {
    skip: !found,
  }, async () => {
    const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
    const cartridge = readCartridge(rom, found!.known.game.cartridge);

    // 1. Run the game past the opening and take a saved state, then continue 240 frames as the reference.
    const ref = new Genesis(rom, { cartridge, battery: true, render: true, sound: true });
    assert.ok(ref.battery && ref.battery.length > 0, `${c.id} must have save memory`);
    advanceOpening(ref);
    // Give battery/EEPROM a recognisable pattern before snapshotting so save-memory fidelity is also proven.
    for (let i = 0; i < ref.battery.length; i++) ref.battery[i] = (i * 37 + 0x5a) & 0xff;
    const savedBytes = encodeState({ machine: ref.snapshot(), tag: "run1" });
    const batterySeed = ref.battery.slice();

    playScript(ref);
    const refPixels = new Uint8Array(ref.renderer!.pixels);
    const refRam = ref.ram.slice();
    const refBattery = ref.battery.slice();

    // 2. Write state, thumbnail, battery, small save files, companion record and playthrough log to both stores.
    const androidA = new MemoryStore();
    const pcA = freshPortable();
    const thumb = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const companionBytes = new TextEncoder().encode(JSON.stringify({ game: c.id, seen: [1, 2, 3] }));
    const tagsBytes = new TextEncoder().encode(JSON.stringify(["run1", null]));
    const viewBytes = new TextEncoder().encode(JSON.stringify({ visited: [10, 20] }));
    const viewCartBytes = new TextEncoder().encode(JSON.stringify({ slots: { 0: [1, 2] } }));
    const logBody = new TextEncoder().encode('{"type":"note","seq":1,"t":1700000000000,"v":"moved"}\n');

    for (const store of [androidA, pcA.store]) {
      assert.equal((await req(store, c.id, "PUT", "/save/state0", savedBytes)).status, 200);
      assert.equal((await req(store, c.id, "PUT", "/save/thumb0", thumb)).status, 200);
      assert.equal((await req(store, c.id, "PUT", "/save/battery", batterySeed)).status, 200);
      assert.equal((await req(store, c.id, "PUT", "/save/tags", tagsBytes)).status, 200);
      assert.equal((await req(store, c.id, "PUT", "/save/view", viewBytes, "tag=run1")).status, 200);
      assert.equal((await req(store, c.id, "PUT", "/save/viewcart", viewCartBytes)).status, 200);
      assert.equal((await req(store, c.id, "POST", "/companion/log", logBody, "p=slot1&label=Slot+1")).status, 200);
      await companionStore(store, c.id).set(c.companionFile, companionBytes);
    }

    const androidSettings: Record<string, string> = {
      [PLAYED_KEY]: JSON.stringify({ [c.id]: 1200 }),
      "psc.lastGame": c.id,
    };
    pcA.pageStore.set(PLAYED_KEY, JSON.stringify({ [c.id]: 1800 }));
    pcA.pageStore.set("psc.lastGame", c.id);
    pcA.pageStore.flush();

    // 3. Move all 4 ways: Export/Import (Android -> PC, PC -> Android) and raw files (Android -> PC, PC -> Android).
    const pcFromBackup = freshPortable();
    pcFromBackup.pageStore.set(PLAYED_KEY, JSON.stringify({ [c.id]: 600 }));
    const backupFromAndroid = readBackup(JSON.stringify(await makeBackup(androidA, androidSettings)));
    const r1 = await restoreBackup(pcFromBackup.store, backupFromAndroid, (k, v) =>
      pcFromBackup.pageStore.set(k, k === PLAYED_KEY ? mergePlayed(pcFromBackup.pageStore.all()[k] ?? null, v) : v),
    );
    pcFromBackup.pageStore.flush();
    assert.deepEqual(r1.failed, [], "Android -> PC backup must have no failed files");
    assert.equal(JSON.parse(pcFromBackup.pageStore.all()[PLAYED_KEY])[c.id], 1200, "time played keeps the larger total");

    const androidFromBackup = new MemoryStore();
    const androidImportedSettings: Record<string, string> = { [PLAYED_KEY]: JSON.stringify({ [c.id]: 900 }) };
    const backupFromPc = readBackup(JSON.stringify(await makeBackup(pcA.store, pcA.pageStore.all())));
    const r2 = await restoreBackup(androidFromBackup, backupFromPc, (k, v) => {
      androidImportedSettings[k] = k === PLAYED_KEY ? mergePlayed(androidImportedSettings[k] ?? null, v) : v;
    });
    assert.deepEqual(r2.failed, [], "PC -> Android backup must have no failed files");
    assert.equal(JSON.parse(androidImportedSettings[PLAYED_KEY])[c.id], 1800, "time played keeps the larger total");

    const rawKeys = [...(await androidA.keys(`save/${c.id}/`)), ...(await androidA.keys(`companion/${c.id}/`))];
    const pcFromRaw = freshPortable();
    await copyRawToDisk(androidA, rawKeys, pcFromRaw.savesDir);

    const androidFromRaw = new MemoryStore();
    await copyRawFromDisk(pcA.savesDir, rawKeys, androidFromRaw);

    // And through a synced saves folder: the PC's Saves folder reaches the Android store, and Android's store fills a PC folder.
    const androidFromFolder = new MemoryStore();
    let androidPlayed: string | null = JSON.stringify({ [c.id]: 300 });
    const fromPc = await syncFolder(androidFromFolder, pcFolder(pcA.savesDir), {
      read: () => androidPlayed,
      write: (t) => (androidPlayed = t),
    });
    assert.deepEqual(fromPc.sent, [], "nothing on the Android side to send");
    assert.equal(JSON.parse(androidPlayed!)[c.id], 1800, "time played keeps the larger total through the folder");
    assert.deepEqual(await androidFromFolder.keys("log/"), [], "playthrough logs stay out of the folder sync");
    const pcFromFolder = freshPortable();
    const toPc = await syncFolder(androidA, pcFolder(pcFromFolder.savesDir), null);
    assert.deepEqual(toPc.taken, [], "an empty PC folder gives nothing back");

    // 4. Verify each destination loads the state and plays on 240 frames with identical picture, RAM and battery/EEPROM.
    // The saves folder carries saves and companion records, not the playthrough logs.
    const targets: [string, KeyStore, boolean][] = [
      ["Android -> PC (Export/Import)", pcFromBackup.store, true],
      ["PC -> Android (Export/Import)", androidFromBackup, true],
      ["Android -> PC (raw files)", pcFromRaw.store, true],
      ["PC -> Android (raw files)", androidFromRaw, true],
      ["PC -> Android (saves folder)", androidFromFolder, false],
      ["Android -> PC (saves folder)", pcFromFolder.store, false],
    ];

    for (const [label, target, logs] of targets) {
      const stateRes = await req(target, c.id, "GET", "/save/state0");
      assert.equal(stateRes.status, 200, `${label}: state0 missing`);
      const decoded = decodeState(stateRes.body!) as { machine: MachineState; tag: string };
      assert.equal(decoded.tag, "run1", `${label}: tag`);

      const loaded = new Genesis(rom, { cartridge, battery: true, render: true, sound: true });
      loaded.restore(decoded.machine);
      playScript(loaded);
      assert.deepEqual(new Uint8Array(loaded.renderer!.pixels), refPixels, `${label}: picture after 240 frames`);
      assert.deepEqual(loaded.ram, refRam, `${label}: work RAM after 240 frames`);
      assert.deepEqual(loaded.battery, refBattery, `${label}: battery/EEPROM after 240 frames`);

      // Verify battery/EEPROM save file loads identically on power-on.
      const batRes = await req(target, c.id, "GET", "/save/battery");
      assert.equal(batRes.status, 200, `${label}: battery missing`);
      assert.deepEqual(batRes.body, batterySeed, `${label}: battery bytes`);

      // Verify companion records, small save files and playthrough logs survived intact.
      assert.deepEqual(await companionStore(target, c.id).get(c.companionFile), companionBytes, `${label}: companion record`);
      assert.deepEqual((await req(target, c.id, "GET", "/save/tags")).body, tagsBytes, `${label}: slot tags`);
      assert.deepEqual((await req(target, c.id, "GET", "/save/view", null, "tag=run1")).body, viewBytes, `${label}: view record`);
      assert.deepEqual((await req(target, c.id, "GET", "/save/viewcart")).body, viewCartBytes, `${label}: viewcart record`);
      if (!logs) continue;
      const logRes = await req(target, c.id, "GET", "/companion/log", null, "p=slot1");
      assert.equal(logRes.status, 200, `${label}: playthrough log`);
      assert.deepEqual(logRes.body, logBody, `${label}: playthrough log contents`);
    }

    // 5. Verify power-on with the moved battery/EEPROM plays identically on both sides.
    const batFromAndroid = (await req(pcFromBackup.store, c.id, "GET", "/save/battery")).body!;
    const batFromPc = (await req(androidFromBackup, c.id, "GET", "/save/battery")).body!;
    const bootA = new Genesis(rom, { cartridge, battery: batFromAndroid, render: true, sound: true });
    const bootB = new Genesis(rom, { cartridge, battery: batFromPc, render: true, sound: true });
    assert.deepEqual(bootA.battery, batterySeed);
    assert.deepEqual(bootB.battery, batterySeed);
    playScript(bootA);
    playScript(bootB);
    assert.deepEqual(new Uint8Array(bootA.renderer!.pixels), new Uint8Array(bootB.renderer!.pixels), "power-on picture matches");
    assert.deepEqual(bootA.ram, bootB.ram, "power-on work RAM matches");
    assert.deepEqual(bootA.battery, bootB.battery, "power-on battery/EEPROM matches");
  });
}

test("FileStore and restoreBackup handle missing or non-positive savedAt cleanly and copyOnce preserves savedAt", async () => {
  const pc = freshPortable();
  const backup = readBackup(
    JSON.stringify({
      format: "md-companion-saves",
      version: 1,
      made: "2026-12-15T00:00:00.000Z",
      files: {
        "save/test-game/state0.bin": { savedAt: 0, data: "AQID" },
        "save/test-game/state1.bin": { savedAt: -5, data: "BAUG" },
        "save/test-game/state2.bin": { savedAt: 1_700_000_000_000, data: "BwgJ" },
      },
      settings: {},
    }),
  );
  // Also test FileStore directly with NaN / 0 savedAt (not just through the IPC wrapper).
  const direct = new FileStore(pc.savesDir);
  direct.set("save/test-game/direct.bin", new Uint8Array([1, 2]), Number.NaN);
  assert.ok((direct.get("save/test-game/direct.bin")?.savedAt ?? 0) > 0);

  const res = await restoreBackup(pc.store, backup, () => {});
  assert.deepEqual(res.failed, []);
  assert.equal(res.files, 3);
  assert.equal((await pc.store.get("save/test-game/state2.bin"))?.savedAt, 1_700_000_000_000);

  const from = new MemoryStore();
  await from.set("save/test-game/state0.bin", new Uint8Array([7, 8]), 1_700_123_456_000);
  const to = freshPortable().store;
  await copyOnce(from, to);
  assert.equal((await to.get("save/test-game/state0.bin"))?.savedAt, 1_700_123_456_000);
});
