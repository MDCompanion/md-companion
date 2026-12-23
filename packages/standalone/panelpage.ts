// The panel surface and the panel page, with no server.
// Browser only, except surfaceSize, which is plain and tested in Node.
//
// A surface shows one panel at a time with one row along the bottom edge. Every size is in
// layout units (`--mm` CSS pixels each; `panelUiMm` below says how big one is, and it is smaller than
// a millimetre on most screens): body text 4 to 5 units, the row of tabs 9.5, margins 1.6. The row is one of two kinds (SurfaceOptions.nav):
//   - "row" (the panel page and the over layer): the current name, chevrons and Menu.
//     Menu groups the game's destinations separately from the player's controls.
//   - "tabs" (the column beside the game on the PC): a tab per panel (five tabs or more: smaller
//     names, and two rows when one is too narrow).
// On both, a swipe across the panel shows the next or previous one (panelnav.ts: the rule and the
// order; a drag begun on an element marked OWN_DRAG_ATTR, a map, stays the map's).
// The same surface is
//   - the panel page, `/?panel=1` (and `/?panels=1`, the address the player's Display > Second
//     screen > Panels: "In its own window" opens): no game; it listens on the panel channel.
//     `size=1280x960` locks it to a surface of that many device pixels (the Duo's bottom screen),
//     `mm=14` gives the device pixels per millimetre, `show=map` the first panel;
//   - the Companion column beside the game on the game page itself (boot.ts), fed by its page host;
//   - the over layer on the game page (overlayer.ts): the panel page's PanelFeed (panelfeed.ts), fed
//     by the game page's own messages instead of the channel, with a Close button and a panel of its
//     own.
//
// The panel page also shows the panels every game gets (kitpanels.ts: the save shelf and the
// Tweaks), drawn from the game page's `game` messages and sending commands back
// (remote.ts). It follows one game page at a time, by session.
//
// Follow the game: a game whose panels say which one suits the moment (PagePanels.follow) has it
// shown, unless the player picked a panel by hand in the last FOLLOW_HOLD_MS (a tab, a swipe, a
// chevron or the list; a touch, wheel or key on the panel shown; in the over layer any touch, key or
// pad press counts: PanelSurface.touched), a text box on the surface is being typed in,
// or a question is open on the surface (a load or overwrite confirm, or the list of panels: their
// way back carries `data-back`).

import type { PagePanel, PagePanels, PanelSize, PanelStore, PanelTools } from "../companion-kit/src/pagepanels.ts";
import { OWN_DRAG_ATTR, compactRow, steppedPanel, swipeStep } from "./panelnav.ts";
import type { GameMessage, ViewsMessage } from "./panelchannel.ts";
import { KIT_STYLE } from "./kitpanels.ts";

/** The Duo's bottom screen in millimetres: with no `mm`, a surface is scaled as if it were one. */
const DUO_MM = { width: 91, height: 69 };
/**
 * Scales the physical pixels-per-millimetre (`mm`) into the panel surface's layout unit (`--mm`)
 * so body text (~4.5-5 units) matches the top screen's menu (~2.5-2.9 mm physically on the Duo),
 * while keeping a comfortable CSS-pixel floor for narrow PC columns. So a unit is 0.58 mm on the Duo's
 * bottom screen, and nearer a whole millimetre where that would be under 3 CSS pixels.
 */
export const PANEL_TYPE_SCALE = 0.58;
export const PANEL_MIN_MM = 3.0;
export function panelUiMm(mm: number): number {
  if (!(mm > 0)) return mm;
  return Math.min(mm, Math.max(PANEL_MIN_MM, mm * PANEL_TYPE_SCALE));
}

/**
 * Panel letters: the steps a docked place's letters come in, as real screen pixels per layout unit.
 * Normal is the Duo's bottom screen (1280 x 960 at 14.02 real pixels per millimetre: 14.02 x 0.58).
 * With body text of 5.2 units (most games) they write Sizes 3, 4 and 5 (screen pixels per pixel of a game's letter);
 * Phantasy Star IV's 4 units, 2, 3 and 4.
 */
export const PANEL_LETTER_UNITS = { small: 6, normal: 8.13, large: 10 } as const;
export type PanelLetters = keyof typeof PANEL_LETTER_UNITS;
/** The step a docked place has until the player picks another. */
export const PANEL_LETTERS_DEFAULT: PanelLetters = "small";

/**
 * The surface `mm` (CSS pixels per millimetre, as `PanelSize.mm`) that gives a place docked beside the
 * game the unit of `letters` on a screen of `dpr` real pixels per CSS pixel, whatever its box's size:
 * the same letters on a narrow column as on a wide one. `panelUiMm` keeps its floor of 3 CSS pixels.
 */
export function screenMm(letters: PanelLetters, dpr: number): number {
  const ratio = dpr > 0 ? dpr : 1;
  return PANEL_LETTER_UNITS[letters] / ratio / PANEL_TYPE_SCALE;
}
/** The surface's own parts, in `--mm` layout units. */
const TABS_MM = 9.5;
const MARGIN_MM = 1.6;

/** The line the panel page shows when no game page is sending. */
export const NOBODY_SENDING = "No game is sending to this panel: start a game in the other window.";
/** After this long with no message from the game page, the panel page says so. */
export const QUIET_MS = 3000;
/** After a tab is picked by hand, following the game waits this long. */
export const FOLLOW_HOLD_MS = 60_000;

/** How a panel-only page returns to the game. */
export interface BackTarget {
  kind: "close" | "bridge" | "history" | "navigate";
  url?: string;
}

/**
 * Decides how a panel-only page (`/?panel=1` or `/?panels=1`) returns to the game:
 * - "close": PC popup window whose game window is still open (focuses opener and closes);
 * - "bridge": inside the Android app (asks MainActivity to return from a panel URL to the game);
 * - "history": browser tab that navigated here from a page of the same origin (`history.back()`);
 * - "navigate": opens the last game played (`/?play=<id>`), or the chooser (`/`).
 */
export function backToGameTarget(env: {
  hasOpener: boolean;
  hasBridge: boolean;
  historyLength: number;
  sameOriginReferrer: boolean;
  lastGame: string | null;
}): BackTarget {
  if (env.hasOpener) return { kind: "close" };
  if (env.hasBridge) return { kind: "bridge" };
  if (env.historyLength > 1 && env.sameOriginReferrer) return { kind: "history" };
  const game = env.lastGame && /^[a-z0-9-]{1,60}$/.test(env.lastGame) ? env.lastGame : null;
  return { kind: "navigate", url: game ? `/?play=${game}` : "/" };
}

/**
 * The panel to show now when following the game, or null to leave the one on show: the game's
 * wish for this moment, unless there is none, it is already shown, a tab was picked by hand
 * less than `holdMs` ago, or a question is open on the panel shown (`asking`).
 */
export function followedPanel(
  wanted: string | null | undefined,
  shown: string | null,
  pickedAt: number,
  now: number,
  holdMs = FOLLOW_HOLD_MS,
  asking = false,
): string | null {
  if (!wanted || wanted === shown || asking) return null;
  if (now - pickedAt < holdMs) return null;
  return wanted;
}

/**
 * True when the Tweaks panel belongs among a game's panels: the game module says so (`known`, its
 * house rules), or the followed game page's latest state lists any Tweak, which is every row its
 * menu offers, a picture aid such as Gauntlet IV's "Exit pointer" included.
 */
export function offersTweaks(known: boolean, game: Pick<GameMessage, "game" | "tweaks"> | null, gameId: string): boolean {
  return known || (!!game && game.game === gameId && game.tweaks.length > 0);
}

/**
 * The surface's size in CSS pixels and its CSS pixels per millimetre, from the address
 * (`size=WxH` in device pixels, `mm=` device pixels per millimetre), the window and the
 * device-pixel ratio. With no `mm`, the surface is scaled as if it were the Duo's bottom screen.
 * With `fit=1` (the Android app asks for it) a window smaller than the size named wins, so the
 * surface's last row is never below the window's edge when the system keeps part of the screen;
 * a difference under one CSS pixel is only the window's own rounding.
 */
export function surfaceSize(query: URLSearchParams, viewport: { width: number; height: number }, dpr: number): PanelSize {
  const ratio = dpr > 0 ? dpr : 1;
  const fixed = /^(\d{2,5})x(\d{2,5})$/.exec(query.get("size") ?? "");
  const fit = query.get("fit") === "1";
  const side = (named: number, window: number) => (fit && window > 0 && window < named - 1 ? window : named);
  const width = fixed ? side(Number(fixed[1]) / ratio, viewport.width) : viewport.width;
  const height = fixed ? side(Number(fixed[2]) / ratio, viewport.height) : viewport.height;
  const asked = Number(query.get("mm"));
  const mm = asked > 0 && asked < 200 ? asked / ratio : Math.min(width / DUO_MM.width, height / DUO_MM.height);
  return { width, height, mm };
}

const STYLE = `
  .pp-surface { position: relative; box-sizing: border-box; display: flex; flex-direction: column; overflow: hidden; background: #10131a; color: #dfe4ec; font: calc(var(--mm) * 4.5) / calc(var(--mm) * 6) system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; -webkit-font-smoothing: antialiased; user-select: none; -webkit-user-select: none; touch-action: manipulation; }
  .pp-body { --pad: calc(var(--mm) * ${MARGIN_MM}); flex: 1; min-height: 0; padding: var(--pad); overflow: hidden; touch-action: pan-y pinch-zoom; }
  .pp-line { color: #9aa3b5; }
  .pp-idle { display: flex; flex-direction: column; align-items: flex-start; gap: calc(var(--mm) * 2.5); }
  .pp-back-game { min-height: calc(var(--mm) * 9.5); padding: 0 calc(var(--mm) * 3); border: 1px solid #6aa3ff; border-radius: calc(var(--mm) * 1.4); background: #192a44; color: #fff; font: inherit; cursor: pointer; }
  .pp-nav button.pp-back-nav { flex: none; padding: 0 calc(var(--mm) * 2); font-size: calc(var(--mm) * 3.8); color: #dfe4ec; }
  .pp-tabs { flex: none; display: flex; gap: calc(var(--mm) * 1.2); height: calc(var(--mm) * ${TABS_MM}); box-sizing: border-box; padding: calc(var(--mm) * 0.7) calc(var(--mm) * ${MARGIN_MM}); background: #0d1017; border-top: 1px solid #252b38; }
  .pp-tabs[hidden] { display: none; }
  .pp-tabs button { flex: 1 1 0; min-width: 0; min-height: calc(var(--mm) * 8); border: 1px solid #2b3242; border-radius: calc(var(--mm) * 1.4); background: #171c26; color: #c5cad6; font: inherit; font-size: calc(var(--mm) * 4); cursor: pointer; padding: 0 calc(var(--mm) * 0.8); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pp-tabs.many { flex-wrap: wrap; height: auto; min-height: calc(var(--mm) * ${TABS_MM}); gap: calc(var(--mm) * 0.7); }
  .pp-tabs.many button { flex: 1 0 auto; min-width: calc(var(--mm) * 9); font-size: calc(var(--mm) * 3.7); text-overflow: clip; }
  .pp-tabs button.on { border-color: #6aa3ff; background: #192a44; color: #fff; font-weight: 600; }
  .pp-nav { flex: none; display: flex; align-items: center; gap: calc(var(--mm) * 0.8); height: calc(var(--mm) * ${TABS_MM}); box-sizing: border-box; padding: calc(var(--mm) * 0.7) calc(var(--mm) * 1); background: #0d1017; border-top: 1px solid #252b38; }
  .pp-nav[hidden] { display: none; }
  .pp-nav button { flex: none; height: calc(var(--mm) * 8); box-sizing: border-box; border: 1px solid #2b3242; border-radius: calc(var(--mm) * 1.4); background: #171c26; color: #c5cad6; font: inherit; cursor: pointer; padding: 0; }
  .pp-nav .pp-chev { width: calc(var(--mm) * 9); border: none; background: transparent; border-radius: calc(var(--mm) * 1.2); font-size: calc(var(--mm) * 6); line-height: 1; color: #cfd6e4; }
  .pp-nav .pp-chev:active { background: #1d2433; }
  .pp-nav .pp-chev:disabled { color: #3a4152; cursor: default; }
  .pp-nav .pp-name { flex: 1 1 0; min-width: 0; display: flex; flex-direction: row; align-items: center; justify-content: center; gap: calc(var(--mm) * 1.8); padding: 0 calc(var(--mm) * 2); background: #161b26; border-color: #293040; }
  .pp-title { max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #f3f6fc; font-size: calc(var(--mm) * 4.2); font-weight: 600; letter-spacing: 0.01em; line-height: 1.25; }
  .pp-nav .pp-name { font-size: var(--gs-body, calc(var(--mm) * 4.2)); }
  .pp-nav .pp-name .pp-action { flex: none; padding-left: calc(var(--mm) * 2); border-left: 1px solid currentColor; }
  .pp-nav .pp-chev[hidden] { display: none; }
  .pp-list { position: absolute; left: 0; right: 0; top: 0; bottom: calc(var(--mm) * ${TABS_MM}); box-sizing: border-box; padding: calc(var(--mm) * 2); background: #10131a; display: flex; flex-direction: column; overflow: auto; gap: calc(var(--mm) * 1.4); z-index: 10; }
  .pp-group { flex: var(--rows) 0 auto; max-height: calc(var(--rows) * var(--mm) * 34); display: grid; grid-template-columns: repeat(var(--cols, 2), minmax(0, 1fr)); grid-auto-rows: minmax(calc(var(--mm) * 12), 1fr); gap: calc(var(--mm) * 1.4); }
  .pp-group + .pp-group { border-top: 2px solid currentColor; padding-top: calc(var(--mm) * 2); margin-top: calc(var(--mm) * 0.6); }
  .pp-list[hidden] { display: none; }
  .pp-list button { min-height: calc(var(--mm) * 9); border: 1px solid #2b3242; border-radius: calc(var(--mm) * 1.4); background: #171c26; color: #dfe4ec; font: inherit; cursor: pointer; padding: calc(var(--mm) * 1.4); overflow-wrap: anywhere; line-height: 1.1; }
  .pp-list button.on { border-color: #6aa3ff; background: #192a44; color: #fff; font-weight: 600; }
  .pp-list button.pp-back { flex: none; min-height: calc(var(--mm) * 12); color: #9aa3b5; background: #121620; }
`;

let surfaceStyled = false;
/** The panels' own styles already on the page. */
const gameStyled = new Set<string>();

function addStyle(css: string): void {
  const style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);
}

export interface SurfaceOptions {
  /** The panel to start on (`show=`). */
  show?: string | null;
  /** Menu controls that also take part in the companion cycle. */
  extraTab?: (id: string) => boolean;
  /** A game's companion storage, for panels that read from it (a map's picture). */
  storeFor?: (gameId: string) => PanelStore | null;
  /** Sends a panel's action to the game page's companion. */
  act?: (gameId: string, action: unknown) => void;
  /** A link into a different place in a split column. */
  showOther?: (id: string) => void;
  /** An element kept at the end of the tab strip (the over layer's Close). */
  trailing?: HTMLElement;
  /** The name the picked tab is remembered under (`psc.<name>.<game>`); "panel" when not given. */
  remember?: string;
  /** The row along the bottom: "row" (chevrons, the name, the list) or "tabs" (one per panel, the default). */
  nav?: "row" | "tabs";
  /** Shown as a visible "Back to the game" button when idle (and used by Escape on panel-only views). */
  onBack?: () => void;
}

/** The time after a swipe in which the click it would make is dropped (a swipe that began on a button presses nothing). */
const SWIPE_CLICK_MS = 400;

/** Only the game's panels take part in swipes, shortcuts and automatic following. */
export function cycle<V>(panels: PagePanels<V>): PagePanel<V>[] {
  return panels.panels.filter((p) => !p.menuOnly);
}

/** One panel at a time, with a row to change it; draws the views it is given with the game's own panels. */
export class PanelSurface {
  private readonly root: HTMLElement;
  private readonly body: HTMLElement;
  private readonly tabs: HTMLElement;
  /** Every panel as a large button, over the panel shown ("row" only). */
  private readonly list: HTMLElement;
  private readonly nav: "row" | "tabs";
  /** The drag that may become a swipe: where it began, and whether its element takes horizontal drags. */
  private drag: { id: number; x: number; y: number; owned: boolean } | null = null;
  /** Until when (performance.now()) a click is dropped, after a swipe. */
  private swipedUntil = -Infinity;
  private readonly lookup: (gameId: string, views?: unknown) => PagePanels | undefined;
  private size: PanelSize;
  private game = "";
  private chosen: string | null;
  /** Keep the last game panel when a player control takes its place. */
  private returnTo: string | null = null;
  private last: ViewsMessage | null = null;
  private idleText: string | null = null;
  private readonly options: SurfaceOptions;
  private tools: PanelTools | null = null;
  /** When a tab was last picked by hand (Date.now()), for following the game. */
  private pickedAt = -Infinity;
  /** The panel the game last asked for via `follow`: a change of place resumes following at once. */
  private lastFollowed: string | null = null;
  private temporary: PagePanel<unknown> | null = null;
  private scene: PagePanel<unknown> | null = null;
  /** Where the picked tab is remembered (SurfaceOptions.remember). */
  private readonly memory: string;

  constructor(host: HTMLElement, lookup: (gameId: string) => PagePanels | undefined, size: PanelSize, options: SurfaceOptions = {}) {
    if (!surfaceStyled) {
      addStyle(STYLE);
      surfaceStyled = true;
    }
    this.memory = options.remember ?? "panel";
    this.lookup = (id, views = this.last?.views) => {
      let group = lookup(id);
      if (group?.panels.some((p) => p.referenceWhen)) {
        const panels = group.panels.filter(
          (p) => p.menuOnly !== "reference" || !p.referenceWhen || (views != null && p.referenceWhen(views)),
        );
        group = { ...group, panels };
      }
      if (group?.context && this.scene && id === this.game) {
        const slot = group.context.slot;
        const active = { ...this.scene, id: slot };
        return { ...group, panels: group.panels.map((p) => (p.id === slot ? active : p)) };
      }
      return group && this.temporary && id === this.game ? { ...group, panels: [...group.panels, this.temporary] } : group;
    };
    this.size = size;
    this.chosen = options.show ?? null;
    this.options = options;
    this.root = document.createElement("div");
    this.root.className = "pp-surface";
    this.body = document.createElement("div");
    this.body.className = "pp-body";
    // Using the panel shown (a touch, a scroll, a key) holds it as a pick by hand does: reading or
    // scrolling a picked panel is not left to the game's next place after a minute.
    for (const type of ["pointerdown", "wheel", "keydown"]) this.body.addEventListener(type, () => this.touched(), { passive: true });
    this.nav = options.nav ?? "tabs";
    this.tabs = document.createElement("nav");
    this.tabs.className = this.nav === "row" ? "pp-nav" : "pp-tabs";
    this.tabs.hidden = true;
    this.list = document.createElement("div");
    this.list.className = "pp-list";
    this.list.hidden = true;
    this.list.setAttribute("role", "dialog");
    this.list.setAttribute("aria-label", "All panels");
    this.list.setAttribute("aria-modal", "true");
    this.list.addEventListener("focusin", (e) => (e.target as HTMLElement).scrollIntoView({ block: "nearest" }));
    this.root.append(this.body, this.tabs, this.list);
    host.replaceChildren(this.root);
    this.applySize();
    this.listenForSwipes();
  }

  /** A swipe across the panel shows the next or previous one (panelnav.ts swipeStep). */
  private listenForSwipes(): void {
    const root = this.root;
    // Capture, so a panel that stops its own events (a map's drag) is still seen here; a second finger is a pinch, never a swipe.
    root.addEventListener(
      "pointerdown",
      (e) => {
        const target = e.target as Element | null;
        if (!e.isPrimary || !target || !this.body.contains(target) || !this.list.hidden) {
          this.drag = null;
          return;
        }
        this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, owned: this.ownsDrag(target) };
      },
      true,
    );
    root.addEventListener(
      "pointerup",
      (e) => {
        const d = this.drag;
        if (!d || d.id !== e.pointerId) return;
        this.drag = null;
        const step = swipeStep(e.clientX - d.x, e.clientY - d.y, this.size.mm, d.owned);
        if (step && this.step(step)) this.swipedUntil = performance.now() + SWIPE_CLICK_MS;
      },
      true,
    );
    root.addEventListener("pointercancel", () => (this.drag = null), true);
    root.addEventListener(
      "click",
      (e) => {
        // Only a click on the panel, where the swipe was: the row's chevrons and name always answer.
        if (performance.now() > this.swipedUntil || !this.body.contains(e.target as Node)) return;
        this.swipedUntil = -Infinity;
        e.preventDefault();
        e.stopPropagation();
      },
      true,
    );
  }

  /** True when a drag begun on `target` belongs to it: a panel that takes every drag, an element marked OWN_DRAG_ATTR (or inside one), a field, or a box that scrolls sideways. */
  private ownsDrag(target: Element): boolean {
    const panels = this.lookup(this.game);
    if (panels?.panels.find((p) => p.id === this.shownId(panels))?.ownDrags) return true;
    for (let el: Element | null = target; el && el !== this.body; el = el.parentElement) {
      if (el.hasAttribute(OWN_DRAG_ATTR)) return true;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
      if (el.scrollWidth > el.clientWidth + 1) {
        const x = getComputedStyle(el).overflowX;
        if (x === "auto" || x === "scroll") return true;
      }
    }
    return false;
  }

  /**
   * Shows the panel `delta` steps along the order (+1 next, -1 previous), as a pick by hand; false
   * when there is no other panel or a question or the list is open.
   */
  step(delta: number): boolean {
    const panels = this.lookup(this.game);
    if (!panels || this.idleText !== null || !this.list.hidden || this.asking()) return false;
    const next = steppedPanel(
      this.navigationCycle(panels).map((p) => p.id),
      this.shownId(panels),
      delta,
    );
    if (!next) return false;
    this.choose(next, true);
    return true;
  }

  /** A single picker. Keep controls together and keep pad focus off the covered panel. */
  toggleList(open = this.list.hidden): void {
    const panels = this.lookup(this.game);
    if (!open) {
      if (this.list.hidden) return;
      this.list.hidden = true;
      this.list.replaceChildren();
      this.body.inert = this.tabs.inert = false;
      this.tabs.querySelector<HTMLElement>(".pp-name")?.focus({ preventScroll: true });
      return;
    }
    if (!panels || this.idleText !== null || this.asking()) return;
    const shown = this.shownId(panels);
    const group = (title: string, items: PagePanel<unknown>[]) => {
      if (!items.length) return [];
      const box = document.createElement("div");
      box.className = "pp-group";
      box.setAttribute("role", "group");
      box.setAttribute("aria-label", title);
      const columns = Math.min(
        items.length,
        items.length > 6 ? 3 : 2,
        Math.max(1, Math.floor(this.size.width / (panelUiMm(this.size.mm) * 51))),
      );
      box.style.setProperty("--cols", String(columns));
      box.style.setProperty("--rows", String(Math.ceil(items.length / columns)));
      for (const p of items) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = p.menuOnly === "reference" ? tabLabel(p, this.last?.views) || p.title : p.title;
        if (columns > 1 && items.length % columns === 1 && p === items.at(-1)) button.style.gridColumn = "1 / -1";
        button.dataset.id = p.id;
        button.classList.toggle("on", p.id === shown);
        button.addEventListener("click", () => this.choose(p.id));
        box.appendChild(button);
      }
      return [box];
    };
    const back = document.createElement("button");
    back.type = "button";
    back.className = "pp-back";
    back.textContent = "Back";
    back.dataset.back = "1";
    back.addEventListener("click", () => this.toggleList(false));
    this.list.replaceChildren(
      ...group("Companion", [...cycle(panels), ...panels.panels.filter((p) => p.menuOnly === "reference" && p.id !== this.scene?.id)]),
      ...group(
        "Player",
        panels.panels.filter((p) => p.menuOnly === true),
      ),
      back,
    );
    this.list.hidden = false;
    this.body.inert = this.tabs.inert = true;
    this.list.querySelector<HTMLElement>("button")?.focus?.();
  }

  /** Back from a menu page restores the previous game panel without saving, loading or pausing. */
  back(): boolean {
    if (this.closeList()) return true;
    const panels = this.lookup(this.game);
    if (!panels || !this.returnTo || !this.hasReturn(panels)) return false;
    this.choose(this.returnTo);
    return true;
  }

  /** Closes the panel list if it is open; returns true when it was open. */
  closeList(): boolean {
    if (this.list.hidden) return false;
    this.toggleList(false);
    return true;
  }

  /** New views from the game page. */
  update(message: ViewsMessage): void {
    const group = this.lookup(message.game, message.views);
    // A shop opening or closing must not dismantle an open question or picker.
    const temporary = this.game === message.game && this.asking() ? this.temporary : (group?.temporary?.(message.views) ?? null);
    const changedGame = message.game !== this.game;
    const changedTab = temporary?.id !== this.temporary?.id || (changedGame && !!temporary);
    if (changedGame && this.game) this.reset(true);
    this.temporary = temporary;
    if (group) this.game = message.game;
    // A question in the changing slot must keep its own buttons until it is answered.
    const hold = group?.context?.focus && this.list.hidden && this.chosen === group.context.slot && this.asking();
    const next = hold ? this.scene : (group?.context?.current(message.views) ?? null);
    const changedScene = this.scene?.id !== next?.id;
    if (changedScene) this.scene = next;
    const panels = changedTab || changedScene ? this.lookup(message.game, message.views) : group;
    if (!panels) {
      this.idle(`${message.title} has no panels here.`);
      return;
    }
    if (!changedGame && this.last) {
      const previous = this.lookup(message.game);
      const vanished = (id: string | null) =>
        id && previous?.panels.some((p) => p.id === id && p.referenceWhen) && !panels.panels.some((p) => p.id === id);
      if (vanished(this.returnTo)) this.returnTo = cycle(panels)[0]?.id ?? null;
      if (vanished(this.chosen)) {
        this.chosen = this.returnTo ?? cycle(panels)[0]?.id ?? null;
        this.returnTo = null;
        this.body.replaceChildren();
      }
      if (!this.list.hidden && previous?.panels.some((p) => vanished(p.id))) this.closeList();
    }
    if (changedGame || changedTab) {
      // Each style once (a game's panels may first be drawn without their own, before its views arrive).
      if (panels.style && !gameStyled.has(panels.style)) addStyle(panels.style);
      if (panels.style) gameStyled.add(panels.style);
      this.makeTabs(panels);
      this.body.replaceChildren();
      const game = message.game;
      this.tools = {
        store: this.options.storeFor?.(game) ?? null,
        act: (action) => this.options.act?.(game, action),
        redraw: () => this.draw(),
        show: (id) => {
          if (this.lookup(game)?.panels.some((p) => p.id === id)) this.choose(id);
          else this.options.showOther?.(id);
        },
      };
    }
    this.last = message;
    // A split place keeps its own primary panel when the preferred one is in the other place.
    const preferred = panels.context?.focus?.(message.views) ?? panels.context?.slot;
    const keepControl = panels.panels.some((p) => p.id === this.chosen && p.menuOnly === true);
    if (changedScene && preferred && !keepControl && !this.asking()) {
      const target = cycle(panels).find((p) => p.id === preferred)?.id ?? cycle(panels)[0]?.id;
      if (target && this.chosen !== target) {
        this.returnTo = null;
        this.chosen = target;
      }
      this.body.replaceChildren();
    }
    const wanted = panels.context ? preferred : temporary ? (changedTab ? temporary.id : null) : (panels.follow?.(message.views) ?? null);
    if (changedTab) this.lastFollowed = null;
    const placeChanged = !!wanted && wanted !== this.lastFollowed;
    if (wanted) this.lastFollowed = wanted;
    const follow = followedPanel(
      wanted,
      this.shownId(panels),
      placeChanged ? -Infinity : this.pickedAt,
      Date.now(),
      FOLLOW_HOLD_MS,
      keepControl || this.asking(),
    );
    if (follow && cycle(panels).some((p) => p.id === follow)) {
      this.returnTo = null;
      this.chosen = follow;
      this.body.replaceChildren();
    }
    if (this.idleText !== null) {
      this.idleText = null;
      this.tabs.hidden = this.hideTabs(panels);
      this.body.replaceChildren();
    }
    this.draw();
  }

  /** One plain line instead of a panel (no game, or nothing yet), with a way back when offered. */
  idle(text: string): void {
    if (this.idleText === text) return;
    this.idleText = text;
    this.tabs.hidden = true;
    this.list.hidden = true;
    this.body.inert = this.tabs.inert = false;
    const line = document.createElement("div");
    line.className = "pp-line";
    line.textContent = text;
    if (!this.options.onBack) {
      this.body.replaceChildren(line);
      return;
    }
    const wrap = document.createElement("div");
    wrap.className = "pp-idle";
    const back = document.createElement("button");
    back.type = "button";
    back.className = "pp-back-game";
    back.dataset.id = "back-to-game";
    back.textContent = "Back to the game";
    back.addEventListener("click", () => this.options.onBack?.());
    wrap.append(line, back);
    this.body.replaceChildren(wrap);
  }

  get idling(): boolean {
    return this.idleText !== null;
  }

  /** The player used the surface by hand (a touch, key or pad press in the over layer): following the game waits FOLLOW_HOLD_MS. */
  touched(): void {
    this.pickedAt = Date.now();
  }

  /** True while a question is open on the surface (a confirm's Cancel, or the list's Back: `data-back`, on screen). */
  private asking(): boolean {
    if (!this.list.hidden) return true;
    const panels = this.lookup(this.game);
    if (panels && this.hasReturn(panels) && panels.panels.find((p) => p.id === this.chosen)?.menuOnly === true) return true;
    // A box being typed in (a note) is never taken away.
    const typing =
      typeof document !== "undefined" &&
      this.root.contains(document.activeElement) &&
      !!document.activeElement?.matches("input, textarea, select, [contenteditable]");
    return typing || [...this.body.querySelectorAll<HTMLElement>("[data-back]")].some((b) => b.getClientRects().length > 0);
  }

  /** Forgets the game drawn, so the next views make its tabs again (another game page is followed). */
  reset(clearChosen = false): void {
    this.list.hidden = true;
    this.body.inert = this.tabs.inert = false;
    this.list.replaceChildren();
    if (clearChosen) this.returnTo = null;
    this.game = "";
    this.temporary = null;
    this.scene = null;
    this.last = null;
    this.lastFollowed = null;
    if (clearChosen) this.chosen = this.options.show ?? null;
  }

  /** Draws the panel on show again with the views it has (a game page's state changed). */
  redraw(): void {
    this.draw();
  }

  /** The id of the panel on show, or null before any game. */
  shownPanel(): string | null {
    const panels = this.lookup(this.game);
    return panels ? this.shownId(panels) : null;
  }

  private shownId(panels: PagePanels): string | null {
    return (panels.panels.find((p) => p.id === this.chosen) ?? panels.panels[0])?.id ?? null;
  }

  resize(size: PanelSize): void {
    if (size.width === this.size.width && size.height === this.size.height && size.mm === this.size.mm) return;
    this.size = size;
    this.applySize();
    this.body.replaceChildren();
    this.draw();
  }

  private applySize(): void {
    const s = this.root.style;
    s.width = `${this.size.width}px`;
    s.height = `${this.size.height}px`;
    s.setProperty("--mm", `${panelUiMm(this.size.mm)}px`);
  }

  private navigationCycle(panels: PagePanels): PagePanel<unknown>[] {
    return panels.panels.filter((p) => !p.menuOnly || (p.menuOnly === true && this.options.extraTab?.(p.id)));
  }

  private hasReturn(panels: PagePanels): boolean {
    if (!this.returnTo || !panels.panels.some((p) => p.id === this.returnTo)) return false;
    const shown = panels.panels.find((p) => p.id === this.shownId(panels));
    return !!shown?.menuOnly && !(shown.menuOnly === true && this.options.extraTab?.(shown.id));
  }

  private hideTabs(panels: PagePanels): boolean {
    return panels.panels.length < 2 && !this.options.trailing && !panels.panels[0]?.menuOnly;
  }

  private makeTabs(panels: PagePanels): void {
    this.tabs.replaceChildren();
    this.list.hidden = true;
    const primary = cycle(panels);
    const initial = remembered(this.memory, this.game, { panels: primary }) ?? panels.panels[0]?.id ?? null;
    const selected = panels.panels.find((p) => p.id === this.chosen);
    if (!selected) this.chosen = initial;
    if (!selected?.menuOnly) this.returnTo = null;
    else if (!panels.panels.some((p) => p.id === this.returnTo)) this.returnTo = initial === this.chosen ? null : initial;
    if (this.nav === "row") {
      this.makeRow(panels);
      return;
    }
    for (const p of primary) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = p.title;
      button.dataset.id = p.id;
      // A touch acts on release (click), never on the way down.
      button.addEventListener("click", () => this.choose(p.id, true));
      this.tabs.appendChild(button);
    }
    if (primary.length < panels.panels.length) this.tabs.appendChild(this.menuButton());
    if (this.options.trailing) this.tabs.appendChild(this.options.trailing);
    this.tabs.hidden = this.hideTabs(panels);
    // Five or more tabs: smaller names, each tab as wide as its name needs, and a second row when
    // they do not fit in one.
    this.tabs.classList.toggle("many", this.tabs.childElementCount > 4);
  }

  private menuButton(): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "pp-name";
    button.setAttribute("aria-haspopup", "dialog");
    if (this.nav === "row") {
      const title = document.createElement("span");
      title.className = "pp-title";
      button.append(title);
    }
    const action = document.createElement("span");
    action.className = "pp-action";
    button.append(action);
    button.addEventListener("click", () => {
      if (!this.back()) this.toggleList(true);
    });
    return button;
  }

  private makeRow(panels: PagePanels): void {
    const chevron = (delta: number, text: string, label: string) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pp-chev";
      b.textContent = text;
      b.dataset.step = String(delta);
      b.setAttribute("aria-label", label);
      b.addEventListener("click", () => {
        this.toggleList(false);
        this.step(delta);
      });
      return b;
    };
    this.tabs.append(chevron(-1, "‹", "Previous panel"), this.menuButton(), chevron(1, "›", "Next panel"));
    if (this.options.trailing) this.tabs.appendChild(this.options.trailing);
    this.tabs.hidden = this.hideTabs(panels);
  }

  /** Brings the compact row up to the panel shown. */
  private fillRow(panels: PagePanels, shown: string, views: unknown): void {
    const tabs = this.navigationCycle(panels);
    const row = compactRow(tabs, shown);
    const inCycle = tabs.some((p) => p.id === shown);
    const title = this.tabs.querySelector<HTMLElement>(".pp-title");
    const name = this.tabs.querySelector<HTMLElement>(".pp-name");
    if (!name) return;
    const shownPanel = panels.panels.find((p) => p.id === shown);
    const label = (shownPanel && tabLabel(shownPanel, views)) || shownPanel?.title || row.name;
    if (title && title.textContent !== label) title.textContent = label;
    // Where it is among the panels is for a screen reader only; the arrows and the list show it.
    const at = row.dots.indexOf(true) + 1;
    const total = row.dots.length;
    const returning = this.hasReturn(panels);
    const action = returning ? "Back" : "All panels";
    const text = name.querySelector<HTMLElement>(".pp-action");
    if (text && text.textContent !== action) text.textContent = action;
    if (returning) name.dataset.back = "1";
    else name.removeAttribute("data-back");
    name.setAttribute("aria-haspopup", returning ? "false" : "dialog");
    name.setAttribute(
      "aria-label",
      total > 1 && inCycle && !returning ? action + ", " + label + ", panel " + at + " of " + total : action + ", " + label,
    );
    for (const b of this.tabs.querySelectorAll<HTMLButtonElement>(".pp-chev")) {
      b.hidden = b.disabled = returning || !inCycle || !row.prev;
    }
  }

  /** Shows one of the game's panels (a tab, or a link from another panel), and remembers it. Both are picks by hand. */
  choose(id: string, byHand = true): void {
    const panels = this.lookup(this.game);
    if (!panels || !panels.panels.some((p) => p.id === id)) return;
    if (byHand) this.pickedAt = Date.now();
    if (!this.list.hidden) this.toggleList(false);
    if (id === this.scene?.id && panels.context) {
      id = panels.context.slot;
      // A reference can already be the changing panel in the other half of a split layout.
      if (panels.context.focus && !panels.panels.some((p) => p.id === id)) {
        this.options.showOther?.(id);
        return;
      }
    }
    if (panels.panels.find((p) => p.id === id)?.menuOnly) {
      if (id === this.returnTo) this.returnTo = null;
      else if (id !== this.chosen) {
        const previous = this.shownId(panels);
        if (this.navigationCycle(panels).some((p) => p.id === previous)) this.returnTo = previous;
        else this.returnTo ??= previous;
      }
    } else {
      this.returnTo = null;
      remember(this.memory, this.game, id);
    }
    this.chosen = id;
    this.body.replaceChildren();
    delete this.body.dataset.drawn;
    this.draw();
  }

  private draw(): void {
    const message = this.last;
    if (!message || this.idleText !== null || this.size.width <= 0 || this.size.height <= 0) return;
    const panels = this.lookup(message.game);
    if (!panels) return;
    const panel = panels.panels.find((p) => p.id === this.chosen) ?? panels.panels[0];
    if (!panel) return;
    this.fillRow(panels, panel.id, message.views);
    if (this.nav === "tabs")
      for (const b of this.tabs.querySelectorAll<HTMLElement>("button")) {
        b.classList.toggle("on", b.dataset.id === panel.id);
        // A tab's name follows its panel's live label; a trailing button of the page's own is left alone.
        const p = panels.panels.find((q) => q.id === b.dataset.id);
        const label = p ? tabLabel(p, message.views) || p.title : null;
        if (label !== null && b.textContent !== label) b.textContent = label;
      }
    const mm = panelUiMm(this.size.mm);
    const inner: PanelSize = {
      width: Math.max(0, this.size.width - 2 * MARGIN_MM * mm),
      height: Math.max(
        0,
        this.size.height -
          2 * MARGIN_MM * mm -
          (this.tabs.hidden ? 0 : Math.max(TABS_MM * mm, this.tabs.getBoundingClientRect?.().height ?? 0)),
      ),
      mm,
    };
    try {
      panel.draw(this.body, message.views, inner, this.tools ?? undefined);
    } catch (error) {
      // A panel that cannot draw these views says so, and the next views try again: never the last panel's contents under this tab.
      console.error(`Panel ${panel.id} could not be drawn`, error);
      const line = document.createElement("div");
      line.className = "pp-line";
      line.textContent = `${panel.title} could not be drawn just now.`;
      this.body.replaceChildren(line);
    }
  }
}

/** A panel's live tab name (PagePanel.tabLabel), or null; a label that fails is no label. */
function tabLabel(panel: PagePanel<unknown>, views: unknown): string | null {
  try {
    return panel.tabLabel?.(views) ?? null;
  } catch {
    return null;
  }
}

/** The edge check's colours on the page (the app's own layers have theirs): the page behind the panels, and a line just inside the panels' edge. */
export const EDGE_CHECK_COLOURS = { page: "#00c000", panels: "#ff00ff" };

/**
 * The edge check's line of sizes, in device pixels: the size the address names, the page's window
 * and the panels' surface, then the app's own account of its window (null outside the app).
 */
export function edgeCheckLine(sizes: {
  named: string | null;
  viewport: { width: number; height: number };
  surface: { width: number; height: number };
  dpr: number;
  app: string | null;
}): string {
  const ratio = sizes.dpr > 0 ? sizes.dpr : 1;
  const px = (s: { width: number; height: number }) => `${Math.round(s.width * ratio)}x${Math.round(s.height * ratio)}`;
  return [
    `named ${sizes.named ?? "none"}`,
    `page ${px(sizes.viewport)} (${sizes.viewport.width}x${sizes.viewport.height} at ${ratio})`,
    `panels ${px(sizes.surface)}`,
    ...(sizes.app ? [`app: ${sizes.app}`] : []),
  ].join(" | ");
}

const tabKey = (memory: string, game: string) => `psc.${memory}.${game}`;

function remembered(memory: string, game: string, panels: PagePanels): string | null {
  try {
    const id = localStorage.getItem(tabKey(memory, game));
    return panels.panels.some((p) => p.id === id) ? id : (panels.panels[0]?.id ?? null);
  } catch {
    return panels.panels[0]?.id ?? null;
  }
}

function remember(memory: string, game: string, id: string): void {
  try {
    localStorage.setItem(tabKey(memory, game), id);
  } catch {
    // not kept: the first panel next time
  }
}

let kitStyled = false;
/** The kit panels' styles, once per page (the panel page and the over layer both draw them). */
export function addKitStyle(): void {
  if (kitStyled) return;
  kitStyled = true;
  addStyle(KIT_STYLE);
}
