// The game list on the page: the one list of the app and of the PC server. gamelist.ts decides
// everything; this draws it and hands it the keys, the controller, the mouse and the fingers.
// Browser only.
//
// Only the rows in view exist, however many games there are: a move repaints the row the mark left
// and the row it reached. The letters are the menu's: at least 2 mm high on a screen in the hands.

import type { Level } from "../games/levels.ts";
import { padButtonLabel } from "../player/keymap.ts";
import { QUIT_APP_CONFIRM, quitAction, tabKeys } from "../player/menu.ts";
import { FOOT_STYLE, footHtml, rowControls, watchHands } from "./foot.ts";
import { CATEGORY_KEY, GameList, LETTER_LINES, PAD_ACTIONS, SORTS, SORT_KEY, keyAction, letterKey, letterOf } from "./gamelist.ts";
import type { Action, Category, ListEntry } from "./gamelist.ts";
import { ask, askQuit, dialogOf, esc, onMove, setNavAgain, takeInput } from "./nav.ts";
import type { NavState, PadPress } from "./nav.ts";
import { PLAYED_AT_KEY, parsePlayed } from "./timeplayed.ts";

/** A row of the list's menu; "sort" stands for the list's own row. */
export type MenuRow = { label: string; detail?: string; run: () => void } | "sort";

export interface ListPage {
  /** The games, in title order. */
  entries: ListEntry[];
  /** The game played last. */
  last: string | null;
  /** Taking a game out: its word, and the questions it asks (each through `asked`, so the foot follows them). */
  dropWord: (entry: ListEntry) => string;
  drop: (entry: ListEntry, asked: typeof ask) => Promise<void>;
  /** The menu's rows. Quit app and the way back are the list's own. */
  menu: (asked: typeof ask) => MenuRow[];
  /** The page that adds games, also a button in a PC window. */
  add?: () => void;
  /** Waited for as a game is started, before the page is left: the id to start it by. */
  leaving?: (id: string) => Promise<string>;
}

export interface MountedList {
  /** Shows the list again after a change, in the same category and place. */
  update(entries: ListEntry[]): void;
  /** Shows what became known of the games meanwhile, without moving the list under the player. */
  refresh(entries: ListEntry[]): void;
  /** A plain line under the games; "" for none. */
  say(line: string): void;
}

const LEVEL_CLASS: Record<Level, string> = { Enhanced: "gl-e", Supported: "gl-s", Preliminary: "gl-p" };
const SEARCH_ICON = `<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M12.5 12.5l5 5"/></svg>`;
const MENU_ICON = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 5h16M2 10h16M2 15h16"/></svg>`;
const CLOSE_ICON = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16"/></svg>`;
/** A row's height in letters: nine rows on the Retroid Pocket Duo's top screen. */
const ROW_EM = 2.15;

const twoColumns = (on: string) => `
  ${on} .gl-row { grid-template-columns: minmax(0, 1fr) 6em; }
  ${on} .gl-g, ${on} .gl-h, ${on} .gl-t > i { display: none; }
  ${on} .gl-l { grid-column: 2; }
  ${on} .gl-row .gl-t, ${on} .gl-row.gl-notag .gl-t { grid-column: 1; }
  ${on} .gl-row.gl-bare .gl-t { grid-column: 1 / 3; }`;

export const LIST_STYLE = `${FOOT_STYLE}
.gl, .gl * { box-sizing: border-box; }
.gl { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: #05070c; color: #e6e9f0; font: 18px/1.3 system-ui, "Segoe UI", Roboto, sans-serif; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.gl [hidden] { display: none !important; }
.gl button { all: unset; box-sizing: border-box; cursor: pointer; }
.gl-top { flex: none; height: 2.45em; display: flex; align-items: center; gap: .3em; padding: 0 .6em; border-bottom: 1px solid #2a3040; }
.gl-tabs { display: flex; align-items: center; gap: .2em; min-width: 0; overflow-x: auto; scrollbar-width: none; }
.gl-tab { flex: none; padding: .25em .6em .1em; border-radius: 9px 9px 0 0; border-bottom: 3px solid transparent; font-weight: 600; color: #fff; white-space: nowrap; cursor: pointer; }
.gl-tab b { font-weight: 400; margin-left: .3em; color: #bbc9e0; font-variant-numeric: tabular-nums; }
.gl-tab.gl-is { background: #191f2b; border-bottom-color: #f2c976; }
.gl-tab.gl-is b { color: #f2c976; }
.gl-gap { flex: 1; }
.gl-box, .gl button.gl-said { min-width: 0; height: 1.85em; padding: 0 .7em; border-radius: 8px; border: 1px solid #3a4154; background: #1b1f2a; color: #fff; font: inherit; }
.gl-box { flex: 0 1 17em; outline: none; user-select: text; -webkit-user-select: text; }
.gl-box::placeholder { color: #b9c0cf; }
.gl-box::-webkit-search-cancel-button { display: none; }
.gl-box:focus, .gl button.gl-said { border-color: #93baff; box-shadow: inset 0 0 0 1px #93baff; }
.gl button.gl-said { flex: 0 1 25em; display: flex; align-items: center; font-weight: 600; white-space: pre; overflow: hidden; }
.gl-said i { flex: none; width: 2px; height: 1.2em; margin-left: 2px; background: #e8c170; }
.gl-count { flex: none; margin-left: .7em; white-space: nowrap; font-variant-numeric: tabular-nums; }
.gl button.gl-tool { flex: none; width: 2.2em; height: 1.8em; display: grid; place-items: center; border: 1px solid #3a4154; border-radius: 8px; background: #1b1f2a; }
.gl button.gl-word { width: auto; padding: 0 .8em; font-weight: 600; color: #fff; white-space: nowrap; }
.gl-tool svg { width: 1.15em; height: 1.15em; fill: none; stroke: #fff; stroke-width: 2.2; stroke-linecap: round; }
.gl-mid { flex: 1; min-height: 0; display: flex; }
.gl-scroll { flex: 1; min-width: 0; overflow-x: hidden; overflow-y: scroll; outline: none; overscroll-behavior: contain; }
.gl-scroll::-webkit-scrollbar { width: 5px; }
.gl-scroll::-webkit-scrollbar-track { background: #1b1f2a; }
.gl-scroll::-webkit-scrollbar-thumb { background: #8f97a8; border-radius: 3px; }
.gl-space { position: relative; margin: 0 .3em; }
.gl-row { position: absolute; left: 0; right: 0; top: 0; height: var(--row); padding: 0 .65em; display: grid; grid-template-columns: minmax(0, 1fr) var(--tag) 6em 3.4em; column-gap: .6em; align-items: center; border: 2px solid transparent; border-radius: 8px; color: #fff; text-decoration: none; white-space: nowrap; cursor: pointer; }
.gl-row > span { grid-row: 1; overflow: hidden; text-overflow: ellipsis; }
.gl-row .gl-t { grid-column: 1; display: flex; }
.gl-t > span { flex: none; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.gl-t > i { flex: 1 1 0; min-width: 0; margin-left: .8em; font-style: normal; color: #bbc9e0; overflow: hidden; text-overflow: ellipsis; }
.gl-row.gl-notag .gl-t { grid-column: 1 / 3; }
.gl-row.gl-bare .gl-t { grid-column: 1 / 4; }
.gl-g { grid-column: 2; color: #9cc8ff; }
.gl-l { grid-column: 3; font-weight: 600; }
.gl-h { grid-column: 4; text-align: right; color: #bbc9e0; font-variant-numeric: tabular-nums; }
.gl-e { color: #f2c976; }
.gl-s { color: #8fd3a0; }
.gl-p { color: #cdb8f5; }
.gl-row.gl-hid { border: 2px dashed #929caf; }
.gl-row.gl-is { background: #25385a; border-color: #93baff; }
.gl-row.gl-is .gl-t > span { font-weight: 600; }
.gl-row.gl-is .gl-t > i, .gl-row.gl-is .gl-h { color: #fff; }
.gl-none { flex: 1; margin: 1em; align-self: center; text-align: center; }
.gl-line { flex: none; height: 1.6em; padding: 0 .95em; line-height: 1.6em; white-space: nowrap; overflow: hidden; color: #d5d9e2; }
/* A search by controller: the letters at the left, the games found at the right. */
.gl-block { flex: 0 0 51%; padding: .6em .5em 0 .6em; border-right: 1px solid #2a3040; overflow: hidden; }
.gl-keys { display: grid; grid-template-columns: repeat(10, minmax(0, 1fr)); gap: .2em .1em; max-width: 26em; }
.gl button.gl-key { height: 1.9em; display: grid; place-items: center; border: 1px solid #3a4154; border-radius: 7px; background: #1b1f2a; color: #fff; font-weight: 600; }
.gl button.gl-two { grid-column: span 2; }
.gl button.gl-key.gl-is { background: #25385a; border-color: #93baff; box-shadow: inset 0 0 0 1px #93baff; }
.gl-block p { margin: 1em 0 0; }
/* The letters down the side of a PC window. */
.gl-strip { flex: none; width: 2.6em; padding: .2em 0; display: flex; flex-direction: column; align-items: stretch; font-size: .85em; font-weight: 600; }
.gl-strip button { flex: 1 1 0; min-height: 0; display: grid; place-items: center; border-radius: 5px; line-height: 1; }
.gl-strip button.gl-off { color: #929caf; cursor: default; }
.gl-strip button.gl-is { background: #25385a; color: #f2c976; }
@media (hover: hover) {
  .gl-tab:not(.gl-is):hover, .gl-row:not(.gl-is):hover, .gl button.gl-tool:hover,
  .gl button.gl-key:not(.gl-is):hover, .gl-strip button:not(.gl-off, .gl-is):hover { background: #1b273c; }
}
.gl button:focus-visible, .gl-row:focus-visible { outline: 2px solid #93baff; outline-offset: -2px; }
@media (min-width: 1180px) { .gl-pc .gl-row { grid-template-columns: minmax(0, 34em) minmax(var(--tag), 14.4em) 6.2em minmax(3.4em, 10em); } }
@media (max-width: 1100px) { .gl-pc [data-do="sort"], .gl-pc [data-do="add"] { display: none !important; } }
/* Name and level alone: beside the block of letters, and in a narrow window (a phone held upright). */
${twoColumns(".gl-withblock")}
@media (max-width: 560px) {${twoColumns(".gl")} }
`;

function stored(key: string, value?: string): string | null {
  try {
    if (value !== undefined) localStorage.setItem(key, value);
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** An element of the list; `act` is what a click on it asks for (data-do). */
function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls: string,
  parent?: HTMLElement,
  act = "",
  html = "",
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (act) e.dataset.do = act;
  if (tag === "button") e.tabIndex = -1;
  if (html) e.innerHTML = html;
  parent?.appendChild(e);
  return e;
}

/** Shows the list on the page. The page needs LIST_STYLE. */
export function mountGameList(host: HTMLElement, o: ListPage): MountedList {
  const hands = watchHands(() => paint());
  /** With a mouse the box to type in, the letters down the side and the buttons stand open. */
  const pc = hands.pc;
  const playedAt = parsePlayed(stored(PLAYED_AT_KEY));
  const list = new GameList({
    entries: o.entries,
    last: o.last,
    category: stored(CATEGORY_KEY),
    sort: stored(SORT_KEY),
    playedAt,
    keep: (key, value) => void stored(key, value),
    dropWord: o.dropWord,
  });

  host.innerHTML = "";
  const root = el("div", pc ? "gl gl-pc" : "gl", host);
  const top = el("header", "gl-top", root);
  const left = el("kbd", "", top);
  const tabs = el("div", "gl-tabs", top);
  const right = el("kbd", "", top);
  const said = el("button", "gl-said", top, "say");
  const box = el("input", "gl-box", top);
  Object.assign(box, { type: "search", placeholder: "Type a name", autocomplete: "off", spellcheck: false, enterKeyHint: "search" });
  box.setAttribute("aria-label", "Search by name");
  const count = el("span", "gl-count", top);
  el("span", "gl-gap", top);
  const sortButton = el("button", "gl-tool gl-word", top, "sort");
  const addButton = el("button", "gl-tool gl-word", top, "add", "Add games");
  const searchButton = el("button", "gl-tool", top, "search", SEARCH_ICON);
  searchButton.setAttribute("aria-label", "Search");
  const closeButton = el("button", "gl-tool", top, "close", CLOSE_ICON);
  closeButton.setAttribute("aria-label", "Close the search");
  const menuButton = el("button", pc ? "gl-tool gl-word" : "gl-tool", top, "menu", pc ? "Menu" : MENU_ICON);
  menuButton.setAttribute("aria-label", "Menu");
  const mid = el("main", "gl-mid", root);
  const block = el("div", "gl-block", mid);
  const keys = el("div", "gl-keys", block);
  const keyButtons: { key: string; button: HTMLElement }[] = [];
  LETTER_LINES.forEach((_, line) => {
    for (let column = 0; column < 10; column++) {
      const key = letterKey(line, column);
      if (key === keyButtons.at(-1)?.key) continue; // the second half of a wide key
      const button = el("button", key.length > 1 ? "gl-key gl-two" : "gl-key", keys, "key", key);
      button.dataset.key = key;
      keyButtons.push({ key, button });
    }
  });
  el("p", "", block, "", "Search includes all categories.");
  const none = el("p", "gl-none", mid);
  const scroll = el("div", "gl-scroll", mid);
  scroll.tabIndex = 0;
  const space = el("div", "gl-space", scroll);
  const strip = el("nav", "gl-strip", mid);
  const stripButtons = [..."#ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map((letter) => {
    const button = el("button", "", strip, "letter", letter);
    button.dataset.letter = letter;
    return button;
  });
  const line = el("div", "gl-line", root);
  line.hidden = true;
  const foot = el("footer", "gl-foot", root);

  /** A question of the list's is open: the foot names what works on it. */
  let asking = false;
  let question: NavState | null = null;
  onMove((now) => {
    question = now;
    if (asking) paint();
  });

  // The rows in view. A row's place in the pool is its number modulo the pool's size, so scrolling fills only what comes in.
  interface Slot {
    row: HTMLAnchorElement;
    i: number;
    rows: ListEntry[] | null;
  }
  const pool: Slot[] = [];
  let rowHeight = 40;
  let marked = -1;
  let topNow = 0;
  /** Where the list is gliding to; null when it stands still. */
  let glide: number | null = null;

  const markRow = (slot: Slot | undefined) => slot?.row.classList.toggle("gl-is", slot.i === list.at && list.mode !== "letters");
  const slotOf = (i: number): Slot | undefined => {
    const slot = pool[i % pool.length];
    return slot?.i === i ? slot : undefined;
  };
  const fillRow = (slot: Slot, i: number) => {
    const e = list.rows[i];
    slot.i = i;
    slot.rows = list.rows;
    slot.row.hidden = !e;
    if (!e) return;
    slot.row.dataset.i = String(i);
    slot.row.title = e.note ? `${e.title} · ${e.note}` : e.title;
    slot.row.href = `/?play=${encodeURIComponent(e.id)}`;
    slot.row.style.transform = `translateY(${i * rowHeight}px)`;
    slot.row.className = `gl-row${e.tag ? "" : e.level ? " gl-notag" : " gl-bare"}${e.hidden ? " gl-hid" : ""}`;
    const part = (cls: string, text: string) => (text ? `<span class="${cls}">${esc(text)}</span>` : "");
    slot.row.innerHTML = `<span class="gl-t"><span>${esc(e.title)}</span>${e.note ? `<i>${esc(e.note)}</i>` : ""}</span>${part("gl-g", e.tag)}${e.level ? part(`gl-l ${LEVEL_CLASS[e.level]}`, e.level) : ""}${part("gl-h", e.time)}`;
    markRow(slot);
  };
  const drawRows = () => {
    const first = Math.max(0, Math.floor(topNow / rowHeight));
    for (let i = first; i < first + pool.length; i++) {
      const slot = pool[i % pool.length];
      if (slot.i !== i || slot.rows !== list.rows) fillRow(slot, i);
    }
  };
  const scrollTo = (to: number) => {
    topNow = to;
    scroll.scrollTop = to;
    drawRows();
  };
  /**
   * Brings the mark into view with a row to spare. A near one glides there, so a direction that is
   * held does not jump; a far one (a letter, a search) stands a third of the way down, with what follows it in view.
   */
  const showMark = (glides: boolean) => {
    const h = list.page * rowHeight;
    const spare = list.page > 3 ? rowHeight : 0;
    const y = list.at * rowHeight;
    const within = (to: number) => Math.min(Math.max(0, list.rows.length * rowHeight - h), Math.max(0, to));
    const near = within(Math.max(y + rowHeight + spare - h, Math.min(glide ?? topNow, y - spare)));
    const close = Math.abs(near - topNow) <= 3 * rowHeight;
    glide = null;
    if (Math.abs(near - topNow) < 1) return;
    if (close && glides) glide = near;
    else scrollTo(close ? near : within(y - Math.floor(list.page / 3) * rowHeight));
  };
  const frame = () => {
    if (glide === null) return;
    const to = Math.abs(glide - topNow) < 1 ? glide : topNow + (glide - topNow) * 0.35;
    if (to === glide) glide = null;
    scrollTo(to);
  };
  /** Sizes the rows so that a whole number of them fills the height. */
  const measure = () => {
    const letters = Number.parseFloat(getComputedStyle(mid).fontSize) || 18;
    const h = mid.clientHeight || 1;
    list.page = Math.max(1, Math.round(h / (letters * ROW_EM)));
    rowHeight = h / list.page;
    space.style.setProperty("--row", `${rowHeight}px`);
    while (pool.length < list.page + 2) pool.push({ row: el("a", "gl-row", space), i: -1, rows: null });
    for (const slot of pool.splice(list.page + 2)) slot.row.remove();
    for (const slot of pool) slot.rows = null;
    drawn = null;
  };

  const shown = new Map<HTMLElement, string>();
  const setHtml = (e: HTMLElement, html: string) => {
    if (shown.get(e) === html) return;
    shown.set(e, html);
    e.innerHTML = html;
  };
  let drawn: { rows: ListEntry[]; mode: string } | null = null;
  /** What changes with the rows or with where the presses go. */
  const paintPage = (still: boolean) => {
    const finding = list.mode !== "list";
    const withBlock = list.mode === "letters" || list.mode === "found";
    root.classList.toggle("gl-withblock", withBlock);
    block.hidden = said.hidden = !withBlock;
    box.hidden = withBlock || (!pc && !finding);
    tabs.hidden = finding && (withBlock || !pc);
    count.hidden = closeButton.hidden = !finding;
    sortButton.hidden = !pc || finding;
    addButton.hidden = !pc || finding || !o.add;
    searchButton.hidden = pc || finding;
    menuButton.hidden = finding && !pc;
    setHtml(
      tabs,
      list
        .categories()
        .map(({ name, count }) => {
          const on = !finding && name === list.category ? " gl-is" : "";
          return `<div class="gl-tab${on}" data-do="tab" data-tab="${name}">${name}<b>${count.toLocaleString("en")}</b></div>`;
        })
        .join(""),
    );
    count.textContent = `${list.rows.length.toLocaleString("en")} of ${list.entries.length.toLocaleString("en")} games`;
    setHtml(said, `<span>${esc(list.query.toUpperCase())}</span><i></i>`);
    if (box.value !== list.query) box.value = list.query;
    setHtml(sortButton, `Sort: ${SORTS[list.sort]}`);
    const tag = list.entries.reduce((most, e) => Math.max(most, e.tag.length), 0);
    space.style.setProperty("--tag", tag ? `${(tag * 0.5 + 0.4).toFixed(1)}em` : "0px");
    space.style.height = `${list.rows.length * rowHeight}px`;
    scroll.hidden = !list.rows.length;
    none.hidden = list.rows.length > 0;
    none.textContent = finding ? "No matches. Try part of the name." : o.add ? "Choose Add games to get started." : "No games to show.";
    strip.hidden = !pc || finding || list.sort !== "title";
    const letters = list.letters();
    for (const b of stripButtons) b.classList.toggle("gl-off", !letters.includes(b.dataset.letter!));
    if (!still) showMark(false);
    drawRows();
    for (const slot of pool) markRow(slot);
  };
  /** Brings the page in line with the list. A plain move touches two rows. */
  const paint = (glides = false, still = false) => {
    if (drawn?.rows !== list.rows || drawn.mode !== list.mode) {
      drawn = { rows: list.rows, mode: list.mode };
      paintPage(still);
    } else if (marked !== list.at) {
      showMark(glides);
      markRow(slotOf(marked));
      markRow(slotOf(list.at));
    }
    marked = list.at;
    if (!block.hidden) {
      const at = letterKey(list.key.line, list.key.column);
      for (const { key, button } of keyButtons) button.classList.toggle("gl-is", list.mode === "letters" && key === at);
    }
    if (!strip.hidden) {
      const here = list.marked() ? letterOf(list.marked()!.title) : "";
      for (const b of stripButtons) b.classList.toggle("gl-is", b.dataset.letter === here);
    }
    const now = hands.device();
    const ends = now === "pad" && !tabs.hidden && list.categories().length > 1 ? tabKeys("pad") : null;
    left.hidden = right.hidden = !ends;
    left.textContent = ends?.[0] ?? "";
    right.textContent = ends?.[1] ?? "";
    foot.classList.toggle("gl-words", now !== "pad");
    const controls = asking ? (question ? rowControls(now, question) : []) : list.foot(now);
    setHtml(foot, footHtml(controls));
  };

  /** A question over the list: while it is open the foot names its controls. */
  const asked: typeof ask = async (dialog, start, more) => {
    asking = true;
    question = null;
    const answer = await ask(dialog, start, more);
    asking = false;
    paint();
    return answer;
  };

  const go = async (e: ListEntry, href?: string) => {
    const id = (await o.leaving?.(e.id)) ?? e.id;
    stored(PLAYED_AT_KEY, JSON.stringify({ ...parsePlayed(stored(PLAYED_AT_KEY)), [id]: Date.now() }));
    location.href = href ?? `/?play=${encodeURIComponent(id)}`;
  };
  const row = (value: string | number, label: string, detail = "") =>
    `<li><button class="psc-item" value="${value}"><span class="t">${esc(label)}</span>${detail ? ` <span class="n">${esc(detail)}</span>` : ""}</button></li>`;
  const play = async (e: ListEntry) => {
    const copies = e.copies ?? [];
    if (copies.length < 2) return go(e);
    const which = await asked(
      dialogOf(
        `<form method="dialog"><h2>Choose a copy of ${esc(e.title)}</h2><ul>${copies.map((c, i) => row(i, c.label)).join("")}${row("", "Back")}</ul></form>`,
      ),
    );
    if (which !== "") go(e, copies[Number(which)].href);
  };
  const flipSort = () => {
    list.setSort(list.sort === "title" ? "recent" : "title");
    paint();
  };
  const openMenu = async () => {
    const rows = o.menu(asked);
    const other = SORTS[list.sort === "title" ? "recent" : "title"];
    const way = { pad: `${padButtonLabel(8)} with ${padButtonLabel(9)}`, keys: "Esc", touch: "the button with three lines" }[
      hands.device()
    ];
    const menu = dialogOf(
      `<form method="dialog"><h2>Menu</h2><ul>${rows
        .map((r, i) => (r === "sort" ? row(i, `Sort: ${SORTS[list.sort]}`, `Change to ${other}`) : row(i, r.label, r.detail)))
        .join("")}${quitAction() ? row("quit", QUIT_APP_CONFIRM.yes) : ""}${row("", "Back")}</ul>
<p>In a game: ${way}, then Change game, comes back here.</p></form>`,
    );
    const chosen = await asked(menu, 0, { select: () => menu.close("") });
    if (chosen === "quit") await askQuit(asked);
    else if (chosen !== "") {
      const r = rows[Number(chosen)];
      if (r === "sort") flipSort();
      else r.run();
    }
  };

  const act = (action: Action, again: boolean) => {
    // After a scroll by finger or wheel the mark may be out of sight: the first press brings it to what is on the screen.
    if ((action === "up" || action === "down") && list.mode !== "letters" && glide === null && list.rows.length) {
      const first = Math.ceil(topNow / rowHeight - 0.05);
      const near = Math.max(first, Math.min(first + list.page - 1, list.at));
      if (near !== list.at) {
        list.at = near;
        paint();
        return;
      }
    }
    const effect = list.press(action, again);
    paint(true);
    if (list.mode !== "typing" && !pc) box.blur(); // the system's keyboard goes with the search it was for
    if (effect === "menu") void openMenu();
    else if (effect && "play" in effect) void play(effect.play);
    else if (effect) void o.drop(effect.drop, asked);
  };
  /** The search typed on a keyboard: for a finger's own tap on the box the system's comes up. */
  const type = () => {
    list.find(list.query);
    paint();
    box.focus();
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
    const inBox = e.target === box;
    // Enter on the system's own keyboard puts the keyboard away; the games found stay.
    if (inBox && e.key === "Enter" && !pc) {
      e.preventDefault();
      box.blur();
      return;
    }
    const action = keyAction(e.key, list.mode);
    if (action) {
      e.preventDefault();
      act(action, e.repeat);
    } else if (!inBox && (e.key.length === 1 || (e.key === "Backspace" && list.mode !== "list"))) type(); // the key itself then goes into the box
  };
  const onPress = (press: PadPress, again: boolean) => {
    const action = PAD_ACTIONS[list.mode][press];
    // Only moving repeats while a button is held.
    if (action && (!again || /^(up|down|left|right|prevLetter|nextLetter)$/.test(action))) act(action, again);
  };

  box.addEventListener("input", () => {
    if (box.value === "" && pc) list.close();
    else list.find(box.value);
    paint();
  });
  root.addEventListener("pointerdown", (e) => hands.uses(e.pointerType === "mouse" ? "keys" : "touch"));
  /** The game under a click or a long press, which takes the mark. */
  const gameAt = (e: Event): ListEntry | null => {
    const at = (e.target as HTMLElement).closest<HTMLElement>(".gl-row");
    if (!at) return null;
    e.preventDefault();
    list.at = Number(at.dataset.i);
    paint();
    return list.marked();
  };
  root.addEventListener("click", (e) => {
    const game = gameAt(e);
    if (game) {
      void play(game);
      return;
    }
    const button = (e.target as HTMLElement).closest<HTMLElement>("[data-do]");
    const what = button?.dataset.do;
    if (what === "tab") list.setCategory(button!.dataset.tab as Category);
    else if (what === "key") list.typeKey(button!.dataset.key!);
    else if (what === "letter") list.toLetter(button!.dataset.letter!);
    else if (what === "close") list.close();
    else if (what === "search" || what === "say") type();
    else if (what === "sort") flipSort();
    else if (what === "menu") void openMenu();
    else if (what === "add") o.add?.();
    else return;
    paint();
  });
  // A right click, and a long press on a touch screen, ask about the game under them.
  root.addEventListener("contextmenu", (e) => {
    const game = gameAt(e);
    if (game) void o.drop(game, asked);
  });
  // The mark follows a mouse that moves; a still one under a moving list does not take it.
  root.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse" || (!e.movementX && !e.movementY) || list.mode === "letters") return;
    const at = (e.target as HTMLElement).closest<HTMLElement>(".gl-row");
    if (!at || Number(at.dataset.i) === list.at) return;
    const was = list.at;
    list.at = marked = Number(at.dataset.i); // `marked` too: the list does not scroll to it
    markRow(slotOf(was));
    markRow(slotOf(list.at));
    paint();
  });
  scroll.addEventListener("scroll", () => {
    if (glide !== null) return;
    topNow = scroll.scrollTop;
    drawRows();
  });
  for (const own of ["wheel", "touchstart"]) scroll.addEventListener(own, () => (glide = null), { passive: true });
  addEventListener("resize", () => {
    if (!root.isConnected) return;
    measure();
    paint();
  });

  const input = () => takeInput(onKey, onPress, frame);
  setNavAgain(input);
  measure();
  paint();
  input();
  scroll.focus({ preventScroll: true });
  return {
    update(entries) {
      list.setEntries(entries);
      paint();
    },
    refresh(entries) {
      const rows = list.rows.length;
      list.setEntries(entries);
      paint(false, list.rows.length === rows);
    },
    say(words) {
      line.textContent = words;
      if (line.hidden === !words) return;
      line.hidden = !words;
      // A row more or less: the same game stays at the top, and a marked one that was in view stays in view.
      const top = Math.round(topNow / rowHeight);
      const seen = list.at >= top && list.at < top + list.page;
      measure();
      scrollTo(top * rowHeight);
      paint(false, !seen);
    },
  };
}
