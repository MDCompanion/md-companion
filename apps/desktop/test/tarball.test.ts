// The Linux archive: ustar headers a Linux tar reads, with the programs marked runnable.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { tarHeader, writeTarball } from "../tarball.ts";

const field = (h: Buffer, at: number, width: number) =>
  h
    .subarray(at, at + width)
    .toString("utf8")
    .replace(/\0.*$/s, "");

function checksumOk(h: Buffer): boolean {
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : h[i];
  return sum === parseInt(field(h, 148, 8).trim(), 8);
}

test("a header holds the name, mode, size and a right checksum", () => {
  const h = tarHeader("MD Companion/MDCompanion", 1234, 0o755, 1_000_000, false);
  assert.equal(h.length, 512);
  assert.equal(field(h, 0, 100), "MD Companion/MDCompanion");
  assert.equal(parseInt(field(h, 100, 8), 8), 0o755);
  assert.equal(parseInt(field(h, 124, 12), 8), 1234);
  assert.equal(field(h, 156, 1), "0");
  assert.equal(field(h, 257, 6), "ustar");
  assert.ok(checksumOk(h));
});

test("a name over 100 bytes is split at a folder into prefix and name", () => {
  const long = `MD Companion/resources/${"a".repeat(60)}/${"b".repeat(60)}.js`;
  const h = tarHeader(long, 0, 0o644, 0, false);
  assert.equal(`${field(h, 345, 155)}/${field(h, 0, 100)}`, long);
  assert.ok(checksumOk(h));
  assert.throws(() => tarHeader("x".repeat(101), 0, 0o644, 0, false));
});

test("the archive marks the programs runnable and the rest not, with each file's bytes", async () => {
  const root = join(tmpdir(), "megadrive-desktop-tarball-test");
  mkdirSync(join(root, "locales"), { recursive: true });
  writeFileSync(join(root, "MDCompanion"), "run me");
  writeFileSync(join(root, "locales", "en-US.pak"), "x".repeat(600));
  const out = join(tmpdir(), "megadrive-desktop-tarball-test.tar.gz");
  await writeTarball(root, "MD Companion", out);
  const tar = gunzipSync(readFileSync(out));
  const seen = new Map<string, { mode: number; body: string }>();
  for (let at = 0; at + 512 <= tar.length; ) {
    const h = tar.subarray(at, at + 512);
    if (h.every((b) => b === 0)) break;
    assert.ok(checksumOk(h));
    const size = parseInt(field(h, 124, 12), 8);
    seen.set(field(h, 0, 100), { mode: parseInt(field(h, 100, 8), 8), body: tar.subarray(at + 512, at + 512 + size).toString() });
    at += 512 + Math.ceil(size / 512) * 512;
  }
  assert.deepEqual(
    [...seen.keys()],
    ["MD Companion/", "MD Companion/MDCompanion", "MD Companion/locales/", "MD Companion/locales/en-US.pak"],
  );
  assert.equal(seen.get("MD Companion/MDCompanion")?.mode, 0o755);
  assert.equal(seen.get("MD Companion/MDCompanion")?.body, "run me");
  assert.equal(seen.get("MD Companion/locales/en-US.pak")?.mode, 0o644);
  assert.equal(seen.get("MD Companion/locales/en-US.pak")?.body.length, 600);
});
