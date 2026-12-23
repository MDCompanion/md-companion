// Moving through the page with no server by keyboard or controller, and its dialogs.

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Moving through a page's entries with the keyboard (arrows, Enter) or a controller (D-pad or
 * left stick, A or Start), as on the server's chooser (packages/player/chooser.ts).
 */
function navigate(items: HTMLElement[], start = 0, more: NavMore = {}): () => void {
  let at = Math.min(Math.max(0, start), Math.max(0, items.length - 1));
  let stopped = false;
  const show = () => {
    items.forEach((el, i) => {
      el.classList.toggle("sel", i === at);
    });
    items[at]?.scrollIntoView({ block: "nearest" });
  };
  const move = (d: number) => {
    // One step wraps round the ends; a page stops at them.
    at = Math.abs(d) === 1 ? (at + d + items.length) % items.length : Math.min(Math.max(0, at + d), items.length - 1);
    show();
    items[at].focus();
  };
  items.forEach((el, i) => {
    el.addEventListener("mouseenter", () => ((at = i), show()));
  });
  const onKey = (e: KeyboardEvent) => {
    // In a box for typing, only up, down and Esc leave it: every other key is the player's text.
    const typing = e.target instanceof HTMLInputElement && (e.target.type === "text" || e.target.type === "search");
    if (typing && e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Escape") return;
    if (e.key === "PageDown") move(PAGE);
    else if (e.key === "PageUp") move(-PAGE);
    else if (e.key === "ArrowDown" || e.key === "ArrowRight") move(1);
    else if (e.key === "ArrowUp" || e.key === "ArrowLeft") move(-1);
    else if (e.key === "Enter" || e.key === " ") items[at].click();
    else if ((e.key === "Escape" || e.key === "Backspace") && more.back) more.back();
    else if ((e.key === "Delete" || e.key === "ContextMenu") && more.menu) more.menu(items[at]);
    else return;
    e.preventDefault();
  };
  addEventListener("keydown", onKey);
  const last: Record<
    number,
    { up: boolean; down: boolean; pageUp: boolean; pageDown: boolean; ok: boolean; menu: boolean; back: boolean }
  > = {};
  // A direction held down moves again after a moment, then steadily: a long list needs no press per row.
  const held: Record<string, { since: number; again: number }> = {};
  const step = (id: string, now: boolean, was: boolean, d: number) => {
    const t = performance.now();
    if (!now) {
      delete held[id];
      return;
    }
    if (!was || !held[id]) {
      if (!was) move(d);
      held[id] = { since: t, again: t + REPEAT_AFTER };
    } else if (t >= held[id].again) {
      move(d);
      held[id].again = t + REPEAT_EVERY;
    }
  };
  const poll = () => {
    if (stopped) return;
    for (const pad of navigator.getGamepads ? navigator.getGamepads() : []) {
      if (!pad) continue;
      const b = (n: number) => !!(pad.buttons[n] && pad.buttons[n].pressed);
      const now = {
        up: b(12) || pad.axes[1] < -0.5,
        down: b(13) || pad.axes[1] > 0.5,
        pageUp: b(4),
        pageDown: b(5),
        ok: b(0) || b(9),
        menu: b(MENU_BUTTON),
        back: b(1),
      };
      // A button still held from the page before does not count until it is let go.
      const was = last[pad.index] ?? now;
      step(`${pad.index}u`, now.up, was.up, -1);
      step(`${pad.index}d`, now.down, was.down, 1);
      step(`${pad.index}U`, now.pageUp, was.pageUp, -PAGE);
      step(`${pad.index}D`, now.pageDown, was.pageDown, PAGE);
      if (now.ok && !was.ok) items[at].click();
      if (now.menu && !was.menu && more.menu) more.menu(items[at]);
      if (now.back && !was.back && more.back) more.back();
      last[pad.index] = now;
    }
    requestAnimationFrame(poll);
  };
  show();
  if (items[at]) items[at].focus();
  requestAnimationFrame(poll);
  return () => {
    stopped = true;
    removeEventListener("keydown", onKey);
  };
}

/** Rows moved by Page Up, Page Down and the shoulder buttons (L1, R1). */
const PAGE = 10;
/** A held direction repeats after this many milliseconds, then at this interval. */
const REPEAT_AFTER = 350;
const REPEAT_EVERY = 70;

/** More a list can do: a game's menu (X, the Delete key) and the way back (B). */
export interface NavMore {
  menu?: (item: HTMLElement) => void;
  back?: () => void;
}

/**
 * The controller button that opens a game's menu in the list (standard mapping: button 2, X on an
 * Xbox-style pad, the left face button): the list uses A, B, Start and the D-pad, and Select is
 * kept for the game's own menu.
 */
const MENU_BUTTON = 2;

let stopNav: () => void = () => {};
let navAgain: () => void = () => {};
/** How the page gets its own movement back when a dialog closes. */
export function setNavAgain(again: () => void): void {
  navAgain = again;
}
export function nav(items: HTMLElement[], start = 0, more: NavMore = {}): void {
  stopNav();
  stopNav = navigate(items, start, more);
}

/**
 * Shows a native <dialog> over the page, moved through like the page (D-pad, A; B or Esc closes),
 * and gives the page its own movement back when it closes. Resolves with the button's value
 * ("" when closed without one).
 */
export function ask(dialog: HTMLDialogElement, start = 0): Promise<string> {
  const back = navAgain;
  document.body.appendChild(dialog);
  dialog.showModal();
  const items = [...dialog.querySelectorAll<HTMLElement>(".psc-item")];
  nav(items, start, { back: () => dialog.close("") });
  return new Promise((done) => {
    dialog.addEventListener(
      "close",
      () => {
        const value = dialog.returnValue;
        dialog.remove();
        back();
        done(value);
      },
      { once: true },
    );
  });
}

/** A dialog element from its inner HTML. */
export function dialogOf(html: string): HTMLDialogElement {
  const d = document.createElement("dialog");
  d.className = "psc-dialog";
  d.innerHTML = html;
  return d;
}
