// The optional guide, live inventory, earned spirit controls and room map.
import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { drewAlready, fitSquares } from "../../shared/panelfit.ts";
import { openCompanion } from "../companion.ts";
import { roomLabel } from "../panels.ts";
import type { Held, OasisViews, StatusView } from "../panels.ts";
import { ROOM_LEGEND, drawRoom } from "./draw.ts";
import { el } from "../../shared/dom.ts";
import { INVENTORY_STYLE, drawInventory } from "./inventory.ts";
import { SPIRIT_STYLE, drawSpirits } from "./spirits.ts";
import { OASIS_PANEL_STYLE } from "./panelstyle.ts";

/** The gap between a panel's parts, in layout units. */
const MAP_GAP_MM = 1.5;

export const STYLE = `
  .oasis { display: flex; flex-direction: column; gap: calc(var(--mm) * ${MAP_GAP_MM}); width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #dfe4ec; }
  .oasis > * { flex: none; }
  .oasis .bars { display: grid; grid-template-columns: auto 1fr auto; gap: calc(var(--mm) * 1) calc(var(--mm) * 2); align-items: center; }
  .oasis .bar { height: calc(var(--mm) * 3.2); background: #2a2f3c; border-radius: calc(var(--mm) * 1); overflow: hidden; }
  .oasis .bar > div { height: 100%; }
  .oasis .hp > div { background: #d84040; }
  .oasis .sp > div { background: #4080e0; }
  .oasis .label { color: #9aa3b5; }
  .oasis .note { color: #9aa3b5; }
  .oasis b { font-weight: 650; color: #f2d488; }
  .oasis canvas { display: block; background: #0b0d12; image-rendering: pixelated; }
  .oasis h3 { margin: 0; font-size: inherit; font-weight: 650; }
  .oasis .cols { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0 calc(var(--mm) * 2); }
  .oasis .cols.one { grid-template-columns: 1fr; }
  .oasis .cols > span { white-space: nowrap; overflow: hidden; }
  .oasis.map canvas { align-self: center; }
  .oasis [hidden] { display: none !important; }
`;

const held = (h: Held) => (h.count === null ? h.name : `${h.name} ${h.count}`);

/** The status card's lines, plain (also what a test reads). */
export function statusLines(s: StatusView): {
  hp: string;
  sp: string;
  spirit: string;
  weapons: string;
  inHand: string;
  items: string;
  goal: string;
  extras: string;
} {
  const weapons = s.weapons.map((w) => (w.chosen ? `[${held(w)}]` : held(w)) + (w.count === null ? "" : " uses")).join(", ");
  const stones = s.stones.map((n, i) => (n ? `${["Water", "Fire", "Shadow", "Wood"][i]} stone ${n}` : "")).filter(Boolean);
  const extras = [...s.keys.map(held), ...stones, ...s.boons].join(", ");
  return {
    hp: `${s.hp} / ${s.hpMax}`,
    sp: `${s.sp} / ${s.spMax}`,
    spirit: `Spirit: ${s.spirit ?? "none"}` + (s.met.length ? ` (met ${s.met.join(", ")})` : " (none met yet)"),
    weapons: `Weapons: ${weapons || "none"}`,
    inHand: `In hand: ${s.weapons.filter((w) => w.chosen).map((w) => (w.count === null ? w.name : `${held(w)} uses`))[0] ?? "nothing"}`,
    items: `Items: ${s.items.map(held).join(", ") || "none"}`,
    goal: "Next: " + s.goal,
    extras: extras ? `Also: ${extras}` : "",
  };
}

const statusPanel: PagePanel<OasisViews> = {
  id: "status",
  title: "Guide",
  menuOnly: "reference",
  referenceWhen: (views) => !!views.status,
  draw(root, views, size) {
    let box = root.querySelector<HTMLElement>(".oasis.status");
    if (!box) {
      box = el("div", "oasis status");
      const bars = el("div", "bars");
      const hp = el("div", "bar hp");
      hp.append(el("div"));
      const sp = el("div", "bar sp");
      sp.append(el("div"));
      bars.append(el("span", "label", "Health"), hp, el("span", "hpn"), el("span", "label", "Spirit"), sp, el("span", "spn"));
      box.append(
        el("div", "off note", "Not in play: the card fills once Ali walks."),
        bars,
        el("div", "goal note"),
        el("div", "spirit"),
        el("div", "weapons"),
        el("div", "extras note"),
      );
      root.replaceChildren(box);
    }
    if (drewAlready(box, views.status, size)) return;
    const part = (s: string) => box!.querySelector<HTMLElement>(s)!;
    const s = views.status;
    part(".off").hidden = !!s;
    for (const k of [".bars", ".goal", ".spirit", ".weapons", ".extras"]) part(k).hidden = !s;
    if (!s) return;
    const lines = statusLines(s);
    part(".goal").textContent = lines.goal;
    part(".hpn").textContent = lines.hp;
    part(".spn").textContent = lines.sp;
    (part(".hp").firstElementChild as HTMLElement).style.width = `${s.hpMax ? Math.round((100 * s.hp) / s.hpMax) : 0}%`;
    (part(".sp").firstElementChild as HTMLElement).style.width = `${s.spMax ? Math.round((100 * s.sp) / s.spMax) : 0}%`;
    part(".spirit").textContent = lines.spirit;
    part(".weapons").textContent = lines.inHand;
    part(".extras").textContent = lines.extras;
    part(".extras").hidden = !lines.extras;
  },
};

/** The height the Map panel's caption and legend take as drawn, and the gaps beside the room: the Game look's letters wrap the legend. */
export function mapReserve(caption: Element, legend: Element, mm: number): number {
  return caption.getBoundingClientRect().height + legend.getBoundingClientRect().height + 2 * MAP_GAP_MM * mm;
}

const mapPanel: PagePanel<OasisViews> = {
  id: "map",
  title: "Map",
  tabLabel: (views) => (views.room ? `Room ${roomLabel(views.room.room)}` : null),
  draw(root, views, size) {
    let box = root.querySelector<HTMLElement>(".oasis.map");
    if (!box) {
      box = el("div", "oasis map");
      box.append(el("div", "caption"), el("canvas"), el("div", "legend note", ROOM_LEGEND));
      root.replaceChildren(box);
    }
    if (drewAlready(box, [views.room, views.visited.length], size)) return;
    const caption = box.querySelector<HTMLElement>(".caption")!;
    const canvas = box.querySelector("canvas")!;
    const r = views.room;
    canvas.hidden = !r;
    const seen = `${views.visited.length} room${views.visited.length === 1 ? "" : "s"} seen`;
    caption.textContent = r ? seen : views.on ? "No room grid" : `Not in play. ${seen}`;
    if (!r) return;
    const reserve = mapReserve(caption, box.querySelector<HTMLElement>(".legend")!, size.mm);
    const cell = fitSquares(canvas, r.width, r.height, { width: size.width, height: Math.max(1, size.height - reserve) }, size.mm, 3);
    drawRoom(canvas.getContext("2d")!, r, cell);
  },
};

/** A heading over its entries, in columns of whole rows. */
function listed(title: string, entries: string[], columns = "cols"): HTMLElement[] {
  const grid = el("div", columns);
  grid.append(...entries.map((text) => el("span", "", text)));
  return [el("h3", "", title), grid];
}

/** The Items panel's rows, plain (also what a test reads): weapons with their uses, then the items and keys. */
export function itemRows(s: StatusView): { weapons: string[]; items: string[] } {
  return {
    weapons: s.weapons.map((w) => (w.chosen ? `> ${held(w)}` : held(w))),
    items: [...s.items, ...s.keys].map(held),
  };
}

/** The Spirits panel's rows, plain: every spirit of the game in its order, with what is known of it. */
export function spiritRows(s: StatusView, all: string[]): string[] {
  return all.map((name, i) => {
    if (!s.met.includes(name)) return `${name}: not met`;
    return `${name}: stone ${s.stones[i] ?? 0}${s.spirit === name ? ", out now" : ""}`;
  });
}

const itemsPanel: PagePanel<OasisViews> = {
  id: "items",
  title: "Items",
  draw(root, views, size) {
    let box = root.querySelector<HTMLElement>(".oasis.items");
    if (!box) {
      box = el("div", "oasis items");
      root.replaceChildren(box);
    }
    if (views.inventory) return drawInventory(box, views.inventory, size);
    if (drewAlready(box, views.status, size)) return;
    const s = views.status;
    if (!s) return box.replaceChildren(el("div", "note", "Not in play."));
    const rows = itemRows(s);
    box.replaceChildren(
      ...listed("Weapons", rows.weapons.length ? rows.weapons : ["none"]),
      ...listed("Items", rows.items.length ? rows.items : ["none"]),
    );
  },
};

const spiritsPanel: PagePanel<OasisViews> = {
  id: "spirits",
  title: "Spirits",
  draw(root, views, size) {
    let box = root.querySelector<HTMLElement>(".oasis.spirits");
    if (!box) {
      box = el("div", "oasis spirits");
      root.replaceChildren(box);
    }
    if (drewAlready(box, views.status, size)) return;
    const s = views.status;
    if (!s) return box.replaceChildren(el("div", "note", "Not in play."));
    drawSpirits(box, s, size);
  },
};

const look = OASIS_PANEL_STYLE;

/** The first two are also the PC page's (page.ts): keep their order. */
export const pagePanels: PagePanels<OasisViews> = {
  oneScreenTabs: {},
  open: openCompanion,
  style: STYLE + INVENTORY_STYLE + SPIRIT_STYLE + look.css,
  follow: (views) => (views.inventory?.menu ? "items" : null),
  panels: [mapPanel, statusPanel, itemsPanel, spiritsPanel].map((p) => look.wrap(p)),
  displaySettings: [look.display],
  dress: (p) => look.wrap(p),
};
