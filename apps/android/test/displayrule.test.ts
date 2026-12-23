// The Android app's display rule, checked off the device: the
// plain-Java DisplayRule and its checks (DisplayRuleTest.java) compiled with the JDK and run.
// Needs only javac and java, no test library (skipped without them).
// Classes go to apps/android/app/build/rule-test, which is ignored by git and overwritten each run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const app = resolve(here, "..");
const source = join(app, "app", "src", "main", "java", "app", "mdcompanion", "DisplayRule.java");
const checks = join(here, "DisplayRuleTest.java");
const out = join(app, "app", "build", "rule-test");

/** javac or java from JAVA_HOME when set, else from the PATH. */
function jdk(tool: "javac" | "java"): string {
  const home = process.env.JAVA_HOME;
  const exe = process.platform === "win32" ? `${tool}.exe` : tool;
  if (home && existsSync(join(home, "bin", exe))) return join(home, "bin", exe);
  return tool;
}

const javac = jdk("javac");
const haveJdk = !spawnSync(javac, ["-version"], { encoding: "utf8" }).error;

test("the display rule picks the panels' screen by size, never by number", {
  skip: haveJdk ? false : "no JDK (javac) on this machine",
}, () => {
  mkdirSync(out, { recursive: true });
  const built = spawnSync(javac, ["-encoding", "UTF-8", "-d", out, source, checks], { encoding: "utf8" });
  assert.equal(built.status, 0, `javac failed:\n${built.stdout}${built.stderr}`);
  const ran = spawnSync(jdk("java"), ["-cp", out, "app.mdcompanion.DisplayRuleTest"], { encoding: "utf8" });
  assert.equal(ran.status, 0, `checks failed:\n${ran.stdout}${ran.stderr}`);
  assert.match(ran.stdout, /^ok \d+ checks/m);
});
