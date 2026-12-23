// Verify a signed APK against a fingerprint obtained separately from the project key.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

/** The published app's id. A development build has another id and never passes. */
export const RELEASE_ID = "app.mdcompanion.player";

export function checkRelease(manifest: string, certs: string, expected: string, version: string, versionCode: string): void {
  const fingerprint = expected.replaceAll(":", "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(fingerprint)) throw new Error("Expected a SHA-256 certificate fingerprint");
  const pkg = /^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/m.exec(manifest);
  if (pkg?.[1] !== RELEASE_ID || pkg[2] !== versionCode || pkg[3] !== version) throw new Error("Unexpected package or version");
  if (/^application-(debuggable|testOnly)/im.test(manifest)) throw new Error("Debug or test APK");
  if (!/^application-label:'MD Companion'\s*$/m.test(manifest)) throw new Error("Unexpected app label");
  if (/^uses-permission/im.test(manifest)) throw new Error("New Android permissions require review");
  if (!/^Verified using v[23](?:\.\d+)? scheme .*: true\s*$/m.test(certs) || !/^Number of signers: 1\s*$/m.test(certs))
    throw new Error("Expected one valid APK signer");
  if (!/^Signer #1 certificate DN: .+/m.test(certs) || /Android Debug/i.test(certs)) throw new Error("Missing or debug signing identity");
  if (/^Signer #1 certificate SHA-256 digest: ([a-f0-9]+)\s*$/im.exec(certs)?.[1].toLowerCase() !== fingerprint)
    throw new Error("Unexpected signing certificate");
}

if (import.meta.main) {
  const [file, expected] = process.argv.slice(2);
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
  if (!file || !expected || !sdk) throw new Error("Set ANDROID_HOME and supply the signed APK and the trusted certificate SHA-256");
  const tools = join(sdk, "build-tools", "35.0.0");
  const apk = resolve(file);
  const hash = () => createHash("sha256").update(readFileSync(apk)).digest("hex");
  const before = hash();
  const gradle = readFileSync(join(import.meta.dirname, "app", "build.gradle"), "utf8");
  const version = /^\s*versionName\s+['"]([^'"]+)['"]/m.exec(gradle)?.[1];
  const versionCode = /^\s*versionCode\s+(\d+)\s*$/m.exec(gradle)?.[1];
  if (!version || !versionCode) throw new Error("Missing release version or code");
  const manifest = execFileSync(join(tools, process.platform === "win32" ? "aapt.exe" : "aapt"), ["dump", "badging", apk], {
    encoding: "utf8",
  });
  const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, "bin", "java") : "java";
  const certs = execFileSync(java, ["-jar", join(tools, "lib", "apksigner.jar"), "verify", "--verbose", "--print-certs", apk], {
    encoding: "utf8",
  });
  checkRelease(manifest, certs, expected, version, versionCode);
  if (before !== hash()) throw new Error("File changed during verification");
  console.log("Verified", version, "SHA-256", before);
}
