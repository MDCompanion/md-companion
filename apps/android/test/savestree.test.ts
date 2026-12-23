// The Android app's saves folder layout and its writes, checked off the device with javac/java.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const app = resolve(here, "..");
const source = join(app, "app", "src", "main", "java", "app", "mdcompanion", "SavesTree.java");
const checks = join(here, "SavesTreeTest.java");
const out = join(app, "app", "build", "saves-tree-test");

function jdk(tool: "javac" | "java"): string {
  const home = process.env.JAVA_HOME;
  const exe = process.platform === "win32" ? `${tool}.exe` : tool;
  if (home && existsSync(join(home, "bin", exe))) return join(home, "bin", exe);
  return tool;
}

const javac = jdk("javac");
const haveJdk = !spawnSync(javac, ["-version"], { encoding: "utf8" }).error;

test("the saves folder keeps the PC layout, replaces a file by a temporary name and a rename, and lists only saves", {
  skip: haveJdk ? false : "no JDK (javac) on this machine",
}, () => {
  mkdirSync(out, { recursive: true });
  const built = spawnSync(javac, ["-encoding", "UTF-8", "-d", out, source, checks], { encoding: "utf8" });
  assert.equal(built.status, 0, `javac failed:\n${built.stdout}${built.stderr}`);
  const ran = spawnSync(jdk("java"), ["-cp", out, "app.mdcompanion.SavesTreeTest"], { encoding: "utf8" });
  assert.equal(ran.status, 0, `checks failed:\n${ran.stdout}${ran.stderr}`);
  assert.match(ran.stdout, /^ok \d+ checks/m);
});
