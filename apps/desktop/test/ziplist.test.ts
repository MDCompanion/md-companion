// The Windows download's file list: every entry of the .zip has the same fixed time and no local one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listZip } from "../../../packages/archive/zip.ts";
import { zipList } from "../ziplist.ts";

const tar = join(process.env.WINDIR ?? "", "System32", "tar.exe");

test("a name the archiver could misread is refused", () => {
  const dir = mkdtempSync(join(tmpdir(), "ziplist-"));
  try {
    writeFileSync(join(dir, "\u00e9.txt"), "");
    assert.throws(() => zipList(dir), /plain ASCII/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the download's entries carry one fixed time", { skip: !existsSync(tar) && "no Windows archiver" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "ziplist-"));
  try {
    mkdirSync(join(dir, "in", "App"), { recursive: true });
    writeFileSync(join(dir, "in", "App", "a (b).txt"), "one");
    writeFileSync(join(dir, "in", "b.txt"), "two");
    writeFileSync(join(dir, "list.mtree"), zipList(join(dir, "in")));
    const zip = join(dir, "out.zip");
    const made = spawnSync(tar, ["-a", "-c", "-f", zip, `@${join(dir, "list.mtree")}`], { env: { ...process.env, TZ: "UTC" } });
    assert.equal(made.status, 0, String(made.stderr));
    const bytes = readFileSync(zip);
    assert.deepEqual(
      listZip(bytes).map((f) => f.name),
      ["App/a (b).txt", "b.txt"],
    );
    // Each local header (PK 3 4): the DOS time and date are midnight, 1 January 2026.
    let headers = 0;
    for (let at = bytes.indexOf("PK\u0003\u0004", 0, "latin1"); at >= 0; at = bytes.indexOf("PK\u0003\u0004", at + 4, "latin1")) {
      assert.equal(bytes.readUInt16LE(at + 10), 0);
      assert.equal(bytes.readUInt16LE(at + 12), ((2026 - 1980) << 9) | (1 << 5) | 1);
      headers++;
    }
    assert.equal(headers, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
