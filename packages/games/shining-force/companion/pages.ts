// Shining Force's pages for a choice: what a shop's item would make of each member, what the priest makes
// of one, the two at the centre of a fight with the ground around them, and the goals. pagepanels.ts puts
// them beside the older pages. Words as in Shining Force II's panels. Browser only.

import type { PagePanel, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { base64ToBytes, cramPaletteRgb, decodeArtMap } from "../../shared/artmap.ts";
import { artMapCanvas } from "../../shared/artmappanel.ts";
import { GAIN, LOSS } from "../../shared/comparetable.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { withPictures } from "../companion.ts";
import type { ShowSecrets } from "../companion.ts";
import { GROWS, PROMOTES_FROM, PROMOTES_TO } from "../facts.ts";
import type { Chest, Promotion } from "../facts.ts";
import { equipChange } from "../panels.ts";
import type { Combatant, Field, ItemDef, Member, SfViews, Stat, Tables, UnitFacts } from "../panels.ts";
import { BATTLES, CHAPTER_END, CHAPTERS, FINDS, HEROES, winWords } from "../story.ts";

/** Where a foe can strike and where none can, as on Shining Force II's battle page. */
export const RISKY = "#ff6a50",
  SAFE = "#82c8ff";
const GOLD = "#ffe086";

export const PAGE_STYLE = `
  .sf1.page { font-size: calc(var(--mm) * 5.2); line-height: 1.25; gap: calc(var(--mm) * 1.2); }
  .sf1.page h3 { margin: 0; font-size: calc(var(--mm) * 6.4); line-height: 1.15; font-weight: 650; color: #f2d488; }
  .sf1.page p { margin: 0; }
  .sf1.page .line { display: flex; justify-content: space-between; gap: calc(var(--mm) * 2); }
  .sf1.page .line > :last-child { white-space: nowrap; text-align: right; }
  .sf1.page .good { color: ${GAIN}; }
  .sf1.page .bad { color: ${LOSS}; }
  .sf1.page .gold { color: ${GOLD}; }
  .sf1.page table { border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; }
  .sf1.page th, .sf1.page td { padding: calc(var(--mm) * 0.35) 0 calc(var(--mm) * 0.35) calc(var(--mm) * 2); text-align: right; white-space: nowrap; font-weight: 400; }
  .sf1.page th:first-child, .sf1.page td:first-child { text-align: left; padding-left: 0; }
  .sf1.page tr + tr td { border-top: 1px solid #6a78a8; }
  .sf1.two { flex-direction: row; gap: calc(var(--mm) * 2.5); overflow: hidden; }
  .sf1.two > * { min-width: 0; height: 100%; display: flex; flex-direction: column; gap: calc(var(--mm) * 1); overflow: auto; }
  .sf1.two > * > * { flex: none; }
  /* A sentence alone on such a page: without a width of its own it would run off the edge. */
  .sf1.two > p { flex: 1 1 0; }
  .sf1.two > .choose { flex: 0 0 36%; }
  .sf1.two > .told { flex: 1 1 0; }
  .sf1.two > .choose button { width: 100%; text-align: left; line-height: 1.15; padding: calc(var(--mm) * 0.8) calc(var(--mm) * 1.5); }
  .sf1.two > .choose button span { display: block; }
  .sf1.two > .ground { flex: 0 0 auto; overflow: hidden; }
  .sf1.two > .ground canvas { display: block; }
  .sf1 .card.tap { cursor: pointer; }
`;

const SHORT: Record<Stat, string> = { attack: "AT", defence: "DF", agility: "AG", move: "MV" };
const STATS = ["attack", "defence", "agility", "move"] as const;
const WAITING = "Start or continue a game.";
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
export const span = ([lo, hi]: readonly [number, number]) => (lo === hi ? String(lo) : `${lo}-${hi}`);
const p = (text: string, className = "") => el("p", className, text);

export function pageBox(root: HTMLElement, kind: string, two = false): HTMLElement {
  let b = root.querySelector<HTMLElement>(`.sf1.${kind}`);
  if (!b) {
    b = el("div", `sf1 page ${kind}${two ? " two" : ""}`);
    root.replaceChildren(b);
  }
  return b;
}
export function line(left: string, right: string, rightClass = "", tag: "span" | "h3" = "span"): HTMLElement {
  const d = el("div", "line");
  d.append(el(tag, "", left), el("span", rightClass, right));
  return d;
}
type Cell = string | [text: string, className: string];
function table(heads: string[], rows: Cell[][]): HTMLElement {
  const t = el("table");
  const row = (cells: Cell[], tag: "th" | "td") => {
    const tr = el("tr");
    for (const c of cells) tr.append(typeof c === "string" ? el(tag, "", c) : el(tag, c[1], c[0]));
    return tr;
  };
  if (heads.length) t.append(row(heads, "th"));
  for (const r of rows) t.append(row(r, "td"));
  return t;
}
/** The names to choose from, down the left side. */
function choices<T>(
  list: readonly T[],
  on: (v: T) => boolean,
  words: (v: T) => [string, string, string?],
  pick: (v: T) => void,
): HTMLElement {
  const box = el("div", "choose");
  for (const v of list) {
    const [name, under, tone] = words(v);
    const b = el("button", on(v) ? "on" : "");
    b.type = "button";
    b.append(el("span", "", name), el("span", tone ?? "", under));
    b.addEventListener("click", () => pick(v));
    box.append(b);
  }
  return box;
}
const again = (b: HTMLElement, tools: PanelTools | undefined, draw: () => void) => {
  delete b.dataset.drawn;
  if (tools) tools.redraw();
  else draw();
};

// ---- What an item would change --------------------------------------------------------------------

export interface Fit {
  m: Member;
  /** Worn already. */
  worn: boolean;
  changes: { stat: Stat; now: number; after: number }[];
  gain: number;
  full: boolean;
}
/** Who may wear an item and what it makes of them, the most gained first. */
export function fits(item: ItemDef, members: readonly Member[], tables: Tables): Fit[] {
  return members
    .flatMap((m) => {
      const change = equipChange(m, item, tables);
      if (!change) return [];
      const changes = STATS.filter((s) => change[s]).map((stat) => ({ stat, now: m[stat], after: m[stat] + change[stat]! }));
      const gain = changes.reduce((n, c) => n + c.after - c.now, 0);
      return [{ m, worn: m.items.some((h) => h.equipped && h.item === item.index), changes, gain, full: m.items.length >= 4 }];
    })
    .sort((a, b) => Number(a.worn) - Number(b.worn) || b.gain - a.gain);
}

/** What an item does besides its figure, from the game's own tables. */
export function itemWords(i: ItemDef, spells: readonly string[]): string[] {
  const out: string[] = [];
  if (i.reach) out.push(`Strikes ${i.reach[0] === i.reach[1] ? i.reach[1] : `${i.reach[0]} to ${i.reach[1]}`} squares away.`);
  if (i.casts) out.push(`Used in a fight it casts ${spells[i.casts.spell]} ${i.casts.level}.`);
  if (i.cursed) out.push("Cursed: only the priest takes it off again.");
  if (i.heals) out.push(`Gives back ${span(i.heals)} hit points${i.index === 3 ? " to all of the Force" : ""}.`);
  if (i.kind === "other" && !i.heals) out.push(THINGS[i.index] ?? "Not worn by anybody.");
  return out;
}
const THINGS: Record<number, string> = {
  2: "Cures poison.",
  4: "Takes the Force out of a fight, as Egress does.",
  5: "Raises attack for good.",
  6: "Raises defence for good.",
  7: "Raises agility for good.",
  8: "Raises move for good.",
  9: "Raises hit points for good.",
};

/** An item before a purchase: its price against the purse, and each member before and after. */
export function itemPage(v: SfViews, i: ItemDef): HTMLElement[] {
  const tables: Tables = { items: v.items!, classes: v.classes!, spells: v.spells! };
  const list = fits(i, v.members, tables);
  const dear = i.price > v.gold;
  const many = list.some((f) => f.changes.length > 1) || new Set(list.flatMap((f) => f.changes.map((c) => c.stat))).size > 1;
  const one = list.flatMap((f) => f.changes)[0]?.stat;
  const rows = list.flatMap((f): Cell[][] => {
    const name = f.m.name + (f.full && !f.worn ? "*" : "");
    if (f.worn) return [[name, "", "", "Worn"]];
    if (!f.changes.length) return [[name, "", "", "Same"]];
    return f.changes.map((c): Cell[] => {
      const by = c.after - c.now;
      const tone = by > 0 ? "good" : "bad";
      return [many ? `${name} ${SHORT[c.stat]}` : name, String(c.now), [String(c.after), tone], [signed(by), tone]];
    });
  });
  return [
    line(i.name, `${i.price}`, dear ? "bad" : "", "h3"),
    line(`Purse ${v.gold}`, dear ? `${i.price - v.gold} short` : "", "bad"),
    ...(rows.length ? [table([many || !one ? "" : (GROWS[STATS.indexOf(one)] ?? "Move"), "Now", "With it", ""], rows)] : []),
    ...(i.kind !== "other" && !rows.length ? [p("Nobody in the Force can wear it.")] : []),
    ...(list.some((f) => f.full && !f.worn) ? [p("* carries four things: no room.")] : []),
    ...itemWords(i, v.spells!).map((w) => p(w, w.startsWith("Cursed") ? "bad" : "")),
  ];
}

/** The open shop's shelf with the item its list marks, or the one tapped until the mark moves. */
const tapped = new WeakMap<HTMLElement, { item: number; marked: number | null }>();
export function drawShop(root: HTMLElement, v: SfViews, size: PanelSize, tools?: PanelTools): void {
  const b = pageBox(root, "shelf", true);
  const shop = v.shop!;
  const held = tapped.get(b);
  const chosen = held && held.marked === shop.marked ? held.item : (shop.marked ?? shop.stock[0] ?? null);
  if (drewAlready(b, [shop, chosen, v.gold, v.members], size)) return;
  const stock = shop.stock.map((n) => v.items![n]).filter((i) => i !== undefined);
  const told = el("div", "told");
  const item = chosen === null ? undefined : v.items![chosen];
  told.append(...(item ? itemPage(v, item) : [p("Nothing for sale.")]));
  const left = choices(
    stock,
    (i) => i.index === chosen,
    (i) => [i.name, String(i.price), i.price > v.gold ? "bad" : ""],
    (i) => {
      tapped.set(b, { item: i.index, marked: shop.marked });
      again(b, tools, () => drawShop(root, v, size, tools));
    },
  );
  b.replaceChildren(left, told);
}

/** Gear a member carries but does not wear, and what it would change: for the Roster's cards. */
export function unworn(m: Member, v: SfViews): string[] {
  if (!v.items || !v.classes || !v.spells) return [];
  const tables: Tables = { items: v.items, classes: v.classes, spells: v.spells };
  return [...new Set(m.items.filter((h) => !h.equipped).map((h) => h.item))].flatMap((n) => {
    const fit = v.items![n] && fits(v.items![n], [m], tables)[0];
    return fit?.changes.length
      ? [`Not worn: ${v.items![n].name}, ${fit.changes.map((c) => `${SHORT[c.stat]} ${c.now} to ${c.after}`).join(", ")}`]
      : [];
  });
}

// ---- Promotion ------------------------------------------------------------------------------------

const promoted = new WeakMap<HTMLElement, number>();
export function promotionPage(v: SfViews, x: Promotion): HTMLElement[] {
  const m = v.members.find((q) => q.id === x.id)!;
  const cls = (n: number) => v.classes?.[n] ?? `class ${n}`;
  const wait = x.at < PROMOTES_TO;
  const tone = (after: number, now: number) => (after > now ? "good" : after < now ? "bad" : "");
  const shown = GROWS.map((name, i) => ({ name, i })).filter(({ i }) => x.now[i] || x.after[i]);
  const rows = shown.map(({ name, i }): Cell[] => [
    name,
    String(x.now[i]),
    [String(x.after[i]), tone(x.after[i], x.now[i])],
    ...(wait ? [[String(x.waited[i]), tone(x.waited[i], x.now[i])] as Cell] : []),
  ]);
  // The three that decide a fight: all five would not fit under the first table.
  const later = shown
    .filter(({ i }) => i === 0 || i === 1 || i === 3)
    .map(({ name, i }): Cell[] => [
      name,
      "",
      String(x.later[i]),
      ...(wait ? [[String(x.waitedLater[i]), tone(x.waitedLater[i], x.later[i])] as Cell] : []),
    ]);
  return [
    line(m.name, `${cls(m.classId)} to ${cls(x.toClass)}`, "", "h3"),
    x.ready
      ? p("Ready. Starts again at level 1.", "good")
      : p(m.hp > 0 ? `The priest asks for level ${PROMOTES_FROM}.` : "Fallen: raise them first.", "bad"),
    table(["", "Now", `At ${x.at}`, ...(wait ? [`At ${PROMOTES_TO}`] : [])], rows),
    p("Twenty levels on, about:", "gold"),
    table([], later),
  ];
}
export const promotionPanel: PagePanel<SfViews> = {
  id: "promotion",
  title: "Promotion",
  draw(root, v, size, tools) {
    const b = pageBox(root, "promotion", true);
    const list = v.promotions ?? [];
    const chosen = list.find((x) => x.id === promoted.get(b)) ?? list[0];
    if (drewAlready(b, [v.on, list, chosen?.id], size)) return;
    if (!chosen) {
      b.replaceChildren(p(v.on ? "Nobody in the Force is left to promote." : WAITING));
      return;
    }
    const told = el("div", "told");
    told.append(...promotionPage(v, chosen));
    b.replaceChildren(
      choices(
        list,
        (x) => x === chosen,
        (x) => [v.members.find((m) => m.id === x.id)!.name, `Level ${x.level}`, x.ready ? "good" : ""],
        (x) => {
          promoted.set(b, x.id);
          again(b, tools, () => promotionPanel.draw(root, v, size, tools));
        },
      ),
      told,
    );
  },
};

// ---- The battle -----------------------------------------------------------------------------------

export const nameOf = (v: SfViews, u: Combatant): string =>
  u.enemy ? (v.classes?.[u.classId] ?? `Foe ${u.entity + 1}`) : (v.members.find((m) => m.id === u.entity)?.name ?? "Ally");

const ILLS: [number, string][] = [
  [1, "Poisoned"],
  [2, "Asleep"],
  [0x30, "Confused"],
  [0xc0, "Silenced"],
  [0x300, "Quick"],
  [0xc00, "Slow"],
  [0x3000, "Boosted"],
  [0xc000, "Shielded"],
];
const unitLines = (v: SfViews, u: Combatant): HTMLElement[] => {
  const ills = ILLS.filter(([bit]) => u.status & bit).map(([, word]) => word);
  return [
    el("h3", u.enemy ? "bad" : "", nameOf(v, u)),
    line(`HP ${u.hp}/${u.maxHp}`, u.maxMp ? `MP ${u.mp}` : "", ""),
    line(`AT ${u.attack}  DF ${u.defence}`, `MV ${u.move}`),
    ...(ills.length ? [p(ills.join(", "), "gold")] : []),
  ];
};
const reachWords = ({ reach }: UnitFacts) =>
  reach.far > 1 ? `Strikes ${reach.near === reach.far ? "" : `${reach.near} to `}${reach.far} away` : "";

/** What is left of `hp`: "4-6 left", "may fall", "falls". */
export function outcome(hp: number, hit: readonly [number, number]): { words: string; falls: boolean } {
  const left: [number, number] = [Math.max(0, hp - hit[1]), Math.max(0, hp - hit[0])];
  return { words: !left[1] ? "falls" : left[0] ? `${span(left)} left` : "may fall", falls: !left[0] };
}

/** "A blow 6-8 ... 4-6 left", green for a foe that falls and red for one of ours. */
const does = (what: string, to: Combatant, hit: readonly [number, number]) => {
  const end = outcome(to.hp, hit);
  return line(`${what}: ${span(hit)}`, end.words, end.falls ? (to.enemy ? "good" : "bad") : "gold");
};

/** The side of the page: who acts, and what is aimed at or what waits where the cursor stands. */
export function battleLines(v: SfViews): HTMLElement[] {
  const f = v.field!;
  const facts = f.battle;
  const unit = (slot: number | undefined) => f.units.find((u) => u.slot === slot);
  const me = unit(facts?.acting?.slot);
  const other = unit(facts?.aimed?.slot);
  if (facts && !me && !other) return [p("Nobody's turn yet."), p(winWords(v.place?.battle ?? 0), "gold")];
  const out: HTMLElement[] = me ? unitLines(v, me) : [];
  if (!facts) return [...out, p(winWords(v.place?.battle ?? 0))];
  if (other && facts.aimed) {
    out.push(...unitLines(v, other));
    const hit = f.forecast?.hit;
    if (hit && me) {
      out.push(does("A blow", other, hit));
      const { dodges } = facts.aimed;
      if (me.critical || dodges > 3)
        out.push(line(me.critical ? `Double ${me.critical}%` : "", dodges > 3 ? `Dodges ${dodges}%` : "", "bad"));
    }
    for (const s of facts.spells) {
      const name = `${s.name} ${s.level}`;
      if (s.heals) out.push(line(name, `+${span(s.does)}`, "good"));
      else out.push(facts.aimed.shielded ? line(name, "shielded", "bad") : does(name, other, s.does));
      if (!s.can) out.push(p(`Needs ${s.cost} MP`, "bad"));
    }
    if (other.enemy) {
      const { weak, resists } = facts.aimed;
      if (weak.length) out.push(p(`Weak to ${weak.join(", ")}`, "good"));
      if (resists.length) out.push(p(`Resists ${resists.join(", ")}`));
      const far = reachWords(facts.aimed);
      if (far) out.push(p(far));
      if (f.forecast?.answer) out.push(line("Its own blow", span(f.forecast.answer), "bad"));
    }
    return out;
  }
  if (me && !me.enemy) {
    const least = (t: (typeof facts.threats)[number]) => (t.far ? null : t.hit);
    out.push(p(facts.threats.length ? "Can strike here:" : "No foe can strike here.", facts.threats.length ? "bad" : "good"));
    const seen = new Map<string, number>();
    for (const t of facts.threats) {
      const hit = least(t);
      const words = `${nameOf(v, unit(t.slot)!)}|${t.far ? "magic" : hit ? span(hit) : "?"}`;
      seen.set(words, (seen.get(words) ?? 0) + 1);
    }
    for (const [words, n] of seen) {
      const [name, hit] = words.split("|");
      out.push(line(n > 1 ? `${name} x${n}` : name, hit, "bad"));
    }
    const blows = facts.threats.flatMap((t) => least(t) ?? []);
    if (facts.threats.length > 1 && blows.length > 2)
      out.push(line("All of them", `up to ${blows.reduce((n, x, i) => n + (i % 2 ? x : 0), 0)}`, "bad"));
  }
  out.push(p(winWords(v.place?.battle ?? 0), "gold"));
  return out;
}

/** The units' pictures, clear around the figure. */
function sheetCanvas(art: string): HTMLCanvasElement | null {
  const bytes = base64ToBytes(art);
  const pic = bytes && decodeArtMap(bytes);
  if (!pic) return null;
  const canvas = el("canvas");
  [canvas.width, canvas.height] = [pic.width, pic.height];
  const image = new ImageData(pic.width, pic.height);
  const rgb = cramPaletteRgb(pic.cram);
  for (let y = 0; y < pic.height; y++)
    for (let x = 0; x < pic.width; x++) {
      const n = pic.tiles[pic.grid[(y >> 3) * pic.cellsX + (x >> 3)] * 64 + (y & 7) * 8 + (x & 7)];
      if (n) image.data.set([rgb[n * 3], rgb[n * 3 + 1], rgb[n * 3 + 2], 255], (y * pic.width + x) * 4);
    }
  canvas.getContext("2d")!.putImageData(image, 0, 0);
  return canvas;
}
const pictures = { ground: "", field: null as HTMLCanvasElement | null, units: "", sheet: null as HTMLCanvasElement | null };

/** The part of the field shown: whole where its squares stay big enough, else around the cursor. */
export function windowOf(f: Field, width: number, height: number): { s: number; x: number; y: number; w: number; h: number } {
  const fit = Math.floor(Math.min(width / f.width, height / f.height));
  const s = Math.max(36, Math.min(60, fit));
  const [w, h] = [Math.min(f.width, Math.floor(width / s)), Math.min(f.height, Math.floor(height / s))];
  const from = (at: number, shown: number, all: number) => Math.max(0, Math.min(all - shown, at - Math.floor(shown / 2)));
  return { s, x: from(f.x, w, f.width), y: from(f.y, h, f.height), w, h };
}

export function drawField(
  ctx: CanvasRenderingContext2D,
  v: SfViews,
  ground: CanvasImageSource | null,
  sheet: CanvasImageSource | null,
  { s, x: left, y: top, w, h }: ReturnType<typeof windowOf>,
): void {
  const f = v.field!;
  const facts = f.battle;
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#1c2a38";
  ctx.fillRect(0, 0, w * s, h * s);
  if (ground) ctx.drawImage(ground, left * 24, top * 24, w * 24, h * 24, 0, 0, w * s, h * s);
  const each = (draw: (i: number, px: number, py: number) => void) => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) draw((y + top) * f.width + x + left, x * s, y * s);
  };
  const thick = Math.max(2, Math.round(s / 14));
  const square = (px: number, py: number, tint: string, edge: string) => {
    ctx.fillStyle = tint;
    ctx.fillRect(px, py, s, s);
    ctx.strokeStyle = edge;
    ctx.lineWidth = 1;
    ctx.strokeRect(px + 1.5, py + 1.5, s - 3, s - 3);
  };
  if (facts?.foe) {
    each((i, px, py) => {
      const n = facts.foe![i];
      if (n) square(px, py, n & 1 ? "rgba(255, 60, 30, 0.42)" : "rgba(255, 150, 60, 0.26)", n & 1 ? RISKY : "rgba(255, 150, 60, 0.5)");
    });
  } else if (f.reach) {
    each((i, px, py) => {
      if (!(f.reach!.squares[i] & 2)) return;
      if (facts?.risk?.[i]) square(px, py, "rgba(255, 60, 30, 0.34)", RISKY);
      else square(px, py, "rgba(70, 150, 255, 0.38)", SAFE);
    });
  }
  const at = (x: number, y: number) => ({
    px: (x - left) * s,
    py: (y - top) * s,
    on: x >= left && y >= top && x < left + w && y < top + h,
  });
  const sign = (x: number, y: number, colour: string) => {
    const { px, py, on } = at(x, y);
    if (!on) return;
    ctx.fillStyle = "#000000";
    ctx.fillRect(px + s * 0.25, py + s * 0.25, s * 0.5, s * 0.5);
    ctx.fillStyle = colour;
    ctx.fillRect(px + s * 0.25 + 2, py + s * 0.25 + 2, s * 0.5 - 4, s * 0.5 - 4);
  };
  for (const [x, y] of facts?.waysOut ?? []) sign(x, y, "#ffffff");
  if (v.secrets) for (const c of v.chests ?? []) if (!c.open) sign(c.x, c.y, GOLD);
  for (const u of f.units) {
    const { px, py, on } = at(u.x, u.y);
    if (!on) continue;
    ctx.fillStyle = u.enemy ? "rgba(225, 60, 20, 0.6)" : "rgba(20, 90, 235, 0.6)";
    ctx.fillRect(px, py, s, s);
    if (sheet) ctx.drawImage(sheet, u.slot * 24, 0, 24, 24, px, py, s, s);
    const high = Math.max(4, Math.round(s / 8));
    ctx.fillStyle = "#000000";
    ctx.fillRect(px, py + s - high, s, high);
    const share = u.maxHp ? u.hp / u.maxHp : 0;
    ctx.fillStyle = share <= 0.25 ? "#ff5a4a" : share <= 0.5 ? "#eecc44" : "#56d364";
    ctx.fillRect(px + 1, py + s - high + 1, Math.max(1, Math.round((s - 2) * share)), high - 2);
  }
  const frame = (x: number, y: number, colour: string, width: number) => {
    const { px, py, on } = at(x, y);
    if (!on) return;
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.strokeRect(px + width / 2, py + width / 2, s - width, s - width);
  };
  for (const slot of facts?.leaders ?? []) {
    const u = f.units.find((q) => q.slot === slot);
    if (u) frame(u.x, u.y, "#ff50ff", thick);
  }
  frame(f.x, f.y, "#ffffff", thick);
}

/** What the page's colours mean, the ones on it now. */
export function battleKey(v: SfViews): [string, string][] {
  const facts = v.field?.battle;
  const out: [string, string][] = [];
  if (facts?.foe) out.push([RISKY, "It can go here"], ["#ffa050", "It can strike here"]);
  else if (v.field?.reach) out.push([RISKY, "A foe can strike"], [SAFE, "Out of their reach"]);
  if (facts?.aimed) return out;
  if (facts?.leaders.length) out.push(["#ff50ff", "Ends the battle"]);
  if (facts?.waysOut.length) out.push(["#ffffff", "Max can leave here"]);
  return out;
}

export const battlePanel: PagePanel<SfViews> = {
  id: "battle",
  title: "Battle",
  draw(root, sent, size, tools) {
    const v = withPictures(sent, tools);
    const b = pageBox(root, "battle", true);
    const f = v.field;
    if (drewAlready(b, [v.on, f, v.ground?.key, v.sprites?.length, v.secrets, v.chests], size)) return;
    if (!f) {
      b.replaceChildren(p(v.on ? "The field, the two who meet and what a blow would do show here in a battle." : WAITING));
      return;
    }
    if (pictures.ground !== (v.ground?.art ?? "")) {
      pictures.ground = v.ground?.art ?? "";
      const bytes = pictures.ground ? base64ToBytes(pictures.ground) : null;
      pictures.field = bytes ? artMapCanvas(bytes) : null;
    }
    if (pictures.units !== (v.sprites ?? "")) {
      pictures.units = v.sprites ?? "";
      pictures.sheet = pictures.units ? sheetCanvas(pictures.units) : null;
    }
    const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
    const canvas = el("canvas");
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "The battlefield around the cursor");
    const part = windowOf(f, size.width * dpr * 0.56, size.height * dpr);
    [canvas.width, canvas.height] = [part.w * part.s, part.h * part.s];
    canvas.style.width = `${canvas.width / dpr}px`;
    canvas.style.height = `${canvas.height / dpr}px`;
    drawField(canvas.getContext("2d")!, v, pictures.field, pictures.sheet, part);
    const ground = el("div", "ground");
    ground.append(canvas);
    const told = el("div", "told");
    told.append(...battleLines(v));
    for (const [colour, words] of battleKey(v)) {
      const row = p(words, "key");
      row.style.color = colour;
      told.append(row);
    }
    b.replaceChildren(ground, told);
  },
};

// ---- The goals ------------------------------------------------------------------------------------

export const chestWords = (c: Chest, items: ItemDef[] | null) =>
  c.item === null ? `${c.coins} coins` : (items?.[c.item]?.name ?? "something");

/** What lies hidden about here: chests from the game's own lists, then who and what must be looked for. */
export function secretLines(v: SfViews): HTMLElement[] {
  const place = v.place!;
  const left = (v.chests ?? []).filter((c) => !c.open);
  const heroes = HEROES.filter((h) => h.chapter === place.chapter);
  const finds = FINDS.filter((f) => place.battle >= f.from && place.battle <= f.to);
  const out: HTMLElement[] = [el("h3", "", "Hidden")];
  if (v.chests?.length)
    out.push(
      p(
        left.length
          ? `Chests here, not opened: ${left.map((c) => chestWords(c, v.items)).join(", ")}. Gold squares on the ${v.field ? "Battle page" : "Map"} show where.`
          : "Every chest here is open.",
      ),
    );
  for (const h of heroes) out.push((v.joined ?? 0) & (1 << h.id) ? p(`${h.name} is with you.`, "good") : p(`${h.name}: ${h.where}.`));
  for (const f of finds) out.push(p(f.what));
  return out.length > 1 ? out : [...out, p("Nothing more to look for here.")];
}

export function goalLines(v: SfViews): HTMLElement[] {
  const { chapter, battle, over } = v.place!;
  const next = BATTLES[battle - 1]!;
  const out: HTMLElement[] = [el("h3", "", `Chapter ${chapter}: ${CHAPTERS[chapter - 1]}`)];
  if (over) {
    out.push(p("The chapter's battles are won.", "good"), ...CHAPTER_END[chapter - 1]!.map((w) => p(w)));
    return out;
  }
  if (!v.field) {
    if (v.goal) out.push(p(v.goal, "good"));
    out.push(...next.way.map((w, i) => p(`${i + 1}. ${w}`)));
  }
  out.push(el("h3", "", `${v.field ? "Battle" : "Next: battle"} ${battle}, ${next.name}`), p(winWords(battle), "gold"));
  out.push(...next.fight.map((w) => p(w)), p("Lost if Max falls."));
  return out;
}

export const goalsPanel: PagePanel<SfViews> = {
  id: "goals",
  title: "Goals",
  draw(root, v, size, tools) {
    const b = pageBox(root, "goals");
    if (drewAlready(b, [v.on, v.place, v.goal, !!v.field, v.secrets, v.secrets && [v.chests, v.joined]], size)) return;
    if (!v.on || !v.place) {
      b.replaceChildren(p(WAITING));
      return;
    }
    const button = el("button", v.secrets ? "on" : "", v.secrets ? "Cover what is hidden" : "Show hidden heroes and items");
    button.type = "button";
    button.addEventListener("click", () => tools?.act({ secrets: !v.secrets } satisfies ShowSecrets));
    b.replaceChildren(...goalLines(v), button, ...(v.secrets ? secretLines(v) : []));
  },
};
