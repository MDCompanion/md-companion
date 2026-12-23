import assert from "node:assert/strict";
import { test } from "node:test";
import { checkRelease } from "../verify.ts";

test("a public Android build needs a trusted signer, release flag, expected package and reviewed permissions", () => {
  const id = "a1".repeat(32);
  const info = "package: name='app.mdcompanion.player' versionCode='42' versionName='0.42'\napplication-label:'MD Companion'";
  const cert = [
    "Verified using v2 scheme (APK Signature Scheme v2): true",
    "Number of signers: 1",
    "Signer #1 certificate DN: CN=Project",
    "Signer #1 certificate SHA-256 digest: " + id,
  ].join("\n");
  const verify = (badging = info, signature = cert, digest = id) => checkRelease(badging, signature, digest, "0.42", "42");
  verify();
  for (const detail of [
    "application-debuggable",
    "application-testOnly",
    "uses-permission: name='android.permission.INTERNET'",
    "uses-permission-sdk-23: name='android.permission.CAMERA'",
  ]) {
    assert.throws(() => verify(info + "\n" + detail));
  }
  for (const detail of [
    cert.replace("Project", "Android Debug"),
    cert.replace("true", "false"),
    cert.replace("signers: 1", "signers: 2"),
    "",
  ]) {
    assert.throws(() => verify(info, detail));
  }
  assert.throws(() => verify(info.replace("0.42", "0.41")));
  assert.throws(() => verify(info.replace("versionCode='42'", "versionCode='41'")), /version/);
  assert.throws(() => verify(info.replace("app.mdcompanion.player", "other.app")));
  assert.throws(() => verify(info.replace("app.mdcompanion.player", "app.mdcompanion")), /package/);
  assert.throws(() => verify(info.replace("app.mdcompanion.player", "app.mdcompanion.player.debug")), /package/);
  assert.throws(() => verify(info.replace("'MD Companion'", "'MD Companion Dev'")), /label/);
  assert.throws(() => verify(info.replace("\napplication-label:'MD Companion'", "")), /label/);
  assert.throws(() => verify(info, cert, "ba".repeat(32)));
  assert.throws(() => verify(info, cert, ""));
});
