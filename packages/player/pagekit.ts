// What the menu's pages share: the escaping of text into a page, the view of the player they
// read, the rows of the controls table, and the small row builders every page file uses.

import type { GameModule, HouseRule, MenuInputSession, SlowDownWatch, WideViewRules } from "../machine/src/game.ts";
import type { AutoInfo } from "./autosave.ts";
import { controlsTable } from "./controls.ts";
import type { ControlRow } from "./controls.ts";
import type { Keymap } from "./keymap.ts";
import type { PresentMode } from "./filters.ts";
import type { MenuChoice, MenuItem } from "./menu.ts";
import type { GlPresenter } from "./present.ts";
import type { TestReport } from "./report.ts";
import type { PlayerState } from "./state.ts";
import type { StateUndo } from "./states.ts";
import { controllerFirst } from "./touch.ts";
import type { ExitInfo, ExtraSetting, PlayerPlace, QuickView, SlotInfo } from "./types.ts";

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
export const kbd = (keys: string[], joiner = " ") => keys.map((k) => `<kbd>${esc(k)}</kbd>`).join(joiner);

/** A value kept in the page's storage under its own full key, or null. */
export function storedValue(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** What the pages read from the player. */
export interface PageView {
  game: GameModule;
  place: PlayerPlace;
  state: PlayerState;
  settings: Record<string, string>;
  extraSettings: ExtraSetting[];
  viewChoices: MenuChoice[];
  wideAvailable: boolean;
  hasWorldMap: (v: WideViewRules | null) => v is WideViewRules & { onWorldMap: boolean };
  houseRules: HouseRule[];
  /** Tweaks the game refused, with why (shown on the Tweaks page). */
  houseRefused: Map<string, string>;
  slowWatch: SlowDownWatch | null;
  menuSession: MenuInputSession | null;
  quickView: QuickView | null;
  present: GlPresenter | null;
  presentMode: () => PresentMode;
  report: TestReport;
  /** The question the confirm page asks, if one is open. */
  asking: { title: string; body: string; yes: string; no: string; run: () => void } | null;
  atTitle: () => boolean;
  canOpenWindow: () => boolean;
  /** Whether this screen offers the column a third of the width (windows.ts); absent: it does not. */
  offersThird?: () => boolean;
  // saves
  slots: SlotInfo[];
  slotWhen: (slot: string | number) => string | null;
  undo: StateUndo;
  autos: AutoInfo[];
  exitInfo: ExitInfo;
  autosaveOk: boolean;
  // keys and buttons
  keyMap: Keymap;
  padMap: Keymap;
  keyOf: (action: string) => string;
  padThe: (label: string) => string;
  bindRow: (action: string) => MenuItem;
}

/** Rows of the controls table: what, its keys, its controller button. */
export const controlRows = (rows: ControlRow[]) =>
  rows
    .map(
      (r) =>
        `<tr><td>${esc(r.what)}</td><td>${kbd(r.keys)}${r.note ? ` <span class="sfp-small">${esc(r.note)}</span>` : ""}</td><td>${esc(r.pad)}</td></tr>`,
    )
    .join("");

/** The row builders the pages share, over the player's view as it is now. */
export function pageHelpers(v: PageView) {
  const { state, settings, extraSettings, quickView, slots, undo, keyMap, padMap } = v;
  const controlsHtml = () => {
    const t = controlsTable(keyMap, padMap);
    const player = t.player.filter(
      (r) => (state.companion || (r.what !== "Panels" && r.what !== "Panel left, right")) && (quickView || r.what !== "Map"),
    );
    // A handheld: the controller column only, as on the welcome page.
    if (controllerFirst()) {
      const padRows = (rows: ControlRow[]) => rows.map((r) => `<tr><td>${esc(r.what)}</td><td>${esc(r.pad)}</td></tr>`).join("");
      return `<table><tr><th>The game's buttons</th><th>Controller</th></tr>${padRows(t.game)}<tr><th>The app</th><th>Controller</th></tr>${padRows(player)}</table>`;
    }
    return `<table><tr><th>The game's buttons</th><th>Keyboard</th><th>Controller</th></tr>${controlRows(t.game)}<tr><th>The app</th><th>Keyboard</th><th>Controller</th></tr>${controlRows(player)}</table>`;
  };
  const choice = (key: string, label: string, choices: MenuChoice[], hint: string): MenuItem => ({
    id: key,
    label,
    kind: "choice",
    value: settings[key],
    choices,
    hint,
  });
  // A row kept where the page around the player also changes it is read from there each time.
  const extraRows = (on: ExtraSetting["page"]): MenuItem[] =>
    extraSettings
      .filter((e) => e.page === on)
      .map((e) => ({ ...choice(e.key, e.label, e.choices, e.hint()), value: (e.stored && storedValue(e.stored)) || settings[e.key] }));
  /** A game's own rows, under a heading that is the game's name. */
  const underGame = (rows: MenuItem[]): MenuItem[] => rows.map((r, i) => (i ? r : { ...r, group: v.place.title ?? v.game.title }));
  const slotThumb = (n: number | string): string => {
    const info = slots.find((s) => String(s.slot) === String(n));
    return info && info.thumb && info.savedAt !== null ? `/save/thumb${n}?t=${info.savedAt}` : info && info.savedAt !== null ? "" : "none";
  };
  /** Undo load state and Undo save state, when there is something to put back; `one`: only the latest. */
  const undoRows = (one: boolean): MenuItem[] => {
    const rows: MenuItem[] = [];
    const latest = undo.latest();
    if (undo.canUndoLoad && (!one || latest === "load"))
      rows.push({ id: "undoload", label: "Undo load state", kind: "action", hint: "Back to where you were before the last load." });
    if (undo.canUndoSave && (!one || latest === "save"))
      rows.push({
        id: "undosave",
        label: "Undo save state",
        kind: "action",
        hint: "Put back what the last save overwrote.",
      });
    return rows;
  };
  return { controlsHtml, choice, extraRows, underGame, slotThumb, undoRows };
}
