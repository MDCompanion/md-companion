// Direct frontend launch on the PC program: picking the ROM argument from process.argv (including
// second-instance switches and unpackaged runs), bounded in-memory staging, and serving
// /__launch/meta and /__launch/rom on app://play.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { fetchLaunch } from "../../../packages/standalone/launch.ts";
import { APP_ORIGIN } from "../guard.ts";
import { LAUNCH_MAX_BYTES, LAUNCH_META_PATH, LAUNCH_ROM_PATH, LaunchStaging, pickLaunchArg, serveLaunch } from "../launch.ts";

test("pickLaunchArg ignores switches, prefers the first existing file, and keeps a missing path for the error page", () => {
  const cwd = resolve("/frontends/work");
  const existing = resolve(cwd, "roms", "sonic.gen");
  const isFile = (path: string) => path === existing;

  // No ROM argument -> normal start (game list).
  assert.equal(pickLaunchArg(["MDCompanion.exe"], { cwd, isFile }), null);
  assert.equal(pickLaunchArg(["MDCompanion.exe", "--deck", "--rom-folder=/games"], { cwd, isFile }), null);

  // Packaged run: skips argv[0] and -- switches, resolves relative paths against cwd.
  assert.equal(pickLaunchArg(["MDCompanion.exe", "--deck", "roms/sonic.gen"], { cwd, isFile }), existing);

  // Multiple positional args: takes the first existing file.
  assert.equal(pickLaunchArg(["MDCompanion.exe", "not-there.gen", "roms/sonic.gen"], { cwd, isFile }), existing);

  // Missing file: returned (not null) so the app shows the error page instead of the game list.
  assert.equal(pickLaunchArg(["MDCompanion.exe", "missing.gen"], { cwd, isFile }), resolve(cwd, "missing.gen"));

  // Unpackaged run (electron main.js): skips the entry script before looking for a ROM argument.
  assert.equal(pickLaunchArg(["electron", "--portable-dir=/tmp", "build/main.js"], { defaultApp: true, cwd, isFile }), null);
  assert.equal(
    pickLaunchArg(["electron", "--portable-dir=/tmp", "build/main.js", "roms/sonic.gen"], { defaultApp: true, cwd, isFile }),
    existing,
  );

  // Literal "--" ends switch scanning so a filename beginning with "--" still works.
  assert.equal(pickLaunchArg(["MDCompanion.exe", "--", "--dashed.gen"], { cwd, isFile: () => false }), resolve(cwd, "--dashed.gen"));
});

test("LaunchStaging reads a file once into memory and refuses missing, empty, directory and oversized paths", () => {
  const dir = join(tmpdir(), "megadrive-desktop-launch-test");
  mkdirSync(dir, { recursive: true });
  const romPath = join(dir, "sample.gen");
  const emptyPath = join(dir, "empty.gen");
  const bigPath = join(dir, "big.bin");
  const subDir = join(dir, "folder");
  mkdirSync(subDir, { recursive: true });
  writeFileSync(romPath, new Uint8Array([1, 2, 3, 4]));
  writeFileSync(emptyPath, new Uint8Array(0));
  writeFileSync(bigPath, new Uint8Array(100));

  const staging = new LaunchStaging();
  const ok = staging.stageFile(romPath, 64);
  assert.equal(ok.name, "sample.gen");
  assert.equal(ok.error, null);
  assert.deepEqual(ok.bytes, new Uint8Array([1, 2, 3, 4]));
  assert.equal(staging.url(ok.id), `${APP_ORIGIN}/?launch=${ok.id}`);

  const empty = staging.stageFile(emptyPath, 64);
  assert.equal(empty.bytes, null);
  assert.equal(empty.error, "This file is empty.");
  // Staging a new launch supersedes the previous token.
  assert.equal(staging.get(ok.id), null);
  assert.equal(staging.get(empty.id), empty);

  const big = staging.stageFile(bigPath, 64);
  assert.equal(big.bytes, null);
  assert.equal(big.error, "This file is too large to be a Mega Drive ROM.");

  const missing = staging.stageFile(join(dir, "missing.gen"), 64);
  assert.equal(missing.name, "missing.gen");
  assert.equal(missing.bytes, null);
  assert.match(missing.error ?? "", /not be found/);

  const folder = staging.stageFile(subDir, 64);
  assert.equal(folder.bytes, null);
  assert.match(folder.error ?? "", /not a game file/);

  assert.equal(LAUNCH_MAX_BYTES, 32 * 1024 * 1024);
});

test("serveLaunch answers /__launch/meta and /__launch/rom for fetchLaunch and ignores other requests", async () => {
  const dir = join(tmpdir(), "megadrive-desktop-launch-serve-test");
  mkdirSync(dir, { recursive: true });
  const romPath = join(dir, "game.md");
  const payload = new Uint8Array([0x53, 0x45, 0x47, 0x41, 0x00, 0xff]);
  writeFileSync(romPath, payload);

  const staging = new LaunchStaging();
  const entry = staging.stageFile(romPath);

  assert.equal(serveLaunch(new Request(`${APP_ORIGIN}/index.html`), staging), null);
  assert.equal(serveLaunch(new Request(`https://example${LAUNCH_META_PATH}?id=${entry.id}`), staging), null);

  const post = serveLaunch(new Request(`${APP_ORIGIN}${LAUNCH_META_PATH}?id=${entry.id}`, { method: "POST" }), staging);
  assert.equal(post?.status, 405);

  const fakeFetch: typeof fetch = async (input) => {
    const req = new Request(`${APP_ORIGIN}${String(input)}`);
    const res = serveLaunch(req, staging);
    assert.ok(res, `expected launch handler to answer ${String(input)}`);
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
    return res;
  };
  const loaded = await fetchLaunch(entry.id, fakeFetch);
  assert.equal(loaded.ok, true);
  if (loaded.ok) {
    assert.equal(loaded.name, "game.md");
    assert.deepEqual(loaded.bytes, payload);
  }

  const head = serveLaunch(new Request(`${APP_ORIGIN}${LAUNCH_ROM_PATH}?id=${entry.id}`, { method: "HEAD" }), staging);
  assert.equal(head?.status, 200);
  assert.equal((await head!.arrayBuffer()).byteLength, 0);

  const stale = await fetchLaunch("999", fakeFetch);
  assert.equal(stale.ok, false);
  if (!stale.ok) assert.match(stale.reason, /no longer available/);
  const staleRom = serveLaunch(new Request(`${APP_ORIGIN}${LAUNCH_ROM_PATH}?id=999`), staging);
  assert.equal(staleRom?.status, 404);

  const bad = staging.stageFile(join(dir, "nope.gen"));
  const failed = await fetchLaunch(bad.id, fakeFetch);
  assert.equal(failed.ok, false);
  if (!failed.ok) {
    assert.equal(failed.name, "nope.gen");
    assert.match(failed.reason, /not be found/);
  }
  const badRom = serveLaunch(new Request(`${APP_ORIGIN}${LAUNCH_ROM_PATH}?id=${bad.id}`), staging);
  assert.equal(badRom?.status, 404);
});

test("frontend data is only served at the exact player origin", () => {
  const staging = new LaunchStaging();
  for (const origin of ["app://play:99", "app://other", "https://play"]) {
    for (const path of [LAUNCH_META_PATH, LAUNCH_ROM_PATH]) assert.equal(serveLaunch(new Request(origin + path), staging), null);
  }
});
