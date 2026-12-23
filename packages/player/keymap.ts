// Which key (or controller button) does what, as the player has set it: a table of actions, each
// with a few places ("slots") for a code, and the changes the player made to the defaults.
//
// Game-neutral and browser-free on purpose: it knows codes (a KeyboardEvent.code such as "KeyZ",
// or a controller button's number in the browser's standard mapping, as a string such as "5"),
// action names it is given, and nothing else. The player decides what the actions mean and
// which codes are kept for itself; this decides lookups, rebinding with a swap, what is stored
// and how a code is written for a person. Tested in Node (test/keymap.test.ts).

/** Action to its codes, in order; "" is an empty place. */
export type Slots = Record<string, string[]>;

export interface KeymapOptions {
  /** Codes that can never be bound, each with the reason to give the player. */
  reserved?: Record<string, string>;
  /** Codes that make sense at all; anything else (in storage, or pressed) is refused. Default: any non-empty string. */
  valid?: (code: string) => boolean;
}

/** Where a code is bound. */
export interface Place {
  action: string;
  slot: number;
}

export type RebindResult = { ok: true; changed: boolean; swapped: (Place & { code: string }) | null } | { ok: false; why: string };

const copy = (slots: Slots): Slots => Object.fromEntries(Object.entries(slots).map(([action, codes]) => [action, codes.slice()]));

export class Keymap {
  readonly defaults: Slots;
  private slots: Slots;
  private byCode = new Map<string, Place>();
  /** Each action's codes without the empty places, made again on every change (read every frame for the controller). */
  private byAction = new Map<string, readonly string[]>();
  private reserved: Record<string, string>;
  private valid: (code: string) => boolean;

  constructor(defaults: Slots, options: KeymapOptions = {}) {
    this.defaults = copy(defaults);
    this.slots = copy(defaults);
    this.reserved = options.reserved ?? {};
    this.valid = options.valid ?? ((code) => code.length > 0);
    this.index();
  }

  private index(): void {
    this.byCode.clear();
    this.byAction.clear();
    for (const [action, codes] of Object.entries(this.slots)) {
      this.byAction.set(
        action,
        codes.filter((code) => code !== ""),
      );
      codes.forEach((code, slot) => {
        if (code && !this.byCode.has(code)) this.byCode.set(code, { action, slot });
      });
    }
  }

  /** Every action, in the order of the defaults. */
  actions(): string[] {
    return Object.keys(this.defaults);
  }

  /** An action's places, empty ones included (a copy). */
  get(action: string): string[] {
    return (this.slots[action] ?? []).slice();
  }

  /** An action's codes, without the empty places (the same list until the next change: do not alter it). */
  codes(action: string): readonly string[] {
    return this.byAction.get(action) ?? [];
  }

  /** Where a code is bound, or null. */
  find(code: string): Place | null {
    return this.byCode.get(code) ?? null;
  }

  /** The action a code gives, or null. */
  action(code: string): string | null {
    const place = this.byCode.get(code);
    return place ? place.action : null;
  }

  /** Why a code cannot be bound at all, or null if it can. */
  refusal(code: string): string | null {
    if (Object.hasOwn(this.reserved, code)) return this.reserved[code];
    if (!code || !this.valid(code)) return "it cannot be used";
    return null;
  }

  /**
   * Puts `code` in an action's place. If another place held it, that place gets what this one
   * held before (a swap), so no code ever does two things and nothing is silently lost.
   */
  rebind(action: string, slot: number, code: string): RebindResult {
    const places = this.slots[action];
    if (!places || slot < 0 || slot >= places.length) return { ok: false, why: "there is no such place" };
    const why = this.refusal(code);
    if (why) return { ok: false, why };
    const other = this.find(code);
    if (other && other.action === action && other.slot === slot) return { ok: true, changed: false, swapped: null };
    const before = places[slot];
    places[slot] = code;
    let swapped: (Place & { code: string }) | null = null;
    if (other) {
      // A reserved code (Select, by default the menu's) is never handed on to another action: that place is left empty.
      const handed = before && this.refusal(before) ? "" : before;
      this.slots[other.action][other.slot] = handed;
      swapped = { ...other, code: handed };
    }
    this.index();
    return { ok: true, changed: true, swapped };
  }

  /** Everything back to the defaults. */
  reset(): void {
    this.slots = copy(this.defaults);
    this.index();
  }

  isDefault(): boolean {
    return Object.keys(this.differences()).length === 0;
  }

  /** Only the actions whose places differ from the defaults. */
  differences(): Slots {
    const out: Slots = {};
    for (const action of this.actions()) {
      const now = this.slots[action];
      if (now.some((code, i) => code !== this.defaults[action][i])) out[action] = now.slice();
    }
    return out;
  }

  /** What to store: the differences as JSON, or null when there are none (then nothing need be stored). */
  save(): string | null {
    const diff = this.differences();
    return Object.keys(diff).length ? JSON.stringify(diff) : null;
  }

  /**
   * Takes back what `save` gave. Unknown actions, values that are not codes, reserved or invalid
   * codes and places beyond the defaults are ignored (those places keep their default). An
   * action not stored follows the defaults, so a later change of defaults reaches it. If a code
   * ends up twice (a stored one that a newer default also uses), the stored place keeps it and
   * the other is left empty.
   */
  load(text: string | null | undefined): void {
    this.reset();
    if (!text) return;
    let stored: unknown;
    try {
      stored = JSON.parse(text);
    } catch {
      return;
    }
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) return;
    const given = stored as Record<string, unknown>;
    const usable = (code: unknown): code is string => typeof code === "string" && (code === "" || this.refusal(code) === null);
    const taken = new Set<string>();
    const touched: string[] = [];
    for (const action of this.actions()) {
      const value = given[action];
      if (!Array.isArray(value)) continue;
      touched.push(action);
      this.slots[action] = this.defaults[action].map((fallback, i) => (usable(value[i]) ? value[i] : fallback));
    }
    // The stored actions first: they hold what the player chose.
    const order = [...touched, ...this.actions().filter((action) => !touched.includes(action))];
    for (const action of order) {
      this.slots[action] = this.slots[action].map((code) => {
        if (code === "") return "";
        if (taken.has(code)) return "";
        taken.add(code);
        return code;
      });
    }
    this.index();
  }
}

const KEY_NAMES: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Escape: "Esc",
  NumpadEnter: "Num Enter",
  NumpadAdd: "Num +",
  NumpadSubtract: "Num -",
  NumpadMultiply: "Num *",
  NumpadDivide: "Num /",
  NumpadDecimal: "Num .",
  ShiftLeft: "Left Shift",
  ShiftRight: "Right Shift",
  ControlLeft: "Left Ctrl",
  ControlRight: "Right Ctrl",
  AltLeft: "Left Alt",
  AltRight: "Right Alt",
  MetaLeft: "Left Windows",
  MetaRight: "Right Windows",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  IntlBackslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backquote: "`",
  PageUp: "Page Up",
  PageDown: "Page Down",
  CapsLock: "Caps Lock",
  NumLock: "Num Lock",
  ScrollLock: "Scroll Lock",
  PrintScreen: "Print Screen",
  ContextMenu: "Menu key",
};

/** A key code as printed on a US keyboard: "KeyZ" is "Z", "Digit1" is "1", "ArrowUp" an arrow, "" nothing. */
export function keyLabel(code: string): string {
  if (KEY_NAMES[code]) return KEY_NAMES[code];
  const letter = /^Key([A-Z])$/.exec(code) ?? /^Digit([0-9])$/.exec(code);
  if (letter) return letter[1];
  const numpad = /^Numpad([0-9])$/.exec(code);
  if (numpad) return `Num ${numpad[1]}`;
  return code;
}

const PAD_NAMES: Record<string, string> = {
  "0": "A",
  "1": "B",
  "2": "X",
  "3": "Y",
  "4": "Left shoulder",
  "5": "Right shoulder",
  "6": "Left trigger",
  "7": "Right trigger",
  "8": "View / Back",
  "9": "Start",
  "10": "Left stick press",
  "11": "Right stick press",
  "12": "D-pad up",
  "13": "D-pad down",
  "14": "D-pad left",
  "15": "D-pad right",
  "16": "Guide",
};

/** A controller button of the browser's standard mapping, by number, named as on an Xbox pad; "" is nothing. */
export function padButtonLabel(code: string | number): string {
  const key = String(code);
  if (key === "") return "";
  return PAD_NAMES[key] ?? `Button ${key}`;
}
