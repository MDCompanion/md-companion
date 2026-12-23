// The panels every game gets on the panel page, beside its own:
// the save states and the Tweaks. Browser only; what they decide is in remote.ts, tested in
// Node. Sizes in layout units (panelpage.ts): text 3.8 at the least, buttons 9.5,
// a list that pages with large buttons rather than scrolling. Buttons are made once and read the
// state drawn last; a touch acts on release (click).
//
// They draw from the game page's latest `game` message, not from the game's views, and send
// commands through `KitLink.send` (the panel page adds the session it follows).

import type { PagePanel, PanelSize } from "../companion-kit/src/pagepanels.ts";
import type { Command, GameMessage, SlotInfo, TweakInfo } from "./panelchannel.ts";
import { choiceLabel, nextChoice, pageOf, shelfOrder, whenSaved } from "./remote.ts";
import { gallerySlots, SLOT_COUNT } from "../player/states.ts";
import { panelTabPreferences, type OptionalPanel } from "./paneltabprefs.ts";

export interface KitLink {
  /** The followed game page's latest state, or null before one is heard. */
  state(): GameMessage | null;
  /** Sends a command to the followed game page. */
  send(command: Command): void;
  /** The last result from it, with when it came (Date.now()). */
  said(): { text: string; ok: boolean; at: number } | null;
  /** A slot's small picture as an address an <img> can show, or null; read from the shared storage. */
  picture(game: string, slot: SlotInfo): Promise<string | null>;
  /** Asks for the panel on show to be drawn again (a picture has arrived). */
  redraw(): void;
}

/** How long a result stays in a panel's line. */
const SAID_MS = 6000;

export const KIT_STYLE = `
  .kit { display: flex; flex-direction: column; height: 100%; gap: calc(var(--mm) * 1.2); }
  .kit button { min-height: calc(var(--mm) * 9.5); border: 1px solid #2c3344; border-radius: calc(var(--mm) * 1.4); background: #171c26; color: #dfe4ec; font: inherit; cursor: pointer; padding: 0 calc(var(--mm) * 1.6); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .kit button:disabled { color: #636b7e; border-color: #222836; cursor: default; }
  .kit button.go { border-color: #6aa3ff; background: #192a44; color: #fff; }
  .kit .bar { flex: none; display: flex; gap: calc(var(--mm) * 1.2); }
  .kit .bar .grow { flex: 1; }
  .kit .tab-choice { align-self: flex-end; flex: none; display: inline-flex; align-items: center; gap: calc(var(--mm) * 1.4); }
  .kit .tab-choice::before { content: ""; box-sizing: border-box; width: calc(var(--mm) * 3.6); height: calc(var(--mm) * 3.6); border: 1px solid currentColor; }
  .kit .tab-choice[aria-checked="true"]::before { background: currentColor; box-shadow: inset 0 0 0 calc(var(--mm) * 0.7) var(--gs-back, #171c26); }
  .kit .line { flex: none; font-size: calc(var(--mm) * 3.8); line-height: calc(var(--mm) * 4.8); height: calc(var(--mm) * 4.8); color: #8c96ab; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .kit .line.bad { color: #e0a070; }
  .kit .grid { flex: 1; min-height: 0; display: grid; gap: calc(var(--mm) * 1); align-content: start; }
  .kit [hidden] { display: none !important; }
  .kit .slot { display: flex; align-items: center; gap: calc(var(--mm) * 1.4); text-align: left; padding: 0 calc(var(--mm) * 1) 0 0; height: calc(var(--mm) * 10); min-height: 0; }
  .kit .slot img, .kit .slot i { flex: none; height: calc(var(--mm) * 9); width: calc(var(--mm) * 12.8); object-fit: contain; image-rendering: pixelated; border-radius: calc(var(--mm) * 1); background: #0b0d12; margin-left: calc(var(--mm) * 0.5); }
  .kit .slot span { display: flex; flex-direction: column; min-width: 0; font-size: calc(var(--mm) * 3.8); line-height: calc(var(--mm) * 4.5); }
  .kit .slot span b { font-weight: 600; color: #f3f6fc; }
  .kit .grid .slot { height: calc(var(--mm) * var(--cell, 10)); }
  .kit .grid .slot img, .kit .grid .slot i { height: calc(var(--mm) * (var(--cell, 10) - 1)); width: calc(var(--mm) * (var(--cell, 10) - 1) * 1.42); max-width: 45%; }
  .kit .grid .slot span { overflow: hidden; max-height: 100%; }
  .kit .grid .slot.empty { justify-content: center; }
  .kit .grid .slot.empty > span { align-items:center; }
  .kit .grid.roomy { grid-template-rows: repeat(var(--rows), minmax(0, 1fr)) auto; }
  .kit .grid.roomy .slot { height: auto; flex-direction:column; justify-content:center; padding: calc(var(--mm) * 0.8); gap: calc(var(--mm) * 0.6); }
  .kit .grid.roomy .slot img { flex: 1 1 0; min-height:0; width:100%; max-width:100%; margin:0; background:transparent; }
  .kit .grid.roomy .slot > span { flex:none; align-items:center; max-width:100%; }
  .kit .grid.roomy .slot.empty { grid-column: 1 / -1; min-height: calc(var(--mm) * 12); }
  .kit .grid.roomy .slot.empty > span { flex-direction: row; gap: 1em; }
  .kit .slot.current > span:first-child { margin-left: calc(var(--mm) * 1.4); }
  .kit .slot.current { border: 1px solid #2c3344; border-radius: calc(var(--mm) * 1.4); background: #121620; }
  .kit .ask { flex: 1; display: flex; flex-direction: column; gap: calc(var(--mm) * 2); justify-content: center; }
  .kit .ask p { margin: 0; }
  .kit .ask .bar button { flex: 1; }
  .kit .tweak { display: flex; align-items: center; gap: calc(var(--mm) * 2); height: calc(var(--mm) * 10.5); }
  .kit .tweak span { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .kit .tweak button { flex: none; min-width: calc(var(--mm) * 28); max-width: 55%; }
  .kit .tweak button.on { border-color: #6aa3ff; background: #192a44; color: #fff; }
`;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
};

const TAB_CHOICE_ROOM = 10.7;

function tabChoice(id: OptionalPanel): HTMLButtonElement {
  const button = el("button", "tab-choice", "Include when cycling panels");
  button.type = "button";
  button.setAttribute("role", "checkbox");
  button.addEventListener("click", () => panelTabPreferences.set(id, !panelTabPreferences.has(id)));
  return button;
}

function updateTabChoice(button: HTMLButtonElement, id: OptionalPanel): void {
  button.setAttribute("aria-checked", String(panelTabPreferences.has(id)));
}

/** The line under a panel: a fresh result, else `idle`. */
function lineText(link: KitLink, idle: string): { text: string; bad: boolean } {
  const said = link.said();
  if (said && Date.now() - said.at < SAID_MS) return { text: said.text, bad: !said.ok };
  return { text: idle, bad: false };
}

/**
 * The Saves page's slot list on a panel of `size`: how many columns and rows of slots, each cell's
 * height in layout units, and whether a row fits at all. `undo` is whether the undo bar shows, `line`
 * whether the line under the list shows (it takes no room when it has nothing to say), and `most`
 * the most columns to use.
 */
export function savesLayout(
  size: PanelSize,
  undo: boolean,
  line: boolean,
  most = 3,
  count = SLOT_COUNT,
): { columns: number; rows: number; cell: number; listRoom: boolean } {
  const mm = size.mm || 1;
  // In layout units: cells at least 40 wide and 10.5 tall, under two bars of 10, above the undo bar
  // and the line of 5, with 1 between parts.
  const fixed = (22.5 + (undo ? 11 : 0) + (line ? 6 : 0)) * mm;
  // At most three a row (or `most`), so each picture has room to be seen.
  const columns = Math.min(count, most, 3, Math.max(1, Math.floor((size.width + mm) / (41 * mm))));
  // The cells grow, their pictures with them, to fill the room the slots have, up to 20 units tall.
  const room = size.height - fixed + mm;
  const grow = (space: number, count: number) => Math.min(20, Math.max(10.5, space / count / mm - 1));
  const need = Math.ceil(count / columns);
  let cell = grow(room, need);
  // The list shows the part of the slots that holds the current slot, so the slot arrows page it
  // too and no pager is needed. With no room for even one row (a short screen with the undo bar),
  // the arrows still pick a slot.
  const rows = Math.floor(room / ((cell + 1) * mm));
  // Fewer rows than slots: they grow into the room the missing row leaves, rather than leaving it
  // empty above the bars under them, up to the cells of the screen without those bars (where the
  // number of columns was chosen), so the words keep the room they were measured in. Rounded down,
  // so the rows still fit.
  if (rows >= 1 && rows < need)
    cell = Math.max(cell, Math.floor(Math.min(room / rows / mm - 1, grow(size.height - 22.5 * mm + mm, need)) * 100) / 100);
  return { columns, rows: Math.max(1, rows), cell, listRoom: rows >= 1 };
}

/** Whether any slot's words in `grid` are cut short at its right edge. */
function wordsCut(grid: HTMLElement): boolean {
  return [...grid.querySelectorAll<HTMLElement>(".slot span > *")].some((e) => e.scrollWidth > e.clientWidth + 1);
}

/** What the Saves page's line says with no fresh result: nothing once the game runs and its slots show. */
export function savesIdle(state: GameMessage | null, listRoom: boolean): string {
  if (!state) return "Waiting for the game";
  if (!state.ready) return "The game is starting";
  return listRoom ? "" : "◀ and ▶ change the slot";
}

/** What the Tweaks page's line says with no fresh result: nothing once the game runs and has Tweaks. */
export function tweaksIdle(state: GameMessage | null): string {
  if (!state) return "Waiting for the game";
  if (!state.ready) return "The game is starting";
  return state.tweaks.length ? "" : "This game has no Tweaks.";
}

/** The name a slot's picture is kept under: a new save in the slot is a new name. */
export const pictureName = (game: string, slot: SlotInfo): string => `${game}/${slot.slot}/${slot.savedAt}`;

/**
 * Lets go of the pictures of slots that are gone or saved again (their object URLs revoked), so
 * the map holds only the slots kept now. `live` is the names of those slots (pictureName).
 */
export function prunePictures(pictures: Map<string, string | null>, live: ReadonlySet<string>, revoke: (url: string) => void): void {
  for (const [name, url] of [...pictures]) {
    if (live.has(name)) continue;
    pictures.delete(name);
    if (url) revoke(url);
  }
}

/**
 * The save states, in the menu's words and order: Save state and Load state on the
 * current slot, one press each; the current slot with its picture and time, changed with the
 * arrows; all twelve slots, the newest marked, a touch making one current; Undo load state and Undo
 * save state when there is something to put back; Pause.
 */
function savesPanel(link: KitLink): PagePanel<unknown> {
  interface Parts {
    key: string;
    save: HTMLButtonElement;
    load: HTMLButtonElement;
    pause: HTMLButtonElement;
    before: HTMLButtonElement;
    after: HTMLButtonElement;
    current: HTMLElement;
    grid: HTMLElement;
    undos: HTMLElement;
    tab: HTMLButtonElement;
    undoLoad: HTMLButtonElement;
    undoSave: HTMLButtonElement;
    line: HTMLElement;
  }
  const parts = new WeakMap<HTMLElement, Parts>();
  const pictures = new Map<string, string | null>();
  const slotNow = (state: GameMessage | null): number => (state && typeof state.slot === "number" ? state.slot : 0);

  /** A slot's picture (or an empty box), asking for it once when it has one. */
  const pictureOf = (state: GameMessage, slot: SlotInfo): HTMLElement => {
    const name = pictureName(state.game, slot);
    const url = slot.savedAt !== null ? pictures.get(name) : null;
    if (slot.savedAt !== null && slot.thumb && !pictures.has(name)) {
      pictures.set(name, null);
      void link.picture(state.game, slot).then((u) => {
        if (!u) return;
        // The slot was saved again or went while this was read (or a second read won): let this one go.
        if (pictures.get(name) !== null) return URL.revokeObjectURL(u);
        pictures.set(name, u);
        link.redraw();
      });
    }
    if (!url) return el("i");
    const img = el("img");
    img.src = url;
    img.alt = "";
    return img;
  };
  const slotWords = (slot: SlotInfo, mark: string): HTMLElement => {
    const words = el("span");
    words.append(
      el("b", "", `Slot ${slot.slot}${mark ? ` · ${mark}` : ""}`),
      el("span", "", slot.savedAt === null ? "Empty" : whenSaved(slot.savedAt, Date.now())),
    );
    return words;
  };

  const build = (root: HTMLElement): Parts => {
    const box = el("div", "kit kit-saves");
    const top = el("div", "bar");
    const save = el("button", "go grow", "Save state");
    const load = el("button", "grow", "Load state");
    const pause = el("button", "", "Pause");
    top.append(save, load, pause);
    const slotBar = el("div", "bar");
    const before = el("button", "", "◀");
    const after = el("button", "", "▶");
    before.setAttribute("aria-label", "Previous slot");
    after.setAttribute("aria-label", "Next slot");
    const current = el("div", "slot grow current");
    slotBar.append(before, current, after);
    const grid = el("div", "grid");
    const undos = el("div", "bar");
    const undoLoad = el("button", "grow", "Undo load state");
    const undoSave = el("button", "grow", "Undo save state");
    undos.append(undoLoad, undoSave);
    const line = el("div", "line");
    for (const b of [save, load, pause, before, after, undoLoad, undoSave]) b.type = "button";
    const tab = tabChoice("saves");
    box.append(top, slotBar, grid, undos, line, tab);
    root.replaceChildren(box);
    const ready = () => {
      const state = link.state();
      return state && state.ready ? state : null;
    };
    save.addEventListener("click", () => {
      const state = ready();
      if (state) link.send({ do: "save", slot: slotNow(state) });
    });
    load.addEventListener("click", () => {
      const state = ready();
      if (state) link.send({ do: "load", slot: slotNow(state) });
    });
    pause.addEventListener("click", () => {
      const state = ready();
      if (state) link.send({ do: state.paused ? "resume" : "pause" });
    });
    const step = (by: number) => {
      const state = ready();
      if (!state) return;
      const current = slotNow(state);
      const choices = gallerySlots(state.slots, current);
      const slot = choices[(choices.indexOf(current) + by + choices.length) % choices.length];
      if (slot !== current) link.send({ do: "slot", slot });
    };
    before.addEventListener("click", () => step(-1));
    after.addEventListener("click", () => step(1));
    undoLoad.addEventListener("click", () => ready() && link.send({ do: "undo-load" }));
    undoSave.addEventListener("click", () => ready() && link.send({ do: "undo-save" }));
    grid.addEventListener("click", (e) => {
      const button = (e.target as HTMLElement).closest<HTMLElement>("button[data-slot]");
      if (button && ready()) link.send({ do: "slot", slot: Number(button.dataset.slot) });
    });
    const made: Parts = { key: "", save, load, pause, before, after, current, grid, undos, undoLoad, undoSave, line, tab };
    parts.set(root, made);
    return made;
  };

  return {
    id: "saves",
    title: "Save states",
    draw(root, _views, available: PanelSize) {
      const p = parts.get(root) && root.querySelector(".kit-saves") ? parts.get(root)! : build(root);
      updateTabChoice(p.tab, "saves");
      const size = { ...available, height: available.height - TAB_CHOICE_ROOM * available.mm };
      const state = link.state();
      // All the slots in order (an older game page may send only some).
      const all: SlotInfo[] = Array.from(
        { length: SLOT_COUNT },
        (_, n) => state?.slots.find((s) => s.slot === n) ?? { slot: n, savedAt: null, thumb: false },
      );
      const newest = shelfOrder(all)[0]?.slot ?? -1;
      const current = slotNow(state);
      const shown = gallerySlots(all, current).map((n) => all[n]);
      const undo = state?.undo ?? { load: false, save: false };
      prunePictures(pictures, new Set(state ? all.filter((s) => s.savedAt !== null).map((s) => pictureName(state.game, s)) : []), (url) =>
        URL.revokeObjectURL(url),
      );
      const undoShown = undo.load || undo.save;
      // The line under the slots takes room only when it has something to say.
      const bare = savesLayout(size, undoShown, false);
      const waiting = !!state?.ready && !state.slots.length;
      const said = lineText(link, waiting ? "Waiting for saved slots…" : savesIdle(state, bare.listRoom));
      const listRoom = said.text ? savesLayout(size, undoShown, true).listRoom : bare.listRoom;
      // Drawn again when the look changes (the game's letters arrive, or the theme is switched), since
      // the words are measured in it.
      const words = getComputedStyle(p.grid);
      const key = JSON.stringify([
        all,
        current,
        undo,
        size.width,
        size.height,
        size.mm,
        `${words.fontFamily} ${words.fontSize}`,
        state?.ready,
        state?.paused,
        said,
        state?.game,
        [...pictures.values()].filter(Boolean).length,
      ]);
      if (key === p.key) return;
      p.key = key;
      const ready = !!state?.ready;
      const currentSlot = all[current];
      p.pause.disabled = !ready;
      p.save.disabled = !ready || waiting;
      p.load.disabled = !ready || waiting || currentSlot.savedAt === null;
      p.before.disabled = p.after.disabled = !ready || waiting || shown.length === 1;
      p.pause.textContent = state?.paused ? "Resume" : "Pause";
      p.pause.classList.toggle("go", !!state?.paused);
      p.current.replaceChildren(
        ...(state && currentSlot.thumb ? [pictureOf(state, currentSlot)] : []),
        ...(state && !waiting ? [slotWords(currentSlot, current === newest ? "Newest" : "")] : []),
      );
      p.undos.hidden = !undo.load && !undo.save;
      p.undoLoad.hidden = !undo.load;
      p.undoSave.hidden = !undo.save;
      // Before the first save the current row already shows the sole empty slot.
      p.grid.hidden = !listRoom || shown.length === 1;
      p.line.textContent = said.text;
      p.line.hidden = !said.text;
      p.line.classList.toggle("bad", said.bad);
      const fill = (columns: number, cell: number, slots: SlotInfo[]) => {
        p.grid.style.gridTemplateColumns = `repeat(${columns}, minmax(0, 1fr))`;
        p.grid.style.setProperty("--cell", cell.toFixed(2));
        p.grid.replaceChildren(
          ...(state
            ? slots.map((slot) => {
                const b = el("button", slot.slot === current ? "slot go" : "slot");
                b.type = "button";
                b.dataset.slot = String(slot.slot);
                b.classList.toggle("empty", slot.savedAt === null);
                b.setAttribute("aria-pressed", String(slot.slot === current));
                if (slot.thumb && slot.savedAt !== null) b.append(pictureOf(state, slot));
                b.append(slotWords(slot, slot.slot === newest ? "Newest" : ""));
                return b;
              })
            : []),
        );
      };
      // With one or two rows, put the captions below the pictures. Reserve the last
      // row for the single empty choice, with no blank picture beside it.
      const occupied = shown.filter((slot) => slot.savedAt !== null);
      p.grid.classList.remove("roomy");
      if (listRoom && occupied.length <= 4 && occupied.some((slot) => slot.thumb)) {
        const columns = Math.min(occupied.length, 2, Math.max(1, Math.floor(size.width / (size.mm * 55))));
        const rows = Math.ceil(occupied.length / columns);
        if (p.grid.clientHeight >= (rows * 26 + 14) * size.mm) {
          p.grid.classList.add("roomy");
          p.grid.style.setProperty("--rows", String(rows));
          fill(columns, 12, shown);
          if (!wordsCut(p.grid)) return;
          p.grid.classList.remove("roomy");
        }
      }
      // The fewest columns down from three at which every slot's words show whole: bigger letters
      // give each slot a wider cell rather than cutting its date short. Chosen once, with every slot,
      // in the tallest cells (no undo bar, no line), whose pictures are widest: shorter cells leave the
      // words more room, so the slots keep their places while a result shows.
      let most = 3;
      if (listRoom)
        for (; most > 1; most--) {
          const tall = savesLayout(size, false, false, most, shown.length);
          fill(tall.columns, tall.cell, shown);
          if (!wordsCut(p.grid)) break;
        }
      const { columns, rows, cell } = savesLayout(size, undoShown, !!said.text, most, shown.length);
      const index = shown.indexOf(currentSlot);
      fill(columns, cell, pageOf(shown, Math.floor(index / (columns * rows)), columns * rows).rows);
    },
  };
}

/** The Tweaks: each a large button that steps through its choices; the value shown is the game page's. */
function tweaksPanel(link: KitLink): PagePanel<unknown> {
  let page = 0;
  const parts = new WeakMap<
    HTMLElement,
    {
      key: string;
      list: HTMLElement;
      prev: HTMLButtonElement;
      next: HTMLButtonElement;
      line: HTMLElement;
      pager: HTMLElement;
      tab: HTMLButtonElement;
    }
  >();
  const build = (root: HTMLElement) => {
    const box = el("div", "kit kit-tweaks");
    const list = el("div", "grid");
    const pager = el("div", "bar");
    const prev = el("button", "", "◀ Earlier");
    const next = el("button", "", "Later ▶");
    prev.type = next.type = "button";
    pager.append(prev, el("span", "grow"), next);
    const line = el("div", "line");
    const tab = tabChoice("tweaks");
    box.append(list, pager, line, tab);
    root.replaceChildren(box);
    list.addEventListener("click", (e) => {
      const button = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-id]");
      const tweak = link.state()?.tweaks.find((t) => t.id === button?.dataset.id);
      if (!button || !tweak || tweak.refused) return;
      link.send({ do: "tweak", key: tweak.id, value: nextChoice(tweak) });
    });
    prev.addEventListener("click", () => ((page = Math.max(0, page - 1)), link.redraw()));
    next.addEventListener("click", () => ((page += 1), link.redraw()));
    const made = { key: "", list, prev, next, line, pager, tab };
    parts.set(root, made);
    return made;
  };
  return {
    id: "tweaks",
    title: "Tweaks",
    draw(root, _views, size: PanelSize) {
      const p = parts.get(root) && root.querySelector(".kit-tweaks") ? parts.get(root)! : build(root);
      updateTabChoice(p.tab, "tweaks");
      const state = link.state();
      const tweaks: TweakInfo[] = state?.tweaks ?? [];
      const mm = size.mm || 1;
      const told = lineText(link, tweaksIdle(state));
      // A Tweak that does not fit this copy of the game: said in the line, since its button cannot be pressed.
      const said = !told.text && tweaks.some((t) => t.refused) ? { ...told, text: "Not available for this version of the game." } : told;
      // Rows of 12 units (the row and the gap under it); the line, when it shows, 6 with its gap.
      const fit = Math.max(1, Math.floor((size.height - (TAB_CHOICE_ROOM + (said.text ? 6 : 0)) * mm) / (12 * mm)));
      const perPage = tweaks.length > fit ? Math.max(1, fit - 1) : fit;
      const shown = pageOf(tweaks, page, perPage);
      page = shown.page;
      const key = JSON.stringify([shown.rows, said, shown.pages, shown.page]);
      if (key === p.key) return;
      p.key = key;
      p.pager.hidden = shown.pages < 2;
      p.prev.disabled = shown.page === 0;
      p.next.disabled = shown.page >= shown.pages - 1;
      p.line.textContent = said.text;
      p.line.hidden = !said.text;
      p.line.classList.toggle("bad", said.bad);
      p.list.replaceChildren(
        ...shown.rows.map((t) => {
          const row = el("div", "tweak");
          const button = el("button", t.value === "off" ? "" : "on", t.refused ? "Unavailable" : choiceLabel(t));
          button.type = "button";
          button.dataset.id = t.id;
          button.disabled = t.refused;
          row.append(el("span", "", t.label), button);
          return row;
        }),
      );
    },
  };
}

/** The panels every game gets: the save shelf, and the Tweaks when the game has any. */
export function kitPanels(link: KitLink, withTweaks: boolean): PagePanel<unknown>[] {
  return withTweaks ? [savesPanel(link), tweaksPanel(link)] : [savesPanel(link)];
}
