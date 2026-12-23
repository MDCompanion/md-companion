// Commands from a panel page to its game page, and what every game shows there whether or not it
// has panels of its own: the save shelf and the Tweaks. Plain
// logic, no browser: tested in Node (test/remote.test.ts).
//
// The game page keeps a GameRemote. It posts a `game` message (its state slots, paused or not, its
// Tweaks with their values now) when that changes and once a second, and obeys `command` messages
// for its own session only, each through the player's own path (PlayerHandle: the menu's Save and
// Load, the pause key, the Tweaks page's setting), then answers with a `result`. The panel page
// follows one game page at a time (SessionFollower) and draws the shelf and the Tweaks from the
// latest `game` message (kitpanels.ts); a state slot's picture it reads from the shared IndexedDB.

import type { Command, GameMessage, PanelMessage, SlotInfo, TweakInfo } from "./panelchannel.ts";
import { answer } from "./routes.ts";
import { SLOT_COUNT, stateText } from "../player/states.ts";
import type { KeyStore } from "./routes.ts";

/** What the game page's player offers a remote (packages/player/player.ts, PlayerHandle). */
export interface RemoteTarget {
  saveState(slot: string): Promise<boolean>;
  loadState(slot: string): Promise<boolean>;
  paused(): boolean;
  setPaused(on: boolean): boolean;
  tweaks(): TweakInfo[];
  setTweak(key: string, value: string): boolean;
  // (The menu's State slot and undo rows); a target without them offers neither.
  stateSlot?(): string;
  setStateSlot?(slot: string): boolean;
  canUndo?(): { load: boolean; save: boolean };
  undoLoadState?(): Promise<boolean>;
  undoSaveState?(): Promise<boolean>;
}

/** A new session id for a game page: random, short, safe in a message. */
export function newSession(random: () => number = Math.random): string {
  let id = "";
  for (let i = 0; i < 12; i++) id += "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(random() * 36) % 36];
  return id;
}

/** How often the game page looks whether its state changed, and how often it repeats it anyway. */
export const REMOTE_LOOK_MS = 250;
export const REMOTE_REPEAT_MS = 1000;

export interface GameRemoteOptions {
  /** True when the page also posts views for the game's own panels. */
  panels?: boolean;
  /** The state slots as the page keeps them (routes.ts, /save/slots). */
  slots: () => Promise<SlotInfo[]>;
  /** The clock, in milliseconds; replaceable in tests. */
  now?: () => number;
}

/** The plain answer when obeying a command threw (the store away, the player busy). */
export function failedText(command: Command): string {
  switch (command.do) {
    case "load":
      return stateText.loadFailed(command.slot);
    case "save":
    case "undo-save":
      return stateText.saveFailed;
    default:
      return "The game could not do that just now.";
  }
}

/** The game page's end: its state on the channel, and the panel pages' commands obeyed. */
export class GameRemote {
  private target: RemoteTarget | null = null;
  private slots: SlotInfo[] = [];
  private lastKey = "";
  private lastAt = -Infinity;
  private readonly now: () => number;
  private readonly game: { id: string; title: string };
  readonly session: string;
  private readonly post: (message: PanelMessage) => void;
  private readonly options: GameRemoteOptions;
  /** Commands obeyed and refused, for a look from the developer tools. */
  readonly counts = { obeyed: 0, refused: 0, ignored: 0 };

  constructor(game: { id: string; title: string }, session: string, post: (message: PanelMessage) => void, options: GameRemoteOptions) {
    this.game = game;
    this.session = session;
    this.post = post;
    this.options = options;
    this.now = options.now ?? (() => Date.now());
  }

  /** The player, once it is mounted: until then nothing can be obeyed. */
  attach(target: RemoteTarget): void {
    this.target = target;
    this.look(true);
  }

  private retryAt = 0;
  /** Reads the state slots again (at the start, and whenever the page writes one). */
  async refreshSlots(): Promise<void> {
    try {
      this.slots = await this.options.slots();
      this.retryAt = 0;
    } catch {
      this.slots = [];
      this.retryAt = this.now() + REMOTE_REPEAT_MS;
    }
    this.look(true);
  }

  /** The state now, as posted. */
  state(): GameMessage {
    const t = this.target;
    return {
      kind: "game",
      session: this.session,
      game: this.game.id,
      title: this.game.title,
      panels: !!this.options.panels,
      ready: !!t,
      paused: t ? t.paused() : false,
      slots: this.slots.map((s) => ({ ...s })),
      tweaks: t
        ? t.tweaks().map((r) => ({
            id: r.id,
            label: r.label,
            value: r.value,
            refused: r.refused,
            choices: r.choices.map((c) => ({ value: c.value, label: c.label })),
          }))
        : [],
      ...(t && t.stateSlot ? { slot: Number(t.stateSlot()) } : {}),
      ...(t && t.canUndo ? { undo: { ...t.canUndo() } } : {}),
    };
  }

  /**
   * Posts the state when it changed (the pause key, the menu's Tweaks, a save from the menu) or
   * when `REMOTE_REPEAT_MS` has passed; with `force`, now. Call every REMOTE_LOOK_MS.
   */
  look(force = false): void {
    if (this.retryAt && this.now() >= this.retryAt) {
      this.retryAt = 0;
      void this.refreshSlots();
    }
    const state = this.state();
    const key = JSON.stringify(state);
    const at = this.now();
    if (!force && key === this.lastKey && at - this.lastAt < REMOTE_REPEAT_MS) return;
    this.lastKey = key;
    this.lastAt = at;
    this.post(state);
  }

  /** A message from the channel: hello is answered with the state; a command for this session is obeyed. */
  async receive(message: PanelMessage): Promise<void> {
    if (message.kind === "hello") return this.look(true);
    if (message.kind !== "command") return;
    if (message.session !== this.session) {
      this.counts.ignored++;
      return;
    }
    // One command at a time, in the order they came, so a save and a load never interleave; a
    // throw is answered as a failure and never left unhandled (the page calls this with `void`).
    const run = this.queue.then(() => this.answer(message));
    this.queue = run.catch(() => undefined);
    return this.queue;
  }

  /** Commands not yet answered, one after another (receive). */
  private queue: Promise<void> = Promise.resolve();

  private async answer(message: Extract<PanelMessage, { kind: "command" }>): Promise<void> {
    let ok: boolean;
    let text: string;
    try {
      ({ ok, text } = await this.obey(message.command));
    } catch {
      ok = false;
      text = failedText(message.command);
    }
    if (ok) this.counts.obeyed++;
    else this.counts.refused++;
    this.post({ kind: "result", session: this.session, id: message.id, ok, text });
    if (message.command.do === "save" || message.command.do === "undo-save") await this.refreshSlots();
    else this.look(true);
  }

  private async obey(command: Command): Promise<{ ok: boolean; text: string }> {
    const t = this.target;
    if (!t) return { ok: false, text: "The game has not started yet." };
    if (command.do === "save" || command.do === "load") {
      if (!this.slots.length) return { ok: false, text: "Waiting for saved slots. Try again." };
      if (t.stateSlot && Number(t.stateSlot()) !== command.slot)
        return { ok: false, text: "The current slot changed. Check the slot and try again." };
    }
    switch (command.do) {
      case "load": {
        if (!this.slots.some((s) => s.slot === command.slot && s.savedAt !== null))
          return { ok: false, text: stateText.empty(command.slot) };
        const ok = await t.loadState(String(command.slot));
        return { ok, text: ok ? stateText.loaded(command.slot) : stateText.loadFailed(command.slot) };
      }
      case "save": {
        const ok = await t.saveState(String(command.slot));
        return { ok, text: ok ? stateText.saved(command.slot) : stateText.saveFailed };
      }
      case "slot": {
        if (!t.setStateSlot || !t.setStateSlot(String(command.slot))) return { ok: false, text: "The game could not do that just now." };
        const s = this.slots.find((x) => x.slot === command.slot);
        return { ok: true, text: s && s.savedAt !== null ? `State slot ${command.slot}` : `State slot ${command.slot}: Empty` };
      }
      case "undo-load":
      case "undo-save": {
        const loadUndo = command.do === "undo-load";
        const can = t.canUndo ? t.canUndo() : { load: false, save: false };
        if (!(loadUndo ? can.load : can.save) || !(loadUndo ? t.undoLoadState : t.undoSaveState))
          return { ok: false, text: loadUndo ? stateText.noUndoLoad : stateText.noUndoSave };
        const ok = await (loadUndo ? t.undoLoadState!() : t.undoSaveState!());
        return {
          ok,
          text: ok ? (loadUndo ? stateText.loadUndone : stateText.saveUndone) : loadUndo ? "Could not undo the load" : stateText.saveFailed,
        };
      }
      case "pause":
      case "resume": {
        const on = command.do === "pause";
        const changed = t.setPaused(on);
        const now = t.paused();
        if (now !== on) return { ok: false, text: on ? "Could not pause the game." : "Could not resume the game." };
        return { ok: true, text: changed ? (on ? "Paused." : "Playing.") : on ? "Already paused." : "Already playing." };
      }
      case "tweak": {
        const row = t.tweaks().find((r) => r.id === command.key);
        if (!row) return { ok: false, text: "This game has no such Tweak." };
        if (row.refused) return { ok: false, text: `${row.label}: not available for this version of the game.` };
        if (!t.setTweak(command.key, command.value)) return { ok: false, text: `${row.label}: no such choice.` };
        const after = t.tweaks().find((r) => r.id === command.key) ?? row;
        const label = after.choices.find((c) => c.value === after.value)?.label ?? after.value;
        return { ok: after.value === command.value, text: `${row.label}: ${label}.` };
      }
    }
  }
}

/** The panel page's choice of game page: the first it hears, until that one says bye or goes quiet. */
export class SessionFollower {
  session: string | null = null;
  private heardAt = -Infinity;
  private readonly quietMs: number;
  private readonly now: () => number;

  constructor(quietMs: number, now: () => number = () => Date.now()) {
    this.quietMs = quietMs;
    this.now = now;
  }

  /**
   * Whether a message from a game page is for this panel page. A message with no session comes
   * from a page older than the commands and is accepted.
   */
  take(session: string | undefined): boolean {
    if (session === undefined) return true;
    const at = this.now();
    if (session === this.session) {
      this.heardAt = at;
      return true;
    }
    if (this.session === null || at - this.heardAt > this.quietMs) {
      this.session = session;
      this.heardAt = at;
      return true;
    }
    return false;
  }

  /** The followed game page said bye: the next one heard is followed. */
  drop(session: string | undefined): boolean {
    if (session !== undefined && session !== this.session) return false;
    this.session = null;
    this.heardAt = -Infinity;
    return true;
  }
}

/** The kept slots, newest first (empty ones left out). */
export function shelfOrder(slots: readonly SlotInfo[]): SlotInfo[] {
  return slots.filter((s) => s.savedAt !== null).sort((a, b) => (b.savedAt as number) - (a.savedAt as number) || a.slot - b.slot);
}

/** Where the shelf's Save button saves: the first empty slot, else over the oldest (`over` is then its time). */
export function saveSlotFor(slots: readonly SlotInfo[]): { slot: number; over: number | null } {
  for (let slot = 0; slot < SLOT_COUNT; slot++) {
    const s = slots.find((x) => x.slot === slot);
    if (!s || s.savedAt === null) return { slot, over: null };
  }
  const oldest = [...slots].sort((a, b) => (a.savedAt as number) - (b.savedAt as number) || a.slot - b.slot)[0];
  return { slot: oldest.slot, over: oldest.savedAt };
}

/** The next value of a Tweak, one touch on: through its choices in order, back to the first. */
export function nextChoice(tweak: TweakInfo): string {
  const i = tweak.choices.findIndex((c) => c.value === tweak.value);
  return tweak.choices[(i + 1) % tweak.choices.length]?.value ?? "off";
}

/** The label of a Tweak's value now. */
export function choiceLabel(tweak: TweakInfo): string {
  return tweak.choices.find((c) => c.value === tweak.value)?.label ?? tweak.value;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number) => String(n).padStart(2, "0");

/** When a slot was saved, short: "14:02" today, "Yesterday 14:02", else "3 Dec 14:02" (local time). */
export function whenSaved(savedAt: number, now: number): string {
  const d = new Date(savedAt);
  const time = `${two(d.getHours())}:${two(d.getMinutes())}`;
  const day = (t: number) => {
    const x = new Date(t);
    return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  };
  const days = Math.round((day(now) - day(savedAt)) / 86400000);
  if (days === 0) return time;
  if (days === 1) return `Yesterday ${time}`;
  // From another year the year stands for the time, so a slot's date stays short.
  if (new Date(now).getFullYear() !== d.getFullYear()) return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${time}`;
}

/** One page of a list that pages with large buttons: which rows, and "1-3 of 7". */
export function pageOf<T>(rows: readonly T[], page: number, perPage: number): { rows: T[]; page: number; pages: number; text: string } {
  const per = Math.max(1, Math.floor(perPage));
  const pages = Math.max(1, Math.ceil(rows.length / per));
  const p = Math.min(Math.max(0, page), pages - 1);
  const shown = rows.slice(p * per, p * per + per);
  const text =
    rows.length === 0 ? "" : shown.length === rows.length ? `${rows.length}` : `${p * per + 1}-${p * per + shown.length} of ${rows.length}`;
  return { rows: shown, page: p, pages, text };
}

/** True for a key the page writes when a state slot changes (routes.ts keys), so the shelf is read again. */
export const isSlotKey = (key: string, gameId: string): boolean =>
  new RegExp(`^save/${gameId.replace(/[^a-z0-9-]/g, "")}/(state|thumb)(?:[0-9]|1[01])\\.(bin|png)$`).test(key);

/** The key store with a call after every write or removal (the game page reads its shelf again after a slot is written). */
export function watchedStore(store: KeyStore, written: (key: string) => void): KeyStore {
  return {
    get: (key) => store.get(key),
    keys: (prefix) => store.keys(prefix),
    async set(key, bytes) {
      await store.set(key, bytes);
      written(key);
    },
    async delete(key) {
      await store.delete(key);
      written(key);
    },
  };
}

/** The state slots as the page keeps them: the same answer the player's menu gets (routes.ts, /save/slots). */
export async function keptSlots(store: KeyStore, gameId: string): Promise<SlotInfo[]> {
  const a = await answer(store, gameId, { method: "GET", path: "/save/slots", query: new URLSearchParams(), body: null });
  return a && a.status === 200 && a.body ? (JSON.parse(new TextDecoder().decode(a.body)) as SlotInfo[]) : [];
}
