// What items, spells and equipping do, in words and figures, from what the cartridge says of them
// (../../romdata.ts, sent with the view as `facts`). Pure. The force and items panels share it.

import type { PanelView, RosterMember } from "../../panels.ts";
import type { ItemInfo, SpellInfo } from "../../romdata.ts";

export const itemFacts = (view: PanelView, index: number): ItemInfo | null => view.facts?.items[index] ?? null;
export const spellFacts = (view: PanelView, index: number, level: number): SpellInfo | null =>
  view.facts?.spells[`${index}:${level}`] ?? null;

const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);
const FIGURES = [
  ["ATT", "attack"],
  ["DEF", "defence"],
  ["AGI", "agility"],
  ["MOV", "move"],
] as const;

/** A spell's effect in a few words; "" for one whose effect is not in figures. */
export function spellWords(s: SpellInfo): string {
  const area = s.radius ? `, area ${s.radius}` : "";
  const reach = s.reach[1] > 1 ? `, range ${s.reach[0] === s.reach[1] ? s.reach[1] : `${s.reach[0]}-${s.reach[1]}`}` : "";
  const power =
    s.kind === "attack" ? `Power ${s.power}` : s.kind === "heal" && s.power ? (s.power === 255 ? "Heals all" : `Heals ${s.power}`) : "";
  return `${power}${reach}${area}`.replace(/^, /, "").replace(/^r/, "R").replace(/^a/, "A");
}

/** What an item does: what it adds while equipped, or what using it does. */
export function itemWords(view: PanelView, index: number, spellName: (n: number) => string): string[] {
  const i = itemFacts(view, index);
  if (!i) return [];
  const out: string[] = FIGURES.filter(([, k]) => i[k]).map(([n, k]) => `${n} ${signed(i[k])}`);
  if (i.kind === "weapon" && i.reach[1] > 1) out.push(`Range ${i.reach[0] === i.reach[1] ? i.reach[1] : `${i.reach[0]}-${i.reach[1]}`}`);
  out.push(...i.also);
  if (i.use) {
    const s = spellFacts(view, i.use.spell, i.use.level);
    const words = s ? spellWords(s) : "";
    const heals = s?.kind === "heal" && s.power > 0;
    out.push(heals ? words : `Use: ${spellName(i.use.spell)}${words ? ` (${words.toLowerCase()})` : ""}`);
  }
  if (i.cursed) out.push("Cursed");
  return out;
}

/** What a shop pays for an item: three quarters of its price. */
export const sellPrice = (i: ItemInfo): number => Math.floor((i.price * 3) / 4);

export const canEquip = (i: ItemInfo, classIndex: number): boolean => i.kind !== "item" && ((i.classes >>> classIndex) & 1) === 1;

export interface Change {
  /** The figure that changes most to the point, and by how much. */
  name: string;
  by: number;
  /** It is equipped already. */
  has: boolean;
}

/** What equipping an item would change for a member, against what they wear of its kind now; null when their class may not. */
export function equipChange(view: PanelView, m: RosterMember, index: number): Change[] | null {
  const i = itemFacts(view, index);
  if (!i || !canEquip(i, m.class)) return null;
  const worn = m.items.find((s) => s.equipped && itemFacts(view, s.index)?.kind === i.kind);
  const old = worn ? itemFacts(view, worn.index) : null;
  const has = worn?.index === index;
  const all = FIGURES.filter(([, k]) => i[k] || old?.[k]).map(([name, k]) => ({ name, by: i[k] - (old?.[k] ?? 0), has }));
  return all.length ? all : [{ name: "", by: 0, has }];
}

export const changeWords = (c: Change[]): string =>
  c[0].has
    ? "Equipped"
    : c.every((x) => x.by === 0)
      ? "Same"
      : c
          .filter((x) => x.by)
          .map((x) => `${x.name} ${signed(x.by)}`)
          .join(" ");
