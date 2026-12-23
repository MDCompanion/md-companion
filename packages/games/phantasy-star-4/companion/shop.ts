// Phantasy Star IV's Shop panel: the item under the game's cursor, what it costs and leaves in the
// purse, and for gear what each member would gain or lose by it, beside their portraits; for other
// things what they do, with the party's HP and TP to judge what is needed.

import type { PagePanel, PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import type { PanelViews } from "../panels.ts";
import { titled } from "../romdata.ts";
import type { PS4More } from "../screen.ts";
import type { Comparison, ShopView } from "../shop.ts";
import { esc, face, memberCard, narrowOf, paint, rootOf } from "./look.ts";

const CSS = `
.p4-shop .head { display: grid; grid-template-columns: 1fr max-content; gap: calc(var(--u) * 0.8) calc(var(--u) * 2); align-items: center; padding: calc(var(--u) * 1) calc(var(--u) * 1.4); flex: none; }
.p4-shop .head > :nth-child(2n) { text-align: right; }
.p4-shop .rows { display: flex; flex-direction: column; gap: calc(var(--u) * 0.8); }
.p4-shop .m { display: flex; gap: calc(var(--u) * 1.4); align-items: center; padding: calc(var(--u) * 0.6) calc(var(--u) * 1); }
.p4-shop .m > div { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: calc(var(--u) * 0.4); }
.p4-shop .m.best { border-color: var(--green); }
.p4-shop .gains { display: flex; flex-wrap: wrap; gap: 0 calc(var(--u) * 3); align-items: center; }
.p4-shop .none { display: flex; align-items: center; gap: calc(var(--u) * 1); padding: calc(var(--u) * 0.6) calc(var(--u) * 1); }
.p4-shop .none .face { opacity: 0.45; }
.p4-shop .what { flex: 1; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; gap: calc(var(--u) * 2); min-height: 0; }
.p4-shop.narrow .head { grid-template-columns: 1fr; }
.p4-shop.narrow .head > :nth-child(2n) { text-align: left; }
`;
const WORDS: Record<string, string> = {
  STR: "Strength",
  MNT: "Mental",
  AGI: "Agility",
  DEX: "Dexterity",
  ATK: "Attack",
  DEF: "Defence",
  MDF: "Magic def.",
};
const n = (value: number): string => value.toLocaleString("en-US");

/** What a purchase leaves, or what is missing for it; what a sale brings the purse to. */
function purse(s: ShopView): string {
  if (s.selling) return s.price ? `${n(s.meseta + s.price)} after selling` : `<span class="red">Cannot be sold</span>`;
  return s.affordable ? `${n(s.meseta - s.price)} left after` : `<span class="red">${n(s.price - s.meseta)} short</span>`;
}

function member(m: Comparison, s: ShopView, portrait: string, terse: boolean): string {
  const name = `<span class="t5">${esc(titled(m.name))}</span>`;
  if (s.selling)
    return `<div class="box m">${portrait}<div>${name}<span class="dim">${m.equipped ? "Already equipped" : "Can wear it"}</span></div></div>`;
  // Attack and the defences first: they decide a purchase.
  const main = ["ATK", "DEF", "MDF"];
  const changes = [...m.changes].sort((a, b) => Number(main.includes(b.stat)) - Number(main.includes(a.stat)));
  const gains = changes
    .map(
      (c) =>
        `<span class="line"><span class="t5 nowrap ${c.difference > 0 ? "green" : "red"}">${c.difference > 0 ? "+" : "-"}${Math.abs(c.difference)}</span><span class="nowrap">${WORDS[c.stat] ?? c.stat}${terse ? "" : ` <span class="dim">${c.after}</span>`}</span></span>`,
    )
    .join("");
  const now = m.replaces.filter((r) => r !== "Empty").map((r) => titled(r));
  const instead = m.equipped ? "Wears it already" : now.length ? `for ${now.join(", ")}` : `${m.slot} free`;
  return `<div class="box m${m.best ? " best" : ""}">${portrait}<div><span class="line apart">${name}<span class="dim">${esc(instead)}</span></span>
  ${gains ? `<span class="gains">${gains}</span>` : `<span class="dim">No change</span>`}</div></div>`;
}

function html(s: ShopView, more: PS4More | null, size: PanelSize): string {
  const narrow = narrowOf(size);
  const idOf = (m: Comparison) => more?.party.find((p) => p.name === titled(m.name))?.id ?? -1;
  const portrait = (m: Comparison, k: number) => (more ? face(more, idOf(m), k) : "");
  const can = s.members.filter((m) => m.canUse);
  const cannot = s.members.filter((m) => !m.canUse);
  const have = [s.carried ? `${s.carried} in the bag` : "", s.worn ? `${s.worn} worn` : ""].filter(Boolean).join(", ") || "You have none";
  const head = `<div class="box head"><span class="t6 gold">${esc(titled(s.name))}</span><span class="t5 nowrap ${s.selling || s.affordable ? "" : "red"}">${s.selling ? "Sells for " : ""}${n(s.price)}${s.selling ? "" : " meseta"}</span>
  <span class="dim">${have}</span><span class="nowrap">${purse(s)}</span></div>`;
  // What it does, when selling too: the last chance to think better of it.
  const does = (s.selling && more?.bag.lines.find((l) => l.id === s.id)?.text) || s.effect;
  if (!s.members.length)
    return `${head}${does ? `<div class="box what pad"><span class="t5">${esc(does)}</span></div>` : ""}${
      more
        ? `<div class="party">${more.party.map((m) => `<div class="box${m.down ? " down" : ""}">${memberCard(more, m, more.party.length, narrow)}</div>`).join("")}</div>`
        : ""
    }`;
  const note = s.selling && s.effect === "Cannot sell" ? "" : s.selling ? `<span class="dim">One from the bag is sold.</span>` : "";
  return `${head}<div class="scroll"><div class="rows">${can.map((m) => member(m, s, portrait(m, narrow ? 1 : 2), can.length > 3)).join("")}${
    cannot.length
      ? `<div class="none">${cannot.map((m) => portrait(m, 1)).join("")}<span class="dim">${more ? "" : `${esc(cannot.map((m) => titled(m.name)).join(", "))} `}cannot wear it</span></div>`
      : ""
  }${note}</div></div>`;
}

export const shopPanel: PagePanel<PanelViews> = {
  id: "shop",
  title: "Shop",
  draw(host, { shop, more }, size) {
    if (shop) paint(rootOf(host, "p4-shop", size, CSS), html(shop, more ?? null, size));
  },
};
