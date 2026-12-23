// The mouse, a tap and the number keys in the game's own menus: which entry a point is on, which
// presses take the game's highlight from one entry to another, a driver that gives the game
// those presses one at a time, watching the game after each, and the piece the player talks to
// (`menuInput`, GameModule.menuInput). Where the game asks for an amount (the Trade Depot) the
// same piece takes the digits typed and hands them to amounttypist.ts. Pure: no page, tested in
// Node (test/menuinput.test.ts).
//
// The game is never written to. A click on an entry becomes the D-pad and button presses a player would
// make. They are not timed by a table of frame counts: the driver holds a button until the game shows
// that it has seen it (its own copy of the controller, and the highlight moving to exactly where that
// press should take it), lets go until the game has seen that too, and only then goes on. If the game
// does anything else (another menu, a highlight somewhere unexpected, no answer in time) the driver
// stops there and never presses the choosing button: a wrong press is worse than no press.
//
// What the game's menus are and how they are read is in menus.ts.

import type { MenuInput, MenuInputSession, MenuPicture, TypingPrompt } from "../../machine/src/game.ts";
import { AmountEntries, WHOLE_PLACES, showAmount } from "./amounts.ts";
import type { AmountEntry } from "./amounts.ts";
import { AmountTypist } from "./amounttypist.ts";
import { NAME_LENGTH, PICKER_ROW, Typist, promptCaller, promptsKnown, readPrompt, seenHeld } from "./typist.ts";
import { addressesOf } from "./addresses.ts";
import type { Addresses } from "./addresses.ts";
import { GameMenus, crewListKey } from "./menus.ts";
import type { GameMenu, MenuMachine, MenuModel, MenuRect } from "./menus.ts";

/** The entry a point of the console's picture is on, or -1. */
export function entryAt(entries: readonly MenuRect[], x: number, y: number): number {
  for (let i = 0; i < entries.length; i++) {
    const r = entries[i];
    if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return i;
  }
  return -1;
}

/** Where the highlight is after one press of `button` with `count` entries (the same place when it does not move). */
export function stepHighlight(model: MenuModel, count: number, index: number, button: string): number {
  if (model.kind === "list") {
    if (button === "Up") return index > 0 ? index - 1 : model.wrap ? count - 1 : index;
    if (button === "Down") return index < count - 1 ? index + 1 : model.wrap ? 0 : index;
    return index;
  }
  // The starport's buttons, as the game's own code moves among them. Buttons that cannot be
  // chosen are stepped over.
  const usable = (i: number) => !model.disabled[i];
  const along = (delta: number) => {
    let i = index;
    for (let tries = 0; tries < count; tries++) {
      i = (i + delta + count) % count;
      if (usable(i)) return i;
    }
    return index;
  };
  const across = (delta: number) => {
    let i = index;
    for (let tries = 0; tries < count; tries++) {
      i += delta;
      if (i < 0 || i >= count) return index; // no button that way: it stays
      if (usable(i)) return i;
    }
    return index;
  };
  if (model.vertical) return button === "Up" ? along(-1) : button === "Down" ? along(1) : index;
  if (button === "Left") return along(-1);
  if (button === "Right") return along(1);
  if (model.cols > 0 && button === "Up") return across(-model.cols);
  if (model.cols > 0 && button === "Down") return across(model.cols);
  return index;
}

/** The directions that can move the highlight in a menu of this kind; of two equally short ways, the earlier here is taken. */
function directions(model: MenuModel): string[] {
  if (model.kind === "list" || model.vertical) return ["Down", "Up"];
  return ["Right", "Left", "Down", "Up"];
}

/**
 * The fewest presses that take the highlight from entry `from` to entry `to`, in order; an
 * empty list when it is there already; null when it cannot get there (a button that cannot be
 * chosen, or an entry that does not exist).
 */
export function planPresses(model: MenuModel, count: number, from: number, to: number): string[] | null {
  if (from < 0 || from >= count || to < 0 || to >= count) return null;
  if (model.kind === "grid" && model.disabled[to]) return null;
  if (from === to) return [];
  const cameBy = new Map<number, { prev: number; button: string }>();
  const queue = [from];
  const buttons = directions(model);
  while (queue.length) {
    const at = queue.shift()!;
    for (const button of buttons) {
      const next = stepHighlight(model, count, at, button);
      if (next === at || next === from || cameBy.has(next)) continue;
      cameBy.set(next, { prev: at, button });
      if (next === to) {
        const out: string[] = [];
        for (let i = to; i !== from; i = cameBy.get(i)!.prev) out.unshift(cameBy.get(i)!.button);
        return out;
      }
      queue.push(next);
    }
  }
  return null;
}

/** Console buttons as bits, in the order the machine and the game both use. */
const BUTTON_BITS: Record<string, number> = { Up: 1, Down: 2, Left: 4, Right: 8, B: 16, C: 32, A: 64, Start: 128 };

/** What the driver is shown of the game before each frame. */
export interface GameView {
  /** The menu the game is waiting in, if we are sure of one (GameMenus.read). */
  menu: GameMenu | null;
  /** The buttons the game saw held when it last read the controller (GameMenus.seen). */
  seen: number;
  /** In flight with no menu open, where C opens the list of crew stations (GameMenus.flightIdle). */
  flightIdle: boolean;
}

/** Longest waits, in frames of the game. Past any of them the driver gives up. */
export const DRIVER_LIMITS = {
  /** for the game to see that nothing is held, before a press */
  clear: 40,
  /** for a held button to have its effect */
  hold: 45,
  /** for the game to see the button let go */
  release: 20,
  /** frames in a row in which the menu cannot be read (the game is busy drawing) */
  blind: 30,
  /** for a menu to open after the button that opens it */
  open: 150,
};
/** Wheel steps and other single presses that may wait their turn. */
const MAX_QUEUED = 4;

type Job =
  /** move the highlight of menu `key` to `target` (a position in the whole list) and, with `press`, press its choosing button */
  | { kind: "choose"; key: string; target: number; press: boolean }
  /** one press, given only while menu `key` is open (null: wherever the game is; "idle": in flight with no menu open) */
  | { kind: "tap"; button: string; need: string | null }
  /** wait for menu `key` to open */
  | { kind: "await"; key: string; frames: number };

interface Press {
  bit: number;
  phase: "clear" | "hold" | "release";
  frames: number;
  /** For a move: the menu it is made in, where the highlight was and where it must go. */
  move: { key: string; from: number; to: number } | null;
  /** For the choosing button: the menu and the position it must still be at when the button goes down. */
  confirm: { key: string; at: number } | null;
  /** For a single press: what must be so when the button goes down (see Job "tap"). */
  need: string | null;
}

export class MenuDriver {
  /** Why the last piece of work ended early, for the log ("" when it ran to its end). */
  lastStop = "";
  private jobs: Job[] = [];
  private press: Press | null = null;
  private blind = 0;

  /** True while there are presses still to give. */
  get busy(): boolean {
    return this.jobs.length > 0;
  }

  cancel(why = "cancelled"): void {
    if (this.jobs.length) this.lastStop = why;
    this.jobs = [];
    this.press = null;
    this.blind = 0;
  }

  /**
   * Move the highlight of `menu` to entry `entry` and choose it (where choosing would throw
   * the entry away, see GameMenu.chooses, the highlight is only moved). False if that entry
   * cannot be reached.
   */
  choose(menu: GameMenu, entry: number): boolean {
    if (
      this.jobs.length === 1 &&
      this.jobs[0].kind === "choose" &&
      this.jobs[0].key === menu.key &&
      this.jobs[0].target === menu.position - menu.index + entry
    )
      return true; // the same again: already on its way
    if (planPresses(menu.model, menu.entries.length, menu.index, entry) === null) return false;
    this.cancel("replaced");
    this.lastStop = "";
    this.jobs = [{ kind: "choose", key: menu.key, target: menu.position - menu.index + entry, press: menu.chooses }];
    return true;
  }

  /**
   * One press of `button`. With `menu`, it is given only while that menu is still open (a wheel
   * step, the menu's own way back); without, wherever the game is (the general "back").
   * A few may wait in line; more than that are dropped.
   */
  tap(button: string, menu: GameMenu | null): boolean {
    if (!BUTTON_BITS[button]) return false;
    if (this.jobs.some((job) => job.kind !== "tap") || this.jobs.length >= MAX_QUEUED) return false;
    if (!this.jobs.length) this.lastStop = "";
    this.jobs.push({ kind: "tap", button, need: menu ? menu.key : null });
    return true;
  }

  /**
   * From flight with no menu open: press `open`, wait for menu `key` to appear and choose its
   * entry `entry`. (The number keys use it for the crew stations.)
   */
  openAndChoose(open: string, key: string, entry: number): void {
    this.cancel("replaced");
    this.lastStop = "";
    this.jobs = [
      { kind: "tap", button: open, need: "idle" },
      { kind: "await", key, frames: 0 },
      { kind: "choose", key, target: entry, press: true },
    ];
  }

  /** The buttons to hold for the frame about to run. Call once before every frame of the game while busy. */
  frame(view: GameView): number {
    for (let guard = 0; guard < 4 && this.jobs.length; guard++) {
      const job = this.jobs[0];
      if (job.kind === "await") {
        if (view.menu && view.menu.key === job.key) {
          this.jobs.shift();
          continue;
        }
        if (++job.frames > DRIVER_LIMITS.open) this.cancel("the menu did not open");
        return 0;
      }
      if (!this.press) {
        const next = this.nextPress(job, view);
        if (next === "wait") return 0;
        if (next === "done") continue;
        this.press = next;
      }
      return this.pressFrame(view);
    }
    return 0;
  }

  /** The next press of a job, "wait" when the game cannot be read just now, or "done" when the job is over or dropped. */
  private nextPress(job: Job, view: GameView): Press | "wait" | "done" {
    if (job.kind === "tap") return { bit: BUTTON_BITS[job.button], phase: "clear", frames: 0, move: null, confirm: null, need: job.need };
    if (job.kind !== "choose") return "done";
    const menu = view.menu;
    if (!menu) {
      if (++this.blind > DRIVER_LIMITS.blind) this.cancel("the menu went away");
      return this.jobs.length ? "wait" : "done";
    }
    this.blind = 0;
    if (menu.key !== job.key) {
      this.cancel("another menu opened");
      return "done";
    }
    const entry = job.target - (menu.position - menu.index);
    const plan = planPresses(menu.model, menu.entries.length, menu.index, entry);
    if (plan === null) {
      this.cancel("the entry is no longer there");
      return "done";
    }
    if (plan.length === 0 && !job.press) {
      this.jobs.shift(); // the highlight is there, and that is all that was wanted
      return "done";
    }
    if (plan.length === 0)
      return {
        bit: BUTTON_BITS[menu.confirm],
        phase: "clear",
        frames: 0,
        move: null,
        confirm: { key: menu.key, at: menu.position },
        need: null,
      };
    const to = menu.position + stepHighlight(menu.model, menu.entries.length, menu.index, plan[0]) - menu.index;
    return {
      bit: BUTTON_BITS[plan[0]],
      phase: "clear",
      frames: 0,
      move: { key: menu.key, from: menu.position, to },
      confirm: null,
      need: null,
    };
  }

  /** One frame of the press under way: the bits to hold. */
  private pressFrame(view: GameView): number {
    const press = this.press!;
    const menu = view.menu;
    press.frames++;
    if (press.phase === "clear") {
      // The game must first have seen the button up, or pressing it is not a new press to it.
      if (view.seen & press.bit) {
        if (press.frames > DRIVER_LIMITS.clear) this.cancel("the game still sees the button held");
        return 0;
      }
      // The button goes down only if the game is where the press was planned for.
      const here = press.move
        ? !!menu && menu.key === press.move.key && menu.position === press.move.from
        : press.confirm
          ? !!menu && menu.key === press.confirm.key && menu.position === press.confirm.at
          : press.need === null
            ? true
            : press.need === "idle"
              ? view.flightIdle
              : !!menu && menu.key === press.need;
      if (!here) {
        if (press.move || press.confirm) {
          // Not as planned (or not readable this frame): look again and plan afresh.
          this.press = null;
          if (!menu && ++this.blind > DRIVER_LIMITS.blind) this.cancel("the menu went away");
          return 0;
        }
        if (press.frames > DRIVER_LIMITS.clear) this.cancel("the game left that screen");
        return 0;
      }
      this.blind = 0;
      press.phase = "hold";
      press.frames = 0;
      return press.bit;
    }
    if (press.phase === "hold") {
      if (press.move) {
        if (menu && menu.key !== press.move.key) {
          this.cancel("another menu opened");
          return 0;
        }
        if (menu && menu.position === press.move.to) return this.letGo(press);
        if (menu && menu.position !== press.move.from) {
          this.cancel("the highlight went somewhere unexpected");
          return 0;
        }
        if (press.frames > DRIVER_LIMITS.hold) {
          this.cancel("the highlight did not move");
          return 0;
        }
        // While the menu cannot be read nothing is held: the game may have left it.
        if (menu) this.blind = 0;
        else if (++this.blind > DRIVER_LIMITS.blind) this.cancel("the menu went away");
        return menu ? press.bit : 0;
      }
      // A single press, or the choosing button: down until the game has seen it. The choosing
      // button also comes up as soon as the menu is no longer the one it was meant for.
      if (view.seen & press.bit || press.frames > DRIVER_LIMITS.hold) return this.letGo(press);
      if (press.confirm && (!menu || menu.key !== press.confirm.key)) return this.letGo(press);
      if (press.need !== null && press.need !== "idle" && (!menu || menu.key !== press.need)) return this.letGo(press);
      return press.bit;
    }
    // Let go: until the game has seen that too, so the next press is a new one.
    if (!(view.seen & press.bit) || press.frames > DRIVER_LIMITS.release) {
      const wasMove = press.move !== null;
      this.press = null;
      if (!wasMove) this.jobs.shift(); // a move is one step of its job; anything else ends it
    }
    return 0;
  }

  private letGo(press: Press): number {
    press.phase = "release";
    press.frames = 0;
    return 0;
  }
}

/**
 * Where a rectangle of the console's picture is in the picture the player shows. The same place
 * moved by the margins, unless the bigger picture has lifted that status panel to an edge: then
 * where the renderer put the panel the middle of its top row belongs to (render.ts, placePanels).
 */
export function shownRect(rect: MenuRect, picture: MenuPicture | null): MenuRect {
  if (!picture) return rect;
  let dx = picture.left,
    dy = picture.top;
  if (picture.moving) {
    const g = picture.cellGroup[(rect.y >> 3) * 40 + ((rect.x + (rect.w >> 1)) >> 3)];
    if (g) {
      dx += picture.groupDx[g];
      dy += picture.groupDy[g];
    }
  }
  return { x: rect.x + dx, y: rect.y + dy, w: rect.w, h: rect.h };
}

/** Frames a tap or a number key waits for a busy game to show a menu before it is dropped. */
export const HELD_FRAMES = 120;
/** The number keys in flight with nothing open: C opens the list of the five stations, and the key picks one. */
const STATIONS = 5;

type Held = { kind: "tap"; x: number; y: number; frames: number } | { kind: "key"; n: number; frames: number };

/** One game page's mouse, taps and number keys in the game's menus (GameModule.menuInput.open). */
export class MenuSession implements MenuInputSession {
  readonly driver = new MenuDriver();
  /** Types an amount where the game asks for one (the Trade Depot). */
  readonly amountTypist = new AmountTypist();
  private readonly menus: GameMenus;
  private readonly amounts: AmountEntries;
  /** The amount entry being typed into, as last read (the game cannot be read in every frame). */
  private typingIn: AmountEntry | null = null;
  private held: Held | null = null;
  private notes: string[] = [];

  /** Types a whole name from a typing box where the game asks for one. */
  readonly nameTypist = new Typist();
  private readonly namesKnown: boolean;
  /** The addresses of this ROM's revision. */
  private readonly a: Addresses;

  constructor(rom: Uint8Array) {
    this.a = addressesOf(rom);
    this.menus = new GameMenus(rom);
    this.amounts = new AmountEntries(rom);
    this.namesKnown = promptsKnown(rom);
    this.amountTypist.onNote = (text) => this.note(text);
    this.nameTypist.onNote = (text) => this.note(text);
  }

  /**
   * The prompt that takes typing, for a typing box the system keyboard fills: one of
   * the three name prompts (typist.ts) or the Trade Depot's amount (amounts.ts). Only looks.
   */
  typingPrompt(m: MenuMachine): TypingPrompt | null {
    if (this.namesKnown) {
      const p = readPrompt(m.ram, this.a);
      if (p) {
        const from = promptCaller(m.ram, this.a);
        const label =
          p.id === "name.title" ? "Captain's name" : from === this.a.rom.NAME_SHIP_CALLER ? "Ship's name" : "Crew member's name";
        return {
          id: `${p.id}.${from.toString(16)}`,
          kind: "name",
          label,
          maxLength: NAME_LENGTH,
          chars: PICKER_ROW.slice(0, 27),
          text: p.text.trimEnd(),
          hint: `Up to ${NAME_LENGTH} letters and spaces`,
        };
      }
    }
    const entry = this.amountEntry(m);
    if (!entry) return null;
    const whole = entry.places === WHOLE_PLACES;
    return {
      id: entry.id,
      kind: "amount",
      label: entry.id === "amount.buy" ? "Amount to buy" : "Amount to sell",
      maxLength: whole ? 3 : 5,
      chars: whole ? "0123456789" : "0123456789.",
      text: "",
      hint: `The most here is ${whole ? String(Math.floor(entry.max / 10)) : showAmount(entry.max)}${whole ? " (whole units)" : ""}`,
    };
  }

  /**
   * The whole text of a typing box, typed with the game's own buttons through `pad`:
   * a name is written over the one the game holds and finished (B); an amount is typed digit by
   * digit and taken (A) once the game shows it. Returns what could not be typed.
   */
  typeText(m: MenuMachine, text: string): { dropped: string } {
    const p = this.namesKnown ? readPrompt(m.ram, this.a) : null;
    if (p) {
      this.held = null;
      this.driver.cancel("replaced");
      this.amountTypist.cancel("replaced");
      const { queued, dropped } = this.nameTypist.replace(p, text);
      if (queued.trim() === "") {
        this.nameTypist.cancel("");
        this.note("Type a name first.");
        return { dropped };
      }
      this.nameTypist.done(p);
      return { dropped };
    }
    const entry = this.amountEntry(m);
    if (!entry) {
      this.note("The game is not asking for typing now.");
      return { dropped: text };
    }
    this.held = null;
    this.driver.cancel("replaced");
    this.nameTypist.cancel("replaced");
    this.amountTypist.cancel("replaced");
    this.typingIn = entry;
    const whole = entry.places === WHOLE_PLACES;
    let dropped = "";
    if (whole && /[.,]/.test(text)) {
      // Goods counted whole: nothing after the point can be set, so it is not typed (never read as more digits).
      const at = text.search(/[.,]/);
      dropped = text.slice(at);
      text = text.slice(0, at);
    }
    for (const raw of text) {
      const ch = raw === "," ? "." : raw;
      if (!/^[0-9.]$/.test(ch) || !this.amountTypist.type(entry, ch)) dropped += raw;
    }
    if (!this.amountTypist.busy) {
      this.note("Type a number first.");
      return { dropped };
    }
    this.amountTypist.accept(entry);
    return { dropped };
  }

  /** The amount entry the game is waiting in, or null (amounts.ts). */
  amountEntry(m: MenuMachine): AmountEntry | null {
    return this.menus.known ? this.amounts.read(m) : null;
  }

  /**
   * A key typed on the keyboard: a digit, ".", "Backspace" or "Enter". Taken only where the game
   * asks for an amount: digits and the point type it, and once something is typed Backspace takes
   * a digit back and Enter accepts when the game shows exactly that amount. Anywhere else: false,
   * and the key is whatever it was.
   */
  typed(m: MenuMachine, key: string): boolean {
    if (!this.menus.known) return false;
    const typist = this.amountTypist;
    const entry = this.amounts.read(m) ?? (typist.busy ? this.typingIn : null);
    if (!entry) return false;
    const char = /^[0-9.]$/.test(key);
    if (!char && !(typist.busy && (key === "Backspace" || key === "Enter"))) return false;
    this.held = null;
    this.driver.cancel("replaced");
    this.typingIn = entry;
    if (char) {
      if (typist.type(entry, key))
        this.note(
          `Amount ${typist.status().typed}: Enter takes it, Backspace takes a digit back. The most here is ${showAmount(entry.max)}.`,
        );
    } else if (key === "Backspace") typist.backspace(entry);
    else typist.accept(entry);
    return true;
  }

  /** False with a ROM the menus were not measured in: then nothing is ever taken. */
  get known(): boolean {
    return this.menus.known;
  }

  tap(m: MenuMachine, x: number, y: number, picture: MenuPicture | null): boolean {
    if (!this.menus.known) return false;
    return this.take(m, { kind: "tap", x, y, frames: 0 }, picture, true);
  }

  key(m: MenuMachine, n: number): boolean {
    if (!this.menus.known || n < 1 || n > 9) return false;
    // In flight or in a menu the key is ours even when it does nothing (and then says why); on a
    // screen with no menu and nothing to open it is left to the player.
    return this.take(m, { kind: "key", n, frames: 0 }, null, true);
  }

  /**
   * Acts on a tap or key now if the game shows a menu; keeps it if the game is busy (`first`: it
   * has just arrived); says why if it can do nothing. Returns whether it was taken at all.
   */
  private take(m: MenuMachine, ask: Held, picture: MenuPicture | null, first: boolean): boolean {
    const menu = this.menus.read(m);
    if (menu) {
      this.held = null;
      if (ask.kind === "tap") {
        const entry = entryAt(
          menu.entries.map((r) => shownRect(r, picture)),
          ask.x,
          ask.y,
        );
        if (entry < 0) return false; // beside the menu: an ordinary click on the picture
        if (!this.driver.choose(menu, entry)) this.note("That entry cannot be chosen now.");
        return true;
      }
      if (ask.n > menu.entries.length)
        this.note(`This menu has ${menu.entries.length} ${menu.entries.length === 1 ? "entry" : "entries"}.`);
      else if (!this.driver.choose(menu, ask.n - 1)) this.note("That entry cannot be chosen now.");
      return true;
    }
    if (this.menus.flightIdle(m)) {
      this.held = null;
      if (ask.kind === "tap") return false;
      if (ask.n > STATIONS) this.note(`There are ${STATIONS} stations.`);
      else this.driver.openAndChoose("C", crewListKey(this.a), ask.n - 1);
      return true;
    }
    if (this.menus.waiting(m)) {
      // The game is waiting somewhere that is no menu of ours: nothing to pick.
      const wasHeld = this.held !== null;
      this.held = null;
      if (ask.kind === "key" || wasHeld) this.note(wasHeld ? "No menu opened: the tap was dropped." : "No menu is open here.");
      return ask.kind === "key";
    }
    // Busy (drawing, a message being written): kept until the game shows a menu.
    if (first) {
      this.driver.cancel("replaced");
      this.held = ask;
    }
    return true;
  }

  pad(m: MenuMachine, held: { buttons: number; any: boolean }, picture: MenuPicture | null): number {
    if (this.nameTypist.busy) {
      if (held.buttons) {
        // The player's own press on the pad takes over.
        this.nameTypist.cancel("you pressed a button");
        this.note("Typing stopped: you pressed a button.");
        return 0;
      }
      return this.nameTypist.frame({ prompt: readPrompt(m.ram, this.a), seen: seenHeld(m.ram, this.a) });
    }
    if (this.amountTypist.busy) {
      if (held.buttons) {
        // The player's own press on the pad takes over.
        this.amountTypist.cancel("you pressed a button");
        this.note("Typing stopped: you pressed a button.");
        return 0;
      }
      const entry = this.amounts.read(m);
      if (entry) this.typingIn = entry;
      return this.amountTypist.frame({ entry, seen: this.menus.seen(m) });
    }
    if (!this.menus.known || (!this.held && !this.driver.busy)) return 0;
    if (held.buttons) {
      // The player's own press on the pad takes over.
      this.held = null;
      this.driver.cancel("you pressed a button");
      return 0;
    }
    if (this.held) {
      const ask = this.held;
      if (++ask.frames > HELD_FRAMES) {
        this.held = null;
        this.note("The game was busy: the tap was dropped.");
        return 0;
      }
      this.take(m, ask, picture, false);
      if (this.held) return 0;
    }
    if (!this.driver.busy) return 0;
    const out = this.driver.frame({ menu: this.menus.read(m), seen: this.menus.seen(m), flightIdle: this.menus.flightIdle(m) });
    if (!this.driver.busy && this.driver.lastStop && this.driver.lastStop !== "replaced") this.note(`Stopped: ${this.driver.lastStop}.`);
    return out;
  }

  /** True while a tap is kept or presses are still to be given. */
  get busy(): boolean {
    return this.held !== null || this.driver.busy || this.amountTypist.busy || this.nameTypist.busy;
  }

  cancel(): void {
    this.held = null;
    this.nameTypist.cancel("switched off");
    this.amountTypist.cancel("switched off");
    this.driver.cancel("switched off");
  }

  /** The lines to show the player since the last call (why a tap was dropped). */
  takeNotes(): string[] {
    const out = this.notes;
    this.notes = [];
    return out;
  }

  private note(text: string): void {
    this.notes.push(text);
  }
}

/** The option as the player's menu shows it, and the session behind it. */
export const menuInput: MenuInput = {
  label: "Mouse and number keys in menus",
  hint: "On: a click or a tap on an entry of one of the game's own menus picks it, and the keys 1 to 9 pick the first to the ninth entry. The buttons a player would press are pressed for you; the game itself is not changed. In flight with nothing open, 1 to 5 call a station. Where the Trade Depot asks how much, type the amount and press Enter. Off: as on the console.",
  controls:
    "<b>Mouse and number keys in menus</b> (when switched on under Controls): a click or a tap on an entry of a menu of the game picks it; <kbd>1</kbd> to <kbd>9</kbd> pick the first to the ninth entry; in flight with nothing open <kbd>1</kbd> to <kbd>5</kbd> call a station; where the Trade Depot asks how much to buy or sell, the digits and <kbd>.</kbd> type the amount, <kbd>Backspace</kbd> takes a digit back and <kbd>Enter</kbd> takes the amount once the game shows it.",
  open(rom) {
    const session = new MenuSession(rom);
    return session.known ? session : null;
  },
};
