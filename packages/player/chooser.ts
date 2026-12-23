// The page that opens when more than one game is found: one entry per game, chosen with the
// keyboard (arrows, Enter), the mouse, or a controller (D-pad or stick, A or Start). Node only:
// the server makes the page from what the library found. Each entry shows the game's title, a
// small tag when it has a wide view or Tweaks, and one short note, and leads to "/?play=<id>".
// A game with several copies opens a one-line choice of copy instead.
//
// Nothing in the ROM folders is ever changed from here: a right click (or X on a controller, or
// the Delete key) on a game offers "Hide from list", remembered in this browser's own storage
// (HIDDEN_KEY), and "Show hidden games (N)" at the foot of the list brings them back.

import { aboutHtml, aboutInfo } from "./menu.ts";

/** Where the chooser remembers the games hidden from the list: this browser's localStorage, a JSON list of ids. */
export const HIDDEN_KEY = "psc.hiddenGames";

/** The controller button that opens a game's menu (standard mapping: X on an Xbox-style pad), as on the page with no server. */
export const MENU_BUTTON = 2;

export interface ChooserEntry {
  id: string;
  /** The game's proper title (the header's for a copy played with the plain player). */
  title: string;
  /** One short note: the version, "no wide view or Tweaks"; "" for a verified copy. */
  note: string;
  /** What the game adds ("Wide view + Tweaks"); "" for none. */
  tag?: string;
  /** With more than one copy: one line each, best first. */
  copies?: { label: string; href: string }[];
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** What a title is sorted by: the title without a leading "The" (so "The Terminator" sits under T). */
export function titleKey(title: string): string {
  return title.trim().replace(/^the\s+/i, "");
}

/**
 * The chooser's order, on the PC server's chooser and on the page with no server alike:
 * alphabetical by the title shown, ignoring a leading "The" and case, numbers by
 * value ("Sonic 2" before "Sonic 10"); equal titles by game id. A new list: the one given (the
 * project's order, which other code relies on) is not changed.
 */
export function byTitle<T>(items: T[], title: (item: T) => string, id: (item: T) => string): T[] {
  return [...items].sort(
    (a, b) =>
      titleKey(title(a)).localeCompare(titleKey(title(b)), "en", { sensitivity: "base", numeric: true }) ||
      (id(a) < id(b) ? -1 : id(a) > id(b) ? 1 : 0),
  );
}

/** The chooser page. `last` is the id of the game played last: the list starts on it. */
export function chooserPage(entries: ChooserEntry[], last: string | null = null): string {
  const items = entries
    .map((e, i) => {
      const tag = e.tag ? ` <span class="g">${esc(e.tag)}</span>` : "";
      const note = e.note ? `<span class="n">${esc(e.note)}</span>` : "";
      const copies = e.copies && e.copies.length > 1 ? ` data-copies="${esc(JSON.stringify(e.copies))}"` : "";
      return `<li><a href="/?play=${esc(e.id)}" data-i="${i}" data-id="${esc(e.id)}"${copies}><span class="t">${esc(e.title)}${tag}</span>${note}</a></li>`;
    })
    .join("");
  const start = JSON.stringify(last ?? "").replace(/</g, "\\u003c");
  const aboutBody = JSON.stringify(aboutHtml(aboutInfo())).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Choose a game</title>
<style>
  :root { color-scheme: dark; }
  html, body { height: 100%; margin: 0; background: #000; color: #ddd; font: 18px/1.4 system-ui, sans-serif; }
  /* A tall list scrolls inside the box; a centred flex box would push its top out of reach. */
  body { display: flex; }
  main { margin: auto; min-width: min(22em, 90vw); max-width: 90vw; max-height: 100vh; overflow: auto; box-sizing: border-box; padding: 1em .5em; }
  h1 { font-size: 1.1em; font-weight: 600; color: #aaa; margin: 0 0 .8em; }
  ul { list-style: none; margin: 0; padding: 0; }
  a { display: flex; flex-direction: column; padding: .7em 1em; margin: .3em 0; border-radius: 6px; color: inherit; text-decoration: none; border: 2px solid #333; background: #111; }
  a.sel, a:hover { border-color: #6af; background: #182030; }
  .t { font-size: 1.15em; color: #fff; }
  .g { font-size: .6em; color: #9cf; border: 1px solid #357; border-radius: 4px; padding: 0 .4em; margin-left: .4em; vertical-align: middle; white-space: nowrap; }
  .n { font-size: .8em; color: #999; }
  p { color: #777; font-size: .8em; margin-top: 1.2em; }
  li[hidden] { display: none; }
  li.hid a { opacity: .6; border-style: dashed; }
  a { -webkit-touch-callout: none; user-select: none; }
  dialog { border: 2px solid #357; border-radius: 8px; background: #111; color: #ddd; padding: .8em 1em; max-width: min(30em, calc(100vw - 1em)); font-size: 16px; }
  dialog::backdrop { background: rgba(0, 0, 0, .7); }
  dialog h2 { font-size: 1em; margin: 0 0 .5em; color: #fff; }
  dialog p { color: #bbb; font-size: .9em; margin: .4em 0; }
  dialog button { display: block; width: 100%; text-align: left; font: inherit; color: inherit; padding: .4em .8em; margin: .3em 0; border-radius: 6px; border: 2px solid #333; background: #181818; cursor: pointer; }
  dialog button.sel, dialog button:hover { border-color: #6af; background: #182030; outline: none; }
</style></head>
<body><main>
<h1 id="head">Choose a game</h1>
<ul id="list">${items}<li class="about"><a href="#" data-about="1"><span class="t">About</span><span class="n">App name, version and licence.</span></a></li></ul>
<p>Arrows or D-pad to move, Enter or A to start; X, Delete or a right click to hide a game. Esc &gt; Change game comes back here.</p>
</main>
<script>
  const list = document.getElementById("list");
  const head = document.getElementById("head");
  const HIDDEN_KEY = ${JSON.stringify(HIDDEN_KEY)};
  const readHidden = () => { try { const v = JSON.parse(localStorage.getItem(HIDDEN_KEY) || "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; } };
  const writeHidden = (ids) => { try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(ids)); } catch {} };
  let showHidden = false;
  // The games hidden from the list are left out (or shown dimmed), and the last line brings them back.
  const applyHidden = () => {
    const hidden = readHidden();
    let n = 0;
    for (const a of list.querySelectorAll("a[data-id]")) {
      const hid = hidden.includes(a.dataset.id);
      if (hid) n++;
      a.parentElement.classList.toggle("hid", hid);
      a.parentElement.hidden = hid && !showHidden;
    }
    const old = list.querySelector("li.show");
    if (old) old.remove();
    if (n) {
      const li = document.createElement("li");
      li.className = "show";
      li.innerHTML = '<a href="#" data-show="1"><span class="t"></span></a>';
      li.querySelector(".t").textContent = showHidden ? "Leave hidden games out (" + n + ")" : "Show hidden games (" + n + ")";
      const aboutLi = list.querySelector("li.about");
      if (aboutLi) list.insertBefore(li, aboutLi);
      else list.appendChild(li);
    }
  };
  applyHidden();
  const games = list.innerHTML;
  let links = [];
  let at = 0;
  let gameAt = at;
  const show = () => {
    if (at >= links.length) at = Math.max(0, links.length - 1);
    links.forEach((a, i) => a.classList.toggle("sel", i === at));
    if (links[at]) links[at].scrollIntoView({ block: "nearest" });
  };
  const bind = () => {
    links = [...list.querySelectorAll("li:not([hidden]) > a")];
    links.forEach((a, i) => {
      a.addEventListener("mouseenter", () => { at = i; show(); });
      a.addEventListener("click", (e) => { at = i; go(); e.preventDefault(); });
      // Right click, or a long press on a touch screen: the game's menu.
      a.addEventListener("contextmenu", (e) => { if (!a.dataset.id) return; e.preventDefault(); at = i; show(); menu(a); });
    });
    show();
  };
  // A game's menu: a native dialog, moved through like the list (D-pad, A; B or Esc closes).
  let dlg = null;
  let dlgAt = 0;
  const dlgButtons = () => (dlg ? [...dlg.querySelectorAll("button")] : []);
  const dlgShow = () => dlgButtons().forEach((b, i) => b.classList.toggle("sel", i === dlgAt));
  const menu = (a) => {
    if (!a || !a.dataset.id || head.dataset.copy || dlg) return;
    const id = a.dataset.id;
    const hidden = readHidden();
    const isHid = hidden.includes(id);
    dlg = document.createElement("dialog");
    dlg.innerHTML = '<form method="dialog"><h2></h2><button value="go"></button><button value="">Cancel</button></form>';
    dlg.querySelector("h2").textContent = a.querySelector(".t").firstChild.textContent.trim();
    dlg.querySelector("button").textContent = isHid ? "Show in list" : "Hide from list";
    document.body.appendChild(dlg);
    dlg.addEventListener("close", () => {
      const said = dlg.returnValue;
      dlg.remove();
      dlg = null;
      if (said !== "go") return;
      writeHidden(isHid ? hidden.filter((x) => x !== id) : [...hidden, id]);
      list.innerHTML = games;
      applyHidden();
      bind();
    });
    dlgAt = 0;
    dlg.showModal();
    dlgShow();
    dlgButtons().forEach((b, i) => b.addEventListener("mouseenter", () => { dlgAt = i; dlgShow(); }));
  };
  const move = (d) => { if (!links.length) return; at = (at + d + links.length) % links.length; show(); };
  const back = () => {
    if (!head.dataset.copy) return;
    delete head.dataset.copy;
    head.textContent = "Choose a game";
    list.innerHTML = games;
    applyHidden();
    at = gameAt;
    bind();
  };
  // A game with several copies: one line per copy, then the way back.
  const copies = (a) => {
    const all = JSON.parse(a.dataset.copies);
    gameAt = at;
    head.dataset.copy = "1";
    head.textContent = a.querySelector(".t").firstChild.textContent.trim() + ": which copy?";
    const esc = (s) => s.replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
    list.innerHTML = all.map((c) => '<li><a href="' + esc(c.href) + '"><span>' + esc(c.label) + '</span></a></li>').join("") + '<li><a href="#" data-back="1"><span>Back to the games</span></a></li>';
    at = 0;
    bind();
  };
  const about = () => {
    if (dlg) return;
    dlg = document.createElement("dialog");
    dlg.innerHTML = '<form method="dialog"><h2>About</h2>' + ${aboutBody} + '<button value="">Close</button></form>';
    document.body.appendChild(dlg);
    dlg.addEventListener("close", () => {
      dlg.remove();
      dlg = null;
    });
    dlgAt = 0;
    dlg.showModal();
    dlgShow();
    dlgButtons().forEach((b, i) => b.addEventListener("mouseenter", () => { dlgAt = i; dlgShow(); }));
  };
  const go = () => {
    const a = links[at];
    if (!a) return;
    if (a.dataset.show) {
      showHidden = !showHidden;
      applyHidden();
      bind();
    } else if (a.dataset.about) about();
    else if (a.dataset.back) back();
    else if (a.dataset.copies) copies(a);
    else location.href = a.href;
  };
  addEventListener("keydown", (e) => {
    if (dlg) {
      const n = dlgButtons().length;
      if (e.key === "ArrowDown" || e.key === "ArrowRight") { dlgAt = (dlgAt + 1) % n; dlgShow(); e.preventDefault(); }
      else if (e.key === "ArrowUp" || e.key === "ArrowLeft") { dlgAt = (dlgAt + n - 1) % n; dlgShow(); e.preventDefault(); }
      else if (e.key === "Enter" || e.key === " ") { dlgButtons()[dlgAt].click(); e.preventDefault(); }
      return;
    }
    if (e.key === "Delete" || e.key === "ContextMenu") { menu(links[at]); e.preventDefault(); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowRight") { move(1); e.preventDefault(); }
    else if (e.key === "ArrowUp" || e.key === "ArrowLeft") { move(-1); e.preventDefault(); }
    else if (e.key === "Enter" || e.key === " ") { go(); e.preventDefault(); }
    else if (e.key === "Escape" || e.key === "Backspace") { back(); e.preventDefault(); }
  });
  // A controller: standard mapping, button 0 (A) or 9 (Start) chooses, 1 (B) goes back from the
  // choice of copy, D-pad or left stick moves.
  let last = {};
  const poll = () => {
    for (const pad of navigator.getGamepads ? navigator.getGamepads() : []) {
      if (!pad) continue;
      const b = (n) => !!(pad.buttons[n] && pad.buttons[n].pressed);
      const now = { up: b(12) || pad.axes[1] < -0.5, down: b(13) || pad.axes[1] > 0.5, ok: b(0) || b(9), back: b(1), menu: b(${MENU_BUTTON}) };
      // A button still held from the game's menu does not count until it is let go.
      const was = last[pad.index] || now;
      if (dlg) {
        const n = dlgButtons().length;
        if (now.up && !was.up) { dlgAt = (dlgAt + n - 1) % n; dlgShow(); }
        if (now.down && !was.down) { dlgAt = (dlgAt + 1) % n; dlgShow(); }
        if (now.ok && !was.ok) dlgButtons()[dlgAt].click();
        if (now.back && !was.back) dlg.close("");
        last[pad.index] = now;
        continue;
      }
      if (now.up && !was.up) move(-1);
      if (now.down && !was.down) move(1);
      if (now.ok && !was.ok) go();
      if (now.back && !was.back) back();
      if (now.menu && !was.menu) menu(links[at]);
      last[pad.index] = now;
    }
    requestAnimationFrame(poll);
  };
  bind();
  at = Math.max(0, links.findIndex((a) => a.dataset.id === ${start}));
  gameAt = at;
  show();
  requestAnimationFrame(poll);
</script>
</body></html>`;
}
