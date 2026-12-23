import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  FileStore,
  GAME_FILE,
  ROM_BYTES_MAX,
  STORE_BYTES_MAX,
  atomicWrite,
  listRomFiles,
  readRomFile,
  safeBytes,
  safeFileName,
  safeKey,
  safeRomPath,
} from "../files.ts";
import { ARCHIVE_EXTENSION, ROM_EXTENSION } from "../../../packages/archive/index.ts";

test("a ROM name with a path, a climb or a drive is refused", () => {
  assert.equal(safeFileName(".."), null);
  assert.equal(safeFileName("a/b.gen"), null);
  assert.equal(safeFileName("a\\b.gen"), null);
  assert.equal(safeFileName("C:game.gen"), null);
  assert.equal(safeFileName("C:/game.gen"), null);
  assert.equal(safeFileName("D:game.gen"), null);
  assert.equal(safeFileName(""), null);
  assert.equal(safeFileName("game.gen"), "game.gen");
  assert.equal(safeFileName("Phantasy Star (U) [!].gen"), "Phantasy Star (U) [!].gen");
});

test("a store key may have slashes and may not climb out", () => {
  assert.equal(safeKey("save/phantasy-star-4/state0.bin"), "save/phantasy-star-4/state0.bin");
  assert.equal(safeKey("../secret"), null);
  assert.equal(safeKey("save/../../secret"), null);
  assert.equal(safeKey("C:/secret"), null);
  assert.equal(safeKey("a\\b"), null);
  assert.equal(safeKey("/abs"), null);
});

test("a huge body is refused", () => {
  assert.equal(safeBytes(new Uint8Array(4), 8)?.length, 4);
  assert.equal(safeBytes(new Uint8Array(STORE_BYTES_MAX + 1), STORE_BYTES_MAX), null);
  assert.equal(safeBytes(ROM_BYTES_MAX + 1, ROM_BYTES_MAX), null);
  assert.equal(safeBytes("nope", 10), null);
});

test("a save is written to a temporary name and then renamed", () => {
  const calls: string[] = [];
  atomicWrite("/saves/state.bin", new Uint8Array([1, 2, 3]), {
    writeFileSync(path) {
      calls.push(`write ${path}`);
    },
    renameSync(from, to) {
      calls.push(`rename ${from} -> ${to}`);
    },
  });
  assert.deepEqual(calls, ["write /saves/state.bin.partial", "rename /saves/state.bin.partial -> /saves/state.bin"]);
});

test("the file store sets, gets, lists by prefix and deletes", () => {
  const root = join(tmpdir(), "megadrive-desktop-store-test");
  mkdirSync(root, { recursive: true });
  const store = new FileStore(root);
  store.set("save/game/state0.bin", new Uint8Array([9, 8, 7]));
  store.set("save/game/state1.bin", new Uint8Array([1]));
  store.set("save/other/state0.bin", new Uint8Array([2]));
  assert.deepEqual(store.get("save/game/state0.bin")?.bytes, new Uint8Array([9, 8, 7]));
  assert.deepEqual(store.keys("save/game/"), ["save/game/state0.bin", "save/game/state1.bin"]);
  store.delete("save/game/state1.bin");
  assert.equal(store.get("save/game/state1.bin"), null);
  assert.deepEqual(store.keys("save/game/"), ["save/game/state0.bin"]);
  const names = readdirSync(join(root, "save", "game"));
  assert.equal(
    names.some((name) => name.endsWith(".partial")),
    false,
  );
  assert.deepEqual(readFileSync(join(root, "save", "game", "state0.bin")), Buffer.from([9, 8, 7]));
  assert.equal(store.get("../secret"), null);
});

test("an imported save keeps the time it was made (packages/standalone/backup.ts)", () => {
  const store = new FileStore(join(tmpdir(), "megadrive-desktop-store-time-test"));
  store.set("save/game/state0.bin", new Uint8Array([3]), 1_700_000_000_000);
  assert.equal(store.get("save/game/state0.bin")?.savedAt, 1_700_000_000_000);
});

test("reading a ROM by a path name is refused", () => {
  const folder = join(tmpdir(), "megadrive-desktop-rom-test");
  mkdirSync(folder, { recursive: true });
  assert.equal(readRomFile(folder, ".."), null);
  assert.equal(readRomFile(folder, "a\\b.gen"), null);
  assert.equal(readRomFile(folder, "C:game.gen"), null);
  for (const climb of ["../b.gen", "a/../../b.gen", "a//b.gen", "/b.gen", "a/./b.gen", "a/C:b.gen"]) {
    assert.equal(safeRomPath(climb), null, climb);
    assert.equal(readRomFile(folder, climb), null, climb);
  }
});

test("a path below the ROM folder is listed only when it can be read back: 600 characters, not 601", () => {
  const folder = mkdtempSync(join(tmpdir(), "megadrive-desktop-rom-long-"));
  // Three folders of 170 characters with their slashes make 513; files of 87 and 88 characters make 600 and 601.
  const dirs = [0, 1, 2].map((i) => `${"n".repeat(169)}${i}`);
  mkdirSync(join(folder, ...dirs), { recursive: true });
  writeFileSync(join(folder, ...dirs, `${"f".repeat(83)}.gen`), new Uint8Array([1]));
  writeFileSync(join(folder, ...dirs, `${"f".repeat(84)}.gen`), new Uint8Array([2]));
  const listed = listRomFiles(folder);
  assert.deepEqual(
    listed.map((f) => f.name.length),
    [600],
  );
  assert.deepEqual(readRomFile(folder, listed[0].name), new Uint8Array([1]));
  assert.equal(readRomFile(folder, `${dirs.join("/")}/${"f".repeat(84)}.gen`), null, "601 characters are not read");
});

test("the ROM folder is listed by name with its folders, and one file inside a folder can be read", () => {
  const folder = mkdtempSync(join(tmpdir(), "megadrive-desktop-rom-list-"));
  mkdirSync(join(folder, "Japan", "Deep"), { recursive: true });
  writeFileSync(join(folder, "b.gen"), new Uint8Array([1, 2]));
  writeFileSync(join(folder, "A.7z"), new Uint8Array([3]));
  writeFileSync(join(folder, "notes.txt"), new Uint8Array([4]));
  writeFileSync(join(folder, "empty.md"), new Uint8Array());
  writeFileSync(join(folder, "Japan", "c.ZIP"), new Uint8Array([5, 6, 7]));
  writeFileSync(join(folder, "Japan", "Deep", "d.bin"), new Uint8Array([8]));
  writeFileSync(join(folder, "Japan", "tool.exe"), new Uint8Array([9]));
  assert.deepEqual(listRomFiles(folder), [
    { name: "A.7z", size: 1 },
    { name: "Japan/Deep/d.bin", size: 1 },
    { name: "Japan/c.ZIP", size: 3 },
    { name: "b.gen", size: 2 },
  ]);
  assert.deepEqual(readRomFile(folder, "Japan/c.ZIP"), new Uint8Array([5, 6, 7]));
  assert.deepEqual(readRomFile(folder, "Japan/Deep/d.bin"), new Uint8Array([8]));
  assert.equal(readRomFile(folder, "Japan"), null, "a folder is not a file");
  // The endings listed here are the page's own: every ROM ending and every archive ending.
  for (const name of ["a.md", "a.gen", "a.bin", "a.smd", "a.sgd", "a.68k", "a.zip", "a.7z", "a.txt", "a.exe", "a.png"])
    assert.equal(GAME_FILE.test(name), ROM_EXTENSION.test(name) || ARCHIVE_EXTENSION.test(name), name);
});
