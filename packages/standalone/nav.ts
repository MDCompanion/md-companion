// Moving through the page with no server by keyboard or controller, its dialogs, and the Quit app row.

import { QUIT_APP_CONFIRM, quitAction } from "../player/menu.ts";

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The dialogs of these pages (dialogOf). The page that shows one needs it. */
export const DIALOG_STYLE = `
  /* The questions, an archive's list and the ROM folder's: native dialogs, fully on screen at 833x469. */
  .psc-dialog { box-sizing: border-box; max-width: min(36em, calc(100vw - 1em)); max-height: calc(100vh - 1em); padding: .8em 1em; border: 2px solid #3a4154; border-radius: 8px; background: #0d1018; color: #e6e9f0; font: 18px/1.35 system-ui, "Segoe UI", Roboto, sans-serif; }
  .psc-dialog::backdrop { background: rgba(0, 0, 0, .7); }
  .psc-dialog form { display: flex; flex-direction: column; max-height: calc(100vh - 3em); overflow-wrap: anywhere; }
  .psc-dialog h2 { font-size: 1em; font-weight: 600; color: #fff; margin: 0 0 .3em; }
  .psc-dialog p { margin: .2em 0 .4em; }
  .psc-dialog ul { list-style: none; margin: 0; padding: 0; }
  .psc-dialog .psc-scroll { overflow: auto; min-height: 0; flex: 1; }
  .psc-dialog .psc-item { display: block; width: 100%; box-sizing: border-box; padding: .2em .7em; margin: .12em 0; border-radius: 8px; color: inherit; font: inherit; text-align: left; border: 2px solid #2a3040; background: #191f2b; cursor: pointer; -webkit-touch-callout: none; user-select: none; }
  .psc-dialog .t { color: #fff; }
  .psc-dialog .n { margin-left: .6em; color: #bbc9e0; }
  .psc-dialog .g { margin-left: .6em; color: #9cc8ff; white-space: nowrap; }
  .psc-dialog input[type="checkbox"] { font: inherit; width: 1em; height: 1em; margin: 0 .4em 0 0; vertical-align: -.1em; accent-color: #f2c976; }
  .psc-dialog [value="remove"] .t, .psc-dialog [value="import"] .t { color: #ffb5aa; font-weight: 600; }
  .psc-dialog [data-id="saves"]:checked + span { color: #ffb5aa; }
  .psc-dialog input::placeholder { color: #b9c0cf; }
  .psc-dialog .psc-buttons { display: flex; gap: .5em; margin-top: .3em; }
  .psc-dialog .psc-buttons .psc-item { flex: 1; text-align: center; }
  .psc-dialog .psc-tools .psc-item { flex: none; width: auto; white-space: nowrap; }
  .psc-dialog .psc-tools input.psc-item { flex: 1 1 8em; min-width: 0; text-align: left; cursor: text; }
  /* The ROM folder's list: wide enough for long file names, its rows scroll between the box and the buttons. */
  .psc-dialog:has(.psc-folder) { width: min(52em, calc(100vw - 1em)); max-width: none; }
  .psc-dialog .psc-folder { height: calc(100vh - 3em); }
  .psc-dialog .psc-folder li.line { margin: .4em 0; }
  @media (max-width: 700px) { .psc-dialog .psc-tools { flex-wrap: wrap; } }
`;

/** A press of a controller's button (standard layout) or stick, as these pages take them. */
export type PadPress = "a" | "b" | "x" | "y" | "l1" | "r1" | "l2" | "r2" | "select" | "start" | "up" | "down" | "left" | "right";

/** The button numbers of the standard layout. On Android the app's WebView gives them by the button's own name (button A is 0). */
export const PAD_NUMBERS: Record<PadPress, number> = {
  a: 0,
  b: 1,
  x: 2,
  y: 3,
  l1: 4,
  r1: 5,
  l2: 6,
  r2: 7,
  select: 8,
  start: 9,
  up: 12,
  down: 13,
  left: 14,
  right: 15,
};

/** What comes again while it is held, after REPEAT_AFTER milliseconds and then at this interval: a long list needs no press per row. */
const REPEATS: Partial<Record<PadPress, number>> = { up: 70, down: 70, left: 120, right: 120, l1: 70, r1: 70, l2: 160, r2: 160 };
const REPEAT_AFTER = 350;

/**
 * The controllers a page has been told of. A browser hides them from a new page until a button is
 * down: the first press after a page opens is how it hears of one, and would be taken for a button held from before.
 */
export class PadsMet {
  /** When the page first looked. */
  since: number | null = null;
  met = new Set<number>();
  /** A press was read here already. */
  read = false;
  /** The first press as the app saw it, and when: it counts once it is plain that no controller shows it. */
  private handed: { press: PadPress; at: number } | null = null;
  /** The handed press that counted: a controller met with it still down does not count it again. */
  given: PadPress | null = null;

  /** Whether a press at this time may be the one that opened the page. */
  opened(press: PadPress, now: number): boolean {
    return OPENERS.includes(press) && (this.since === null || now - this.since < OPENING);
  }
  /** The app hands over the first press after the page asked for it. */
  hand(press: PadPress, now: number): void {
    if (!this.read && !this.opened(press, now)) this.handed = { press, at: now };
  }
  /** The handed press when it is due; `held` is what the controllers show now. */
  take(held: ReadonlySet<PadPress>, now: number): PadPress | null {
    const { handed } = this;
    if (!handed) return null;
    if (this.read || held.has(handed.press)) this.handed = null;
    else if (now - handed.at >= HANDED_AFTER) {
      this.handed = null;
      this.read = true;
      this.given = handed.press;
      return handed.press;
    }
    return null;
  }
}
/** How long the page waits for its controller to show a handed press, in milliseconds. */
const HANDED_AFTER = 80;
const pageMet = new PadsMet();
/** The buttons that open pages. One of them down when the page has just opened is the press that opened it. */
const OPENERS: PadPress[] = ["a", "b", "start"];
/** How long after the page opened that is, in milliseconds. */
const OPENING = 700;

/** Turns what the controllers hold, looked at once per frame, into presses. */
export class PadReader {
  private last: Record<number, Set<PadPress>> = {};
  private due: Record<string, number> = {};
  private pads: PadsMet;
  constructor(pads: PadsMet = pageMet) {
    this.pads = pads;
  }

  read(pads: Iterable<Pick<Gamepad, "index" | "axes" | "buttons"> | null>, now: number): { press: PadPress; again: boolean }[] {
    const out: { press: PadPress; again: boolean }[] = [];
    this.pads.since ??= now;
    const all = new Set<PadPress>();
    for (const pad of pads) {
      if (!pad) continue;
      const held = new Set<PadPress>();
      for (const [press, n] of Object.entries(PAD_NUMBERS) as [PadPress, number][]) if (pad.buttons[n]?.pressed) held.add(press);
      if (pad.axes[1] < -0.5) held.add("up");
      if (pad.axes[1] > 0.5) held.add("down");
      if (pad.axes[0] < -0.5) held.add("left");
      if (pad.axes[0] > 0.5) held.add("right");
      // A button still held from the rows or the question before does not count until it is let go;
      // one that is down as the page meets its controller is a press, unless it is what opened the page.
      const met = this.pads.met.has(pad.index);
      this.pads.met.add(pad.index);
      const before = met ? held : new Set([...held].filter((press) => press === this.pads.given || this.pads.opened(press, now)));
      const was = this.last[pad.index] ?? before;
      for (const press of held) {
        all.add(press);
        const every = REPEATS[press];
        const id = `${pad.index}${press}`;
        if (!was.has(press)) out.push({ press, again: false });
        if (!every) continue;
        if (!was.has(press) || this.due[id] === undefined) this.due[id] = now + REPEAT_AFTER;
        else if (now >= this.due[id]) {
          out.push({ press, again: true });
          this.due[id] = now + every;
        }
      }
      this.last[pad.index] = held;
    }
    if (out.length) this.pads.read = true;
    const handed = this.pads.take(all, now);
    if (handed) out.push({ press: handed, again: false });
    return out;
  }
}

let seen: (input: "keys" | "pad", key?: KeyboardEvent) => void = () => {};
/** Told at every key and every button what the player uses now, whichever page or dialog has them. */
export function onInput(told: typeof seen): void {
  seen = told;
}

let asked = false;
/**
 * Asks the Android app for the controller's first press, once per page: a quick one is over before
 * the web view shows the page that there is a controller. A page with a game never comes here.
 */
function awaitFirstPress(): void {
  const app = (globalThis as { megadriveApp?: { awaitFirstPress?: () => void } }).megadriveApp;
  if (asked || pageMet.met.size || typeof app?.awaitFirstPress !== "function") return;
  asked = true;
  const heard = (press: string) => {
    if (press in PAD_NUMBERS) pageMet.hand(press as PadPress, performance.now());
  };
  Object.assign(globalThis, { megadriveFirstPress: heard });
  app.awaitFirstPress();
}

let lastInput = 0;
if (typeof addEventListener === "function")
  for (const event of ["pointerdown", "pointermove", "wheel"])
    addEventListener(event, () => (lastInput = performance.now()), { passive: true });
/** Milliseconds since the player last pressed, touched or moved anything on this page. */
export const sinceInput = (): number => performance.now() - lastInput;

/** Gives a page the keys and the controllers until the function it returns is called; `frame` runs once per picture. */
function listen(key: (e: KeyboardEvent) => void, onPress: (press: PadPress, again: boolean) => void, frame?: () => void): () => void {
  let stopped = false;
  const reader = new PadReader();
  const poll = () => {
    if (stopped) return;
    for (const { press, again } of reader.read(navigator.getGamepads ? navigator.getGamepads() : [], performance.now())) {
      lastInput = performance.now();
      seen("pad");
      onPress(press, again);
      if (stopped) return;
    }
    frame?.();
    requestAnimationFrame(poll);
  };
  const onKey = (e: KeyboardEvent) => {
    lastInput = performance.now();
    // Android's on-screen keyboard sends keys with no name: they are not a keyboard in the player's hands.
    if (e.key !== "Unidentified") seen("keys", e);
    key(e);
  };
  addEventListener("keydown", onKey);
  requestAnimationFrame(poll);
  awaitFirstPress();
  return () => {
    stopped = true;
    removeEventListener("keydown", onKey);
  };
}

/**
 * Moving through a page's entries with the keyboard (arrows, Enter) or a controller (D-pad or
 * left stick, A or Start).
 */
function navigate(items: HTMLElement[], start = 0, more: NavMore = {}): () => void {
  let at = Math.min(Math.max(0, start), Math.max(0, items.length - 1));
  let marked: HTMLElement | undefined;
  for (const el of items) el.classList.remove("sel");
  const show = () => {
    marked?.classList.remove("sel");
    marked = items[at];
    marked?.classList.add("sel");
    marked?.scrollIntoView({ block: "nearest" });
    tell({ item: marked ?? null, count: items.length, more });
  };
  /** Chooses the marked row; what it is may change by that (a tick). */
  const choose = () => {
    items[at]?.click();
    footAgain();
  };
  const move = (d: number) => {
    // One step wraps round the ends; a page stops at them.
    at = Math.abs(d) === 1 ? (at + d + items.length) % items.length : Math.min(Math.max(0, at + d), items.length - 1);
    show();
    items[at].focus();
  };
  items.forEach((el, i) => {
    el.addEventListener("mouseenter", () => ((at = i), show()));
  });
  const onKey = (e: KeyboardEvent) => {
    // In a box for typing, only up, down and Esc leave it: every other key is the player's text.
    const typing = e.target instanceof HTMLInputElement && (e.target.type === "text" || e.target.type === "search");
    if (typing && e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Escape") return;
    if (e.key === "PageDown") move(PAGE);
    else if (e.key === "PageUp") move(-PAGE);
    else if (e.key === "ArrowDown" || e.key === "ArrowRight") move(1);
    else if (e.key === "ArrowUp" || e.key === "ArrowLeft") move(-1);
    else if (e.key === "Enter" || e.key === " ") choose();
    else if ((e.key === "Escape" || e.key === "Backspace") && more.back) more.back();
    else return;
    e.preventDefault();
  };
  const onPress = (press: PadPress) => {
    if (press === "up") move(-1);
    else if (press === "down") move(1);
    else if (press === "l1") move(-PAGE);
    else if (press === "r1") move(PAGE);
    else if (press === "start" && more.start) {
      if (more.start.word()) more.start.run();
    } else if (press === "a" || press === "start") choose();
    else if (press === "b") more.back?.();
    else if (press === "select") more.select?.();
  };
  show();
  if (items[at]) items[at].focus();
  return listen(onKey, onPress);
}

/** Rows moved by Page Up, Page Down and the shoulder buttons (L1, R1). */
export const PAGE = 10;

/** More a list can do: the way back (B, Esc), and Select where it opened the list. */
export interface NavMore {
  back?: () => void;
  /** The foot's word for `back`; "Back" when absent. */
  backWord?: string;
  select?: () => void;
  /** What Start does in place of choosing, and the foot's word for it; "" while there is nothing for it to do. */
  start?: { word: () => string; run: () => void };
}

/** Where the mark is: its row, the number of rows, and what else the page can do. */
export interface NavState {
  item: HTMLElement | null;
  count: number;
  more: NavMore;
}
let state: NavState | null = null;
let moved: (now: NavState) => void = () => {};
const tell = (now: NavState) => {
  state = now;
  moved(now);
};
/** Told at every move of the mark, on whichever page or question has it (foot.ts). */
export function onMove(told: typeof moved): void {
  moved = told;
}
/** Says the same again, after something about the row or the page changed. */
export function footAgain(): void {
  if (state) moved(state);
}

let stopNav: () => void = () => {};
let navAgain: () => void = () => {};
/** How the page gets its own movement back when a dialog closes. */
export function setNavAgain(again: () => void): void {
  navAgain = again;
}
export function nav(items: HTMLElement[], start = 0, more: NavMore = {}): void {
  stopNav();
  stopNav = navigate(items, start, more);
}
/** Gives the keys and the controllers back to a page that reads them itself (a game). */
export function endNav(): void {
  stopNav();
  stopNav = () => {};
}
/** As nav(), for a page that moves through its own rows (listpage.ts): it is given the keys and the controllers themselves. */
export function takeInput(...input: Parameters<typeof listen>): void {
  stopNav();
  stopNav = listen(...input);
}

/**
 * Shows a native <dialog> over the page, moved through like the page (D-pad, A; B or Esc closes),
 * and gives the page its own movement back when it closes. Resolves with the button's value
 * ("" when closed without one).
 */
export function ask(dialog: HTMLDialogElement, start = 0, more: NavMore = {}): Promise<string> {
  const back = navAgain;
  document.body.appendChild(dialog);
  dialog.showModal();
  const items = [...dialog.querySelectorAll<HTMLElement>(".psc-item")];
  nav(items, start, { back: () => dialog.close(""), ...more });
  return new Promise((done) => {
    dialog.addEventListener(
      "close",
      () => {
        const value = dialog.returnValue;
        dialog.remove();
        back();
        done(value);
      },
      { once: true },
    );
  });
}

/** A dialog element from its inner HTML. */
export function dialogOf(html: string): HTMLDialogElement {
  const d = document.createElement("dialog");
  d.className = "psc-dialog";
  d.innerHTML = html;
  return d;
}

/** The Quit app row that ends a page's list; "" where the app cannot close itself (a browser page). */
export const quitRow = (): string =>
  quitAction() ? `<li><button class="psc-item" data-id="quit"><span class="t">${QUIT_APP_CONFIRM.yes}</span></button></li>` : "";

/** The menu's own question, starting on Cancel, then the app closes. No game runs on these pages, so it has no word about progress. */
export async function askQuit(asked: typeof ask = ask): Promise<void> {
  const question = dialogOf(`<form method="dialog"><h2>${QUIT_APP_CONFIRM.title}</h2>
<ul><li><button class="psc-item" value="quit"><span class="t">${QUIT_APP_CONFIRM.yes}</span></button></li>
<li><button class="psc-item" value=""><span class="t">${QUIT_APP_CONFIRM.no}</span></button></li></ul></form>`);
  if ((await asked(question, 1)) === "quit") quitAction()?.();
}

/** Makes quitRow() work. While `busy` says true (it tells the player why) nothing is asked. */
export function wireQuit(host: HTMLElement, busy: () => boolean = () => false): void {
  host.querySelector<HTMLElement>('[data-id="quit"]')?.addEventListener("click", () => {
    if (!busy()) void askQuit();
  });
}
