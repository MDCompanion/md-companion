// What Phantasy Star IV's second-screen panels share: the panel's root, portraits, the bars with
// their figures on them, the party's cards and the styles all of them use.
//
// Letters: what is read at a glance (names, HP, TP, forecasts, labels) is the plain size, t5 or t6;
// t3 is for a note that can be passed over. They are layout units in the Standard look and whole Sizes
// of the game's font in the game's (panelstyle.ts). Touch targets are 12 units.

import type { PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import type { Fighter, PS4More } from "../screen.ts";
import { ICON, iconUrl } from "./icons.ts";

export const esc = (t: string): string => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
export const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const painted = new WeakMap<Element, string>();
/** Sets an element's contents only when they differ: a tap is never lost to a redraw, nor a list's place. */
export function paint(el: Element, html: string): void {
  if (painted.get(el) === html) return;
  painted.set(el, html);
  const top = (el.classList.contains("scroll") ? el : el.querySelector(".scroll"))?.scrollTop ?? 0;
  el.innerHTML = html;
  const list = el.classList.contains("scroll") ? el : el.querySelector(".scroll");
  if (list && top) list.scrollTop = top;
}

const portraitUrls = new Map<string, string>();
/** A member's portrait as a picture (48 x 48 game pixels), made once. */
function portraitUrl(more: PS4More, id: number): string | null {
  const digits = more.portraits[id];
  if (!digits || typeof document === "undefined") return null;
  const key = `${id}:${more.colours.join("")}`;
  const had = portraitUrls.get(key);
  if (had) return had;
  const c = document.createElement("canvas");
  c.width = 48;
  c.height = 48;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  const img = ctx.createImageData(48, 48);
  for (let i = 0; i < 48 * 48; i++) {
    const n = parseInt(digits[i]!, 16);
    const hex = more.colours[n] ?? "#000000";
    img.data[i * 4] = parseInt(hex.slice(1, 3), 16);
    img.data[i * 4 + 1] = parseInt(hex.slice(3, 5), 16);
    img.data[i * 4 + 2] = parseInt(hex.slice(5, 7), 16);
    img.data[i * 4 + 3] = n === 0 ? 0 : 255;
  }
  ctx.putImageData(img, 0, 0);
  const url = c.toDataURL();
  portraitUrls.set(key, url);
  return url;
}

const device = (px: number): string => `calc(${px}px / var(--dpr, 1))`;
/** A portrait at `k` device pixels a game pixel (a whole number: square, sharp pixels). */
export function face(more: PS4More, id: number, k: number): string {
  const url = portraitUrl(more, id);
  const side = `width:${device(48 * k)};height:${device(48 * k)}`;
  return url ? `<img class="face" alt="" src="${url}" style="${side}">` : `<span class="face" style="${side}"></span>`;
}
export function icon(element: string, k: number): string {
  const url = iconUrl(element);
  return url
    ? `<img class="icon" alt="${esc(capital(element))}" src="${url}" style="width:${device(ICON * k)};height:${device(ICON * k)}">`
    : "";
}

/** A panel too narrow for the full layout (the column beside the game): fewer than this many layout units across. */
export const narrowOf = (size: PanelSize): boolean => size.width / size.mm < 110;

export const hpClass = (hp: number, max: number): string => (max > 0 && hp * 4 <= max ? "low" : max > 0 && hp * 2 <= max ? "half" : "");
const share = (value: number, max: number): number => (max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0);
/** A bar with its figure written on it; `loss` marks the part a forecast would take away. */
export function bar(value: number, max: number, cls: string, text: string, loss = 0): string {
  const left = share(value - loss, max);
  const now = share(value, max);
  return `<span class="bar ${cls}"><i style="width:${left}%"></i>${now > left ? `<u style="left:${left}%;width:${now - left}%"></u>` : ""}<b>${text}</b></span>`;
}

/**
 * A member's card: the portrait with HP and TP on their bars. Up to three members have room for the
 * name and "25/34"; with four or five the portrait says who it is and the bars how full, so the
 * figures keep their size. `under` is a battle's last line (the command).
 */
export function memberCard(more: PS4More, m: Fighter, count: number, narrow: boolean, under?: string): string {
  const roomy = count <= 3 && !narrow;
  const figure = (now: number, max: number) => (roomy ? `${now}/${max}` : `${now}`);
  const bars = `${bar(m.hp, m.hpMax, hpClass(m.hp, m.hpMax), figure(m.hp, m.hpMax))}${m.tpMax ? bar(m.tp, m.tpMax, "tp", figure(m.tp, m.tpMax)) : ""}`;
  const last =
    under === undefined ? "" : `<span class="cut under${narrow ? " t3" : ""}">${under || (roomy ? "&nbsp;" : esc(m.name))}</span>`;
  return roomy
    ? `${face(more, m.id, 2)}<div><span class="cut">${esc(m.name)}</span>${bars}${last}</div>`
    : `<div class="small"><span class="row">${face(more, m.id, narrow ? 1 : 2)}<span class="bars">${bars}</span></span>${last}</div>`;
}

const STAR = "polygon(50% 0, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%)";
const CSS = `
.p4 { --u: var(--mm, 4px); --gold: #eecc22; --green: #22cc22; --red: #ff5588; --cyan: #44cccc; --grey: #aaaaaa; --dark: #666666;
  position: relative; box-sizing: border-box; display: flex; flex-direction: column; gap: calc(var(--u) * 1.2); overflow: hidden;
  font-size: calc(var(--u) * 4.4); line-height: 1.12; }
.p4 .t3 { font-size: calc(var(--u) * 3.5); }
.p4 .t5 { font-size: calc(var(--u) * 5.4); }
.p4 .t6 { font-size: calc(var(--u) * 6.6); line-height: 1; }
.p4 .gold { color: var(--gold); }
.p4 .red { color: var(--red); }
.p4 .green { color: var(--green); }
.p4 .cyan { color: var(--cyan); }
.p4 .dim { color: var(--grey); }
.p4 .cut { overflow: hidden; white-space: nowrap; text-overflow: clip; min-width: 0; }
.p4 .push { margin-left: auto; }
.p4 .nowrap { white-space: nowrap; }
.p4 .face, .p4 .icon { display: block; flex: none; image-rendering: pixelated; }
.p4 span.face { background: #000; }
.p4 .star { display: inline-block; width: 1em; height: 1em; flex: none; background: var(--gold); clip-path: ${STAR}; }
.p4 .line { display: flex; gap: calc(var(--u) * 1.2); align-items: center; min-width: 0; }
.p4 .line.apart { justify-content: space-between; }
/* A bar with its figure on it: dark enough under the light letters (4.5 to 1). */
.p4 .bar { display: block; position: relative; height: 1.1em; background: #000; border: 1px solid var(--dark); overflow: hidden; }
.p4 .bar i, .p4 .bar u { position: absolute; top: 0; bottom: 0; left: 0; background: #117722; }
.p4 .bar.half i { background: #886600; }
.p4 .bar.low i { background: #bb1144; }
.p4 .bar.tp i { background: #1a6680; }
.p4 .bar u { background: repeating-linear-gradient(90deg, #ee2266 0 4px, #661133 4px 8px); }
.p4 .bar b { position: relative; display: block; font-weight: inherit; line-height: 1.1em; padding: 0 0.14em; text-align: right; white-space: nowrap; color: #fff; }
.p4 .box { border: 2px solid var(--dark); background: rgba(0, 0, 0, 0.22); min-width: 0; min-height: 0; box-sizing: border-box; }
.p4 .box.on { border-color: var(--gold); }
.p4 button { font: inherit; color: inherit; text-align: left; cursor: pointer; padding: 0; }
.p4 .party { display: flex; gap: calc(var(--u) * 1); flex: none; }
.p4 .party > .box { flex: 1 1 0; display: flex; gap: calc(var(--u) * 1); padding: calc(var(--u) * 0.5); align-items: center; position: relative; min-height: calc(var(--u) * 11.5); }
.p4 .party > .box > div { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: calc(var(--u) * 0.4); }
/* Four or five members: a card with a longer command takes a little from the others, so the command keeps its size. */
.p4 .party > .box:has(.small) { flex: 1 1 auto; }
.p4 .party .small .row { display: flex; gap: calc(var(--u) * 0.6); align-items: center; }
.p4 .party .small .bars { flex: 1 0 2.75em; min-width: 0; display: flex; flex-direction: column; gap: calc(var(--u) * 0.5); }
.p4 .party .small .under { text-align: center; }
.p4 .party .down { opacity: 0.55; }
.p4 .party .turn { position: absolute; top: 0; left: 0; z-index: 1; }
.p4 .turn { display: inline-block; min-width: 1.1em; text-align: center; background: var(--gold); color: #000; padding: 0 0.12em; box-sizing: border-box; }
.p4 .pad { padding: calc(var(--u) * 0.8) calc(var(--u) * 1.4); }
.p4 .tabs { display: flex; gap: calc(var(--u) * 1); flex: none; }
.p4 .tabs .tab { flex: 1 1 0; min-height: calc(var(--u) * 12); text-align: center; }
.p4 .tabs .tab.on { background: #443300; }
.p4 p { margin: calc(var(--u) * 1) 0 0; }
/* The story and the guild's jobs (questspanel.ts), in Quests and in Map's story scenes. */
.p4 .quests { display: flex; flex-direction: column; gap: calc(var(--u) * 0.9); }
.p4 .q-goal { display: flex; gap: calc(var(--u) * 1.2); padding: calc(var(--u) * 1.2); }
.p4 .q-done { display: flex; flex-direction: column; gap: calc(var(--u) * 0.6); }
.p4 .q-before { display: flex; gap: calc(var(--u) * 1.2); }
.p4 .tick { flex: none; width: 0.9em; height: 0.9em; background: var(--green); clip-path: polygon(0 55%, 15% 40%, 38% 62%, 85% 12%, 100% 27%, 38% 90%); }
.p4 .q-guild { border-top: 2px solid var(--dark); margin-top: calc(var(--u) * 0.6); padding-top: calc(var(--u) * 1); }
.p4 .q-job { display: flex; flex-direction: column; gap: calc(var(--u) * 0.4); }
.p4 .q-job.box { padding: calc(var(--u) * 1) calc(var(--u) * 1.2); }
.p4 .q-job.line { flex-direction: row; padding-left: calc(var(--u) * 3); }
.p4 .q-head { margin-top: calc(var(--u) * 0.8); }
/* A list longer than the panel scrolls up and down. */
.p4 .scroll { flex: 1; min-height: 0; overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: var(--dark) transparent; }
.p4.narrow .line.apart { flex-wrap: wrap; }
.p4.narrow .cut.t5 { white-space: normal; }
.p4.narrow .under { font-size: calc(var(--u) * 3.5); }
`;

function addStyle(id: string, css: string): void {
  if (typeof document === "undefined" || document.getElementById(id)) return;
  const style = document.createElement("style");
  style.id = id;
  style.textContent = css;
  document.head.appendChild(style);
}

/** The panel's root, made once per host element, as big as the panel; `css` is the panel's own styles. */
export function rootOf(host: HTMLElement, cls: string, size: PanelSize, css: string): HTMLElement {
  addStyle("p4-look", CSS);
  addStyle(cls, css);
  const had = host.firstElementChild as HTMLElement | null;
  const el = had && had.classList.contains(cls) ? had : document.createElement("div");
  if (el !== had) {
    el.className = `p4 ${cls}`;
    host.replaceChildren(el);
  }
  el.classList.toggle("narrow", narrowOf(size));
  el.style.width = `${Math.floor(size.width)}px`;
  el.style.height = `${Math.floor(size.height)}px`;
  el.style.setProperty("--dpr", String(typeof window === "undefined" ? 1 : window.devicePixelRatio || 1));
  return el;
}
/** What the panels say with a cartridge whose tables are not the ones they know. */
export const UNKNOWN = `<p class="dim">This panel needs the American cartridge of the game.</p>`;
