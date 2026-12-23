// Drawing Shadowrun's run card, taxi guide and run log (runs.ts gives the views). Browser only,
// except moneyLine, which is pure. Shared by the panels (pagepanels.ts) and the column beside the
// game on the PC (page.ts); sizes in `var(--mm)`.

import type { PanelViews } from "../panels.ts";
import { div, line, nav, photo, price, action, pages } from "./terminal.ts";
import { connection } from "./context.ts";
import { goalsEnabled } from "./goalsdraw.ts";
import { runLines } from "../runs.ts";
import type { LogView, MoneySample, RunView, TaxiStop, TaxiView } from "../runs.ts";

export const RUNS_STYLE = `
  .sr-card { font-size: calc(var(--mm) * 3.6); line-height: calc(var(--mm) * 4.6); margin-bottom: calc(var(--mm) * 1); color: #dfe4ec; }
  .sr-card.none { color: #8a93a6; }
  .sr-card div { overflow: hidden; text-overflow: ellipsis; }
  .sr-card .sr-legend { color: #8a93a6; font-size: calc(var(--mm) * 3.2); line-height: calc(var(--mm) * 4); }
  .sr-taxi, .sr-log { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5); height: 100%; min-height: 0; }
  .sr-nav { display: flex; align-items: center; gap: calc(var(--mm) * 1.5); }
  .sr-navname { flex: 1; min-width: 0; }
  .sr-navname b { display: block; font-size: calc(var(--mm) * 4.6); font-weight: 650; }
  .sr-navname small { display: block; color: #9aa3b5; font-size: calc(var(--mm) * 3.5); line-height: calc(var(--mm) * 4.5); }
  .sr-nav button { flex: none; min-width: calc(var(--mm) * 12); text-align: center; }
  .sr-nav button, .sr-log button { min-height: calc(var(--mm) * 12); border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; font: inherit; font-size: calc(var(--mm) * 4); cursor: pointer; padding: calc(var(--mm) * 0.5) calc(var(--mm) * 2); text-align: left; }
  .sr-nav button:focus-visible, .sr-log button:focus-visible { outline: 3px solid #6bc7f2; outline-offset: 1px; }
  .sr-stop p { margin: 0 0 calc(var(--mm) * 1) 0; color: #c4cad6; font-size: calc(var(--mm) * 3.5); line-height: calc(var(--mm) * 4.4); }
  .sr-places { columns: 2; column-gap: calc(var(--mm) * 3); color: #dfe4ec; margin: 0; padding-left: calc(var(--mm) * 4); font-size: calc(var(--mm) * 3.5); line-height: calc(var(--mm) * 4.4); }
  .sr-places li { break-inside: avoid; }
  .sr-sum { color: #c4cad6; }
  .sr-top { display: flex; align-items: center; gap: calc(var(--mm) * 2); }
  .sr-top .sr-sum { flex: 1; min-width: 0; }
  .sr-top button { flex: none; }
  .sr-log.small .sr-chart { height: calc(var(--mm) * 16); }
  .sr-log .sr-card { margin: 0; }
  .sr-chart { flex: none; display: block; width: 100%; height: calc(var(--mm) * 30); background: #0b0d12; border-radius: calc(var(--mm) * 1); }
  .sr-key { color: #9aa3b5; font-size: calc(var(--mm) * 3.5); }
  .sr-key b.n { color: #f2d16b; } .sr-key b.k { color: #c39af2; }
  .sr-runs { flex: none; min-height: 0; overflow: visible; margin: 0; padding: 0; list-style: none; }
  .sr-log.small .sr-chart { height: calc(var(--mm) * 12); }
  .sr-runs li { font-size: calc(var(--mm) * 3.5); line-height: calc(var(--mm) * 4.4); border-top: 1px solid #262c3a; padding: calc(var(--mm) * 0.8) 0; white-space: normal; overflow-wrap:anywhere; }
  .sr-runs li b { font-weight: 650; }
  .sr-runs li .paid { color: #7fd18c; } .sr-runs li .unpaid { color: #e08a8a; } .sr-runs li .open { color: #f2d16b; }
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** The run card's lines into `host` (above the map), and the map's legend under them. */
export function drawRunCard(host: HTMLElement, run: RunView, legend = "", short = false): void {
  const lines = runLines(run, short);
  host.className = `sr-card${run.on ? "" : " none"}`;
  host.replaceChildren(...lines.map((l) => el("div", "", l)), ...(legend ? [el("div", "sr-legend", legend)] : []));
}

function rideText(s: TaxiStop): string {
  if (s.ride === "here") return "You are here";
  if (s.ride === "visa") return "Needs a visa";
  if (s.ride === "later") return s.fare ? `Not yet (${s.fare} nuyen)` : "Not yet";
  return s.fare ? `${s.fare} nuyen` : "Rides there";
}

/** The element of class `cls` that is `root`'s only child (the root's own class is the page's). */
function inner(root: HTMLElement, cls: string): HTMLElement {
  let host = root.firstElementChild as HTMLElement | null;
  if (!host || host.className !== cls || root.childElementCount !== 1) {
    host = el("div", cls);
    root.replaceChildren(host);
  }
  return host;
}

/**
 * The taxi guide: one district at a time, chosen with Previous and Next (the D-pad reaches both),
 * in the city map's order; its fare or why the cab will not go, our note, and its places as the
 * game names them. `chosen` is the district picked, or -1 for the one on show.
 */
export function drawTaxi(
  root: HTMLElement,
  v: TaxiView,
  chosen: number,
  choose: (area: number) => void,
  context?: Partial<PanelViews>,
  narrow = false,
): void {
  const host = inner(root, "sr-taxi sr-deck" + (narrow ? " skinny" : ""));
  if (!v.stops.length) {
    host.replaceChildren(div("sr-dim", "Start a game to see this."));
    return;
  }
  const from = v.stops.findIndex((s) => s.area === v.here);
  const next = context?.run?.on ? context.run[context.run.next].district : -1;
  let at = v.stops.findIndex((s) => s.area === (chosen >= 0 ? chosen : next));
  if (at < 0) at = Math.max(0, from);
  const pick = v.stops[at];
  const steps = (at - from + v.stops.length) % v.stops.length;
  const bar = nav(pick.name, at + 1 + " of " + v.stops.length + (pick.visited ? "  /  Visited" : ""), "district", (by) =>
    choose(v.stops[(at + by + v.stops.length) % v.stops.length].area),
  );
  const card = div("sr-glass sr-details");
  const wallet = context?.party?.[0]?.nuyen;
  const gap = wallet === undefined ? 0 : 250 - wallet;
  const how = v.waiting
    ? "Pay Stoker first"
    : from < 0
      ? "Find a blue terminal"
      : !steps
        ? "You are here"
        : pick.ride === "visa"
          ? "Get a visa"
          : steps === 1
            ? "Press Left once"
            : "Press Left " + steps + " times";
  card.append(
    line(div("sr-title", how), div("sr-price", v.waiting && gap > 0 ? price(gap) + " short" : pick.ride === "here" ? "" : rideText(pick))),
  );
  if (wallet !== undefined && !v.waiting && pick.ride === "yes" && pick.fare !== null)
    card.append(
      line(
        div("", price(wallet) + " held"),
        div(
          wallet < pick.fare ? "sr-dangertext" : "sr-note",
          wallet < pick.fare ? price(pick.fare - wallet) + " short" : price(wallet - pick.fare) + " after fare",
        ),
      ),
    );
  if (pick.note) card.append(div("", pick.note));
  const parts: HTMLElement[] = [bar, card];
  if (context?.guide?.screen === "terminal") parts.push(connection(context.guide));
  else if (!v.waiting) parts.push(div("sr-note", "Walk up to a blue terminal and call a taxi."));
  if (pick.places.length) {
    const rows = pick.places.map((name) => el("li", "", name));
    parts.push(pages(rows, context?.guide?.screen === "terminal" ? (narrow ? 1 : 3) : narrow ? 4 : 6, "Places", "ul", "sr-places"));
  }
  host.replaceChildren(...parts);
}

/** The points of a line of `values` across `width` by `height` (pure; for the chart and its test). */
export function moneyLine(
  samples: MoneySample[],
  pick: (s: MoneySample) => number,
  width: number,
  height: number,
): { x: number; y: number }[] {
  if (!samples.length) return [];
  const t0 = samples[0].at;
  const t1 = samples[samples.length - 1].at;
  const most = Math.max(1, ...samples.map(pick));
  // Even spacing by sample when the times are all one (a test, or one moment).
  const span = t1 - t0;
  return samples.map((s, i) => ({
    x: span > 0 ? ((s.at - t0) / span) * width : samples.length > 1 ? (i / (samples.length - 1)) * width : width,
    y: height - (pick(s) / most) * height,
  }));
}

function drawChart(canvas: HTMLCanvasElement, money: MoneySample[]): void {
  const ratio = Math.max(1, Number(globalThis.devicePixelRatio) || 1);
  const w = Math.max(1, Math.round(canvas.clientWidth * ratio));
  const h = Math.max(1, Math.round(canvas.clientHeight * ratio));
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, w, h);
  const pad = Math.round(4 * ratio);
  for (const [pick, colour] of [
    [(s: MoneySample) => s.nuyen, "#f2d16b"],
    [(s: MoneySample) => s.karma, "#c39af2"],
  ] as const) {
    const pts = moneyLine(money, pick, w - pad * 2, h - pad * 2);
    if (!pts.length) continue;
    ctx.beginPath();
    ctx.lineWidth = Math.max(2, Math.round(2 * ratio));
    ctx.strokeStyle = colour;
    // Steps: the value holds until it changes.
    pts.forEach((p, i) => {
      if (i === 0) ctx.moveTo(pad + p.x, pad + p.y);
      else {
        ctx.lineTo(pad + p.x, pad + pts[i - 1].y);
        ctx.lineTo(pad + p.x, pad + p.y);
      }
    });
    ctx.lineTo(w - pad, pad + pts[pts.length - 1].y);
    ctx.stroke();
  }
}

function when(at: number): string {
  const d = new Date(at);
  return `${d.getDate()} ${d.toLocaleString("en-GB", { month: "short" })} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Keep a pending offer separate from a run known to be under way. */
function jobCard(v: LogView, run: RunView | null, context?: Partial<PanelViews>): HTMLElement {
  const box = div("sr-details");
  const wallet = context?.party?.[0]?.nuyen ?? v.money.at(-1)?.nuyen;
  if (run?.on) {
    const liveOffer = context?.guide?.screen === "fixer" && run.stage === "offered";
    const title = liveOffer ? "Offer" : run.stage === "carrying" ? "In transit" : "Next stop";
    const head = line(div("sr-title", title + "  /  " + run.type), div("sr-price", price(run.pay)));
    head.className = "sr-banner";
    box.append(head);
    const route = div("sr-person"),
      info = div("sr-details");
    const pic = liveOffer && context?.display?.screen === "fixer" ? photo(context.display.image, 56, 72) : null;
    if (pic) route.append(pic);
    const verbs = run.type === "Delivery" ? ["Collect", "Deliver"] : run.type === "Escort" ? ["Meet", "Escort"] : ["Start", "Finish"];
    for (const place of ["from", "to"] as const) {
      const here = run[place];
      const active = place === run.next;
      info.append(
        div(active ? "sr-price" : "sr-tag", verbs[place === "from" ? 0 : 1] + "  /  " + here.districtName),
        div(active ? "sr-title" : "sr-note", here.name),
      );
    }
    route.append(info);
    box.append(route);
    if (!liveOffer && run.street && !run.nextHere) box.append(div("sr-glass", "Call a taxi for " + run[run.next].districtName + "."));
  } else {
    const header = line(div("sr-title", "Run log"), div("sr-price", price(v.earned) + " earned"));
    header.className = "sr-banner";
    box.append(header);
    if (context?.goals?.current && goalsEnabled()) box.append(div("sr-glass", context.goals.current.title));
    if (context?.guide && !context.guide.clearedRent && wallet !== undefined && wallet < 250)
      box.append(div("sr-note", "Ask the fixer in the Jump House for a delivery."));
  }
  if (context?.guide && !context.guide.clearedRent && wallet !== undefined) {
    const short = 250 - wallet;
    box.append(
      line(div("sr-price", price(wallet) + " held"), div("", short > 0 ? price(short) + " short for rent" : "Ready to pay Stoker")),
    );
  }
  return box;
}
export function drawLog(
  root: HTMLElement,
  v: LogView,
  clear: (() => void) | null,
  run: RunView | null = null,
  small = false,
  context?: Partial<PanelViews>,
  narrow = false,
): void {
  const host = inner(root, `sr-deck sr-log${small ? " small" : ""}${narrow ? " skinny" : ""}`);
  const card = jobCard(v, run, context);
  const last = v.money[v.money.length - 1];
  const sum = el(
    "div",
    "sr-sum",
    `${v.taken} run${v.taken === 1 ? "" : "s"} taken, ${v.paid} paid: ${v.earned.toLocaleString("en-US")} nuyen.` +
      (v.best ? ` Best: ${v.best} (${v.bestPay} a run).` : ""),
  );
  const key = el("div", "sr-key");
  key.innerHTML = last
    ? `<b class="n">Nuyen</b> now ${last.nuyen.toLocaleString("en-US")} (top ${Math.max(...v.money.map((m) => m.nuyen)).toLocaleString("en-US")}), <b class="k">karma</b> now ${last.karma}`
    : "Nuyen and karma show here once a game is under way.";
  const chart = el("canvas", "sr-chart");
  const list = el("ul", "sr-runs");
  if (!v.runs.length) list.append(el("li", "sr-dim", "No runs taken yet."));
  for (const r of v.runs) {
    const li = el("li");
    // One district for both places: named once, at the end.
    const d = / \(([^)]*)\)$/;
    const same = d.exec(r.from)?.[1] && d.exec(r.from)?.[1] === d.exec(r.to)?.[1];
    const route = same ? `${r.from.replace(d, "")} to ${r.to.replace(d, "")} (${d.exec(r.to)![1]})` : `${r.from} to ${r.to}`;
    li.append(
      el("span", r.outcome, r.outcome === "open" ? "Under way" : r.outcome === "paid" ? "Paid" : "Not paid"),
      document.createTextNode(" "),
      el("b", "", `${r.type}, ${r.pay}`),
      document.createTextNode(`: ${route}. ${r.where ? `${r.where}, ` : ""}${when(r.at)}`),
    );
    li.title = li.textContent ?? "";
    list.append(li);
  }
  const top = el("div", "sr-top");
  top.append(sum);
  const entries = pages(Array.from(list.children) as HTMLElement[], small ? 1 : 4, "Runs", "ul", "sr-runs");
  const history = div("sr-history");
  history.append(key, ...(v.money.length > 1 ? [chart] : []), entries, top);
  const parts: HTMLElement[] = [card, history];
  if (small) {
    history.hidden = true;
    const button = action("History   /   " + v.taken + " taken", "Toggle run history", () => {
      history.hidden = !history.hidden;
      card.hidden = !history.hidden;
      card.style.display = card.hidden ? "none" : "";
      button.textContent = history.hidden ? "History   /   " + v.taken + " taken" : "Back to current job";
      button.setAttribute("aria-expanded", String(!history.hidden));
      if (!history.hidden && v.money.length > 1) drawChart(chart, v.money);
    });
    button.setAttribute("aria-expanded", "false");
    parts.push(button);
  }
  if (clear) {
    const b = el("button", "", "Clear log");
    b.type = "button";
    b.setAttribute("aria-label", "Forget the runs, the money and the people in the notebook seen so far");
    let armed = 0;
    b.addEventListener("click", () => {
      if (Date.now() - armed < 4000) {
        armed = 0;
        clear();
      } else {
        armed = Date.now();
        b.textContent = "Press again";
        setTimeout(() => (b.textContent = "Clear log"), 4100);
      }
    });
    top.append(b);
  }
  host.replaceChildren(...parts);
  if (!history.hidden && v.money.length > 1) drawChart(chart, v.money);
}
