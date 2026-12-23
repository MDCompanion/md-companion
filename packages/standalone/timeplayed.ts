// Time played per game, shown under its name in the game list. It is one setting (a JSON map of
// game id to seconds in localStorage), so the Saves page exports and imports it with the others.
// Time counts only while the page is visible (Home, lock and lid all hide it), including with
// the game paused or the menu open. The total is saved about every 30 seconds and when the page
// goes away, so a force quit loses at most that much and never adds time.

export const PLAYED_KEY = "psc.timePlayed";
const SAVE_EVERY_MS = 30_000;
// A gap longer than this between two checks (the page frozen, the clock jumped) counts as this much, not the whole gap.
const MAX_GAP_MS = 60_000;

/** The totals in seconds by game id; anything unreadable is left out. */
export function parsePlayed(text: string | null): Record<string, number> {
  const out: Record<string, number> = {};
  try {
    const v = JSON.parse(text || "{}");
    if (v && typeof v === "object")
      for (const [id, s] of Object.entries(v)) if (typeof s === "number" && s > 0 && Number.isFinite(s)) out[id] = s;
  } catch {
    // none kept
  }
  return out;
}

/** An import never lowers a total: the larger of the two for each game. */
export function mergePlayed(have: string | null, incoming: string): string {
  const out = parsePlayed(have);
  for (const [id, s] of Object.entries(parsePlayed(incoming))) out[id] = Math.max(out[id] ?? 0, s);
  return JSON.stringify(out);
}

/** "h:mm" for the list; "" for a game never played. */
export function formatPlayed(seconds: number | undefined): string {
  if (!seconds || seconds < 1) return "";
  const m = Math.floor(seconds / 60);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
}

/**
 * Counts one game's visible time. `tick` is called by a timer and on every visibility change,
 * `now` is a clock in ms; `read` and `write` are the stored text.
 */
export class PlayClock {
  private since: number | null = null; // when the current visible stretch was last counted up to
  private lastSave = 0;
  private pending = 0; // seconds counted but not yet saved
  private id: string;
  private now: () => number;
  private read: () => string | null;
  private write: (text: string) => void;
  constructor(id: string, now: () => number, read: () => string | null, write: (text: string) => void) {
    this.id = id;
    this.now = now;
    this.read = read;
    this.write = write;
  }

  /** `visible` is the page's state now; saves when 30 s have passed or the page just went hidden. */
  tick(visible: boolean): void {
    const t = this.now();
    const wasVisible = this.since !== null;
    if (wasVisible) this.add(Math.min(t - this.since!, MAX_GAP_MS));
    this.since = visible ? t : null;
    if (wasVisible && (!visible || t - this.lastSave >= SAVE_EVERY_MS)) this.save(t);
    else if (!wasVisible) this.lastSave = t;
  }

  private add(ms: number) {
    this.pending += ms / 1000;
  }
  private save(t: number) {
    this.lastSave = t;
    if (!this.pending) return;
    const all = parsePlayed(this.read());
    all[this.id] = (all[this.id] ?? 0) + this.pending;
    this.pending = 0;
    try {
      this.write(JSON.stringify(all));
    } catch {
      // storage full or blocked: the time is lost, the game goes on
    }
  }
}

/** Starts counting a game on this page: a timer, the visibility event and the page going away. */
export function countPlayTime(id: string): void {
  const clock = new PlayClock(
    id,
    () => Date.now(),
    () => localStorage.getItem(PLAYED_KEY),
    (text) => localStorage.setItem(PLAYED_KEY, text),
  );
  const tick = () => clock.tick(!document.hidden);
  tick();
  setInterval(tick, 10_000);
  document.addEventListener("visibilitychange", tick);
  // A close checkpoint: hidden counts up to now and saves (the page is going away, not visible any more).
  window.addEventListener("pagehide", () => clock.tick(false));
}
