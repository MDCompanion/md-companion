// Shining Force's panels: on the second screen, over the game, and beside the game on the PC.
// Roster: each member who has joined, with class, level, HP and MP, attack, defence, agility and
// move as the status screen shows them (equipped items included), experience, items and spells.
// Shop: every weapon or ring some member could equip, cheapest first, with what it would change for
// each of them against what they hold now, and the coins on hand. Map: the battlefield or the
// place, with the units. Battle, Promotion, Goals and the open shop's own list are in pages.ts. Browser only.

import type { PagePanel, PagePanels, PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import { base64ToBytes } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { fitSquares, drewAlready } from "../../shared/panelfit.ts";
import { openCompanion, withPictures } from "../companion.ts";
import { battlePanel, drawShop, goalsPanel, itemPage, line, PAGE_STYLE, promotionPanel, unworn } from "./pages.ts";
import { SF_PANEL_STYLE } from "./panelstyle.ts";
import type { Chest } from "../facts.ts";
import { equipChange } from "../panels.ts";
import type { Field, ItemDef, Member, SfViews, Stat, Tables } from "../panels.ts";

// Body letters at 5.2 units (Size 4 on the handheld); buttons 10 units tall.
const STYLE = `
  .sf1 { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 5.2); line-height: 1.25; color: #dfe4ec; }
  .sf1 > * { flex: none; }
  .sf1 .note { color: #dfe4ec; }
  .sf1 .card { padding: calc(var(--mm) * 0.8) 0; border-top: 1px solid #262c3a; }
  .sf1 .card b { font-weight: 650; color: #f2d488; }
  .sf1 .figs { font-variant-numeric: tabular-nums; }
  .sf1 .low { color: #e08a8a; }
  .sf1 .up { color: #8fd49c; }
  .sf1 .card b.dear { color: #ffaaa5; }
  .sf1 .num { font-size: calc(var(--mm) * 6.4); line-height: 1.1; font-weight: 650; }
  .sf1 .force { display: grid; grid-template-columns: minmax(0, 1fr); gap: calc(var(--mm) * 1.2); }
  .sf1 .force.pair { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .sf1 .force .card { border: 2px solid #39415a; padding: calc(var(--mm) * 1) calc(var(--mm) * 1.5); min-width: 0; }
  .sf1 .force .line { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0 calc(var(--mm) * 2); }
  .sf1 .five { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); text-align: center; margin: calc(var(--mm) * 0.5) 0; }
  .sf1 .five > * > * { display: block; }
  .sf1 .pick { display: flex; gap: calc(var(--mm) * 1.2); flex-wrap: wrap; }
  .sf1 button { min-height: calc(var(--mm) * 10); box-sizing: border-box; border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; font: inherit; padding: 0 calc(var(--mm) * 2); cursor: pointer; }
  .sf1 button.on { border-color: #6af; background: #182a44; color: #fff; }
`;

const WAITING = "Start or continue your campaign.";

function box(root: HTMLElement, kind: string): HTMLElement {
  let b = root.querySelector<HTMLElement>(`.sf1.${kind}`);
  if (!b) {
    b = el("div", `sf1 ${kind}`);
    root.replaceChildren(b);
  }
  return b;
}

const SHORT: Record<Stat, string> = { attack: "AT", defence: "DF", agility: "AG", move: "MV" };

/** "Middle Sword (E), Medical Herb" or "No items". */
function itemList(m: Member, items: ItemDef[] | null): string {
  if (!m.items.length) return "No items";
  return m.items.map((h) => `${items?.[h.item]?.name ?? `Item ${h.item}`}${h.equipped ? " (E)" : ""}`).join(", ");
}

/** Two cards across where there is room for them, never more. */
function cards(size: PanelSize, list: HTMLElement[]): HTMLElement {
  const box = el("div", `force${size.width >= size.mm * 120 ? " pair" : ""}`);
  box.append(...list);
  return box;
}
/** One of the Force or a foe: name and class, HP and MP, then the figures large under their short names. */
function person(
  name: string,
  what: string,
  hp: [number, number],
  mp: [number, number],
  figures: [string, number][],
  foe = false,
): HTMLElement {
  const card = el("div", "card");
  const head = el("div", "line");
  head.append(el("b", foe ? "dear" : "", name), el("span", "", what));
  const five = el("div", "five");
  for (const [short, n] of figures) {
    const cell = el("div");
    cell.append(el("span", "", short), el("span", "num", String(n)));
    five.append(cell);
  }
  card.append(head, line(`HP ${hp[0]}/${hp[1]}`, mp[1] ? `MP ${mp[0]}/${mp[1]}` : ""), five);
  if (hp[0] * 4 <= hp[1]) card.children[1].children[0].className = "low";
  return card;
}

/** Who is who: the Force's names, and the class list that also names the enemies. */
type Names = Pick<SfViews, "members" | "classes">;

const unitName = (u: Field["units"][number], n: Names) =>
  u.enemy ? (n.classes?.[u.classId] ?? "Foe " + (u.entity + 1)) : (n.members.find((m) => m.id === u.entity)?.name ?? "Ally");
const slotName = (f: Field, slot: number, n: Names) => unitName(f.units.find((u) => u.slot === slot)!, n);

/** "Now Max, then Goblin, Luke" for the rest of the round, or null before the round is known. */
export function turnLine(f: Field, n: Names, most = 32): string | null {
  const names = f.turns.slice(0, most).map((slot) => slotName(f, slot, n));
  if (!names.length) return null;
  const more = f.turns.length > most ? ", …" : "";
  return "Now " + names[0] + (names.length > 1 ? ", then " + names.slice(1).join(", ") + more : ", last this round");
}

/** Grid distances ignore terrain, so they are never presented as movement costs. */
export function byCursor(f: Field, n: Names) {
  return f.units
    .map((u) => ({
      ...u,
      name: unitName(u, n),
      distance: Math.abs(f.x - u.x) + Math.abs(f.y - u.y),
    }))
    .sort((a, b) => a.distance - b.distance);
}

const span = ([lo, hi]: [number, number]) => (lo === hi ? String(lo) : lo + "-" + hi);

/** "Max attacks Goblin: 6-8 damage, 4-6 HP left" and what the foe's own blow would do on its turn, or nothing when the cursor is on no foe. */
export function forecastLines(f: Field, n: Names): string[] {
  const c = f.forecast;
  if (!c) return [];
  const line = (from: number, to: number, hit: [number, number] | null, lead: string) => {
    const hp = f.units.find((u) => u.slot === to)!.hp;
    if (!hit) return lead + slotName(f, from, n) + " on " + slotName(f, to, n) + ": not known here";
    const left: [number, number] = [Math.max(0, hp - hit[1]), Math.max(0, hp - hit[0])];
    return (
      lead +
      slotName(f, from, n) +
      " on " +
      slotName(f, to, n) +
      ": " +
      span(hit) +
      " damage, " +
      (left[1] ? span(left) + " HP left" : "defeated")
    );
  };
  return [line(c.attacker, c.target, c.hit, "Attack: "), line(c.target, c.attacker, c.answer, "On its own turn: ")];
}

/** What a board's colours mean, each line in its colour. */
function key(f: Field, n: Names): HTMLElement[] {
  const rows: [string, string][] = [
    ["#78d7ff", "Blue circles: the Force"],
    ["#ff937b", "Red squares: foes"],
    ["#ffe086", `Gold: the cursor (${f.x}, ${f.y})`],
  ];
  if (f.reach) rows.push(["#9dbcff", `Blue squares: where ${slotName(f, f.reach.slot, n)} can stop`]);
  if (f.land) rows.push(["#7ddc8c", "Green: land effect 15%, bright green 30%"], ["#dcbb9c", "Brown: no way through"]);
  return rows.map(([colour, words]) => {
    const row = el("div", "key", words);
    row.style.color = colour;
    return row;
  });
}

const FOE_NOTE = "Damage as the game rolls it (80% to 100%); a critical hit does twice as much, a dodge none. Nobody strikes back.";

/** Square colours by land effect, two shades for the checker. */
const TERRAIN: Record<number, [string, string]> = { 0: ["#1c2a38", "#263746"], 15: ["#2b5838", "#31613f"], 30: ["#4a8a3c", "#529342"] };
const BLOCKED = ["#4a3d33", "#43372e"];

function board(f: Field, size: PanelSize, full = false) {
  const canvas = el("canvas");
  canvas.style.alignSelf = "center";
  const right = Math.max(full && f.width <= 64 ? f.width - 2 : 0, f.x, ...f.units.map((u) => u.x)),
    bottom = Math.max(full && f.height <= 64 ? f.height - 2 : 0, f.y, ...f.units.map((u) => u.y));
  const s = fitSquares(
    canvas,
    right + 2,
    bottom + 2,
    { width: size.width * 0.95, height: size.height * (full ? 0.76 : 0.54) },
    size.mm,
    full ? 10 : 6,
  );
  const ctx = canvas.getContext("2d")!;
  for (let y = 0; y <= bottom + 1; y++)
    for (let x = 0; x <= right + 1; x++) {
      const i = y * f.width + x,
        le = x < f.width && y < f.height ? (f.land?.[i] ?? 0) : 0;
      ctx.fillStyle = (le < 0 ? BLOCKED : (TERRAIN[le] ?? TERRAIN[0]))[(x + y) % 2];
      ctx.fillRect(x * s, y * s, s, s);
      if (f.reach && x < f.width && f.reach.squares[i] & 2) {
        ctx.fillStyle = "rgba(96, 150, 255, 0.55)";
        ctx.fillRect(x * s + 1, y * s + 1, s - 2, s - 2);
      }
    }
  // On the full map they fill their squares, to carry their numbers.
  const edge = full ? 0.02 : 0.15;
  for (const u of f.units) {
    ctx.fillStyle = u.enemy ? "#ff937b" : "#78d7ff";
    if (u.enemy) ctx.fillRect((u.x + edge) * s, (u.y + edge) * s, s * (1 - 2 * edge), s * (1 - 2 * edge));
    else {
      ctx.beginPath();
      ctx.arc((u.x + 0.5) * s, (u.y + 0.5) * s, s * (full ? 0.5 : 0.39), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Turn numbers on the full map: 1 acts now.
  if (full && s >= 9) {
    ctx.fillStyle = "#101820";
    ctx.font = "bold " + Math.round(s * 1.1) + "px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    f.turns.slice(0, 9).forEach((slot, i) => {
      const u = f.units.find((v) => v.slot === slot)!;
      ctx.fillText(String(i + 1), (u.x + 0.5) * s, (u.y + 0.55) * s);
    });
  }
  ctx.strokeStyle = "#ffe086";
  ctx.lineWidth = Math.max(1, Math.round(s / 10));
  ctx.strokeRect(f.x * s, f.y * s, s, s);
  return canvas;
}

function townCanvas(root: HTMLElement) {
  const bar = el("div", "pick"),
    canvas = el("canvas"),
    viewport = el("div");
  viewport.style.cssText = "flex:1;min-height:0;position:relative";
  canvas.style.position = "absolute";
  canvas.setAttribute("aria-label", "Explored ground. Gold marks the leader.");
  const art = new ArtMapCanvas(canvas, "fit");
  for (const [label, action] of [
    ["Centre", () => art.centre()],
    ["Fit", () => art.showAll()],
  ] as const) {
    const button = el("button", "", label);
    button.onclick = action;
    bar.append(button);
  }
  viewport.append(canvas);
  root.replaceChildren(bar, viewport);
  let source = "",
    picture: HTMLCanvasElement | null = null;
  return (town: NonNullable<SfViews["town"]>, chests: Chest[]) => {
    if (town.art !== source) {
      const bytes = base64ToBytes(town.art);
      picture = bytes ? artMapCanvas(bytes) : null;
      source = town.art;
    }
    if (!picture) return;
    const x = town.x * 24 + 12,
      y = town.y * 24 + 12;
    art.update({
      areaKey: town.key,
      picture,
      viewW: viewport.clientWidth,
      viewH: viewport.clientHeight,
      target: { x, y },
      overlay({ ctx, toCanvas, dpr, scale }) {
        for (const c of chests) {
          const at = toCanvas(c.x * 24 + 12, c.y * 24 + 12);
          const half = Math.max(5, scale * 8) * dpr;
          ctx.fillStyle = "#000000";
          ctx.fillRect(at.x - half - 2, at.y - half - 2, 2 * half + 4, 2 * half + 4);
          ctx.fillStyle = "#ffb020";
          ctx.fillRect(at.x - half, at.y - half, 2 * half, 2 * half);
        }
        const centre = toCanvas(x, y);
        ctx.beginPath();
        ctx.arc(centre.x, centre.y, Math.max(6, scale * 9) * dpr, 0, Math.PI * 2);
        ctx.fillStyle = "#ffe086";
        ctx.fill();
        ctx.strokeStyle = "#241820";
        ctx.lineWidth = 2 * dpr;
        ctx.stroke();
      },
    });
  };
}
const maps = new WeakMap<HTMLElement, ReturnType<typeof townCanvas>>();
const mapPanel: PagePanel<SfViews> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, sent, size, tools) {
    const v = withPictures(sent, tools);
    const b = box(root, "map");
    if (!v.field) b.classList.remove("page", "two");
    if (v.town && !v.field) {
      let update = maps.get(b);
      if (!update) {
        update = townCanvas(b);
        maps.set(b, update);
      }
      update(v.town, v.secrets ? (v.chests ?? []).filter((c) => !c.open) : []);
      return;
    }
    maps.delete(b);
    if (!v.field) {
      b.replaceChildren(el("div", "note", v.on ? "Waiting for the map." : WAITING));
      return;
    }
    const f = v.field;
    b.classList.add("page", "two");
    const fc = forecastLines(f, v);
    const ground = el("div", "ground");
    ground.append(board(f, { ...size, width: size.width * 0.56, height: size.height * 1.3 }, true));
    const told = el("div", "told");
    const turns = turnLine(f, v);
    told.append(
      el("b", "", f.objective ?? summary(v)),
      ...fc.map((t) => el("div", "figs", t)),
      el("div", "figs", cursorLine(f, v)),
      ...(turns ? [el("div", "figs", turns), el("div", "note", "Numbers: turn order this round, 1 acts now")] : []),
      ...key(f, v),
    );
    if (fc.length) told.append(el("div", "note", FOE_NOTE));
    b.replaceChildren(ground, told);
  },
};

/** The unit under the cursor, or the square's land effect when it is empty. */
function cursorLine(f: Field, n: Names) {
  const u = f.units.find((v) => v.x === f.x && v.y === f.y);
  const le = f.land?.[f.y * f.width + f.x];
  const ground = le === undefined || le < 0 ? "" : ", land " + le + "%";
  if (!u) return "Cursor (" + f.x + ", " + f.y + ")" + ground;
  return unitName(u, n) + ": HP " + u.hp + "/" + u.maxHp + ", AT " + u.attack + " DF " + u.defence + " MV " + u.move + ground;
}

function summary(v: SfViews) {
  const f = v.field;
  if (!f) return v.goal ?? "";
  const n = f.units.filter((u) => u.enemy).length;
  return f.units.length - n + " allies, " + n + " foes";
}

const dashboard: PagePanel<SfViews> = {
  id: "force",
  title: "Force",
  draw(root, v, size) {
    const b = box(root, "force");
    if (drewAlready(b, [v.on, v.gold, v.field, v.goal, v.members], size)) return;
    if (!v.on) {
      b.replaceChildren(el("div", "note", WAITING));
      return;
    }
    b.replaceChildren(el("b", "", summary(v)));
    if (v.field) {
      b.append(
        board(v.field, size),
        el("div", "figs", cursorLine(v.field, v)),
        ...forecastLines(v.field, v).map((t) => el("div", "figs", t)),
      );
      const turns = turnLine(v.field, v, 4);
      if (turns) b.append(el("div", "figs", turns));
    } else b.append(el("div", "note", v.gold + " coins"));
    for (const m of v.members) b.append(el("div", m.hp * 4 <= m.maxHp ? "low" : "figs", m.name + " " + m.hp + "/" + m.maxHp));
  },
};

const rosterPanel: PagePanel<SfViews> = {
  id: "roster",
  title: "Roster",
  draw(root, views, size) {
    const b = box(root, "roster");
    if (drewAlready(b, views.on ? [views.members, views.gold, views.goal, views.field, views.items !== null] : null, size)) return;
    if (!views.on) {
      b.replaceChildren(el("div", "note", WAITING));
      return;
    }
    const force = views.members.map((m) => {
      const card = person(
        m.name,
        `${views.classes?.[m.classId] ?? `Class ${m.classId}`} L${m.level}`,
        [m.hp, m.maxHp],
        [m.mp, m.maxMp],
        [
          ["AT", m.attack],
          ["DF", m.defence],
          ["AG", m.agility],
          ["MV", m.move],
          ["EXP", m.exp],
        ],
      );
      card.append(el("div", "", itemList(m, views.items)), ...unworn(m, views).map((t) => el("div", "up", t)));
      if (m.spells.length)
        card.append(el("div", "", m.spells.map((s) => `${views.spells?.[s.spell] ?? `Spell ${s.spell}`} ${s.level}`).join(", ")));
      return card;
    });
    const lead: HTMLElement[] = [];
    if (views.goal) lead.push(el("b", "", views.goal));
    const f = views.field;
    if (f) {
      if (f.objective) lead.push(el("b", "", f.objective));
      lead.push(
        el("b", "", summary(views)),
        board(f, size),
        ...forecastLines(f, views).map((t) => el("div", "figs", t)),
        ...key(f, views),
        ...(turnLine(f, views) ? [el("div", "figs", turnLine(f, views)!)] : []),
        el("div", "note", "Nearest first, counting squares across and down. Terrain ignored."),
        cards(
          size,
          byCursor(f, views).map((u) =>
            person(
              u.name,
              `(${u.x}, ${u.y}) ${u.distance ? `${u.distance} away` : "on cursor"}`,
              [u.hp, u.maxHp],
              [u.mp, u.maxMp],
              [
                ["AT", u.attack],
                ["DF", u.defence],
                ["AG", u.agility],
                ["MV", u.move],
              ],
              u.enemy,
            ),
          ),
        ),
      );
    }
    b.replaceChildren(...lead, el("div", "note", `${views.members.length} in the Force, ${views.gold} coins`), cards(size, force));
  },
};

/** Which kind the Shop panel lists, per panel root, and the item opened with a tap. */
const kindShown = new WeakMap<HTMLElement, "weapon" | "ring">();
const itemShown = new WeakMap<HTMLElement, number>();

/** "Max +3 AT, Luke -1 AT" for the members who could equip it; "" when none could. */
export function changeLine(item: ItemDef, members: Member[], tables: Tables): string {
  const parts: string[] = [];
  for (const m of members) {
    const c = equipChange(m, item, tables);
    if (!c) continue;
    const figs = (Object.entries(c) as [Stat, number][]).map(([s, d]) => `${d > 0 ? "+" : ""}${d} ${SHORT[s]}`);
    parts.push(`${m.name} ${figs.length ? figs.join(" ") : "same"}`);
  }
  return parts.join(", ");
}

const shopPanel: PagePanel<SfViews> = {
  id: "shop",
  title: "Shop",
  draw(root, views, size, tools) {
    // While the game's own list is open, that shop's shelf.
    if (views.shop?.stock.length && views.items && views.classes && views.spells) {
      drawShop(root, views, size, tools);
      return;
    }
    const b = box(root, "shop");
    b.classList.add("page");
    const kind = kindShown.get(b) ?? "weapon";
    const shown = itemShown.get(b);
    if (drewAlready(b, views.on ? [kind, shown, views.members, views.gold, views.items !== null] : null, size)) return;
    if (!views.on || !views.items || !views.classes || !views.spells) {
      b.replaceChildren(el("div", "note", views.on ? "Can't read items from this version." : WAITING));
      return;
    }
    const open = (item: number | null) => {
      if (item === null) itemShown.delete(b);
      else itemShown.set(b, item);
      delete b.dataset.drawn;
      shopPanel.draw(root, views, size, tools);
      b.scrollTop = 0;
    };
    const one = shown === undefined ? undefined : views.items[shown];
    if (one) {
      const back = el("button", "", "Back to the list");
      back.type = "button";
      back.addEventListener("click", () => open(null));
      b.replaceChildren(...itemPage(views, one), back);
      return;
    }
    const tables: Tables = { items: views.items, classes: views.classes, spells: views.spells };
    const pick = el("div", "pick");
    for (const [k, label] of [
      ["weapon", "Weapons"],
      ["ring", "Rings"],
    ] as const) {
      const button = el("button", k === kind ? "on" : "", label);
      button.type = "button";
      button.addEventListener("click", () => {
        kindShown.set(b, k);
        delete b.dataset.drawn;
        shopPanel.draw(root, views, size, tools);
      });
      pick.append(button);
    }
    const rows = views.items
      .filter((i) => i.kind === kind && i.price > 0)
      .map((i) => ({ i, changes: changeLine(i, views.members, tables) }))
      .filter((r) => r.changes)
      .sort((x, y) => x.i.price - y.i.price)
      .map(({ i, changes }) => {
        const card = el("div", "card tap");
        card.append(line(i.name, String(i.price), i.price > views.gold ? "num bad" : "num", "h3"), el("div", "figs", changes));
        card.addEventListener("click", () => open(i.index));
        return card;
      });
    b.replaceChildren(
      el("div", "note", `${views.gold} coins. Tap an item to compare stats.`),
      pick,
      ...(rows.length ? rows : [el("div", "note", "Nobody can use these items.")]),
    );
  },
};

export const pagePanels: PagePanels<SfViews> = {
  // The squares stand at the right edge with no inset: the wide view moves no status display.
  oneScreenTabs: {},
  margin: SF_PANEL_STYLE.wrap(dashboard),
  follow: (v) => (v.shop?.stock.length ? "shop" : v.priest ? "promotion" : v.field ? "battle" : null),
  open: openCompanion,
  style: STYLE + PAGE_STYLE + SF_PANEL_STYLE.css,
  panels: [rosterPanel, shopPanel, mapPanel, battlePanel, promotionPanel, goalsPanel].map((p) => SF_PANEL_STYLE.wrap(p)),
  displaySettings: [SF_PANEL_STYLE.display],
  dress: (p) => SF_PANEL_STYLE.wrap(p),
  quick: { label: "Roster", panel: "roster", key: "n" },
};
