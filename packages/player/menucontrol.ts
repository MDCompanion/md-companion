// The menu's controller: draws the page that is showing (pages.ts says what is on it), moves the
// focus, opens and closes the menu, steps settings, asks before a Tweak is left, and takes
// keys, controller steps, clicks and touches on its rows. What a chosen action row does is the
// player's (`runItem`).

import type { GameModule, HouseRule } from "../machine/src/game.ts";
import { controlsBinding } from "./bindings.ts";
import { CLEAR_KEY } from "./controls.ts";
import type { NavAction } from "./controls.ts";
import type { Keymap } from "./keymap.ts";
import { choiceLabel, footKeys, isSection, SECTIONS, stepChoice, stepSection, tabKeys } from "./menu.ts";
import type { MenuCell, MenuDevice, MenuItem, MenuNav, MenuPage, MenuZone } from "./menu.ts";
import { esc, kbd, menuPage } from "./pages.ts";
import type { PageView } from "./pages.ts";
import type { InputState, PlayerState } from "./state.ts";
import { controllerFirst, controllerOnly } from "./touch.ts";
import { settledPrompt } from "./tweaks.ts";
import type { PlayerPlace } from "./types.ts";
import type { AutoInfo } from "./autosave.ts";

/** Keys that work the menu. Z and X are there because they are the game's "yes" and "no" to the hands. */
export const MENU_KEYS: Record<string, NavAction> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Enter: "choose",
  NumpadEnter: "choose",
  Space: "choose",
  KeyZ: "choose",
  Escape: "back",
  Backspace: "back",
  KeyX: "back",
  [CLEAR_KEY]: "clear",
  PageUp: "prev",
  PageDown: "next",
};

export interface MenuParts {
  game: GameModule;
  place: PlayerPlace;
  state: PlayerState;
  input: InputState;
  settings: Record<string, string>;
  houseRules: HouseRule[];
  keyMap: Keymap;
  padMap: Keymap;
  /** Stores the changed keys and buttons. */
  keepMaps: () => void;
  nav: MenuNav;
  card: HTMLElement;
  overlay: HTMLElement;
  /** What the pages read from the player, as it stands now (all but what the menu itself holds). */
  pageView: () => Omit<PageView, "asking" | "bindRow">;
  /** Does what an action row says. */
  runItem: (id: string) => void;
  setSetting: (key: string, value: string) => void;
  chooseSlot: (slot: string) => void;
  finishRewind: () => void;
  autosave: (reason: "menu") => void;
  atTitle: () => boolean;
  autos: () => AutoInfo[];
  refreshSlots: () => Promise<void>;
  /** Nothing held goes on being pressed in the game behind the menu. */
  releaseHeld: () => void;
  /** What is still held from the menu is not for the game. */
  swallowHeld: () => void;
  showBadge: () => void;
  remember: (key: string, value: string) => void;
  focusPicture: () => void;
  wake: () => void;
  loadPictures: () => void;
  log: (text: string) => void;
}

export function menuControl(parts: MenuParts) {
  const { game, place, state, input, settings, houseRules, keyMap, padMap, keepMaps, nav, card, overlay, pageView, runItem } = parts;
  const { setSetting, chooseSlot, finishRewind, autosave, refreshSlots, releaseHeld, swallowHeld, showBadge } = parts;
  const { focusPicture, wake, loadPictures, log } = parts;
  /** What a confirmation page is asking, and what to do on "yes". */
  let asking: { title: string; body: string; yes: string; no: string; run: () => void } | null = null;
  const ask = (title: string, body: string, yes: string, run: () => void, no = "Cancel", focus: "yes" | "cancel" = "cancel") => {
    asking = { title, body, yes, no, run };
    nav.push("confirm", focus);
    renderMenu();
  };

  /** The same question while the game is being played: the menu opens on it alone, over the paused game, and any way out but "yes" goes back to the game. */
  const askInGame = (question: { title: string; body: string; yes: string; no: string }, run: () => void) => {
    if (nav.isOpen && nav.page !== "confirm") closeMenu();
    asking = {
      ...question,
      run: () => {
        closeMenu();
        run();
      },
    };
    if (nav.isOpen) {
      nav.setFocus("cancel"); // in place of a question already open
      renderMenu();
    } else openMenu("confirm");
  };

  const { bind, bindRow, focusedCell, activateCell, clearCell, endCapture, captureKey, capturePad } = controlsBinding({
    game,
    input,
    keyMap,
    padMap,
    keepMaps,
    renderMenu,
    log,
  });

  /** The page of the menu with this id, as it stands now. */
  const pageFor = (id: string): MenuPage => menuPage(id, { ...pageView(), asking, bindRow });

  let shown: MenuPage | null = null;
  /** What the menu's own words speak of: what the player last used, and on a handheld always its controller. */
  const device = (): MenuDevice => (controllerOnly() ? "pad" : input.device);
  /** The foot's list of buttons for what has the focus now. */
  const footHtml = (): string => {
    const at = shown && nav.zone === "rows" ? nav.focusIndex(shown.items) : -1;
    const item = shown?.items[at];
    const fixed = item?.kind === "bind" && !!item.cells?.[focusedCell(item)]?.fixed;
    return footKeys({ device: device(), zone: nav.zone, item, fixed, waiting: !!input.rebinding, top: nav.depth === 1 })
      .map(([keys, does]) => `<span>${kbd(keys)} ${esc(does)}</span>`)
      .join("");
  };
  /** Writes the foot's list, and the buttons at the ends of the tabs. */
  const showKeys = () => {
    const legend = card.querySelector(`[data-id="legend"]`);
    if (legend) legend.innerHTML = footHtml();
    card.querySelectorAll("[data-tabkey]").forEach((el, i) => {
      el.textContent = tabKeys(device())?.[i] ?? "";
    });
  };
  const itemHtml = (item: MenuItem, index: number): string => {
    let right = "";
    if (item.kind === "choice") {
      const at = (item.choices ?? []).findIndex((c) => c.value === item.value);
      const prev = `<span class="sfp-arrow${at <= 0 ? " sfp-end" : ""}" data-step="-1">‹</span>`;
      const next = `<span class="sfp-arrow${at >= (item.choices ?? []).length - 1 ? " sfp-end" : ""}" data-step="1">›</span>`;
      right = `<span class="sfp-choice">${prev}<span class="sfp-val">${esc(choiceLabel(item))}</span>${next}</span>`;
    } else {
      if (item.detail) right = `<span class="sfp-detail">${esc(item.detail)}</span>`;
      if (item.kind === "page") right += `<span class="sfp-more" aria-hidden="true">›</span>`;
    }
    const thumb =
      item.thumb === undefined
        ? ""
        : item.thumb && item.thumb !== "none"
          ? `<img class="sfp-thumb" ${place.transport ? "data-src" : "src"}="${esc(item.thumb)}" alt="">`
          : `<span class="sfp-thumb${item.thumb === "none" ? " sfp-none" : ""}"></span>`;
    const check = item.checked === undefined ? "" : `<span class="sfp-check">${item.checked ? "✓" : ""}</span>`;
    const tag = item.tag ? `<span class="sfp-tag">${esc(item.tag)}</span>` : "";
    if (item.kind === "bind") {
      const cell = (c: MenuCell, i: number) =>
        `<span class="sfp-cell${c.fixed ? " sfp-fixed" : ""}${/^Press /.test(c.text) ? " sfp-waiting" : ""}" data-cell="${i}">${esc(c.text)}</span>`;
      const cells = item.cells ?? [];
      const keys = cells
        .map((c, i) => ({ c, i }))
        .filter((x) => x.c.column === "keys")
        .map((x) => cell(x.c, x.i))
        .join("");
      const pads = cells
        .map((c, i) => ({ c, i }))
        .filter((x) => x.c.column === "pad")
        .map((x) => cell(x.c, x.i))
        .join("");
      right = `<span class="sfp-cells">${keys ? `<span class="sfp-keycells">${keys}</span>` : ""}<span class="sfp-padcells">${pads}</span></span>`;
    }
    // Keep column names and the game a binding or Tweak applies to. Other groups only need a break.
    let group = "";
    if (item.group) {
      if (item.kind === "bind") {
        const keys = item.cells?.some((c) => c.column === "keys") ? `<span class="sfp-keycells">Keyboard</span>` : "";
        group = `<div class="sfp-group sfp-bindgroup"><span>${esc(item.group)}</span><span class="sfp-cells">${keys}<span class="sfp-padcells">Controller</span></span></div>`;
      } else if (shown?.id === "house" || shown?.id === "controls") {
        group = `<div class="sfp-context">${esc(item.group)}</div>`;
      } else if (index > 0) group = `<div class="sfp-divider" role="separator"></div>`;
    }
    const kind = item.kind === "bind" ? " sfp-bind" : item.kind === "choice" ? " sfp-setting" : "";
    const classes = `sfp-item${kind}${item.disabled ? " sfp-disabled" : ""}${item.warn ? " sfp-warn" : ""}`;
    const label = `<span class="sfp-label">${esc(item.label)}${tag}</span>`;
    const figure = item.figure ? `<div class="sfp-figure" data-for="${index}">${item.figure}</div>` : "";
    return `${group}<div class="${classes}" data-index="${index}" role="menuitem" aria-disabled="${!!item.disabled}">${check}${thumb}${label}${right}</div>${figure}`;
  };
  /** The Tweaks row focus arrived on, and the value it held then. Leaving asks about that row. */
  let tweakArrived: { key: string; value: string } | null = null;
  /** What to do after the recommendation is answered: the leave that was waiting. */
  let afterTweak: (() => void) | null = null;
  function tweakFocus(): { id: string; value?: string; kind?: string } | null {
    if (nav.page !== "house" || nav.zone !== "rows" || !shown || shown.id !== "house") return null;
    const at = nav.focusIndex(shown.items);
    const item = at >= 0 ? shown.items[at] : null;
    return item && item.kind === "choice" ? item : null;
  }
  function noteTweakArrival(): void {
    const item = tweakFocus();
    if (!item) return;
    if (!tweakArrived || tweakArrived.key !== item.id) tweakArrived = { key: item.id, value: item.value ?? "off" };
  }
  function finishTweakLeave(): void {
    const run = afterTweak;
    afterTweak = null;
    run?.();
    noteTweakArrival();
  }
  /**
   * The row, the page or the menu is being left. The setting is already on. Ask once, for the
   * value the row holds, then do `then`. No answer and an unchanged value do `then` at once.
   */
  function leaveTweak(then: () => void): void {
    const prompt = settledPrompt(houseRules, settings, tweakArrived);
    tweakArrived = null;
    if (!prompt) {
      then();
      noteTweakArrival();
      return;
    }
    afterTweak = then;
    ask(
      prompt.title,
      "Yes sets it. No leaves it as it is.",
      "Yes",
      () => {
        setSetting(prompt.key, prompt.value);
        nav.back();
        finishTweakLeave();
        renderMenu();
      },
      "No",
      "yes",
    );
  }

  /** The leaving bar of the page showing. */
  const leaveBar = (): MenuItem[] => shown?.leave ?? [];
  /** True when the page showing is a section's own, with the tabs at its top. */
  const onSection = (): boolean => nav.depth === 1 && isSection(nav.page);

  // ---------------------------------------------------------------- a page's long text
  // Help, the list of controls and the welcome hold more text than a short screen shows. The text
  // is then a place of its own for the focus, above the rows: the page opens at its top, up and
  // down scroll it, and the rows follow once its end is in view. So a controller reads all of it.
  const scroller = (): HTMLElement | null => card.querySelector(".sfp-scroll");
  const textBody = (): HTMLElement | null => card.querySelector(".sfp-body");
  /** True when the page showing has text too long for its window (never a question, never the Tweaks' one sentence). */
  const hasText = (): boolean => {
    const s = scroller();
    const body = textBody();
    if (!shown || !s || !body || shown.id === "confirm" || shown.id === "house") return false;
    return s.scrollHeight > s.clientHeight + 1 && body.offsetHeight > s.clientHeight / 2;
  };
  /** Scrolls the text a step up (-1) or down (+1). False when there is no more of it that way. */
  const scrollText = (delta: number): boolean => {
    const s = scroller();
    const body = textBody();
    if (!s || !body) return false;
    const step = Math.max(48, Math.round(s.clientHeight * 0.6));
    const top = s.scrollTop;
    if (delta < 0) {
      if (top <= 0) return false;
      s.scrollTop = Math.max(0, top - step);
      return true;
    }
    // Down: until the end of the text is in view; the rows come next.
    const end = body.offsetTop - s.offsetTop + body.offsetHeight;
    if (end <= top + s.clientHeight + 1) return false;
    s.scrollTop = Math.min(s.scrollHeight - s.clientHeight, top + step);
    return s.scrollTop !== top;
  };
  /** One step up or down through the page's parts, scrolling the text where the focus comes to it. */
  const stepZone = (vertical: number): MenuZone => {
    if (!shown) return nav.zone;
    const before = nav.zone;
    const now = nav.moveZone(shown.items, vertical, onSection(), leaveBar(), hasText());
    if (now === "text" && before !== "text") {
      const s = scroller();
      // From above (or round from the foot): its start. From the rows below: a step back up it.
      if (vertical > 0 && s) s.scrollTop = 0;
      else scrollText(-1);
    }
    return now;
  };

  /** Draws the page of the menu that is showing. */
  function renderMenu(): void {
    if (!nav.isOpen) return;
    const page = pageFor(nav.page!);
    // A page drawn again while its text is being read stays where it was scrolled to.
    const keptTop = shown && shown.id === page.id && nav.zone === "text" ? (scroller()?.scrollTop ?? null) : null;
    shown = page;
    // A section's own page: the four sections as tabs along the top, greyed where one does not apply.
    const sectioned = onSection();
    if (!sectioned && nav.zone === "tabs") nav.zone = "rows";
    card.classList.toggle("sfp-wide", !!page.wide);
    card.classList.toggle("sfp-gallery", page.id === "states" && page.items.filter((item) => item.id.startsWith("slot")).length <= 5);
    card.classList.toggle("sfp-sections", sectioned);
    card.classList.toggle("sfp-paged", page.id !== "confirm");
    card.classList.toggle("sfp-held", controllerFirst());
    const back = nav.depth > 1 ? `<button class="sfp-back" data-act="back" tabindex="-1" aria-label="Back">‹</button>` : "";
    const close = nav.depth === 1 ? `<button class="sfp-back" data-act="close" tabindex="-1" aria-label="Close the menu">×</button>` : "";
    const tabs = `<div class="sfp-tabs" role="tablist">${SECTIONS.map((s) => {
      const off = !(s.value === page.id ? page : pageFor(s.value)).items.length;
      const on = s.value === page.id;
      return `<div class="sfp-tab${on ? " sfp-on" : ""}${off ? " sfp-off" : ""}" data-section="${s.value}" role="tab" aria-selected="${on}">${esc(s.label)}</div>`;
    }).join("")}</div>`;
    const tabKey = `<kbd class="sfp-tabkey" data-tabkey></kbd>`;
    const title = sectioned ? `${tabKey}${tabs}${tabKey}` : `<h2>${esc(page.title)}</h2>`;
    const body = page.body || page.why ? `<div class="sfp-body">${page.body ?? ""}${page.why ? `<p>${esc(page.why)}</p>` : ""}</div>` : "";
    const scroll = `<div class="sfp-scroll">${body}<div role="menu">${page.items.map(itemHtml).join("")}</div>${page.below ?? ""}</div>`;
    const leave = page.leave ?? [];
    const bar = `<div class="sfp-leave">${leave.map((b) => `<div class="sfp-leavebtn" data-leave="${esc(b.id)}" role="button">${esc(b.label)}</div>`).join("")}<div class="sfp-legend" data-id="legend"></div></div>`;
    const hints = sectioned || leave.length > 0 || page.items.some((item) => item.hint);
    const compact = page.id === "game" || page.id === "display" || page.id === "info";
    const help = hints ? `<div class="sfp-hintline${compact ? " sfp-compact" : ""}" data-id="hintline"></div>` : "";
    card.innerHTML = `<div class="sfp-head">${back}${title}${close}</div>${scroll}${help}${bar}`;
    loadPictures();
    // A page with long text opens at its top, with the focus on the text.
    const s = scroller();
    if (nav.arriving() && nav.zone === "rows" && hasText()) {
      nav.zone = "text";
      if (s) s.scrollTop = 0;
    } else if (nav.zone === "text" && !hasText()) nav.zone = "rows";
    else if (nav.zone === "text" && s && keptTop !== null) s.scrollTop = keptTop;
    showFocus(nav.zone !== "text");
    noteTweakArrival();
  }
  /** Marks what has the focus (a row, a tab or a button of the leaving bar) and shows its line of explanation. */
  function showFocus(scroll: boolean): void {
    if (!shown || shown.id !== nav.page) return;
    const at = nav.zone === "rows" ? nav.focusIndex(shown.items) : -1;
    const leaving = nav.barItem(leaveBar());
    // The words first: a longer line of explanation leaves the rows less height to be scrolled into.
    const hintline = card.querySelector(`[data-id="hintline"]`);
    const section = SECTIONS.find((s) => s.value === shown!.id);
    if (hintline)
      hintline.textContent =
        bind.note && /^controls/.test(nav.page ?? "")
          ? bind.note
          : nav.zone === "text"
            ? "Up and down scroll this page. The choices are below the text."
            : nav.zone === "tabs" && section
              ? (shown.why ?? section.hint)
              : leaving
                ? (leaving.hint ?? "")
                : at >= 0
                  ? (shown.items[at].hint ?? "")
                  : "";
    showKeys();
    card.querySelectorAll(".sfp-item").forEach((el, i) => {
      el.classList.toggle("sfp-focus", i === at);
      if (i === at && scroll) (el as HTMLElement).scrollIntoView({ block: "nearest" });
      const item = shown!.items[i];
      const cellAt = i === at && item && item.kind === "bind" ? focusedCell(item) : -1;
      el.querySelectorAll("[data-cell]").forEach((c) => {
        c.classList.toggle("sfp-cellfocus", Number((c as HTMLElement).dataset.cell) === cellAt);
      });
    });
    // Past the last row there may be more to read (the game's buttons, under Controls): its end comes into view with that row.
    const more = scroller();
    if (scroll && more && shown.below && at >= 0 && !shown.items.slice(at + 1).some((item) => !item.disabled))
      more.scrollTop = more.scrollHeight;
    card.querySelectorAll(".sfp-tab").forEach((el) => {
      el.classList.toggle("sfp-focus", nav.zone === "tabs" && (el as HTMLElement).dataset.section === shown!.id);
    });
    textBody()?.classList.toggle("sfp-reading", nav.zone === "text");
    card.querySelectorAll(".sfp-leavebtn").forEach((el) => {
      el.classList.toggle("sfp-focus", !!leaving && (el as HTMLElement).dataset.leave === leaving.id);
    });
  }
  const setDevice = (now: "keys" | "pad" | "pointer") => {
    if (input.device === now) return;
    input.device = now;
    showKeys();
  };

  function openMenu(page: string): void {
    if (state.superseded || nav.isOpen) return;
    if (state.rewinding) finishRewind(); // the game is left at the moment shown
    if (page !== "confirm") autosave("menu");
    // The menu opens on the Game section, at its top, with Resume in focus: every time.
    if (page === "main") nav.openAtTop();
    else nav.open(page);
    releaseHeld();
    overlay.hidden = false;
    log(`menu opened (${page})`);
    renderMenu();
    card.focus();
    showBadge();
    void refreshSlots();
  }
  function closeMenu(): void {
    if (!nav.isOpen) return;
    if (nav.page === "house" && tweakArrived) {
      leaveTweak(() => closeMenu());
      return;
    }
    nav.close();
    shown = null;
    asking = null;
    overlay.hidden = true;
    swallowHeld();
    log("menu closed");
    tweakArrived = null;
    afterTweak = null;
    focusPicture();
    wake();
  }
  /** Leaves the page that is showing. The Tweaks page goes through menuBack first, so this does not ask again. */
  const goBack = () => {
    // A section's own page is the top: going back from it goes back to the game.
    if (nav.depth <= 1) {
      closeMenu();
      return;
    }
    if (nav.page === "confirm") {
      asking = null;
      nav.back();
      if (afterTweak) finishTweakLeave();
      renderMenu();
      return;
    }
    nav.back();
    renderMenu();
  };
  const menuBack = () => {
    if (nav.page === "house") {
      leaveTweak(() => goBack());
      return;
    }
    goBack();
  };

  /**
   * Shows another section: its rows with the focus on the first (`intoRows`, when it has one that
   * can be chosen) or its tab. Leaving the Tweaks page asks about its row first, as going back does.
   */
  const toSection = (id: string, intoRows: boolean) => {
    const go = () => {
      bind.note = "";
      if (input.rebinding) input.rebinding = null;
      nav.open(id);
      if (!intoRows || !pageFor(id).items.some((item) => !item.disabled)) nav.zone = "tabs";
      renderMenu();
      if (id === "game") void refreshSlots();
    };
    if (nav.page === "house" && id !== "house") leaveTweak(go);
    else go();
  };

  /** A Tweaks choice the player just made. The patch goes on now. The recommendation waits until the row is left. */
  const changeSetting = (key: string, value: string) => {
    if (key === "slot")
      chooseSlot(value); // the State slot row
    else setSetting(key, value);
  };

  /** Chooses a row: opens its page, steps its setting, or does what it says. */
  const chooseItem = (item: MenuItem) => {
    if (item.disabled) return;
    if (input.rebinding && item.kind !== "bind") input.rebinding = null; // a touch elsewhere on the page ends the waiting
    if (item.kind === "page") {
      bind.note = "";
      // All states opens on the current slot.
      nav.push(item.id, item.id === "states" ? `slot${settings.slot}` : null);
      renderMenu();
      if (item.id === "states" || item.id === "autos") void refreshSlots();
    } else if (item.kind === "choice") {
      changeSetting(item.id, stepChoice(item, 1, true));
      renderMenu();
    } else if (item.kind === "bind") {
      activateCell(item, focusedCell(item));
    } else runItem(item.id);
  };
  /** One step from the keyboard or a controller. */
  function menuInput(action: NavAction): void {
    if (!shown) return;
    if (action === "prev" || action === "next") {
      if (nav.page !== "confirm" && nav.page !== "welcome" && isSection(nav.root))
        toSection(stepSection(nav.root!, action === "prev" ? -1 : 1), !(onSection() && nav.zone === "tabs"));
      return;
    }
    const vertical = action === "up" || action === "down" ? (action === "up" ? -1 : 1) : 0;
    if (nav.zone === "text") {
      if (vertical) {
        // More of the text this way: scroll it. None left: on to the rows, the tabs or the bar.
        if (!scrollText(vertical)) {
          stepZone(vertical);
          showFocus(true);
        }
      } else if (action === "choose") {
        // A skips the rest of the text: to the first row that can be chosen.
        if (shown.items.some((item) => !item.disabled)) nav.zone = "rows";
        showFocus(true);
      } else if (action === "back") menuBack();
      else if (action === "close") closeMenu();
      return;
    }
    if (nav.zone === "tabs") {
      if (action === "left" || action === "right") toSection(stepSection(nav.page!, action === "left" ? -1 : 1), false);
      else if (vertical || action === "choose") {
        showFocus(stepZone(vertical || 1) !== "text");
      } else if (action === "back" || action === "close") closeMenu();
      return;
    }
    if (nav.zone === "bar") {
      const leaving = nav.barItem(leaveBar());
      if (action === "left" || action === "right") {
        nav.moveBar(leaveBar(), action === "left" ? -1 : 1);
        showFocus(false);
      } else if (vertical) {
        showFocus(stepZone(vertical) !== "text");
      } else if (action === "choose") {
        if (leaving) runItem(leaving.id);
      } else if (action === "back") menuBack();
      else if (action === "close") closeMenu();
      return;
    }
    const at = nav.focusIndex(shown.items);
    const item = at >= 0 ? shown.items[at] : null;
    if (vertical) {
      // Past the first row to the tabs, past the last to the leaving bar, and round.
      const focused = () => (nav.zone === "rows" ? shown!.items[Math.max(0, nav.focusIndex(shown!.items))]?.id : null);
      const before = nav.page === "house" ? focused() : null;
      const zone = stepZone(vertical);
      const after = nav.page === "house" ? focused() : null;
      bind.note = "";
      if (nav.page === "house" && before !== after) leaveTweak(() => showFocus(true));
      else showFocus(zone !== "text");
    } else if ((action === "left" || action === "right") && item && item.kind === "bind") {
      // Along the row: its keys, then its controller button.
      const cells = item.cells ?? [];
      const next = cells[Math.min(cells.length - 1, Math.max(0, focusedCell(item) + (action === "left" ? -1 : 1)))];
      if (next) {
        bind.column = next.column;
        bind.slot = next.slot;
      }
      bind.note = "";
      showFocus(false);
    } else if (action === "clear") {
      if (item && item.kind === "bind") clearCell(item);
    } else if (action === "left" || action === "right") {
      if (item && item.kind === "choice") {
        const next = stepChoice(item, action === "left" ? -1 : 1, false);
        if (next !== item.value) {
          changeSetting(item.id, next);
          renderMenu();
        }
      }
    } else if (action === "choose") {
      if (item) chooseItem(item);
    } else if (action === "back") {
      bind.note = "";
      menuBack();
    } else if (action === "close") closeMenu();
  }
  // Mouse and touch: a row is chosen by clicking it, a setting stepped by its arrows; pointing
  // at a row gives it the focus. A click outside the menu closes it.
  card.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    setDevice("pointer");
    const act = target.closest("[data-act]") as HTMLElement | null;
    if (act) {
      if (act.dataset.act === "back") menuBack();
      else closeMenu();
      return;
    }
    const tab = target.closest("[data-section]") as HTMLElement | null;
    if (tab) {
      toSection(tab.dataset.section!, true);
      return;
    }
    const leave = target.closest("[data-leave]") as HTMLElement | null;
    if (leave && shown) {
      const id = leave.dataset.leave!;
      const go = () => {
        nav.zone = "bar";
        nav.barFocus = id;
        runItem(id);
      };
      if (nav.page === "house" && nav.zone === "rows") leaveTweak(go);
      else go();
      return;
    }
    // A drawing under a choice row: a click on one of its parts sets the row to that part's value.
    const pick = target.closest("[data-pick]") as HTMLElement | null;
    const figure = pick?.closest(".sfp-figure") as HTMLElement | null;
    if (pick && figure && shown) {
      const item = shown.items[Number(figure.dataset.for)];
      if (item && item.kind === "choice" && !item.disabled) {
        nav.zone = "rows";
        nav.setFocus(item.id);
        if (pick.dataset.pick !== item.value) changeSetting(item.id, pick.dataset.pick!);
        renderMenu();
      }
      return;
    }
    const row = target.closest(".sfp-item") as HTMLElement | null;
    if (!row || !shown) return;
    nav.zone = "rows";
    const item = shown.items[Number(row.dataset.index)];
    if (!item || item.disabled) return;
    const before = shown.items[Math.max(0, nav.focusIndex(shown.items))]?.id;
    const followRow = () => {
      nav.setFocus(item.id);
      if (nav.page === "house" && item.kind === "choice" && (!tweakArrived || tweakArrived.key !== item.id))
        tweakArrived = { key: item.id, value: item.value ?? "off" };
      if (item.kind === "bind") {
        const cellEl = target.closest("[data-cell]") as HTMLElement | null;
        activateCell(item, cellEl ? Number(cellEl.dataset.cell) : focusedCell(item));
        return;
      }
      const arrow = target.closest("[data-step]") as HTMLElement | null;
      if (arrow && item.kind === "choice") {
        const next = stepChoice(item, Number(arrow.dataset.step), false);
        if (next !== item.value) changeSetting(item.id, next);
        renderMenu();
      } else chooseItem(item);
    };
    if (nav.page === "house" && before !== item.id) leaveTweak(followRow);
    else followRow();
  });
  card.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse" || !shown) return;
    const row = (e.target as HTMLElement).closest(".sfp-item") as HTMLElement | null;
    if (!row) return;
    const item = shown.items[Number(row.dataset.index)];
    if (!item || item.disabled || nav.focusIndex(shown.items) === Number(row.dataset.index) || input.rebinding) return;
    const follow = () => {
      nav.setFocus(item.id);
      nav.zone = "rows";
      showFocus(false);
    };
    if (nav.page === "house") leaveTweak(follow);
    else follow();
  });
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeMenu();
  });
  /** The confirm page's "yes": does what was asked. */
  const confirmYes = () => {
    if (!asking) return;
    const run = asking.run;
    asking = null;
    run();
  };
  return {
    ask,
    askInGame,
    /** True while a question is open. */
    isAsking: () => asking !== null,
    confirmYes,
    renderMenu,
    openMenu,
    closeMenu,
    menuBack,
    setDevice,
    menuInput,
    changeSetting,
    bind,
    endCapture,
    captureKey,
    capturePad,
  };
}
