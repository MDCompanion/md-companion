import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const bin = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, "bin") : "";
const javac = join(bin, "javac");
const haveJdk = !spawnSync(javac, ["-version"]).error;

test("only the bundled app can load Android pages and assets", { skip: haveJdk ? false : "no JDK" }, () => {
  const out = join(import.meta.dirname, "../app/build/policy-test");
  mkdirSync(out, { recursive: true });
  const built = spawnSync(
    javac,
    ["-encoding", "UTF-8", "-d", out, "../app/src/main/java/app/mdcompanion/AssetPolicy.java", "AssetPolicyTest.java"],
    { cwd: import.meta.dirname, encoding: "utf8" },
  );
  assert.equal(built.status, 0, built.stderr);
  const ran = spawnSync(join(bin, "java"), ["-cp", out, "app.mdcompanion.AssetPolicyTest"], { encoding: "utf8" });
  assert.equal(ran.status, 0, ran.stderr);
  assert.equal(ran.stdout.trim(), "ok");
});
