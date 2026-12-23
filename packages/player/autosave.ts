// Autosave: when the player writes a saved state of its own, into files of its own. Plain logic,
// nothing here touches the page; tested in Node (test/rewind.test.ts).
//
// It is on by default because it can lose nothing: it writes only its own three files (the last
// three are kept, in turn), never the player's twelve slots or the game's own saves, and it
// never loads anything by itself.

import type { MenuChoice } from "./menu.ts";

/** The Autosave row: how often, in minutes of play. */
export const AUTOSAVE_CHOICES: MenuChoice[] = [
  { value: "0", label: "Off" },
  { value: "1", label: "Every minute" },
  { value: "5", label: "Every 5 minutes" },
  { value: "10", label: "Every 10 minutes" },
];
export const AUTOSAVE_DEFAULT = "5";

/** How many autosaves are kept: written in turn, so these are always the most recent. */
export const AUTOSAVE_FILES = 3;

/** The largest bodies the save routes take, for the PC server and the page's stand-in alike (routes.ts in player and standalone). */
export const SAVE_LIMITS = { state: 8 << 20, tags: 64 << 10, view: 256 << 10, viewcart: 4 << 20, log: 256 << 10 };

/** The small JSON files kept beside the cartridge's save memory: route, file name and limit. /save/view adds ?tag= (one file per playthrough). */
export const SMALL_SAVE_FILES: Record<string, [string, number]> = {
  "/save/tags": ["slot-tags.json", SAVE_LIMITS.tags],
  "/save/viewcart": ["view-cartridge.json", SAVE_LIMITS.viewcart],
};

/** The file and limit of a /save/view request's tag, or null for a bad tag. */
export function viewFile(tag: string): [string, number] | null {
  return /^[A-Za-z0-9_-]{1,64}$/.test(tag) ? [`view-${tag}.json`, SAVE_LIMITS.view] : null;
}

/** An autosave when the menu opens or the page is hidden needs at least this much play since the last one. */
export const AUTOSAVE_MIN_PLAY_MS = 5000;

/** The "Autosaved" note is shown at most this often. */
export const AUTOSAVE_NOTE_MS = 60000;

/**
 * Whether autosaving is allowed at all for this address. `?dev=` (a developer's test position)
 * and `?bg=1` (automated checks) share the real save folder, so they would write test
 * games over real autosaves; they do not autosave unless `autosave=1` is also given.
 */
export function autosaveAllowed(query: URLSearchParams): boolean {
  if (query.get("autosave") === "1") return true;
  return !query.get("dev") && query.get("bg") !== "1";
}

/**
 * Whether the page puts its parts on `window` for the browser's developer tools: at a test
 * address (`?dev=`, `?bg=1`) or with `debug=1`, never at the address a player opens.
 */
export function debugAddress(query: URLSearchParams): boolean {
  return !!query.get("dev") || query.get("bg") === "1" || query.get("debug") === "1";
}

/** What decides whether an autosave is made now. */
export interface AutosaveMoment {
  /** The setting, in minutes; 0 is off. */
  everyMinutes: number;
  /** Real time the game has run (not paused, not in the menu, not rewinding) since the last autosave. */
  playMs: number;
  /** Frames the game has run since the last autosave. */
  frames: number;
  /** Why it is asked: the timer, the menu opening, the page being hidden. */
  reason: "timer" | "menu" | "hidden";
  atTitle: boolean;
  /** No console button has been given to the game since the last autosave: it was left alone. */
  untouched?: boolean;
  rewinding: boolean;
  /** Another page has the game (one game at a time), or the processor has stopped. */
  stopped: boolean;
  /** A game has just started from the title and it is not yet known which playthrough it is. */
  settling: boolean;
  /** False for ?dev= and ?bg=1 without autosave=1 (autosaveAllowed). */
  allowed: boolean;
}

/**
 * True when an autosave should be written now. Never on the title screen (there is nothing to
 * keep), never when the game was left alone since the last one (an opening playing by itself,
 * a game left paused: it would push a real autosave out of the three kept), nor in the moment after a game starts (it would be saved without its playthrough),
 * never while rewinding (the moment shown is about to be left or taken up), never on a stopped
 * page, never when no frame has run since the last one. On the timer, when the chosen
 * time of play has passed; on opening the menu or hiding the page, when a few seconds of play
 * have passed, so going in and out of the menu does not write a file each time.
 */
export function autosaveDue(m: AutosaveMoment): boolean {
  if (!m.allowed || m.everyMinutes <= 0 || m.atTitle || m.untouched || m.settling || m.rewinding || m.stopped || m.frames <= 0)
    return false;
  if (m.reason === "timer") return m.playMs >= m.everyMinutes * 60000;
  return m.playMs >= AUTOSAVE_MIN_PLAY_MS;
}

/** One autosave, as the server lists it. */
export interface AutoInfo {
  auto: number;
  savedAt: number | null;
  thumb: boolean;
}

/** The autosaves that exist, newest first. */
export function autosNewestFirst(list: AutoInfo[]): AutoInfo[] {
  return list.filter((a) => a.savedAt !== null).sort((a, b) => (b.savedAt as number) - (a.savedAt as number));
}

/** Which of the files the next autosave goes into: an unused one, else the oldest. */
export function nextAutoFile(savedAt: (number | null)[]): number {
  let pick = 0;
  for (let i = 0; i < AUTOSAVE_FILES; i++) {
    const t = savedAt[i] ?? null;
    if (t === null) return i;
    if (t < (savedAt[pick] as number)) pick = i;
  }
  return pick;
}
