// The PC program takes its version from the Android build, so About shows the same number on both.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { appVersion, checkElectronVersion, electronFuses } from "../prepare.ts";

test("the version is the Android build's versionName", () => {
  assert.equal(appVersion("defaultConfig {\n        versionCode 26\n        versionName '0.26'\n}"), "0.26");
  assert.match(appVersion(), /^\d+\.\d+/);
  assert.throws(() => appVersion("versionCode 3"));
});

test("launch and packaging require the pinned Electron version and lock down Node entry points", () => {
  const pin = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8")).devDependencies.electron;
  checkElectronVersion(pin);
  assert.throws(() => checkElectronVersion("0.0.0"), /Electron/);
  assert.equal(electronFuses.runAsNode, false);
  assert.equal(electronFuses.enableNodeOptionsEnvironmentVariable, false);
  assert.equal(electronFuses.enableNodeCliInspectArguments, false);
});
