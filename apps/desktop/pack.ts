// Builds the page and packs the program into dist/desktop: for Windows x64 the folder "MD Companion",
// holding a small MDCompanion.exe and the program in its App folder (it runs in place: nothing is
// unpacked to the temporary folder, nothing written outside its own folder), or with --linux the
// Linux x64 folder as MDCompanion-linux-x64.tar.gz for the Steam Deck. An AppImage needs symbolic
// links while it is made, which Windows refuses, so the Linux build is an archive,
// whose programs keep their "may run" mark. The packer downloads what it needs once into its cache.
// Usage: node apps/desktop/pack.ts [--linux] [--out=<folder>] [--zip]   (or: npm run desktop:pack [-- --linux])
// --out puts everything in another folder and leaves dist/desktop as it is. --zip also writes the
// Windows download, MDCompanion-<version>-windows-x64.zip: the starter, App and the notices at its top.
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { appVersion, checkElectronVersion, electronFuses, prepare, programFiles } from "./prepare.ts";
import { writeTarball } from "./tarball.ts";
import { zipList } from "./ziplist.ts";

const require = createRequire(import.meta.url);
const builder = require("electron-builder") as typeof import("electron-builder");
const { version } = require("electron/package.json") as { version: string };
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
checkElectronVersion(version);
// The Tweak start check first: every Tweak still starts every verified copy of its game found through local/config.json.
if (spawnSync(process.execPath, [resolve(root, "tools", "dev", "tweakcheck.ts")], { cwd: root, stdio: "inherit" }).status !== 0) {
  console.error("failed: the Tweak start check");
  process.exit(1);
}
const linux = process.argv.includes("--linux");
const outArg = process.argv.find((a) => a.startsWith("--out="))?.slice(6);
const output = outArg ? resolve(outArg) : resolve(root, "dist", "desktop");
// A download is packed only into a new or empty folder, so nothing from an earlier build or a
// player's own files beside an old program can end up in it.
if (process.argv.includes("--zip") && existsSync(output) && readdirSync(output).length > 0) {
  console.error(`failed: ${output} is not empty; --zip needs a new or empty --out folder`);
  process.exit(1);
}
const icon = resolve(root, "apps", "desktop", "icon.ico");
const dir = prepare();
// electron-builder wants three numbers ("0.70" becomes "0.70.0"); About shows that.
const pkgFile = resolve(dir, "package.json");
const pkg = JSON.parse(readFileSync(pkgFile, "utf8")) as { version: string };
pkg.version = pkg.version.split(".").concat("0", "0").slice(0, 3).join(".");
writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`);
const { Arch, Platform } = builder;
await builder.build({
  targets: linux ? Platform.LINUX.createTarget("dir", Arch.x64) : Platform.WINDOWS.createTarget("dir", Arch.x64),
  config: {
    appId: "io.github.mdcompanion",
    productName: "MD Companion",
    executableName: "MDCompanion",
    electronVersion: version,
    electronFuses,
    directories: { app: dir, output },
    // Only the program's own files and the page: anything else left in the build folder stays out.
    files: ["package.json", ...programFiles, "www/**/*"],
    asar: true,
    // The page is English only: one of Chromium's 55 locale files is kept.
    electronLanguages: ["en-US"],
    npmRebuild: false,
    // The program file's icon, which Windows also shows on the window and the taskbar: the
    // Android launcher's picture, made into an .ico of the sizes Windows asks for.
    win: { icon },
    linux: { category: "Game" },
    publish: null,
  },
});
if (linux) {
  // The unpacked folder is portable too: mdcompanion.cfg and its folders go beside MDCompanion.
  const archive = resolve(output, "MDCompanion-linux-x64.tar.gz");
  await writeTarball(resolve(output, "linux-unpacked"), "MD Companion", archive);
  console.log(archive);
} else {
  // The folder a player copies: the starter beside App (the program, as electron-builder laid it out).
  const out = resolve(output, "MD Companion");
  mkdirSync(out, { recursive: true });
  cpSync(resolve(output, "win-unpacked"), resolve(out, "App"), { recursive: true, force: true });
  const csc = resolve(process.env.WINDIR ?? process.env.SystemRoot ?? "", "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
  const args = ["/nologo", "/target:winexe", "/optimize+", `/win32icon:${icon}`, "/r:System.Windows.Forms.dll"];
  // The starter's own name and version, as Windows shows them under Properties > Details. Written
  // beside the packed folders, never in the folder the program is packed from.
  const info = resolve(output, "launcher-info.cs");
  const four = `${pkg.version}.0`;
  const fields = { Title: "MD Companion", Product: "MD Companion", Company: "MD Companion", Version: four, FileVersion: four };
  const lines = Object.entries(fields).map(([k, v]) => `[assembly: System.Reflection.Assembly${k}("${v}")]`);
  writeFileSync(info, `${lines.join("\n")}\n`);
  const sources = [resolve(root, "apps", "desktop", "launcher.cs"), info];
  const built = spawnSync(csc, [...args, `/out:${resolve(out, "MDCompanion.exe")}`, ...sources], { stdio: "inherit" });
  if (built.status !== 0) {
    console.error("failed: the starter (the C# compiler that comes with Windows)");
    process.exit(1);
  }
  // The licence and the third-party notices are inside the program too; a player finds these first.
  for (const notice of ["LICENSE.txt", "THIRD_PARTY.md"]) copyFileSync(resolve(dir, "www", notice), resolve(out, notice));
  console.log(out);
  if (process.argv.includes("--zip")) {
    // The archiver that comes with Windows writes a .zip when the name ends in one.
    const zip = resolve(output, `MDCompanion-${appVersion()}-windows-x64.zip`);
    const tar = resolve(process.env.WINDIR ?? process.env.SystemRoot ?? "", "System32", "tar.exe");
    const list = resolve(output, "zip-files.mtree");
    writeFileSync(list, zipList(out));
    const made = spawnSync(tar, ["-a", "-c", "-f", zip, `@${list}`], { stdio: "inherit", env: { ...process.env, TZ: "UTC" } });
    if (made.status !== 0) {
      console.error("failed: the .zip (the archiver that comes with Windows)");
      process.exit(1);
    }
    console.log(zip);
  }
}
