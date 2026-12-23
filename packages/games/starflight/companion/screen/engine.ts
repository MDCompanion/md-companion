// The drawing engine of Starflight's second-screen panels. Each panel is a function from the
// session's view to HTML text; the engine changes only the parts of the page that differ, so a
// button under a finger, a list's place and the pad's focus survive every redraw. Taps are named
// in the HTML (`data-do`) and looked up in one table; canvases (`data-pic`, or a panel's own) are
// painted after the HTML is in place. Browser only, apart from the small text helpers.

import type { PagePanel, PanelSize } from "../../../../companion-kit/src/pagepanels.ts";
import type { Art } from "../../art.ts";
import type { SessionView } from "../../session.ts";
import { esc } from "../html.ts";
import { keptPanelText, listenPanelTextStorage } from "../paneltext.ts";
import { mounts } from "../panelstate.ts";
import type { Mount } from "../panelstate.ts";
import { noteCampaign, recapShown, recapTabChange } from "../recapcard.ts";
import { artFrom, paintPictures } from "./pictures.ts";
import { headHtml } from "./head.ts";
import { lastTimeHtml } from "./lasttime.ts";
import { noteScene, st } from "./state.ts";
import { onTap, taps } from "./taps.ts";

/** What a panel's HTML is made from. */
export interface Scene {
  v: SessionView;
  size: PanelSize;
  /** Device pixels to a CSS pixel. */
  dpr: number;
  /** The game's pictures, or null until they are read. */
  art: Art | null;
}

export interface Screen {
  id: string;
  title: string;
  html(s: Scene): string;
  /** After the HTML is in: paint canvases, start what needs an element. */
  after?(el: HTMLElement, s: Scene, m: Mount): void;
}

const last = new WeakMap<Element, string>();

/** Makes `el` hold `html`, touching only what is different. */
export function fit(el: Element, html: string): void {
  if (last.get(el) === html) return;
  last.set(el, html);
  const made = document.createElement("template");
  made.innerHTML = html;
  match(el, made.content);
}

const alike = (a: Node, b: Node) =>
  a.nodeType === b.nodeType && a.nodeName === b.nodeName && (a as HTMLElement).dataset?.key === (b as HTMLElement).dataset?.key;

function match(have: Node, want: Node): void {
  let at = have.firstChild;
  for (const w of [...want.childNodes]) {
    if (at && alike(at, w)) {
      if (w instanceof Element) {
        const el = at as HTMLElement;
        // A canvas a panel draws itself keeps the size and style it was given.
        if (el.dataset.view && el.dataset.view === (w as HTMLElement).dataset.view) {
          at = at.nextSibling;
          continue;
        }
        for (const { name } of [...el.attributes]) if (!w.hasAttribute(name)) el.removeAttribute(name);
        for (const { name, value } of w.attributes) if (el.getAttribute(name) !== value) el.setAttribute(name, value);
        match(el, w);
      } else if (at.nodeValue !== w.nodeValue) at.nodeValue = w.nodeValue;
      at = at.nextSibling;
    } else have.insertBefore(w, at);
  }
  while (at) {
    const next: ChildNode | null = at.nextSibling;
    at.remove();
    at = next;
  }
}

let made = 0;

export function screenPanel(screen: Screen): PagePanel<SessionView> {
  const own = `${screen.id}@${++made}`;
  return {
    id: screen.id,
    title: screen.title,
    draw(root, views, size, tools) {
      recapTabChange(root, screen.id);
      noteCampaign(views);
      noteScene(views);
      let m = mounts.get(own);
      if (!m || m.root !== root || !root.contains(m.el)) {
        listenPanelTextStorage();
        const el = document.createElement("div");
        root.replaceChildren(el);
        const mount: Mount = { root, el, views, size, tools, fill: () => fill(screen, mount) };
        mounts.set(own, mount);
        el.addEventListener("click", (ev) => {
          const hit = (ev.target as HTMLElement).closest<HTMLElement>("[data-do]");
          if (!hit || !el.contains(hit)) return;
          st.say = "";
          taps[hit.dataset.do!]?.(hit.dataset, mount, hit);
          redrawAll();
        });
        // A button reached with the pad may be out of sight in a list: bring it in.
        el.addEventListener("focusin", (ev) => (ev.target as HTMLElement).scrollIntoView?.({ block: "nearest" }));
        m = mount;
      }
      m.views = views;
      m.size = size;
      m.tools = tools;
      fill(screen, m);
    },
  };
}

/** How long an answer to a tap takes the place of where the ship is. */
const SAY_MS = 5000;
let saying = "";
function expireSay(): void {
  if (st.say === saying) return;
  const now = (saying = st.say);
  if (now)
    setTimeout(() => {
      if (st.say !== now) return;
      st.say = "";
      redrawAll();
    }, SAY_MS);
}

function fill(screen: Screen, m: Mount): void {
  expireSay();
  const recap = recapShown();
  const s: Scene = { v: m.views, size: m.size, dpr: globalThis.devicePixelRatio || 1, art: artFrom(m.tools) };
  const tall = m.size.height > m.size.width * 1.1;
  // `gs-on` is the theme's mark (shared/panelstyle.ts): it stays.
  m.el.className = `sfx ts-${keptPanelText()}${tall ? " tall" : ""}${m.el.classList.contains("gs-on") ? " gs-on" : ""}`;
  m.el.dataset.sfpanel = screen.id;
  m.el.style.width = `${m.size.width}px`;
  m.el.style.height = `${m.size.height}px`;
  fit(m.el, recap ? lastTimeHtml(s, recap.recap) : headHtml(s, screen.id) + screen.html(s));
  paintPictures(m.el, s);
  if (!recap) screen.after?.(m.el, s, m);
}

/** Draws every panel on the page again: something picked or opened has changed. */
export function redrawAll(): void {
  for (const m of mounts.values()) if (m.el.isConnected) m.fill();
}

/** A button: what it says, what a tap does, its data, and why it cannot be used now ("" when it can: a tap then says why). */
export function button(
  label: string,
  act: string,
  data: Record<string, string | number> = {},
  opts: { off?: string; cls?: string } = {},
): string {
  const attrs = Object.entries(opts.off ? { why: opts.off } : data).map(([k, v]) => ` data-${k}="${esc(v)}"`);
  return `<button type="button" class="b ${opts.cls ?? ""}${opts.off ? " off" : ""}" data-do="${opts.off ? "why" : act}"${attrs.join("")}>${label}</button>`;
}

/** A bar of `share` per cent: red under `low`, amber under `fair`. */
export function bar(share: number, low = 25, fair = 50, cls = ""): string {
  const n = Math.max(0, Math.min(100, share));
  return `<span class="bar ${cls || (n < low ? "bad" : n < fair ? "fair" : "")}"><i style="width:${n.toFixed(1)}%"></i></span>`;
}

export const chip = (colour: string): string => `<i class="chip" style="background:${colour}"></i>`;

onTap({
  why: (d) => void (st.say = `Not now: ${d.why}.`),
});
