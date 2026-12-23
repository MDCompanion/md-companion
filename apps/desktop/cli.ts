// Builds the page and opens the PC program.
// Usage: node apps/desktop/cli.ts   (or: npm run desktop)
// A `--` argument is passed through (a debug port, for a check). The program's portable folder (its
// mdcompanion.cfg, ROMs, Saves and Settings) is local/desktop, or local/desktop-deck for --deck;
// DESKTOP_USER_DATA, when set, is a scratch one for a check.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkElectronVersion, prepare } from "./prepare.ts";

const require = createRequire(import.meta.url);
checkElectronVersion(require("electron/package.json").version);
const electron = require("electron") as string;
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** The ROM folder in local/config.json, so `npm run desktop` needs no dialog. */
function devRomFolder(): string | null {
  try {
    const cfg = JSON.parse(readFileSync(resolve(root, "local", "config.json"), "utf8")) as { romFolders?: unknown; romPath?: unknown };
    if (Array.isArray(cfg.romFolders) && typeof cfg.romFolders[0] === "string" && existsSync(cfg.romFolders[0])) return cfg.romFolders[0];
    if (typeof cfg.romPath === "string" && cfg.romPath.length > 0) return dirname(cfg.romPath);
  } catch {
    // no config: the program asks for a folder
  }
  return null;
}

const dir = prepare();
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const extra = process.argv.slice(2).filter((arg) => arg.startsWith("--"));
const positional = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
const folder = devRomFolder();
const args = [...extra];
if (folder) args.push(`--rom-folder=${folder}`);
if (!env.DESKTOP_USER_DATA) args.push(`--portable-dir=${resolve(root, "local", extra.includes("--deck") ? "desktop-deck" : "desktop")}`);
args.push(resolve(dir, "main.js"), ...positional);
const child = spawn(electron, args, { stdio: "inherit", env });
child.on("exit", (code) => process.exit(code ?? 0));
