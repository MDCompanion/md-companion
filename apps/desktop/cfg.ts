// mdcompanion.cfg: the portable program's plain-text settings file, beside the program. Read at every
// start; a change rewrites only its own line, so notes, order and lines the program does not know stay.
import { basename, isAbsolute, resolve } from "node:path";

export const CFG_NAME = "mdcompanion.cfg";
/** Chromium's own working files, in a plainly named folder inside the Settings folder. */
export const CHROMIUM_FOLDER = "Chromium";

export type FolderKey = "roms" | "saves" | "settings";
export const FOLDER_KEYS: FolderKey[] = ["roms", "saves", "settings"];
const FOLDER_DEFAULTS: Record<FolderKey, string> = { roms: "ROMs", saves: "Saves", settings: "Settings" };

/** A program-wide setting the cfg may give: the page's "sfp.<key>", its values, its first-start value. */
interface Default {
  key: string;
  value: string;
  choices: string[];
  note: string;
}
export const DEFAULTS: Default[] = [
  { key: "volume", value: "0.5", choices: ["0", "0.25", "0.5", "1"], note: "sound: 0 (off), 0.25, 0.5, 1 (full)" },
  { key: "scaling", value: "fit", choices: ["fit", "whole"], note: "fit (as big as fits) or whole (whole pixels only)" },
  {
    key: "filter",
    value: "sharp",
    choices: ["sharp", "sharp-bilinear", "bilinear", "scale2x", "xbr"],
    note: "picture filter: sharp, sharp-bilinear, bilinear, scale2x, xbr",
  },
  { key: "effect", value: "none", choices: ["none", "scanlines", "crt"], note: "screen effect: none, scanlines, crt" },
  { key: "console", value: "auto", choices: ["auto", "60", "50", "japan"], note: "console: auto, 60 (60 Hz), 50 (50 Hz), japan" },
  {
    key: "rewind",
    value: "0.5",
    choices: ["0", "0.25", "0.5", "1", "2", "5"],
    note: "minutes of rewind kept: 0 (off), 0.25, 0.5, 1, 2, 5",
  },
  { key: "autosave", value: "5", choices: ["0", "1", "5", "10"], note: "autosave every 0 (off), 1, 5 or 10 minutes" },
  { key: "exitsave", value: "off", choices: ["off", "on"], note: "save a state when a game is left: off, on" },
  { key: "exitload", value: "off", choices: ["off", "on"], note: "load that state when the game starts again: off, on" },
];

/** The file written when there is none: every key with its first-start value and a note. */
export function defaultCfg(): string {
  return [
    "# MD Companion settings. Plain text: edit it with any text editor while the program is closed.",
    '# A line is "key = value"; a line starting with # is a note. The program reads this file at every',
    "# start and changes only the line it means to: notes, order and lines it does not know stay.",
    "",
    "# Where the program keeps things: a path is relative to this file's folder, or absolute.",
    "# A missing folder is made at the start.",
    "#   roms      the game files (ROMs) the game list is made from",
    "#   saves     the games' saves, saved states, autosaves and the companions' records",
    `#   settings  settings, the window's place and layouts; Chromium's own files go in its ${CHROMIUM_FOLDER} folder`,
    "[folders]",
    ...FOLDER_KEYS.map((k) => `${k} = ${FOLDER_DEFAULTS[k]}`),
    "",
    "# Each game starts with these until one is changed in the program's own menu (that choice is kept",
    "# in the Settings folder). Delete a line to go back to the program's own default.",
    "[defaults]",
    ...DEFAULTS.flatMap((d) => [`# ${d.note}`, `${d.key} = ${d.value}`]),
    "",
  ].join("\n");
}

export interface Cfg {
  folders: Record<FolderKey, string>;
  /** Page setting key ("sfp.volume") to its value, only for lines that were valid. */
  defaults: Record<string, string>;
  /** Lines skipped, as "line 12: text", for one short message. */
  bad: string[];
}

const LINE = /^([A-Za-z][\w.-]*)\s*=\s*(.*?)\s*$/;
const SECTION = /^\[([^\]]+)\]\s*$/;

export function parseCfg(text: string): Cfg {
  const cfg: Cfg = { folders: { ...FOLDER_DEFAULTS }, defaults: {}, bad: [] };
  let section = "";
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (line === "" || line.startsWith("#") || line.startsWith(";")) return;
    const head = SECTION.exec(line);
    if (head) {
      section = head[1].trim().toLowerCase();
      return;
    }
    const hit = LINE.exec(line);
    const key = hit?.[1].toLowerCase();
    const value = hit?.[2] ?? "";
    if (hit && section === "folders" && FOLDER_KEYS.includes(key as FolderKey) && value !== "") {
      cfg.folders[key as FolderKey] = value;
      return;
    }
    const known = DEFAULTS.find((d) => d.key.toLowerCase() === key);
    if (hit && section === "defaults" && known?.choices.includes(value)) {
      cfg.defaults[`sfp.${known.key}`] = value;
      return;
    }
    // A key in no section the program uses, or of a section it does not know, is kept but not used.
    if (hit && section !== "folders" && section !== "defaults") return;
    cfg.bad.push(`line ${i + 1}: ${line}`);
  });
  return cfg;
}

/** The text with `key` under `[section]` set to `value`: only that line changes, or one is added. */
export function setCfgLine(text: string, section: string, key: string, value: string): string {
  const lines = text.split(/\r?\n/);
  let current = "";
  let after = -1; // the section's head, then its last key line: a new line goes after it
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const head = SECTION.exec(line);
    if (head) {
      current = head[1].trim().toLowerCase();
      if (current === section) after = i;
      continue;
    }
    if (current !== section) continue;
    const hit = LINE.exec(line);
    if (!hit) continue;
    if (hit[1].toLowerCase() === key) {
      lines[i] = `${key} = ${value}`;
      return lines.join("\n");
    }
    after = i;
  }
  if (after >= 0) {
    lines.splice(after + 1, 0, `${key} = ${value}`);
    return lines.join("\n");
  }
  const end = lines.length > 0 && lines[lines.length - 1] === "" ? lines.length - 1 : lines.length;
  lines.splice(end, 0, "", `[${section}]`, `${key} = ${value}`);
  return lines.join("\n");
}

/** A folder line's path: relative to the cfg's folder, or absolute. */
export function folderPath(cfgDir: string, value: string): string {
  return isAbsolute(value) ? value : resolve(cfgDir, value);
}

/** Portable launchers and AppImages supply the original location in the environment. */
export function portableDir(env: NodeJS.ProcessEnv, execPath: string): string {
  if (env.PORTABLE_EXECUTABLE_DIR) return env.PORTABLE_EXECUTABLE_DIR;
  if (env.APPIMAGE) return resolve(env.APPIMAGE, "..");
  // The Windows program runs from an App folder inside the portable one (beside the small
  // MDCompanion.exe that starts it), so its portable folder is App's parent.
  const dir = resolve(execPath, "..");
  return basename(dir) === "App" ? resolve(dir, "..") : dir;
}
