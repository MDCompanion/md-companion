// Whether a game that was started ever showed a picture, and what to say when it did not.
//
// A start is written down before the game is read, and struck out once its picture has been there for
// a while. A start still written down when the app opens again therefore failed: the list opens in
// place of the game (with one game added the app would otherwise start it again, for ever), and says so
// with an error code. While the page lives it also watches the start itself: an error, no game after a
// while, or a game that runs in black.
//
// The code, for whoever reads a report: app version / where it ran / game / copy / step / what.
//   0.71/A/aladdin/D21C085B/4/BLACK
// where: A Android, P the PC program, B a browser. copy: the first eight of the file's SHA-1.
// step and what: STEPS and REASONS below. The guide's page on the test report has the same list in words.
//
// Plain logic, tested in Node; the last part (watchStart, tellProblem) is the page's.

import { aboutInfo, quitAction } from "../player/menu.ts";
import { errorLine } from "../player/report.ts";
import { ask, dialogOf, endNav, esc } from "./nav.ts";

/** How far a start came. */
export const STEPS = {
  opening: 0,
  game: 1,
  panels: 2,
  player: 3,
  running: 4,
  picture: 5,
  playing: 6,
} as const;
export type Step = (typeof STEPS)[keyof typeof STEPS];

/** What went wrong, and the sentence for it. FROZE, CRASH and KILLED come from the Android app itself. */
export const REASONS = {
  ERROR: "Something went wrong while it was starting.",
  REFUSED: "The game could not be started.",
  SLOW: "It has not started after 25 seconds.",
  BLACK: "It has been running for 25 seconds, but its picture is black.",
  FROZE: "The app stopped responding.",
  CRASH: "The app's page crashed.",
  KILLED: "Android stopped the app's page.",
  CLOSED: "The app closed before a picture appeared.",
  SHORT:
    "The app closed soon after the game started, twice in a row. If you saw the game, nothing is wrong. If the screen was black, please report it.",
} as const;
export type Reason = keyof typeof REASONS;

/** One start, as it is kept (localStorage). */
export interface Start {
  /** The game's id and title, and the first eight of its copy's SHA-1 ("" when not known). */
  game: string;
  title: string;
  copy: string;
  step: Step;
  /** Set once something is known to be wrong. */
  why?: Reason;
  /** The first error's one line, with no folder names in it. */
  detail?: string;
}

/** A failed start as the player is told of it. */
export interface Problem {
  title: string;
  reason: Reason;
  code: string;
  detail: string;
}

export const START_KEY = "psc.start";
/** The game whose last start had a picture but was left early, told of only when it happens again. */
export const SHORT_KEY = "psc.startShort";
/** The last problem told, for the About page. */
export const PROBLEM_KEY = "psc.startProblem";
export const REPORT_AT = "github.com/MDCompanion/md-companion/issues";

/** A game that is not there, or runs in black, for this long is told of. */
export const WAIT_MS = 25_000;
/** A picture that has been there this long ends the watch. */
export const SETTLED_MS = 30_000;
/** An error with no picture after this long is told of. */
export const ERROR_MS = 5_000;
/** A page left within this long of its start was simply left. */
const LEFT_AT_ONCE_MS = 5_000;

export type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const clean = (s: string) => s.replace(/[^A-Za-z0-9._-]/g, "") || "-";

export function codeOf(version: string, where: "A" | "P" | "B", start: Start, reason: Reason): string {
  return [clean(version), where, clean(start.game), clean(start.copy), start.step, reason].join("/");
}

export function writeStart(store: Store, start: Start | null): void {
  try {
    if (start) store.setItem(START_KEY, JSON.stringify(start));
    else store.removeItem(START_KEY);
  } catch {
    // nothing kept: the next opening cannot know
  }
}

/** The start that was never struck out, or null. */
export function readStart(store: Store): Start | null {
  try {
    const v = JSON.parse(store.getItem(START_KEY) ?? "null") as Partial<Start> | null;
    if (!v || typeof v.game !== "string" || typeof v.title !== "string" || typeof v.step !== "number") return null;
    return {
      game: v.game,
      title: v.title,
      copy: typeof v.copy === "string" ? v.copy : "",
      step: v.step,
      ...(v.why && Object.hasOwn(REASONS, v.why) ? { why: v.why } : {}),
      ...(typeof v.detail === "string" ? { detail: v.detail } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Whether a start left behind is told of. One that did have its picture was mostly a player who looked in
 * and closed the app, so the first is let pass; the same game twice running may be a screen that stays black.
 */
export function toldOf(store: Store, start: Start, reason: Reason): boolean {
  if (start.step < STEPS.picture || (reason !== "SHORT" && reason !== "KILLED")) return true;
  try {
    const again = store.getItem(SHORT_KEY) === start.game;
    if (again) store.removeItem(SHORT_KEY);
    else store.setItem(SHORT_KEY, start.game);
    return again;
  } catch {
    return false;
  }
}

/** A start that ended well clears the first early leave. */
function forgetShort(store: Store): void {
  try {
    store.removeItem(SHORT_KEY);
  } catch {
    // told once too often at worst
  }
}

/** Why a start left behind failed. `end` is what the Android app saw of its page ("" when nothing). */
export function reasonLeft(start: Start, end: string): Reason {
  if (end === "FROZE" || end === "CRASH" || end === "KILLED") return end;
  return start.why ?? (start.step >= STEPS.picture ? "SHORT" : "CLOSED");
}

/**
 * Whether the list opens in place of the game and tells of the last start. One with no picture always:
 * the page may be opened again at the game's own address. One that did show a picture when its page
 * crashed or froze, on the list itself, or when the app would choose the game by itself; else a page
 * loaded again in play, or one whose memory Android wanted, just goes on.
 */
export function listInstead(start: Start | null, search: string, end = ""): boolean {
  if (!start) return false;
  if (start.step < STEPS.picture || start.why || end === "FROZE" || end === "CRASH") return true;
  return search === "" || new URLSearchParams(search).get("choose") === "1";
}

/** What the page can see of a start, twice a second. */
export interface Look {
  /** Milliseconds since the last look in which the page was on screen. */
  ms: number;
  /** The machine's frame number, or null while there is no machine. */
  frame: number | null;
  /** Anything but black in the machine's picture. */
  lit: boolean;
  /** The player's menu or a question is open: the game stands still. */
  menu: boolean;
  /** What the player says when it could not start the game or the game has stopped, else "". */
  refused: string;
}

/** Follows one start. `look` answers with a reason once, when the player should be told. */
export class StartWatch {
  readonly start: Start;
  private readonly save: (start: Start | null) => void;
  private waited = 0;
  private black = 0;
  private lit = 0;
  private sinceError = 0;
  private age = 0;
  private last = -1;
  private told = false;
  done = false;

  constructor(start: Start, save: (start: Start | null) => void) {
    this.start = start;
    this.save = save;
    save(start);
  }

  step(step: Step): void {
    if (this.done || step <= this.start.step) return;
    this.start.step = step;
    this.save(this.start);
  }

  /** The first error is kept: later ones usually follow from it. */
  error(line: string): void {
    if (this.done || this.start.detail) return;
    this.start.detail = line;
    this.save(this.start);
  }

  fail(why: Reason): Reason | null {
    if (this.done || this.told) return null;
    this.told = true;
    this.start.why = why;
    this.save(this.start);
    return why;
  }

  look(now: Look): Reason | null {
    if (this.done) return null;
    this.age += now.ms;
    if (now.refused && this.start.step < STEPS.picture) {
      this.error(now.refused);
      return this.fail("REFUSED");
    }
    const ran = now.frame !== null && now.frame !== this.last;
    if (now.frame !== null) this.last = now.frame;
    if (now.frame !== null && now.frame > 0) this.step(STEPS.running);
    if (now.lit) {
      this.step(STEPS.picture);
      // The picture came after all: what was told before no longer holds.
      if (this.start.why) {
        delete this.start.why;
        this.save(this.start);
      }
    }
    if (this.start.step >= STEPS.picture) {
      this.lit += now.ms;
      if (this.lit >= SETTLED_MS) {
        this.step(STEPS.playing);
        this.strike();
      }
      return null;
    }
    if (now.menu) return null;
    if (this.start.detail) {
      this.sinceError += now.ms;
      if (!ran && this.sinceError >= ERROR_MS) return this.fail("ERROR");
    }
    if (ran) {
      this.black += now.ms;
      if (this.black >= WAIT_MS) return this.fail("BLACK");
    } else {
      this.waited += now.ms;
      if (this.waited >= WAIT_MS) return this.fail(this.start.detail ? "ERROR" : "SLOW");
    }
    return null;
  }

  /** The page is left in the ordinary way (another page, a closed window). */
  leave(): void {
    if (!this.done && !this.start.why && (this.start.step >= STEPS.picture || this.age < LEFT_AT_ONCE_MS)) this.strike();
  }

  /** The start is over, well or badly: nothing of it is left for the next opening. */
  strike(): void {
    this.done = true;
    this.save(null);
  }
}

/** Anything but black in a picture (one pixel in 97 looked at, a different column on each line). */
export function litPicture(pixels: Uint32Array): boolean {
  for (let i = 0; i < pixels.length; i += 97) if ((pixels[i] & 0xffffff) !== 0) return true;
  return false;
}

// The page's part.

/** What the Android app offers for this (MainActivity.Bridge); missing in apps built before it. */
interface StartBridge {
  /** The code to show should the page freeze now. */
  startCode?(code: string): void;
  /** How the app's page ended last time, once: "FROZE", "CRASH", "KILLED" or "". */
  pageEnd?(): string;
  /** "Maker Model, Android 13, WebView 124.0.1". */
  deviceLine?(): string;
}

const bridge = (): StartBridge => (globalThis as { megadriveApp?: StartBridge }).megadriveApp ?? {};
const where = (): "A" | "P" | "B" =>
  (globalThis as { megadriveApp?: object }).megadriveApp ? "A" : (globalThis as { desktop?: object }).desktop ? "P" : "B";

function device(): string {
  try {
    const line = bridge().deviceLine?.();
    if (line) return line;
  } catch {
    // an app that cannot say: the browser's version stands
  }
  return /Chrome\/[\d.]+/.exec(navigator.userAgent)?.[0].replace("/", " ") ?? "";
}

function problemOf(start: Start, reason: Reason): Problem {
  const detail = [start.detail ?? "", device()].filter(Boolean).join(" | ");
  return { title: start.title, reason, code: codeOf(aboutInfo().version, where(), start, reason), detail };
}

/** Leaves the code with the app, which shows it if the page freezes. */
function tellApp(start: Start): void {
  try {
    bridge().startCode?.(codeOf(aboutInfo().version, where(), start, "FROZE"));
  } catch {
    // the page goes on without it
  }
}

/** The problem of the last start, if it failed, and whether the list should open in place of the game. Asked once a page. */
export function lastStart(search: string): Problem | null {
  let end = "";
  try {
    end = bridge().pageEnd?.() ?? "";
  } catch {
    // not known
  }
  const none: Start = { game: "", title: "", copy: "", step: STEPS.opening };
  const start = readStart(localStorage);
  tellApp(none);
  if (!start || !listInstead(start, search, end)) return null;
  const reason = reasonLeft(start, end);
  if (toldOf(localStorage, start, reason)) return problemOf(start, reason);
  writeStart(localStorage, null);
  return null;
}

/** Tells the player; "" for the button that stays. The start is struck out, and the About page keeps the code. */
export async function tellProblem(problem: Problem, leave: string, stay: string, asked: typeof ask = ask): Promise<string> {
  try {
    localStorage.setItem(PROBLEM_KEY, JSON.stringify({ code: problem.code, detail: problem.detail }));
  } catch {
    // shown now all the same
  }
  const heading = problem.title ? `${problem.title} did not start properly` : "The app did not start properly";
  const row = (value: string, words: string) =>
    `<li><button class="psc-item" value="${value}"><span class="t">${esc(words)}</span></button></li>`;
  return asked(
    dialogOf(`<form method="dialog"><h2>${esc(heading)}</h2><div class="psc-scroll">
<p>${esc(REASONS[problem.reason])}</p>
<p>Error code:<br><b style="user-select:text;-webkit-user-select:text;overflow-wrap:anywhere">${esc(problem.code)}</b></p>
${problem.detail ? `<p style="user-select:text;-webkit-user-select:text;overflow-wrap:anywhere">${esc(problem.detail)}</p>` : ""}
<p>Your saves are kept. To report the problem, send this code to ${REPORT_AT}. Find it again under About.</p></div>
<ul>${leave ? row("leave", leave) : ""}${row("", stay)}</ul></form>`),
    0,
  );
}

/** The last problem told, as the About page shows it; "" when there was none. */
export function problemHtml(): string {
  try {
    const p = JSON.parse(localStorage.getItem(PROBLEM_KEY) ?? "null") as { code?: unknown; detail?: unknown } | null;
    if (!p || typeof p.code !== "string") return "";
    return `<p>Last start problem: <b>${esc(p.code)}</b>${typeof p.detail === "string" && p.detail ? `<br>${esc(p.detail)}` : ""}</p>`;
  } catch {
    return "";
  }
}

/** The start under way on this page, if any. */
let current: { watch: StartWatch; launched: boolean } | null = null;
/** What the page sees of the game: nothing until the player is there (lookAt). */
let seeing: () => Omit<Look, "ms"> = () => ({ frame: null, lit: false, menu: false, refused: "" });

const errorOf = (e: unknown): string => (e instanceof Error ? errorLine(e.message, e.stack) : errorLine(String(e)));

async function tellNow(reason: Reason): Promise<void> {
  const start = current?.watch.start ?? { game: "", title: "", copy: "", step: STEPS.opening };
  // A game opened from another app goes back there; there may be no list of games.
  const quit = current?.launched ? quitAction() : null;
  const problem = problemOf(start, reason);
  const said = await tellProblem(problem, quit ? "Quit app" : "Open the list of games", current ? "Keep waiting" : "Stay here");
  // The page is the game's again: its own keys and controller.
  endNav();
  if (said !== "leave") return;
  current?.watch.strike();
  if (quit) quit();
  else location.href = "/?choose=1";
}

/** Writes down that this game is being started, and catches the page's errors from now on. */
export function beginStart(game: Omit<Start, "step">, launched: boolean): StartWatch {
  const start: Start = { ...game, step: STEPS.game };
  const watch = new StartWatch(start, (s) => {
    writeStart(localStorage, s);
    if (!s) forgetShort(localStorage);
    tellApp(start);
  });
  current = { watch, launched };
  addEventListener("error", (e) => watch.error(errorLine(e.message, (e.error as Error | null)?.stack)));
  addEventListener("unhandledrejection", (e) => watch.error(errorOf(e.reason)));
  addEventListener("pagehide", () => watch.leave());
  watchStart(watch);
  return watch;
}

/** Once the player is there: how to see its game. */
export function lookAt(look: typeof seeing): void {
  seeing = look;
}

/** Looks at the start twice a second until its picture has settled; from the first moment, as what comes before the player can hang too. */
function watchStart(watch: StartWatch): void {
  let last = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    // A page kept back by the system counts one second at most.
    const ms = document.hidden ? 0 : Math.min(now - last, 1000);
    last = now;
    if (document.hidden) return;
    const seen = seeing();
    // Its own words may name a file: folders are taken out, as in the test report.
    seen.refused = seen.refused && errorLine(seen.refused);
    const reason = watch.look({ ...seen, ms });
    if (reason) void tellNow(reason);
    if (watch.done) clearInterval(timer);
  }, 500);
}

/** The page's own start threw: said at once. */
export function startThrew(e: unknown): void {
  console.error(e);
  const line = errorOf(e);
  if (!current) {
    const start: Start = { game: "", title: "", copy: "", step: STEPS.opening, detail: line };
    void tellProblem(problemOf(start, "ERROR"), "Try again", "Stay here").then((said) => {
      if (said === "leave") location.reload();
    });
    return;
  }
  current.watch.error(line);
  const reason = current.watch.fail("ERROR");
  if (reason) void tellNow(reason);
}
