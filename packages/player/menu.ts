// The player's menu as plain logic: what a page of the menu holds, which row has the focus,
// how the focus moves, how a setting steps through its choices. The page (player.ts) draws it
// and feeds it keys, clicks, touches and controller buttons; nothing here touches the page, so
// it is tested in Node (test/player-ui.test.ts, test/menu-tidy.test.ts).

import { padButtonLabel } from "./keymap.ts";

export interface MenuChoice {
  value: string;
  label: string;
}

/**
 * One row. "action" does something when chosen; "choice" holds a setting, changed with left and
 * right (choosing it steps to the next value); "page" opens another page of the menu.
 */
export interface MenuItem {
  id: string;
  label: string;
  kind: "action" | "choice" | "page" | "bind";
  /**
   * A "bind" row's cells (the Controls page): its keyboard keys, then its controller button. Left
   * and right move between them; choosing one waits for the new key or button. A fixed cell
   * cannot be changed and says why.
   */
  cells?: MenuCell[];
  /** A heading drawn above this row, starting a group of rows. */
  group?: string;
  /** One line of explanation, shown while the row has the focus. */
  hint?: string;
  /** Shown at the right of an action or page row (a saved state's date, "empty"). */
  detail?: string;
  /** A choice row's current value and what it can be. */
  value?: string;
  choices?: MenuChoice[];
  /** Shown but cannot be chosen (an empty slot in the Load page). */
  disabled?: boolean;
  /** One of several alternatives, and the one in force. */
  checked?: boolean;
  /** A small label after the row's name (which slot the quick keys use). */
  tag?: string;
  /** A small picture shown with the row: its address, "" for a blank one, "none" for an empty frame. */
  thumb?: string;
  /** Ends something (Change game, Quit app): drawn in a warning colour. */
  warn?: boolean;
  /**
   * A drawing under a choice row, as HTML made by the page itself (never from outside). An element in
   * it with `data-pick` sets the row to that value when clicked (Display > Layout's drawings).
   */
  figure?: string;
}

export interface MenuCell {
  /** "keys" or "pad": which column the cell is in. */
  column: "keys" | "pad";
  /** Which place of the action in that column. */
  slot: number;
  /** What it shows: the key or button, or a word for an empty place. */
  text: string;
  /** Cannot be changed: the reason, said when it is chosen. */
  fixed?: string;
}

/**
 * Which cell of a "bind" row has the focus, given the cell that had it on the row before (by
 * column and slot): the same column, the same slot or the last one there is, else the first cell.
 */
export function cellIndex(cells: MenuCell[], column: "keys" | "pad", slot: number): number {
  const inColumn = cells.map((cell, i) => ({ cell, i })).filter((c) => c.cell.column === column);
  if (!inColumn.length) return cells.length ? 0 : -1;
  return (inColumn.find((c) => c.cell.slot === slot) ?? inColumn[inColumn.length - 1]).i;
}

export interface MenuPage {
  id: string;
  title: string;
  /** Text above the rows, as HTML made by the page itself (never from outside). */
  body?: string;
  items: MenuItem[];
  /** A page with a table or long text wants more width. */
  wide?: boolean;
  /** A page that does not apply to this game: why. Its tab or row stays, greyed. */
  why?: string;
  /** More to read under the rows, as HTML made by the page itself (Controls: what the game's buttons do). */
  below?: string;
  /** The leaving bar at the foot (Change game, Quit): the same on every page of the menu. */
  leave?: MenuItem[];
}

/**
 * The parts of a page the focus can be in: the section tabs at the top, the rows, or the leaving
 * bar at the foot. "text" is a page's own long text (Help, the list of
 * controls) when it does not fit: up and down scroll it there, so a controller can read it all.
 */
export type MenuZone = "tabs" | "text" | "rows" | "bar";

/** What the player works the menu with. */
export type MenuDevice = "keys" | "pad" | "pointer";

/** The buttons or keys that change the tab, for the two ends of the tabs; none for a mouse or a finger. */
export const tabKeys = (device: MenuDevice): [string, string] | null =>
  device === "pad" ? [padButtonLabel(4), padButtonLabel(5)] : device === "keys" ? ["PgUp", "PgDn"] : null;

/**
 * The foot of the menu: what each button or key does on the row in focus, as [its keys, a word or two].
 * A mouse and a finger get none: the rows themselves are the controls.
 */
export function footKeys(o: {
  device: MenuDevice;
  zone: MenuZone;
  /** The row in focus, if one is. */
  item?: MenuItem | null;
  /** The cell of a "bind" row in focus cannot be changed. */
  fixed?: boolean;
  /** The Controls page waits for a new key or button. */
  waiting?: boolean;
  /** B leaves the menu from here (a tab's own page), rather than going back a page. */
  top: boolean;
}): [string[], string][] {
  if (o.device === "pointer") return [];
  const keys = o.device === "keys";
  if (o.waiting) return [[[keys ? "Esc" : padButtonLabel(8)], "Cancel"]];
  const go = [keys ? "Enter" : "A"];
  const sides = keys ? ["←", "→"] : ["‹ ›"];
  const back: [string[], string] = [[keys ? "Esc" : "B"], o.top ? "Back to the game" : "Back"];
  if (o.zone === "tabs") return [[sides, "Tabs"], [go, "Open"], back];
  if (o.zone === "text") return [[keys ? ["↑", "↓"] : ["D-pad"], "Scroll"], [go, "Skip"], back];
  if (o.zone === "bar") return [[go, "Choose"], back];
  if (!o.item) return [back];
  if (o.item.kind === "choice") return [[sides, "Change"], back];
  if (o.item.kind !== "bind") return [[go, o.item.kind === "page" ? "Open" : "Choose"], back];
  // Several cells in the row (keys, then the controller's button): left and right move along them.
  const along: [string[], string][] = (o.item.cells ?? []).length > 1 ? [[sides, "Key or button"]] : [];
  return o.fixed ? [...along, back] : [...along, [go, "Change"], [[keys ? "Delete" : "Y"], "Clear"], back];
}

/**
 * The menu's sections, as tabs along its top: the same four, in this order, in every game, as in
 * other emulators' menus. Game holds what a player opens the menu for (Resume, the save states,
 * rewind, speed, volume, reset), so the menu always opens there; settings sit one step further in.
 * Tabs across the top, rather than a column at the side, leave the card's whole width to the rows
 * and need no page of their own on a short screen such as the Duo's top one (68.4 mm high).
 */
export const SECTIONS: readonly (MenuChoice & { hint: string })[] = [
  { value: "game", label: "Game", hint: "Resume, save states, rewind, speed, volume, reset and Tweaks." },
  { value: "display", label: "Display", hint: "Screens, panels, zoom, filters and effects." },
  { value: "controls", label: "Controls", hint: "Keys, controller buttons and touch." },
  {
    value: "info",
    label: "Advanced",
    hint: "Help, About, console region, processor speed and diagnostics.",
  },
];

/**
 * Pages one step into a section, and the section each sits in. Old ids of pages whose rows are
 * now on a section's own page are mapped where the pages are built (pages.ts, menuPage).
 */
export const SUBPAGES: Readonly<Record<string, string>> = {
  states: "game",
  speed: "game",
  house: "game",
  second: "display",
  single: "display",
  layout: "display",
  folders: "info",
};

/** The Panels row (Second screen): not a setting of its own, it sets the two below. */
export const PANELS_PLACE = "panelsPlace";
/** The Android app's second screen, "auto" or "off" (packages/standalone/android.ts). */
export const SECOND_SCREEN_KEY = "secondScreen";
/** The one-screen layer's pause while its panels are open (packages/standalone/overlayer.ts). */
export const OVER_PAUSE_KEY = "overPause";
/** The one-screen squares at the edge that open the panels (packages/standalone/overlayer.ts). */
export const OVER_TABS_KEY = "overTabs";

/** True for the id of one of the menu's sections. */
export const isSection = (id: string | null): boolean => SECTIONS.some((s) => s.value === id);

/** The section `delta` tabs along from `id`, round the ends. */
export function stepSection(id: string, delta: number): string {
  const at = Math.max(
    0,
    SECTIONS.findIndex((s) => s.value === id),
  );
  return SECTIONS[(((at + delta) % SECTIONS.length) + SECTIONS.length) % SECTIONS.length].value;
}

/** The value a choice row takes after a step; at either end it stays, or wraps round. */
export function stepChoice(item: MenuItem, delta: number, wrap: boolean): string {
  const choices = item.choices ?? [];
  if (!choices.length) return item.value ?? "";
  const at = Math.max(
    0,
    choices.findIndex((c) => c.value === item.value),
  );
  let next = at + delta;
  if (wrap) next = ((next % choices.length) + choices.length) % choices.length;
  else next = Math.min(choices.length - 1, Math.max(0, next));
  return choices[next].value;
}

/** The label of a choice row's current value. */
export function choiceLabel(item: MenuItem): string {
  const found = (item.choices ?? []).find((c) => c.value === item.value);
  return found ? found.label : (item.value ?? "");
}

/**
 * Where the player is in the menu: a stack of pages (the last is showing) and, for each, the row
 * that has the focus. The focus is remembered by the row's id, so it survives a page being
 * built again with other values, and going back returns to the row that was left.
 */
export class MenuNav {
  private stack: { page: string; focus: string | null; zone: MenuZone; seen?: boolean }[] = [];
  /** The leaving bar's button that has the focus, by its id. */
  barFocus: string | null = null;

  /** Which part of the page showing has the focus; each page keeps its own, so going back returns to it. */
  get zone(): MenuZone {
    return this.stack.length ? this.stack[this.stack.length - 1].zone : "rows";
  }

  set zone(zone: MenuZone) {
    if (this.stack.length) this.stack[this.stack.length - 1].zone = zone;
  }

  get isOpen(): boolean {
    return this.stack.length > 0;
  }

  /** The id of the page showing, or null when the menu is closed. */
  get page(): string | null {
    return this.stack.length ? this.stack[this.stack.length - 1].page : null;
  }

  get depth(): number {
    return this.stack.length;
  }

  /** The page the menu was opened at (its section), or null when closed. */
  get root(): string | null {
    return this.stack.length ? this.stack[0].page : null;
  }

  /** Opens the menu at a page, forgetting where it was. */
  open(page: string, focus: string | null = null): void {
    this.stack = [{ page, focus, zone: "rows" }];
    this.barFocus = null;
  }

  /** Opens the menu as it always opens: on Game, at its top, with Resume in focus. */
  openAtTop(): void {
    this.open("game", "resume");
  }

  /** Goes into another page. */
  push(page: string, focus: string | null = null): void {
    this.stack.push({ page, focus, zone: "rows" });
  }

  /** Goes back one page. Returns false when that closed the menu. */
  back(): boolean {
    this.stack.pop();
    return this.stack.length > 0;
  }

  close(): void {
    this.stack = [];
  }

  /** True the first time it is asked about the page showing; a page gone back to has been seen. */
  arriving(): boolean {
    const top = this.stack[this.stack.length - 1];
    if (!top || top.seen) return false;
    top.seen = true;
    return true;
  }

  /** Which of these rows has the focus: the remembered one if it can be chosen, else the first that can. -1 if none can. */
  focusIndex(items: MenuItem[]): number {
    if (!this.stack.length) return -1;
    const top = this.stack[this.stack.length - 1];
    const kept = items.findIndex((item) => item.id === top.focus && !item.disabled);
    if (kept >= 0) return kept;
    const first = items.findIndex((item) => !item.disabled);
    // (If nothing can be chosen just now, the wish is kept: a list still loading may yet hold it.)
    if (first >= 0) top.focus = items[first].id;
    return first;
  }

  setFocus(id: string): void {
    if (this.stack.length) this.stack[this.stack.length - 1].focus = id;
  }

  /** Moves the focus up (-1) or down (+1) to the next row that can be chosen, round the ends. */
  move(items: MenuItem[], delta: number): number {
    const from = this.focusIndex(items);
    if (from < 0) return -1;
    let at = from;
    for (let step = 0; step < items.length; step++) {
      at = (at + delta + items.length) % items.length;
      if (!items[at].disabled) break;
    }
    this.setFocus(items[at].id);
    return at;
  }

  /**
   * Up (-1) or down (+1) through the whole page, round the ends: the section tabs (`tabs`, on a
   * section's own page), the page's long text (`text`, when it does not fit), the rows that can be
   * chosen, then the leaving bar. Returns the zone the focus is in after the step.
   */
  moveZone(items: MenuItem[], delta: number, tabs: boolean, bar: MenuItem[], text = false): MenuZone {
    const rows = items.some((item) => !item.disabled);
    const zones: MenuZone[] = [
      ...(tabs ? ["tabs" as const] : []),
      ...(text ? ["text" as const] : []),
      ...(rows ? ["rows" as const] : []),
      ...(bar.length ? ["bar" as const] : []),
    ];
    if (!zones.length) return this.zone;
    if (this.zone === "rows" && rows) {
      // The next row this way, without going round the end.
      for (let at = this.focusIndex(items) + delta; at >= 0 && at < items.length; at += delta)
        if (!items[at].disabled) {
          this.setFocus(items[at].id);
          return "rows";
        }
      if (zones.length === 1) {
        this.move(items, delta);
        return "rows";
      }
    }
    const here = zones.indexOf(this.zone);
    const next = here < 0 ? (rows ? "rows" : zones[0]) : zones[(here + delta + zones.length) % zones.length];
    this.zone = next;
    if (next === "rows") {
      // Into the rows from above: the first; from below: the last.
      const order = items.map((item, i) => ({ item, i })).filter((x) => !x.item.disabled);
      this.setFocus((delta > 0 ? order[0] : order[order.length - 1]).item.id);
    }
    if (next === "bar" && !bar.some((b) => b.id === this.barFocus)) this.barFocus = bar[0].id;
    return next;
  }

  /** Left (-1) or right (+1) along the leaving bar, stopping at its ends. Returns the button now in focus. */
  moveBar(bar: MenuItem[], delta: number): MenuItem | null {
    if (!bar.length) return null;
    const at = Math.max(
      0,
      bar.findIndex((b) => b.id === this.barFocus),
    );
    const next = bar[Math.min(bar.length - 1, Math.max(0, at + delta))];
    this.barFocus = next.id;
    return next;
  }

  /** The leaving bar's button that has the focus, if the focus is on the bar. */
  barItem(bar: MenuItem[]): MenuItem | null {
    if (this.zone !== "bar") return null;
    return bar.find((b) => b.id === this.barFocus) ?? bar[0] ?? null;
  }
}

/** A value read back from storage, if it is one of those allowed; else the fallback. */
export function oneOf(value: string | null | undefined, allowed: readonly string[], fallback: string): string {
  return value !== null && value !== undefined && allowed.includes(value) ? value : fallback;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** When a state was saved, for its row in the menu: "Today 14:05", "Yesterday 09:30", "3 Nov 21:10", with the year if it is not this one. */
export function savedWhen(savedAt: number | null, now: Date): string {
  if (savedAt === null) return "Empty";
  const d = new Date(savedAt);
  const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const midnight = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((midnight(now) - midnight(d)) / 86400000);
  if (days === 0) return `Today ${time}`;
  if (days === 1) return `Yesterday ${time}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === now.getFullYear() ? "" : ` ${d.getFullYear()}`} ${time}`;
}

/** Where the companion's panels can go (Second screen, Panels). */
export const COMPANION_CHOICES: readonly MenuChoice[] = [
  { value: "hidden", label: "Hidden" },
  { value: "beside", label: "Beside the game" },
  { value: "third", label: "Wide column" },
  { value: "window", label: "In its own window" },
];

/**
 * True when this environment can open the companion panels in a separate window of their own.
 * False inside the Android app (its single WebView navigates in place on window.open, stopping the
 * game), in a standalone web app, on touch-only phones/handhelds (coarse pointer, no fine
 * pointer), and on a page marked as a handheld (the handheld build, the PC program's Deck test
 * window: the Deck's trackpads count as a mouse, so the pointer test alone would say yes). A PC (including a touchscreen laptop with a mouse or trackpad) keeps Own window.
 */
export function canOpenCompanionWindow(env: {
  app: boolean;
  coarse: boolean;
  fine: boolean;
  standalone?: boolean;
  handheld?: boolean;
}): boolean {
  if (env.app || env.standalone || env.handheld) return false;
  if (env.coarse && !env.fine) return false;
  return true;
}

/**
 * The Panels row's choices: "In its own window" only where a second window can open, and the column a
 * third of the width only where this screen offers it (layouts.ts, layoutsFor: a monitor, not a handheld).
 */
export function companionChoices(canOwnWindow: boolean, third = false): MenuChoice[] {
  return COMPANION_CHOICES.filter((c) => (c.value !== "window" || canOwnWindow) && (c.value !== "third" || third));
}

/** The app's name, PC version, licence and no-games note, shown on the About page. */
export const APP_NAME = "MD Companion";
export const PC_VERSION = "0.0.0";
export const APP_LICENCE = "GNU General Public License, version 3 (GPLv3)";
export const APP_NO_GAMES = "No games are included. Play with your own Mega Drive / Genesis ROM files.";
export const APP_NOTICES = "The licence's full text (LICENSE.txt) and the third-party notices (THIRD_PARTY.md) come with the app.";

export interface AboutInfo {
  name: string;
  version: string;
  licence: string;
  noGames: string;
}

/**
 * What the About page shows: the Android app's version when running inside it, otherwise the PC
 * program's version (from the Electron bridge if present, else PC_VERSION).
 */
export function aboutInfo(scope: object = globalThis): AboutInfo {
  const s = scope as { megadriveApp?: { appVersion?: unknown }; desktop?: { version?: unknown } };
  let version = "";
  try {
    if (s.megadriveApp && typeof s.megadriveApp.appVersion === "function") {
      const v = String((s.megadriveApp.appVersion as () => unknown)() ?? "").trim();
      if (v && v !== "unknown") version = v;
    }
  } catch {
    // an older or failing bridge: fall back to the PC version
  }
  if (!version && s.desktop && typeof s.desktop.version === "string" && s.desktop.version.trim()) {
    version = s.desktop.version.trim();
  }
  return { name: APP_NAME, version: version || PC_VERSION, licence: APP_LICENCE, noGames: APP_NO_GAMES };
}

function escHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Plain HTML for the About page (used in the in-game menu and on the game list). */
export function aboutHtml(info: AboutInfo): string {
  return `<p><b>${escHtml(info.name)}</b></p><p>Version ${escHtml(info.version)}</p><p>Licence: ${escHtml(info.licence)}</p><p>${escHtml(APP_NOTICES)}</p><p>${escHtml(info.noGames)}</p>`;
}

/**
 * How to quit the app in this environment: closes the Android app or the PC program's window.
 * Returns null in a browser page (a page cannot close itself), so Quit app is left out there.
 */
export function quitAction(scope: object = globalThis): (() => void) | null {
  const s = scope as { megadriveApp?: { quitApp?: unknown }; desktop?: { quit?: unknown } };
  if (s.megadriveApp && typeof s.megadriveApp.quitApp === "function") {
    const fn = s.megadriveApp.quitApp as () => void;
    return () => fn.call(s.megadriveApp);
  }
  if (s.desktop && typeof s.desktop.quit === "function") {
    const fn = s.desktop.quit as () => void;
    return () => fn.call(s.desktop);
  }
  return null;
}

/**
 * Builds the save state rows of the Game section: Save state, Load state, State slot, All states,
 * and any Undo rows. Plain helper so the menu structure is tested directly in Node.
 */
export function saveStatesPageItems(o: {
  slot: string;
  slotWhen: (n: number | string) => string | null;
  slotThumb: (n: number | string) => string;
  slotCount: number;
  /** How each is done while playing, as the device names it ("F5", "Select with R1"). */
  saveKey: string;
  loadKey: string;
  /** Both ways through the slots ("F7 and Shift+F7"). */
  slotKeys: string;
  undoRows: MenuItem[];
}): MenuItem[] {
  const currentWhen = o.slotWhen(o.slot);
  return [
    {
      id: "save",
      label: "Save state",
      kind: "action",
      detail: `Slot ${o.slot}`,
      hint: `${currentWhen ? "Replaces this state. Undo save state restores it." : "Save in this empty slot."} In play · ${o.saveKey}`,
    },
    {
      id: "load",
      label: "Load state",
      kind: "action",
      detail: `Slot ${o.slot}`,
      hint: `Undo load state takes you back. In play · ${o.loadKey}`,
    },
    {
      id: "slot",
      label: "State slot",
      kind: "choice",
      value: o.slot,
      choices: Array.from({ length: o.slotCount }, (_, n) => ({ value: String(n), label: `${n} · ${o.slotWhen(n) ?? "Empty"}` })),
      thumb: o.slotThumb(o.slot),
      hint: `Choose the slot for saving and loading. In play · ${o.slotKeys}`,
    },
    {
      id: "states",
      label: "All states",
      kind: "page",
      hint: "Browse slots, Exit state and autosaves.",
    },
    ...o.undoRows,
  ];
}

/** The confirmation shown before Change game leaves for the game list. */
export const CLOSE_GAME_CONFIRM = {
  title: "Change game?",
  body: "Unsaved progress will be lost.",
  /** The body when Auto save state on exit is on. */
  kept: "Your progress will be saved in the Exit state.",
  yes: "Change game",
  no: "Cancel",
} as const;

/** The confirmation shown before Quit app closes the app. */
export const QUIT_APP_CONFIRM = {
  title: "Quit app?",
  body: "Unsaved progress will be lost.",
  kept: "Your progress will be saved in the Exit state.",
  yes: "Quit app",
  no: "Cancel",
} as const;
