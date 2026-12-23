// The channel between a game page and its panel pages, with no server.
// One BroadcastChannel per origin: two windows of one browser on
// the PC, or two web views of one app on Android. Its name is here and nowhere else.
//
// Messages (all JSON-safe):
//   views  game page -> panels: the game's latest panel views, when they change and once a second
//   bye    game page -> panels: the game page is closing (the panels say so at once)
//   hello  panel page -> game page: a panel page has opened; the game page answers with `views`
//   act    panel page -> game page: something a panel asked the game's companion to do (the player
//          naming a map); JSON-safe, checked by the game's own code (PageObserver.act)
//   game   game page -> panels: what every game has whether or not it has panels (its state slots,
//          paused or not, its Tweaks with their values now), when it changes and once a second
//   command panel page -> game page: one of COMMANDS (load or save a state slot, pause, resume,
//          set a Tweak, choose the current slot, undo a load or a save), obeyed through the player's own paths (remote.ts)
//   result game page -> panels: what came of a command, in a short sentence
//
// Every message from a game page carries its session (a new id each time a game page opens), and a
// command or act names the session it is for: a game page obeys only its own, and a panel page
// follows one game page at a time (remote.ts, SessionFollower), so two game tabs never cross.

import { SLOT_COUNT } from "../player/states.ts";

export const PANEL_CHANNEL = "md-companion-panels";

export interface ViewsMessage {
  kind: "views";
  /** The game module's id, so the panel page knows whose panels draw these views. */
  game: string;
  title: string;
  /** The game's frame number when the snapshot was taken. */
  frame: number;
  views: unknown;
  /** The game page's session (absent from a page older than the commands). */
  session?: string;
}

/** The commands a panel page may give a game page, named once here: every game gets them all. */
export const COMMANDS = ["load", "save", "pause", "resume", "tweak", "slot", "undo-load", "undo-save"] as const;

export type Command =
  | { do: "load"; slot: number }
  | { do: "save"; slot: number }
  | { do: "pause" }
  | { do: "resume" }
  /** `key` is the Tweak's setting ("house.<id>"), `value` one of its choices. */
  | { do: "tweak"; key: string; value: string }
  /** Makes a slot the current one (the menu's State slot row). */
  | { do: "slot"; slot: number }
  /** The menu's Undo load state and Undo save state. */
  | { do: "undo-load" }
  | { do: "undo-save" };

/** One of the twelve state slots as the page keeps them (the server's /save/slots). */
export interface SlotInfo {
  slot: number;
  /** When it was saved, in milliseconds since 1970; null for an empty slot. */
  savedAt: number | null;
  /** True when a small picture was kept with it. */
  thumb: boolean;
}

/** One Tweak with its value now, as the game page's menu shows it. */
export interface TweakInfo {
  id: string;
  label: string;
  value: string;
  choices: { value: string; label: string }[];
  refused: boolean;
}

export interface GameMessage {
  kind: "game";
  session: string;
  game: string;
  title: string;
  /** True when the game page also posts `views` for the game's own panels. */
  panels: boolean;
  /** False until the game is running (nothing can be loaded or saved before). */
  ready: boolean;
  paused: boolean;
  slots: SlotInfo[];
  tweaks: TweakInfo[];
  /** The current state slot (absent from a page from an earlier version). */
  slot?: number;
  /** Whether Undo load state and Undo save state have something to put back (absent from an older page). */
  undo?: { load: boolean; save: boolean };
}

export interface CommandMessage {
  kind: "command";
  session: string;
  /** Chosen by the panel page, so it knows which result is its own. */
  id: number;
  command: Command;
}

export interface ResultMessage {
  kind: "result";
  session: string;
  id: number;
  ok: boolean;
  text: string;
}

export type PanelMessage =
  | ViewsMessage
  | { kind: "bye"; game: string; session?: string }
  | { kind: "hello" }
  /** The game page's Panel left / Panel right button: the panel surface steps one panel, as a swipe does. */
  | { kind: "step"; delta: 1 | -1; session?: string }
  | { kind: "act"; game: string; action: unknown; session?: string }
  | GameMessage
  | CommandMessage
  | ResultMessage;

const isText = (v: unknown, max = 200): v is string => typeof v === "string" && v.length <= max;
const isSlot = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < SLOT_COUNT;

/** A command, checked: one of COMMANDS with what it needs, or null. */
export function readCommand(v: unknown): Command | null {
  if (!v || typeof v !== "object") return null;
  const c = v as Record<string, unknown>;
  if ((c.do === "load" || c.do === "save" || c.do === "slot") && isSlot(c.slot)) return { do: c.do, slot: c.slot };
  if (c.do === "pause" || c.do === "resume" || c.do === "undo-load" || c.do === "undo-save") return { do: c.do };
  if (c.do === "tweak" && isText(c.key, 64) && isText(c.value, 64)) return { do: "tweak", key: c.key, value: c.value };
  return null;
}

function readSlots(v: unknown): SlotInfo[] | null {
  if (!Array.isArray(v) || v.length > SLOT_COUNT) return null;
  const out: SlotInfo[] = [];
  for (const s of v) {
    if (
      !s ||
      typeof s !== "object" ||
      !isSlot(s.slot) ||
      !(s.savedAt === null || typeof s.savedAt === "number") ||
      typeof s.thumb !== "boolean"
    )
      return null;
    out.push({ slot: s.slot, savedAt: s.savedAt, thumb: s.thumb });
  }
  return out;
}

function readTweaks(v: unknown): TweakInfo[] | null {
  if (!Array.isArray(v) || v.length > 32) return null;
  const out: TweakInfo[] = [];
  for (const t of v) {
    if (
      !t ||
      typeof t !== "object" ||
      !isText(t.id, 64) ||
      !isText(t.label) ||
      !isText(t.value, 64) ||
      typeof t.refused !== "boolean" ||
      !Array.isArray(t.choices)
    )
      return null;
    const choices = (t.choices as unknown[]).filter(
      (c): c is { value: string; label: string } =>
        !!c && typeof c === "object" && isText((c as { value: unknown }).value, 64) && isText((c as { label: unknown }).label),
    );
    out.push({
      id: t.id,
      label: t.label,
      value: t.value,
      refused: t.refused,
      choices: choices.map((c) => ({ value: c.value, label: c.label })),
    });
  }
  return out;
}

/** A message from the channel, checked: anything else on it is ignored. */
export function readMessage(data: unknown): PanelMessage | null {
  if (!data || typeof data !== "object") return null;
  const m = data as Record<string, unknown>;
  const session = isText(m.session, 64) ? { session: m.session } : {};
  if (m.kind === "hello") return { kind: "hello" };
  if (m.kind === "step" && (m.delta === 1 || m.delta === -1)) return { kind: "step", delta: m.delta, ...session };
  if (m.kind === "bye" && typeof m.game === "string") return { kind: "bye", game: m.game, ...session };
  if (m.kind === "act" && typeof m.game === "string" && "action" in m) return { kind: "act", game: m.game, action: m.action, ...session };
  if (m.kind === "views" && typeof m.game === "string" && typeof m.title === "string" && typeof m.frame === "number" && "views" in m) {
    return { kind: "views", game: m.game, title: m.title, frame: m.frame, views: m.views, ...session };
  }
  if (!isText(m.session, 64)) return null;
  if (m.kind === "command" && typeof m.id === "number") {
    const command = readCommand(m.command);
    return command ? { kind: "command", session: m.session, id: m.id, command } : null;
  }
  if (m.kind === "result" && typeof m.id === "number" && typeof m.ok === "boolean" && isText(m.text, 400))
    return { kind: "result", session: m.session, id: m.id, ok: m.ok, text: m.text };
  if (
    m.kind === "game" &&
    isText(m.game, 64) &&
    isText(m.title) &&
    typeof m.panels === "boolean" &&
    typeof m.ready === "boolean" &&
    typeof m.paused === "boolean"
  ) {
    const slots = readSlots(m.slots);
    const tweaks = readTweaks(m.tweaks);
    if (!slots || !tweaks) return null;
    const extra: { slot?: number; undo?: { load: boolean; save: boolean } } = {};
    if (isSlot(m.slot)) extra.slot = m.slot;
    const u = m.undo as { load?: unknown; save?: unknown } | undefined;
    if (u && typeof u === "object" && typeof u.load === "boolean" && typeof u.save === "boolean")
      extra.undo = { load: u.load, save: u.save };
    return {
      kind: "game",
      session: m.session,
      game: m.game,
      title: m.title,
      panels: m.panels,
      ready: m.ready,
      paused: m.paused,
      slots,
      tweaks,
      ...extra,
    };
  }
  return null;
}

export interface PanelChannel {
  post(message: PanelMessage): void;
  close(): void;
}

/** Opens the channel, or returns null where the browser has none (the page then works alone). */
export function openPanelChannel(onMessage: (message: PanelMessage) => void): PanelChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  const channel = new BroadcastChannel(PANEL_CHANNEL);
  channel.onmessage = (e) => {
    const message = readMessage(e.data);
    if (message) onMessage(message);
  };
  return {
    post: (message) => channel.postMessage(message),
    close: () => channel.close(),
  };
}
