// The look the panels share: sizes in layout units (--mm, 8.13 device pixels or 0.58 mm on the
// Duo's bottom screen), four sizes of letter (plain, and by class t3 small, t5 headings, t7
// figures to read at a glance), and cards, bars and buttons. The Game theme (../panelstyle.ts) sets the same
// variables and classes to the game's own letters and colours.

export function addStyle(id: string, css: string): void {
  if (typeof document === "undefined" || document.getElementById(id)) return;
  const style = document.createElement("style");
  style.id = id;
  style.textContent = css;
  document.head.appendChild(style);
}

const painted = new WeakMap<Element, string>();
/** Sets an element's contents only when they differ from what it was last given: a tap is never lost to a redraw. */
export function paint(el: Element, html: string): void {
  if (painted.get(el) === html) return;
  painted.set(el, html);
  el.innerHTML = html;
}

const COMMON = `
.sf { --u: var(--mm, 4px); position: absolute; inset: 0; display: flex; flex-direction: column; gap: calc(var(--u) * 1.5); font-size: calc(var(--u) * 4.4); line-height: 1.15; overflow: hidden; }
.sf .t3 { font-size: calc(var(--u) * 3.5); }
.sf .t5 { font-size: calc(var(--u) * 5.4); font-weight: 650; }
.sf .t7 { font-size: calc(var(--u) * 7); font-weight: 700; line-height: 1; }
.sf .gold { color: var(--warn); }
.sf .foe { color: var(--enemy); }
.sf .pal { color: var(--ally); }
.sf .good { color: var(--ok); }
.sf .bad { color: var(--bad); }
.sf .dim { color: var(--dim); }
.sf .cut { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.sf .row { display: flex; align-items: center; gap: calc(var(--u) * 2); min-width: 0; }
.sf .push { margin-left: auto; }
.sf .grow { flex: 1; min-width: 0; }
.sf .px { display: block; flex: none; image-rendering: pixelated; }
.sf .card { background: rgba(0, 0, 0, 0.26); border: 1px solid var(--line); border-radius: calc(var(--u) * 1); padding: calc(var(--u) * 1.4) calc(var(--u) * 1.8); min-width: 0; }
.sf button { min-height: calc(var(--u) * 12); padding: 0 calc(var(--u) * 2.5); font: inherit; color: var(--text); cursor: pointer; }
.sf a.fr { display: inline-flex; align-items: center; min-height: calc(var(--u) * 12); padding: 0 calc(var(--u) * 2.5); color: var(--text); text-decoration: none; }
.sf button.card { text-align: left; min-height: 0; display: block; width: 100%; }
.sf button.card.on { border-color: #fff; }
.sf button.fr[aria-pressed="true"] { color: var(--warn); }
.sf .scroll { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; scrollbar-width: thin; scrollbar-color: var(--line) transparent; }
.sf .hpb { position: relative; display: block; height: calc(var(--u) * 1.9); background: #000; border: 1px solid var(--line); overflow: hidden; }
.sf .hpb i { position: absolute; left: 0; top: 0; bottom: 0; background: var(--ok); }
.sf .hpb.half i { background: var(--warn); }
.sf .hpb.low i { background: var(--bad); }
.sf .hpb.mp i { background: var(--accent); }
.sf .hpb.xp i { background: var(--dim); }
.sf .hpb i.loss { background: repeating-linear-gradient(135deg, #fff 0 3px, var(--bad) 3px 6px); }
.sf .figs { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: calc(var(--u) * 1); text-align: center; }
.sf .figs b { display: block; font-weight: 600; }
.sf .figs span { display: block; color: var(--dim); }
.sf .note { color: var(--dim); margin: 0; }
`;

/** Puts the shared look and a panel's own on the page. */
export function dressed(id: string, css: string): void {
  addStyle("sf2-common", COMMON);
  addStyle(id, css);
}

/** A bar for hit points: green, gold under half, red under a quarter; `after` marks what an attack would leave. */
export function hpBar(value: number, max: number, after: number | null = null): string {
  const share = (n: number) => (max > 0 ? Math.max(0, Math.min(100, Math.round((n / max) * 100))) : 0);
  const now = share(value);
  const cls = now <= 25 ? " low" : now <= 50 ? " half" : "";
  const loss =
    after === null || after >= value ? "" : `<i class="loss" style="left:${share(after)}%;width:${Math.max(1, now - share(after))}%"></i>`;
  return `<span class="hpb${cls}"><i style="width:${now}%"></i>${loss}</span>`;
}

export const plainBar = (value: number, max: number, cls: string): string =>
  `<span class="hpb ${cls}"><i style="width:${max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0}%"></i></span>`;

/** Small figures under their names, side by side. */
export const figures = (list: [name: string, value: string, cls?: string][]): string =>
  `<span class="figs">${list.map(([n, v, c]) => `<span><span class="t3">${n}</span><b class="${c ?? ""}">${v}</b></span>`).join("")}</span>`;
