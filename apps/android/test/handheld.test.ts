import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const bin = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, "bin") : "";
const javac = join(bin, "javac");
const src = join(import.meta.dirname, "../app/src/main/java/app/mdcompanion");

test("the Android bridge reports a built-in pad separately from connected input devices", () => {
  const activity = readFileSync(join(src, "MainActivity.java"), "utf8");
  assert.match(
    activity,
    /@JavascriptInterface\s+public boolean builtInController\(\)\s*\{\s*return Handheld.builtInController\(Build.MODEL\)/,
  );
});

test("only the selected Retroid models keep Auto hidden on touch", { skip: !!spawnSync(javac, ["-version"]).error }, () => {
  const out = join(import.meta.dirname, "../app/build/handheld-test");
  mkdirSync(out, { recursive: true });
  const built = spawnSync(javac, ["-d", out, join(src, "Handheld.java"), join(import.meta.dirname, "HandheldTest.java")], {
    encoding: "utf8",
  });
  assert.equal(built.status, 0, built.stderr);
  const ran = spawnSync(join(bin, "java"), ["-cp", out, "app.mdcompanion.HandheldTest"], { encoding: "utf8" });
  assert.equal(ran.status, 0, ran.stderr);
  assert.equal(ran.stdout.trim(), "ok");
});
