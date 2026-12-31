// The portable program's folders: the cfg beside the program, the ROMs, Saves and Settings folders
// it names, and the page's settings kept as a file in place of the
// browser's own storage.
import { closeSync, cpSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync } from "node:fs";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { CFG_NAME, CHROMIUM_FOLDER, defaultCfg, FOLDER_KEYS, folderPath, parseCfg, setCfgLine } from "./cfg.ts";
import type { Cfg, FolderKey } from "./cfg.ts";
import { atomicWrite } from "./files.ts";

export interface Portable {
  cfgFile: string;
  cfg: Cfg;
  dirs: Record<FolderKey, string>;
  /** Short messages for the player, said once: lines skipped in the cfg. */
  notes: string[];
}

const encode = (text: string) => new TextEncoder().encode(text);

/** Reads the cfg in `base` (writes it when missing) and makes the folders it names. */
export function openPortable(base: string, romFolder: string | null = null): Portable {
  mkdirSync(base, { recursive: true });
  const cfgFile = join(base, CFG_NAME);
  if (!existsSync(cfgFile)) {
    let text = defaultCfg();
    if (romFolder && existsSync(romFolder)) text = setCfgLine(text, "folders", "roms", romFolder);
    atomicWrite(cfgFile, encode(text));
  }
  return load(cfgFile);
}

/** Said when the program sits in a folder it cannot write to (Program Files, a read-only drive). */
export const NOT_WRITABLE =
  "MD Companion needs write access. Move the whole app folder somewhere writable, such as Documents, and restart. Check any custom folders in mdcompanion.cfg.";

/** openPortable, or null when the folder or its cfg cannot be written: the program then says so and stops. */
export function tryOpenPortable(base: string, romFolder: string | null = null): Portable | null {
  try {
    const cfgFile = join(base, CFG_NAME);
    // A cfg already there (put in by hand) must be writable too: opened for writing, nothing changed.
    if (existsSync(cfgFile)) closeSync(openSync(cfgFile, "r+"));
    return openPortable(base, romFolder);
  } catch {
    return null;
  }
}

function load(cfgFile: string): Portable {
  const cfg = parseCfg(readFileSync(cfgFile, "utf8"));
  const base = dirname(cfgFile);
  const dirs = Object.fromEntries(FOLDER_KEYS.map((k) => [k, folderPath(base, cfg.folders[k])])) as Record<FolderKey, string>;
  for (const dir of Object.values(dirs)) mkdirSync(dir, { recursive: true });
  const notes = cfg.bad.length > 0 ? [`${CFG_NAME}: skipped ${cfg.bad.join("; ")}`] : [];
  return { cfgFile, cfg, dirs, notes };
}

/** Changes one line of the cfg on disk (nothing else in it) and reads it again. */
export function writeCfgLine(p: Portable, section: string, key: string, value: string): Portable {
  const text = setCfgLine(readFileSync(p.cfgFile, "utf8"), section, key, value);
  atomicWrite(p.cfgFile, encode(text));
  return load(p.cfgFile);
}

export const isEmpty = (dir: string) => !existsSync(dir) || readdirSync(dir).length === 0;
const COPYING = ".mdcompanion-copying";
const COPIED = ".mdcompanion-copied";

export class IncompleteFolderCopy extends Error {}

/**
 * Copies a folder's files into `to` when `to` holds none yet; the old ones are never removed.
 * Chromium's working folder is left behind: it is in use, and the program makes a new one.
 */
export function copyFolder(from: string, to: string, unreadable: ReadonlySet<string> = new Set()): boolean {
  // A retry must not mistake a half-copied folder for an existing library.
  const marker = join(to, COPYING);
  if (existsSync(join(from, COPYING))) {
    throw new IncompleteFolderCopy(
      `The current folder contains ${COPYING}. Close the app and point ${CFG_NAME} back to the original folder before trying again.`,
    );
  }
  if (existsSync(marker)) throw new IncompleteFolderCopy("The selected folder holds an incomplete copy. Choose a different empty folder.");
  if (from === to || !existsSync(from) || !isEmpty(to)) return false;
  mkdirSync(to, { recursive: true });
  mkdirSync(marker);
  // Copying a protected file into an empty folder would carry the same read error across.
  const excluded = [join(from, CHROMIUM_FOLDER), join(from, COPIED), ...unreadable];
  cpSync(from, to, { recursive: true, force: false, filter: (src) => !excluded.some((file) => relative(file, src) === "") });
  renameSync(marker, join(to, COPIED));
  return true;
}

/** Page keys that are records, not settings: they are kept in Saves. */
export const RECORD_KEYS = new Set(["psc.timePlayed"]);
export const SETTINGS_FILE = "settings.json";
export const RECORDS_FILE = "records.json";

/**
 * The page's settings as two readable files: settings.json in Settings and records.json in Saves,
 * each a JSON object of key to text. Writes are gathered and made a moment later.
 */
export class PageStore {
  private values = new Map<string, string>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** True when neither file existed: the first window fills them from the browser's storage. */
  fresh: boolean;
  private p: Portable;
  private onError: () => void;
  private warned = false;
  private unreadable = new Set<string>();
  constructor(p: Portable, onError: () => void = () => {}) {
    this.onError = onError;
    this.p = p;
    let found = false;
    for (const file of [this.settingsFile(), this.recordsFile()]) {
      try {
        const data = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
        if (!data || typeof data !== "object" || Array.isArray(data) || Object.values(data).some((v) => typeof v !== "string"))
          throw new Error("Invalid settings");
        for (const [k, v] of Object.entries(data)) this.values.set(k, v as string);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
        this.unreadable.add(file);
      }
      found = true;
    }
    if (this.unreadable.size) {
      this.warned = true;
      this.onError();
    }
    this.fresh = !found;
  }
  private settingsFile() {
    return join(this.p.dirs.settings, SETTINGS_FILE);
  }
  private recordsFile() {
    return join(this.p.dirs.saves, RECORDS_FILE);
  }
  all(): Record<string, string> {
    return Object.fromEntries(this.values);
  }
  set(key: string, value: string | null): void {
    if (value === null) this.values.delete(key);
    else this.values.set(key, value);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 300);
  }
  changeFolder(key: FolderKey, dir: string): { portable: Portable; copied: boolean } | null {
    if (!this.flush({ changingFolder: true })) return null;
    const copied = copyFolder(this.p.dirs[key], dir, this.unreadable);
    // A folder inside the portable one is named from there, so that moving the whole folder still finds it.
    const inside = relative(dirname(this.p.cfgFile), dir);
    const named = !inside || isAbsolute(inside) || inside.split(sep)[0] === ".." ? dir : inside.split(sep).join("/");
    const portable = writeCfgLine(this.p, "folders", key, named);
    this.moveTo(portable);
    return { portable, copied };
  }
  /** Keep a populated destination's own settings and play time on a folder change. */
  moveTo(p: Portable): void {
    const destination = new PageStore(p, this.onError);
    for (const key of this.values.keys()) {
      const file = RECORD_KEYS.has(key) ? destination.recordsFile() : destination.settingsFile();
      if (existsSync(file) && !destination.unreadable.has(file)) this.values.delete(key);
    }
    for (const [key, value] of destination.values) this.values.set(key, value);
    this.unreadable = destination.unreadable;
    this.warned = destination.warned;
    this.p = p;
    this.flush();
  }
  flush({ changingFolder = false } = {}): boolean {
    clearTimeout(this.timer);
    const settings: Record<string, string> = {};
    const records: Record<string, string> = {};
    for (const [k, v] of [...this.values].sort(([a], [b]) => a.localeCompare(b))) (RECORD_KEYS.has(k) ? records : settings)[k] = v;
    let failed = false;
    for (const [file, data] of [
      [this.settingsFile(), settings],
      [this.recordsFile(), records],
    ] as const) {
      if (this.unreadable.has(file)) {
        if (!changingFolder) failed = true;
        continue;
      }
      try {
        atomicWrite(file, encode(`${JSON.stringify(data, null, 2)}\n`));
      } catch {
        failed = true;
      }
    }
    if (failed && (!this.warned || changingFolder)) this.onError();
    this.warned = failed;
    return !failed;
  }
}
