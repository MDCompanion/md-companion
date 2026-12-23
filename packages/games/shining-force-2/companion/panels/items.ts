// The items: what each member carries, the Caravan, and the shops visited, with what any item
// does and who may use it at a tap. While a shop's list is open in the game, the list itself with
// the marked item in full: what it would change for each member, and whether the gold is there.

import type { PanelView, RosterMember, ShopVisit } from "../../panels.ts";
import { placeName } from "../../romdata.ts";
import { memberPortrait } from "../../portraits.ts";
import { art } from "../pixels.ts";
import { esc } from "../ui.ts";
import type { Panel, PanelContext } from "../ui.ts";
import { changeWords, equipChange, itemFacts, itemWords, sellPrice } from "./gear.ts";
import { lineUp } from "./party.ts";
import { dressed, paint } from "./style.ts";

const STYLE = `
#p-items .it-tabs { display: flex; gap: calc(var(--u) * 1.5); flex: none; }
#p-items .it-tabs button { flex: 1; }
#p-items .it-main { flex: 1; min-height: 0; position: relative; display: flex; gap: calc(var(--u) * 1.5); }
#p-items .it-list { display: flex; flex-direction: column; gap: calc(var(--u) * 1.3); }
#p-items .it-who { display: grid; grid-template-columns: calc(var(--u) * 25) minmax(0, 1fr); gap: calc(var(--u) * 1.2); align-items: center; }
#p-items .it-who > span:first-child { display: grid; justify-items: center; }
#p-items .it-grid { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--u) * 1); }
#p-items .it { display: flex !important; align-items: center; gap: calc(var(--u) * 1.4); min-height: calc(var(--u) * 11) !important; padding: calc(var(--u) * 0.6) calc(var(--u) * 1.2); }
#p-items .it.worn:not(.on) { border-color: var(--warn); }
#p-items .it .grow { display: block; }
/* What an item does: over the foot of the list until closed; beside the list while a shop's list is open. */
#p-items .it-one { position: absolute; left: 0; right: 0; bottom: 0; max-height: 100%; overflow-y: auto; touch-action: pan-y; background: var(--panel); border-width: 2px; border-color: var(--warn); display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: calc(var(--u) * 1) calc(var(--u) * 4); align-content: start; }
#p-items .it-one > div { display: flex; flex-direction: column; gap: calc(var(--u) * 1); min-width: 0; }
#p-items .it-close { grid-column: 1 / -1; }
#p-items .shop .it-grid { grid-template-columns: minmax(0, 1fr); }
#p-items .shop .it-one { position: static; flex: none; width: 52%; grid-template-columns: minmax(0, 1fr); }
#p-items .shop .it-close { display: none; }
#p-items .narrow .it-grid, #p-items .narrow .it-one { grid-template-columns: minmax(0, 1fr); }
#p-items .narrow.shop .it-main { flex-direction: column; }
#p-items .narrow.shop .it-one { width: auto; }
`;

export type Tab = "carried" | "caravan" | "shops";
const TABS: [Tab, string][] = [
  ["carried", "Carried"],
  ["caravan", "Caravan"],
  ["shops", "Shops"],
];

/** Items with how many of each, by kind (weapons, rings, the rest) and then by number. */
export function counted(view: PanelView, items: readonly number[]): { index: number; n: number }[] {
  const n = new Map<number, number>();
  for (const i of items) n.set(i, (n.get(i) ?? 0) + 1);
  const rank = (i: number) => ["item", "ring", "weapon"].indexOf(itemFacts(view, i)?.kind ?? "item");
  return [...n].map(([index, count]) => ({ index, n: count })).sort((a, b) => rank(a.index) - rank(b.index) || a.index - b.index);
}

/** One item as a thing to tap. `note` goes under its name. */
function itemButton(ctx: PanelContext, index: number, note: string, on: boolean, worn = false): string {
  return `<button type="button" class="card it${worn ? " worn" : ""}${on ? " on" : ""}" data-item="${index}">${art(`i${index}`, 8)}<span class="grow"><span class="t3 cut" style="display:block">${esc(ctx.name("item", index))}</span>${note ? `<span class="t3 dim cut" style="display:block">${esc(note)}</span>` : ""}</span></button>`;
}

function carriedHtml(ctx: PanelContext, picked: number | null): string {
  return lineUp(ctx.view.roster)
    .map(
      (m) =>
        `<div class="it-who"><span>${m.sprite === undefined ? "" : art(`s${m.sprite}`, 9)}<span class="t3 cut" style="max-width:100%">${esc(ctx.member(m.index))}</span></span><div class="it-grid">${
          m.items
            .map((i) => itemButton(ctx, i.index, i.broken ? "Broken" : i.equipped ? "Equipped" : "", i.index === picked, i.equipped))
            .join("") || `<span class="dim t3">Nothing carried</span>`
        }</div></div>`,
    )
    .join("");
}

function shopHtml(ctx: PanelContext, s: ShopVisit, picked: number | null): string {
  return `<div class="gold">${esc(ctx.view.labels.map[s.map] ?? placeName(s.map))}</div><div class="it-grid">${s.items.map((i) => itemButton(ctx, i, `${itemFacts(ctx.view, i)?.price ?? ""} gold`, i === picked)).join("")}</div>`;
}

/** Who may equip an item and what it changes for them, the most gained first. */
export function fits(view: PanelView, index: number): { m: RosterMember; words: string; best: number; has: boolean }[] {
  return view.roster
    .flatMap((m) => {
      const c = equipChange(view, m, index);
      return c ? [{ m, words: changeWords(c), best: c.reduce((n, x) => n + x.by, 0), has: c[0].has }] : [];
    })
    .sort((a, b) => b.best - a.best);
}

function oneHtml(ctx: PanelContext, index: number, shop: boolean): string {
  const i = itemFacts(ctx.view, index);
  const words = itemWords(ctx.view, index, (n) => ctx.name("spell", n));
  const gold = ctx.live.money ?? ctx.view.money ?? 0;
  const price = !i
    ? ""
    : shop
      ? `<div class="row"><span class="t5 ${gold >= i.price ? "gold" : "bad"}">${i.price} gold</span>${gold >= i.price ? "" : `<span class="t3 bad">${i.price - gold} short</span>`}</div>`
      : `<div class="t3 dim">${i.keep ? "Shops do not buy it" : `Costs ${i.price}, sells for ${sellPrice(i)}`}</div>`;
  const who = fits(ctx.view, index);
  const list = who
    .map(
      ({ m, words: w, best, has }) =>
        `<div class="row">${art(`p${memberPortrait(m.index, m.class)}`, 8)}<span class="cut grow">${esc(ctx.member(m.index))}</span><span class="t3 ${has ? "dim" : best > 0 ? "good" : best < 0 ? "bad" : "dim"}">${esc(w)}</span></div>`,
    )
    .join("");
  const wearable = i && i.kind !== "item";
  return `<div><div class="row">${art(`i${index}`, 13)}<span class="t5 gold grow">${esc(ctx.name("item", index))}</span></div>${words.map((w) => `<div>${esc(w)}</div>`).join("")}${price}</div>${wearable ? `<div>${list || `<span class="dim">Nobody here can equip it</span>`}</div>` : "<div></div>"}<button type="button" class="fr it-close" data-close="1">Close</button>`;
}

interface State {
  root: HTMLElement;
  tabs: HTMLElement;
  list: HTMLElement;
  one: HTMLElement;
  ctx: PanelContext;
  tab: Tab;
  picked: number | null;
  /** The shop's marker when an item was tapped instead: the tap holds until the marker moves. */
  marker: number | null;
}
const states = new WeakMap<HTMLElement, State>();

function update(st: State): void {
  const { ctx } = st;
  const { view } = ctx;
  st.root.classList.toggle("narrow", st.root.clientWidth > 0 && st.root.clientWidth < st.root.clientHeight);
  const shop = ctx.live.shop ?? null;
  if (shop && shop.chosen !== st.marker) {
    st.marker = shop.chosen;
    st.picked = shop.chosen;
  }
  paint(
    st.tabs,
    TABS.map(([id, name]) => `<button type="button" class="fr" data-tab="${id}" aria-pressed="${st.tab === id}">${name}</button>`).join(""),
  );
  let html: string;
  if (shop)
    html = `<div class="it-grid">${shop.items.map((i) => itemButton(ctx, i, `${itemFacts(view, i)?.price ?? ""} gold`, i === st.picked)).join("")}</div>`;
  else if (st.tab === "carried") html = carriedHtml(ctx, st.picked) || `<p class="note">Items show here once a game is under way.</p>`;
  else if (st.tab === "caravan") {
    const held = counted(view, view.storage?.items ?? []);
    html = held.length
      ? `<div class="it-grid">${held.map((h) => itemButton(ctx, h.index, h.n > 1 ? `${h.n} of them` : "", h.index === st.picked)).join("")}</div>`
      : `<p class="note">The Caravan holds nothing yet.</p>`;
  } else
    html =
      [...view.shops]
        .reverse()
        .map((s) => shopHtml(ctx, s, st.picked))
        .join("") || `<p class="note">Every shop you look in is kept here, with its prices.</p>`;
  paint(st.list, html);
  st.root.classList.toggle("shop", shop !== null);
  st.tabs.hidden = shop !== null;
  st.one.hidden = st.picked === null;
  if (st.picked !== null) paint(st.one, oneHtml(ctx, st.picked, shop !== null || st.tab === "shops"));
}

export const panel: Panel = {
  id: "items",
  title: "Items",
  render(body, ctx) {
    dressed("p-items-style", STYLE);
    let st = states.get(body);
    if (!st || !body.contains(st.root)) {
      const root = document.createElement("div");
      root.className = "sf";
      root.innerHTML = `<div class="it-tabs"></div><div class="it-main"><div class="scroll it-list"></div><div class="card it-one"></div></div>`;
      body.replaceChildren(root);
      const q = (sel: string) => root.querySelector(sel) as HTMLElement;
      const made: State = {
        root,
        tabs: q(".it-tabs"),
        list: q(".it-list"),
        one: q(".it-one"),
        ctx,
        tab: "carried",
        picked: null,
        marker: null,
      };
      root.addEventListener("click", (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>("[data-tab], [data-item], [data-close]");
        if (!b) return;
        if (b.dataset.tab) {
          made.tab = b.dataset.tab as Tab;
          made.picked = null;
          made.list.scrollTop = 0;
        } else made.picked = b.dataset.item === undefined ? null : Number(b.dataset.item);
        update(made);
      });
      st = made;
      states.set(body, st);
    }
    st.ctx = ctx;
    update(st);
  },
};
