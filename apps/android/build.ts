// Release builds stay unsigned until signed separately with the project key.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");
const www = join(here, "app", "src", "main", "assets", "www");
const release = process.argv.includes("--release");
const outputs = join(here, "app", "build", "outputs", "apk");
const apk = release ? join(outputs, "release", "app-release-unsigned.apk") : join(outputs, "debug", "app-debug.apk");
const out = join(root, "dist", "MDCompanion-debug.apk");

function run(cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = process.env): void {
  const r = spawnSync(cmd, args, {
    cwd,
    env,
    stdio: "inherit",
    shell: process.platform === "win32" && cmd.endsWith(".bat"),
    windowsVerbatimArguments: false,
  });
  if (r.status !== 0) {
    console.error(`failed: ${cmd} ${args.join(" ")} (exit ${r.status})`);
    process.exit(r.status ?? 1);
  }
}

// Every Tweak must still start every verified copy of its game found through local/config.json.
run(process.execPath, [join(root, "tools", "dev", "tweakcheck.ts")], root);

run(process.execPath, [join(root, "packages", "standalone", "cli", "build.ts"), "--handheld", "--out", www], root);

const env: NodeJS.ProcessEnv = { ...process.env };
if (!env.JAVA_HOME && process.platform === "win32") {
  const q = spawnSync("powershell", ["-NoProfile", "-Command", '[Environment]::GetEnvironmentVariable("JAVA_HOME","Machine")'], {
    encoding: "utf8",
  });
  const j = (q.stdout ?? "").trim();
  if (j) env.JAVA_HOME = j;
}
// Java's own selector needs a socket file in a temp folder it can connect to; a Windows 8.3 short
// path (one with "~1" in a folder name) makes that connect fail with "Unable to establish loopback connection".
if (process.platform === "win32" && tmpdir().includes("~")) {
  const dir = join(homedir(), ".android", "tmp");
  mkdirSync(dir, { recursive: true });
  env.JAVA_TOOL_OPTIONS = `${env.JAVA_TOOL_OPTIONS ?? ""} -Djdk.net.unixdomain.tmpdir=${dir}`.trim();
}
const gradlew = join(here, process.platform === "win32" ? "gradlew.bat" : "gradlew");
run(gradlew, [release ? "assembleRelease" : "assembleDebug", ...(process.argv.includes("--offline") ? ["--offline"] : [])], here, env);

if (!existsSync(apk)) {
  console.error(`no APK at ${apk}`);
  process.exit(1);
}
if (release) {
  console.log("Unsigned APK for offline signing only:", apk);
  process.exit(0);
}
mkdirSync(dirname(out), { recursive: true });
copyFileSync(apk, out);
console.log(`Private debug APK: ${out}`);
