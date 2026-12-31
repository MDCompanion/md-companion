// Herzog Zwei's Buy panel: everything this battlefield's order menu sells, compared before the
// money goes. First the units, in three tables (Fight, Drive, Beats); a tap on one opens its page:
// every order in plain words, what it costs with the unit, what that leaves and when it is ready.
// A tap on an order buys it; with "Explain orders" on (off at first, kept) it only shows the words, and
// Buy buys. The panel opens the game's own menu and steps it to that unit and order by the pad, A buys and C closes
// it (touch.ts Buyer), at the game's own speed and prices. Again repeats the last purchase in one tap.
// With the game's menu open the page shows the unit and order the player's cursor is on.
//
// Both pages are laid out by plain code in device pixels (`buyPage`, tested and drawn in Node), then
// put on a canvas in the panels' letters. Every word is at the look's body size: Size 4 on a
// handheld's second screen. A box too narrow for the tables takes smaller letters; one too low scrolls.

import type { PagePanel, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import type { HzPageViews } from "../artmap.ts";
import { GAIN, MARKS, wrap } from "../../shared/comparetable.ts";
import { el } from "../../shared/dom.ts";
import { UNIT_KINDS, UNIT_SHORT, duel, mechShots, orderWords } from "../figures.ts";
import type { Figures } from "../figures.ts";
import { SQUARES } from "../panels.ts";

export const BUY_STYLE = `
  .hz-buy { width: 100%; height: 100%; overflow: hidden auto; color: #dfe4ec; }
  .hz-buy canvas { display: block; }
`;

export interface BuyUnit {
  type: number;
  name: string;
  price: number;
  /** The price with its cheapest order. */
  least: number;
  figures: Figures | null;
}
/** The panel's contents as plain data. */
export interface BuyLayout {
  on: boolean;
  money: number;
  units: BuyUnit[];
  /** The unit whose page is open, and its orders with their whole cost. */
  open: BuyUnit | null;
  orders: { order: number; name: string; cost: number; words: string }[];
  order: number;
  /** A tap on an order only explains it. */
  explain: boolean;
  /** The last unit and order bought, to buy again with one tap, when this battlefield sells it. */
  again: { type: number; order: number; name: string; cost: number } | null;
  /** Why the HQ takes no order now, or "". */
  busy: string;
  note: string;
}

/** `opened`: the unit whose page is open (-1: the tables); `order`: the one picked there (-1: none yet). */
export function buyLayout(view: HzPageViews, opened: number, order = -1): BuyLayout {
  const me = view.sides?.[0];
  const shop = view.on ? view.touch.shop : [];
  const units = shop.map((u) => ({
    type: u.type,
    name: u.name,
    price: u.price,
    least: u.price + Math.min(...u.orders.map((o) => o.fee)),
    figures: view.figures.find((f) => f.type === u.type) ?? null,
  }));
  const open = units.find((u) => u.type === opened) ?? null;
  const orders = open
    ? shop
        .find((u) => u.type === open.type)!
        .orders.map((o) => ({
          order: o.order,
          name: o.name,
          cost: open.price + o.fee,
          words: open.figures ? orderWords(o.order, open.figures, view.edge) : "",
        }))
    : [];
  const picked =
    orders.find((o) => o.order === order) ?? orders.find((o) => me?.last?.type === opened && o.order === me.last.order) ?? orders[0];
  const [busy, why] = view.carried
    ? ["Hands full", "Put down your unit first or you'll change its orders."]
    : me?.production === "building"
      ? ["HQ is building", `Your HQ is building ${me.building?.type ?? "a unit"}, ready in ${me.seconds} s.`]
      : me?.production === "ready"
        ? ["One is waiting", `${me.building?.type ?? "A unit"} is ready at your HQ: collect it first.`]
        : ["", ""];
  const lastUnit = me?.last ? shop.find((u) => u.type === me.last!.type) : undefined;
  const lastOrder = lastUnit?.orders.find((o) => o.order === me!.last!.order);
  return {
    on: view.on,
    money: me?.money ?? 0,
    units,
    open,
    orders,
    order: picked?.order ?? -1,
    explain: view.explain,
    again:
      lastUnit && lastOrder
        ? { type: lastUnit.type, order: lastOrder.order, name: `${lastUnit.name}, ${lastOrder.name}`, cost: lastUnit.price + lastOrder.fee }
        : null,
    busy,
    note: view.on ? view.touch.note || why : "Shown during a battle.",
  };
}

export type BuyTab = "fight" | "drive" | "beats";
export type BuyTap =
  | { tab: BuyTab }
  | { unit: number }
  | { order: number }
  | { explain: boolean }
  | { buy: { type: number; order: number } };
export type BuyTone = "text" | "figure" | "good" | "bad" | "line" | "band";
export type BuyOp =
  /** `columns`: digits all as wide, to stand under each other. */
  | { op: "text"; x: number; y: number; px: number; tone: BuyTone; text: string; columns: boolean }
  | { op: "down"; x: number; y: number; k: number; tone: BuyTone }
  | { op: "rect"; x: number; y: number; w: number; h: number; tone: BuyTone };
/** How wide a text is; `columns` in the digits for tables. */
export type BuyMeasure = (text: string, px: number, columns?: boolean) => number;
export interface BuyPage {
  ops: BuyOp[];
  taps: { x: number; y: number; w: number; h: number; tap: BuyTap }[];
  /** What it takes; more than the box is wide: try smaller letters. */
  width: number;
  height: number;
}

/** `down`: an arrow down before it, the foe wins: no side's colour, and to be told without any. */
type Cell = [text: string, tone: BuyTone, down?: boolean];
const DASH: Cell = ["-", "text"];
const seconds = (n: number) => `${n.toFixed(1)}s`;

/** A tab's heads, each unit's cells and what the columns mean. The best of a column is green. */
function table(tab: BuyTab, v: BuyLayout, edge: number): { heads: string[]; rows: Cell[][]; legend: string } {
  const best = (get: (f: Figures) => number) => Math.max(...v.units.map((u) => (u.figures ? get(u.figures) : 0)));
  const cell = (n: number, top: number, text = String(n)): Cell => (n ? [text, n === top ? "good" : "text"] : DASH);
  const weapon = (f: Figures) => f.gun ?? f.missile;
  const rate = (f: Figures) => 60 / (weapon(f)?.every ?? Number.POSITIVE_INFINITY);
  if (tab === "fight") {
    const tops = [best((f) => f.armour), best((f) => weapon(f)?.harm ?? 0), best(rate), best((f) => weapon(f)?.reach ?? 0)];
    return {
      heads: ["Price", "Armour", "Harm", "Rate", "Reach"],
      rows: v.units.map(({ price, least, figures: f }) => [
        [String(price), v.money < least ? "bad" : "figure"],
        ...(f
          ? [
              cell(f.armour, tops[0]!),
              cell(weapon(f)?.harm ?? 0, tops[1]!),
              cell(rate(f), tops[2]!, String(Math.round(rate(f) * 100) / 100)),
              cell(weapon(f)?.reach ?? 0, tops[3]!),
            ]
          : [DASH, DASH, DASH, DASH]),
      ]),
      legend: "Rate: shots a second. Reach: squares, 10 to a screen. SAM hits the mech only, GRM all, the rest no flying mech.",
    };
  }
  if (tab === "drive") {
    const tops = [best((f) => f.speed), best((f) => f.drives ?? 0)];
    const quick = Math.min(...v.units.map((u) => u.figures?.build ?? Number.POSITIVE_INFINITY));
    return {
      heads: ["Speed", "Fuel", "Shots", "Ready", "Left"],
      rows: v.units.map((u) => {
        const f = u.figures;
        const left = v.money - u.least;
        const leaves: Cell = [String(left), left < 0 ? "bad" : "figure"];
        return f
          ? [
              cell(Math.round(f.speed), Math.round(tops[0]!)),
              !f.speed ? DASH : f.drives === null ? ["Any", "good"] : [String(f.drives), "text"],
              [String((f.gun?.count ?? 0) || (f.missile?.count ?? 0) || "-"), "text"],
              [seconds(f.build), f.build === quick ? "good" : "text"],
              leaves,
            ]
          : [DASH, DASH, DASH, DASH, leaves];
      }),
      legend: `Fuel: squares on a full tank, the map is ${SQUARES} wide. Stuck at a cliff burns fuel too. Left: after the cheapest order.`,
    };
  }
  return {
    heads: [...v.units.map((u) => UNIT_SHORT[u.type] ?? u.name), "Mech"],
    rows: v.units.map(({ figures: f }) => {
      if (!f) return [...v.units.map(() => DASH), DASH];
      const mech = mechShots(f);
      return [
        ...v.units.map(({ figures: foe }): Cell => {
          if (!foe) return DASH;
          const d = duel(f, foe, edge);
          return [d.shots === null ? "-" : String(d.shots), d.wins > 0 ? "good" : d.wins < 0 ? "bad" : "text", d.wins < 0];
        }),
        mech === null ? DASH : [String(mech), "text"],
      ];
    }),
    legend: "Shots to destroy each foe. Green: yours wins alone. Arrow down: the foe wins. A dash: it never can.",
  };
}

/** One of the two pages in a box of `width` by `height` device pixels, letters of Size `k`. */
export function buyPage(
  v: BuyLayout,
  tab: BuyTab,
  edge: number,
  width: number,
  height: number,
  k: number,
  measure: BuyMeasure,
  caps = false,
): BuyPage {
  const u = 10 * k;
  const say = (s: string) => (caps ? s.toUpperCase() : s);
  const wide = (s: string, columns = false) => measure(say(s), u, columns);
  const ops: BuyOp[] = [];
  const taps: BuyPage["taps"] = [];
  let most = 0;
  const text = (s: string, x: number, y: number, tone: BuyTone = "text", columns = false): void => {
    ops.push({ op: "text", x: Math.round(x), y: Math.round(y), px: u, tone, text: say(s), columns });
    most = Math.max(most, x + wide(s, columns));
  };
  const right = (s: string, x: number, y: number, tone: BuyTone = "text") => text(s, x - wide(s), y, tone);
  const rect = (x: number, y: number, w: number, h: number, tone: BuyTone) =>
    ops.push({ op: "rect", x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), tone });
  /** The letters are seven tenths of their size tall: their top for a line in the middle of a box. */
  const mid = (y: number, h: number) => y + (h - u * 0.7) / 2;
  const button = (x: number, y: number, w: number, h: number, tone: BuyTone, tap?: BuyTap): void => {
    const t = Math.max(1, Math.round(k * 0.75));
    rect(x, y, w, h, "band");
    rect(x, y, w, t, tone);
    rect(x, y + h - t, w, t, tone);
    rect(x, y, t, h, tone);
    rect(x + w - t, y, t, h, tone);
    if (tap) taps.push({ x, y, w, h, tap });
  };
  const lines = (s: string, x: number, y: number, w: number, tone: BuyTone = "text"): number => {
    const all = s ? wrap(say(s), u, w, measure) : [];
    for (const [i, line] of all.entries()) text(line, x, y + i * u * 1.15, tone);
    return all.length * u * 1.15;
  };
  const tall = (s: string, w: number) => (s ? wrap(say(s), u, w, measure).length * u * 1.15 : 0);
  const pad = u * 0.3;
  const money = `${v.money}G`;
  if (!v.on) {
    const end = lines(v.note, pad, pad, width - 2 * pad);
    return { ops, taps, width: most, height: end + pad };
  }

  if (v.open) {
    const unit = v.open;
    const picked = v.orders.find((o) => o.order === v.order)!;
    const top = u * 1.9;
    const back = wide("Units") + u;
    button(0, 0, back, top, "line", { unit: -1 });
    text("Units", u * 0.5, mid(0, top));
    const kind = UNIT_KINDS[unit.type];
    const title = kind ? `${unit.name}: ${kind}` : unit.name;
    text(back + u * 0.7 + wide(title) + u + wide(money) <= width ? title : unit.name, back + u * 0.7, mid(0, top));
    right(money, width, mid(0, top), "figure");
    const foot = tall(v.note, width - pad);
    const y0 = top + u * 0.35;
    const room = Math.max(height, y0 + u * 12) - y0 - (foot ? foot + u * 0.2 : 0);
    // The orders, one under the other, each with the whole cost.
    const col = Math.max(wide("Explain orders"), ...v.orders.map((o) => Math.max(wide(o.name), wide(`${o.cost}G`)))) + u;
    const each = Math.min(u * 2.7, room / (v.orders.length + 1));
    for (const [i, o] of v.orders.entries()) {
      const y = y0 + i * each;
      const h = each - u * 0.2;
      button(0, y, col, h, o === picked ? "figure" : "line", v.explain ? { order: o.order } : { buy: { type: unit.type, order: o.order } });
      const from = y + (h - u * 1.75) / 2;
      text(o.name, u * 0.5, from);
      text(`${o.cost}G`, u * 0.5, from + u * 1.05, o.cost > v.money ? "bad" : "figure");
    }
    const under = y0 + v.orders.length * each;
    button(0, under, col, each - u * 0.2, v.explain ? "good" : "line", { explain: !v.explain });
    text("Explain orders", u * 0.5, mid(under, each - u * 0.2), v.explain ? "good" : "text");
    const end = under + each;
    // What the picked one does, and what it comes to.
    const x = col + u * 0.7;
    const w = width - x;
    let y = y0 + lines(picked.words, x, y0, w) + u * 0.4;
    const bar = u * 2.2;
    const sums: [string, string, BuyTone][] = [
      ["Leaves you", `${v.money - picked.cost}G`, v.money < picked.cost ? "bad" : "figure"],
      ...(unit.figures ? [["Ready in", seconds(unit.figures.build), "figure"] as [string, string, BuyTone]] : []),
    ];
    y = Math.max(y, y0 + room - bar - u * 0.3 - sums.length * u * 1.15);
    for (const [label, value, tone] of sums) {
      text(label, x, y);
      right(value, width, y, tone);
      y += u * 1.15;
    }
    y += u * 0.1;
    const short = v.money < picked.cost;
    const can = !v.busy && !short;
    const label = v.busy || (short ? `${picked.cost - v.money}G short` : v.explain ? `Buy ${picked.cost}G` : "Tap an order to buy");
    // With the words asked for, this is the button that buys; else each order is.
    if (v.explain) button(x, y, w, bar, can ? "figure" : "line", can ? { buy: { type: unit.type, order: picked.order } } : undefined);
    text(label, v.explain ? x + (w - wide(label)) / 2 : x, mid(y, bar), short && !v.busy ? "bad" : can ? "figure" : "text");
    y = Math.max(y + bar + u * 0.2, end);
    if (foot) y += lines(v.note, pad, y, width - pad);
    // The words need a column to stand in.
    return { ops, taps, width: Math.max(most, w < u * 9 ? width + 1 : 0), height: y };
  }

  // The tables.
  const tabs: [BuyTab, string][] = [
    ["fight", "Fight"],
    ["drive", "Drive"],
    ["beats", "Beats"],
  ];
  const high = u * 1.9;
  const each = Math.min(u * 6, (width - wide(money) - u * 0.8) / 3);
  for (const [i, [id, name]] of tabs.entries()) {
    button(i * each, 0, each - u * 0.25, high, id === tab ? "figure" : "line", { tab: id });
    text(name, i * each + (each - u * 0.25 - wide(name)) / 2, mid(0, high), id === tab ? "figure" : "text");
  }
  right(money, width, mid(0, high), "figure");
  const t = table(tab, v, edge);
  const { heads, rows } = t;
  const names = Math.max(...v.units.map((unit) => wide(unit.name))) + pad;
  const arrow = u * 0.75;
  const cellWide = ([words, , down]: Cell) => wide(words, true) + (down ? arrow : 0);
  const cols = heads.map((h, i) => Math.max(wide(h), ...rows.map((r) => cellWide(r[i]!))));
  const takes = names + cols.reduce((n, c) => n + c, 0) + pad;
  const gap = Math.max(u * 0.15, Math.min(u * 0.35, (width - takes) / cols.length));
  const need = takes + gap * cols.length;
  most = Math.max(most, need);
  const spare = Math.max(0, width - need) / cols.length;
  const ends: number[] = [];
  let x = names;
  for (const c of cols) ends.push((x += c + gap + spare));
  let y = high + u * 0.3;
  for (const [i, h] of heads.entries()) right(h, ends[i]!, y);
  y += u * 1.05;
  const again = v.again && `Again: ${v.again.name}`;
  const foot = tall(t.legend, width - pad) + tall(v.note, width - pad) + (again ? u * 1.95 : 0) + u * 0.25;
  const rowHigh = Math.max(u * 1.2, Math.min(u * 2.1, (height - y - foot) / v.units.length));
  for (const [i, unit] of v.units.entries()) {
    rect(0, y, width, Math.max(1, Math.round(k / 2)), "line");
    text(unit.name, pad, mid(y, rowHigh));
    for (const [c, cell] of rows[i]!.entries()) {
      const [words, tone, down] = cell;
      text(words, ends[c]! - wide(words, true), mid(y, rowHigh), tone, true);
      if (down) ops.push({ op: "down", x: Math.round(ends[c]! - cellWide(cell)), y: Math.round(mid(y, rowHigh)), k, tone });
    }
    taps.push({ x: 0, y, w: width, h: rowHigh, tap: { unit: unit.type } });
    y += rowHigh;
  }
  rect(0, y, width, Math.max(1, Math.round(k / 2)), "line");
  y += u * 0.2;
  if (again) {
    const { type, order, cost } = v.again!;
    const h = u * 1.75;
    button(0, y, width, h, "line", { buy: { type, order } });
    const price = `${cost}G`;
    const room = width - wide(price) - u * 1.5;
    text(wide(again) <= room ? again : v.again!.name, u * 0.5, mid(y, h));
    right(price, width - u * 0.5, mid(y, h), cost > v.money ? "bad" : "figure");
    y += u * 1.95;
  }
  y += lines(v.note, pad, y, width - pad, "figure");
  y += lines(t.legend, pad, y, width - pad);
  return { ops, taps, width: most, height: y };
}

/** What each panel root shows: the panel's own state; the game's menu is untouched until Buy or Again. */
const shown = new WeakMap<HTMLElement, { tab: BuyTab; unit: number; order: number; menu: string }>();

export const buyPanel: PagePanel<HzPageViews> = {
  id: "buy",
  title: "Buy",
  draw(root: HTMLElement, view: HzPageViews, size: PanelSize, tools?: PanelTools) {
    const at = shown.get(root) ?? { tab: "fight", unit: -1, order: -1, menu: "" };
    shown.set(root, at);
    // The game's own menu, moved by the player, opens the same unit and order here; shut, the tables come back.
    if (!view.touch.busy) {
      const menu = view.menu ? `${view.menu.type} ${view.menu.order}` : "";
      if (menu !== at.menu)
        Object.assign(at, view.menu ? { unit: view.menu.type, order: view.menu.order } : { unit: -1, order: -1 }, { menu });
    }
    let box = root.querySelector<HTMLElement>(":scope > .hz-buy");
    if (!box) {
      box = el("div", "hz-buy");
      box.append(el("canvas"));
      root.replaceChildren(box);
    }
    const canvas = box.firstElementChild as HTMLCanvasElement;
    const v = buyLayout(view, at.unit, at.order);
    const dpr = globalThis.devicePixelRatio || 1;
    const css = getComputedStyle(box);
    const themed = box.classList.contains("gs-on");
    const scale = themed ? (root.closest<HTMLElement>(".pp-surface") ?? root).dataset.gsScale : undefined;
    // Without the game's look the letters are as large, in whole tens of pixels.
    const body = Number(scale?.split(",")[0]) || Math.max(2, Math.floor((Math.max(size.mm * dpr, 5.8) * 5.2) / 10));
    const width = Math.floor(size.width * dpr);
    const height = Math.floor(size.height * dpr);
    const key = JSON.stringify([v, at, view.edge.harm, body, width, height, css.fontFamily, css.color, css.textTransform]);
    if (box.dataset.drawn === key || width < 1 || height < 1) return;
    box.dataset.drawn = key;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const columnFamily = (themed && css.getPropertyValue("--gs-font-columns").trim()) || "";
    const font = (px: number, columns = false) => `${px}px ${columns && columnFamily ? `${columnFamily}, ` : ""}${css.fontFamily}`;
    const measure: BuyMeasure = (text, px, columns) => {
      ctx.font = font(px, columns);
      return ctx.measureText(text).width;
    };
    const caps = css.textTransform === "uppercase";
    let k = body;
    let page = buyPage(v, at.tab, view.edge.harm, width, height, k, measure, caps);
    while (page.width > width + 0.5 && k > 1) page = buyPage(v, at.tab, view.edge.harm, width, height, --k, measure, caps);
    canvas.width = width;
    canvas.height = Math.max(1, Math.min(height, Math.ceil(page.height)));
    // Lower than its page the box scrolls.
    if (page.height > height) canvas.height = Math.ceil(page.height);
    canvas.style.width = `${canvas.width / dpr}px`;
    canvas.style.height = `${canvas.height / dpr}px`;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", page.ops.flatMap((o) => (o.op === "text" ? [o.text] : [])).join(", "));
    const colours: Record<BuyTone, string> = {
      text: css.color,
      figure: (themed && css.getPropertyValue("--gs-figure").trim()) || "#ffd36b",
      good: GAIN,
      // Orange: red and blue are the two sides'.
      bad: "#ff9b3d",
      line: "#5a6478",
      band: "#10141d",
    };
    ctx.textBaseline = "alphabetic";
    for (const o of page.ops) {
      ctx.fillStyle = colours[o.tone];
      if (o.op === "rect") ctx.fillRect(o.x, o.y, o.w, o.h);
      else if (o.op === "down") {
        for (const [row, bits] of MARKS.down.rows.entries())
          for (let c = 0; c < MARKS.down.width; c++) if (bits & (0x80 >> c)) ctx.fillRect(o.x + c * o.k, o.y + row * o.k, o.k, o.k);
      } else {
        ctx.font = font(o.px, o.columns);
        ctx.fillText(o.text, o.x, o.y + o.px * 0.7);
      }
    }
    canvas.onclick = (e) => {
      const r = canvas.getBoundingClientRect();
      const x = ((e.clientX - r.left) * canvas.width) / r.width;
      const y = ((e.clientY - r.top) * canvas.height) / r.height;
      const hit = page.taps.find((t) => x >= t.x && x < t.x + t.w && y >= t.y && y < t.y + t.h)?.tap;
      if (!hit) return;
      if ("buy" in hit || "explain" in hit) {
        tools?.act(hit);
        // Bought from the list of orders: back to the units, so the next one is two taps again. One the HQ
        // cannot take now stays, with its words and why.
        if ("buy" in hit && !v.explain && at.unit !== -1) {
          const cost = v.orders.find((o) => o.order === hit.buy.order)?.cost ?? 0;
          Object.assign(at, v.busy || cost > v.money ? { order: hit.buy.order } : { unit: -1, order: -1 });
          buyPanel.draw(root, view, size, tools);
        }
      } else {
        Object.assign(at, "tab" in hit ? { tab: hit.tab } : "unit" in hit ? { unit: hit.unit, order: -1 } : { order: hit.order });
        buyPanel.draw(root, view, size, tools);
      }
    };
  },
};
