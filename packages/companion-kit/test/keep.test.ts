import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keepFile } from "../src/keep.ts";

const folder = () => mkdtempSync(join(tmpdir(), "keep-"));
const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));

test("a kept file is written whole, its folder made, and no .tmp is left behind", () => {
  const file = join(folder(), "deep", "seen.json");
  assert.equal(keepFile(file, JSON.stringify({ a: 1 })), true);
  assert.equal(keepFile(file, JSON.stringify({ a: 2 })), true);
  assert.deepEqual(read(file), { a: 2 });
  assert.deepEqual(readdirSync(join(file, "..")), ["seen.json"]);
  const art = join(folder(), "art.bin");
  assert.equal(keepFile(art, new Uint8Array(92288).fill(7)), true);
  assert.equal(readFileSync(art).length, 92288);
});

test("a write that fails leaves the old file as it was (a stop mid-write loses nothing kept)", () => {
  const dir = folder();
  const file = join(dir, "seen.json");
  writeFileSync(file, JSON.stringify({ hours: 12 }));
  mkdirSync(`${file}.${process.pid}.tmp`); // the new bytes cannot be written
  assert.equal(keepFile(file, JSON.stringify({ hours: 0 })), false);
  assert.deepEqual(read(file), { hours: 12 });
  writeFileSync(join(dir, "a-file"), "");
  assert.equal(keepFile(join(dir, "a-file", "seen.json"), "{}"), false, "no folder to write in");
  assert.equal(keepFile(join("", "seen.json"), "{}"), false, "an empty data folder keeps nothing");
  assert.equal(existsSync("seen.json"), false);
});

test("a write that fails after its .tmp was made removes the .tmp", () => {
  const dir = folder();
  mkdirSync(join(dir, "seen.json", "inside"), { recursive: true }); // the rename cannot replace a folder
  assert.equal(keepFile(join(dir, "seen.json"), "{}"), false);
  assert.deepEqual(readdirSync(dir), ["seen.json"]);
});
