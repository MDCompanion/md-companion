// Shining Force's panels: on the second screen, over the game, and beside the game on the PC.
// Roster: each member who has joined, with class, level, HP and MP, attack, defence, agility and
// move as the status screen shows them (equipped items included), experience, items and spells.
// Shop: every weapon or ring some member could equip, cheapest first, with what it would change for
// each of them against what they hold now, and the coins on hand. Map: the battlefield or the
// place, with the units. Browser only.

import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { base64ToBytes } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { fitSquares, drewAlready } from "../../shared/panelfit.ts";
import { openCompanion } from "../companion.ts";
import { SF_PANEL_STYLE } from "./panelstyle.ts";
import { equipChange } from "../panels.ts";
import type { Field, ItemDef, Member, SfViews, Stat, Tables } from "../panels.ts";

// Body letters at 4 units (Size 3 or more on the handheld); buttons 10 units tall.
const STYLE = `
  .sf1 { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #dfe4ec; }
  .sf1 > * { flex: none; }
  .sf1 .note { color: #9aa3b5; }
  .sf1 .card { padding: calc(var(--mm) * 0.8) 0; border-top: 1px solid #262c3a; }
  .sf1 .card b { font-weight: 650; color: #f2d488; }
  .sf1 .figs { font-variant-numeric: tabular-nums; }
  .sf1 .low { color: #e08a8a; }
  .sf1 .up { color: #8fd49c; }
  .sf1 .dear { color: #6f7789; }
  .sf1 .pick { display: flex; gap: calc(var(--mm) * 1.2); flex-wrap: wrap; }
  .sf1 button { min-height: calc(var(--mm) * 10); box-sizing: border-box; border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; font: inherit; padding: 0 calc(var(--mm) * 2); cursor: pointer; }
  .sf1 button.on { border-color: #6af; background: #182a44; color: #fff; }
`;

const WAITING = "Start or continue a game to see the Force.";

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

/** "Max attacks Goblin: 6-8 damage, 4-6 HP left" and the strike back, or nothing when the cursor is on no foe. */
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
  return [line(c.attacker, c.target, c.hit, "Attack · "), line(c.target, c.attacker, c.back, "Strike back · ")];
}

/** The note under a board: what its colours mean. */
function key(f: Field, n: Names) {
  const parts = ["Blue circles · Force / Red squares · foes / Gold · cursor (" + f.x + ", " + f.y + ")"];
  if (f.reach) parts.push("Blue squares · where " + slotName(f, f.reach.slot, n) + " can stop");
  if (f.land) parts.push("Green · land effect 15%, bright green 30% / Brown · no way through");
  return el("div", "note", parts.join(" / "));
}

const FOE_NOTE = "Damage as the game rolls it (80% to 100%); a critical hit does more, a dodge none.";

/** Square colours by land effect, two shades for the checker. */
const TERRAIN: Record<number, [string, string]> = { 0: ["#1c2a38", "#263746"], 15: ["#2b5838", "#31613f"], 30: ["#4a8a3c", "#529342"] };
const BLOCKED = ["#4a3d33", "#43372e"];

function board(f: Field, size: import("../../../companion-kit/src/pagepanels.ts").PanelSize, full = false) {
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
  for (const u of f.units) {
    ctx.fillStyle = u.enemy ? "#ff937b" : "#78d7ff";
    if (u.enemy) ctx.fillRect((u.x + 0.15) * s, (u.y + 0.15) * s, s * 0.7, s * 0.7);
    else {
      ctx.beginPath();
      ctx.arc((u.x + 0.5) * s, (u.y + 0.5) * s, s * 0.39, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Turn numbers on the full map: 1 acts now.
  if (full && s >= 9) {
    ctx.fillStyle = "#101820";
    ctx.font = "bold " + Math.round(s * 0.6) + "px sans-serif";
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
  return (town: NonNullable<SfViews["town"]>) => {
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
  draw(root, v, size) {
    const b = box(root, "map");
    if (v.town && !v.field) {
      let update = maps.get(b);
      if (!update) {
        update = townCanvas(b);
        maps.set(b, update);
      }
      update(v.town);
      return;
    }
    maps.delete(b);
    if (!v.field) {
      b.replaceChildren(el("div", "note", v.on ? "Waiting for the map." : WAITING));
      return;
    }
    const f = v.field;
    const fc = forecastLines(f, v);
    b.replaceChildren(
      el("b", "", f.objective ?? summary(v)),
      board(f, size, true),
      ...fc.map((t) => el("div", "figs", t)),
      el("div", "figs", cursorLine(f, v)),
      key(f, v),
    );
    if (fc.length) b.append(el("div", "note", FOE_NOTE));
    const turns = turnLine(f, v);
    if (turns) b.append(el("div", "figs", turns), el("div", "note", "Numbers · turn order this round, 1 acts now"));
  },
};

/** The unit under the cursor, or the square's land effect when it is empty. */
function cursorLine(f: Field, n: Names) {
  const u = f.units.find((v) => v.x === f.x && v.y === f.y);
  const le = f.land?.[f.y * f.width + f.x];
  const ground = le === undefined || le < 0 ? "" : " · land " + le + "%";
  if (!u) return "Cursor (" + f.x + ", " + f.y + ")" + ground;
  return unitName(u, n) + " · HP " + u.hp + "/" + u.maxHp + " · AT " + u.attack + " DF " + u.defence + " MV " + u.move + ground;
}

function summary(v: SfViews) {
  const f = v.field;
  if (!f) return v.goal ?? "";
  const n = f.units.filter((u) => u.enemy).length;
  return f.units.length - n + " allies · " + n + " foes";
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
    const cards = views.members.map((m) => {
      const card = el("div", "card");
      const hurt = m.hp * 4 <= m.maxHp;
      card.append(
        el("b", "", `${m.name} · ${views.classes?.[m.classId] ?? `Class ${m.classId}`} L${m.level}`),
        el("div", `figs${hurt ? " low" : ""}`, `HP ${m.hp}/${m.maxHp}${m.maxMp ? ` · MP ${m.mp}/${m.maxMp}` : ""} · EXP ${m.exp}`),
        el("div", "figs", `AT ${m.attack} · DF ${m.defence} · AG ${m.agility} · MV ${m.move}`),
        el("div", "note", itemList(m, views.items)),
      );
      if (m.spells.length)
        card.append(el("div", "note", m.spells.map((s) => `${views.spells?.[s.spell] ?? `Spell ${s.spell}`} ${s.level}`).join(", ")));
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
        key(f, views),
        ...(turnLine(f, views) ? [el("div", "figs", turnLine(f, views)!)] : []),
        el("div", "note", "Nearest first, counting squares across and down. Terrain ignored."),
      );
      for (const u of byCursor(f, views)) {
        lead.push(
          el(
            "div",
            u.enemy ? "low" : "figs",
            u.name +
              " (" +
              u.x +
              ", " +
              u.y +
              ") · " +
              (u.distance ? u.distance + " away" : "on cursor") +
              " · HP " +
              u.hp +
              "/" +
              u.maxHp +
              " · AT " +
              u.attack +
              " DF " +
              u.defence +
              " AG " +
              u.agility +
              " MV " +
              u.move,
          ),
        );
      }
    }
    b.replaceChildren(...lead, el("div", "note", `${views.members.length} in the Force · ${views.gold} coins`), ...cards);
  },
};

/** Which kind the Shop panel lists, per panel root. */
const kindShown = new WeakMap<HTMLElement, "weapon" | "ring">();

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
  draw(root, views, size) {
    const b = box(root, "shop");
    const kind = kindShown.get(b) ?? "weapon";
    if (drewAlready(b, views.on ? [kind, views.members, views.gold, views.items !== null] : null, size)) return;
    if (!views.on || !views.items || !views.classes || !views.spells) {
      b.replaceChildren(el("div", "note", views.on ? "This copy of the game has no item table where the panel reads it." : WAITING));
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
        shopPanel.draw(root, views, size);
      });
      pick.append(button);
    }
    const rows = views.items
      .filter((i) => i.kind === kind && i.price > 0)
      .map((i) => ({ i, line: changeLine(i, views.members, tables) }))
      .filter((r) => r.line)
      .sort((x, y) => x.i.price - y.i.price)
      .map(({ i, line }) => {
        const card = el("div", "card");
        card.append(el("b", i.price > views.gold ? "dear" : "", `${i.name} · ${i.price}`), el("div", "figs", line));
        return card;
      });
    b.replaceChildren(
      el("div", "note", `${views.gold} coins. What each item would change against what each member holds now.`),
      pick,
      ...(rows.length ? rows : [el("div", "note", "No member can use one.")]),
    );
  },
};

export const pagePanels: PagePanels<SfViews> = {
  // The squares stand at the right edge with no inset: the wide view moves no status display.
  oneScreenTabs: {},
  margin: SF_PANEL_STYLE.wrap(dashboard),
  follow: (v) => (v.field ? "roster" : null),
  open: openCompanion,
  style: STYLE + SF_PANEL_STYLE.css,
  panels: [rosterPanel, shopPanel, mapPanel].map((p) => SF_PANEL_STYLE.wrap(p)),
  displaySettings: [SF_PANEL_STYLE.display],
  dress: (p) => SF_PANEL_STYLE.wrap(p),
  quick: { label: "Roster", panel: "roster", key: "n" },
};
