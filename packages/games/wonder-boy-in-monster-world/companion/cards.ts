// Panels local to this game. A tap can inspect or compare things. It never
// equips or buys anything. The selected page belongs to this particular surface.
import type { PagePanel, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import type { Stats, WbViews } from "../status.ts";
import type { WbPanelViews } from "./pagepanels.ts";
import { placeName, type Stock } from "./guide.ts";

type V = WbPanelViews;
type Entry = HTMLElement | string;
function group(cls: string, ...items: Entry[]): HTMLDivElement {
  const node = el("div", cls);
  node.append(...items);
  return node;
}
function btn(label: string, click: () => void, cls = ""): HTMLButtonElement {
  const b = el("button", cls, label);
  b.addEventListener("click", click);
  return b;
}
const money = (n: number) => n.toLocaleString("en-GB");
const title = (s: string) => el("h3", "", s);
const note = (s: string) => el("span", "quiet", s);
const gold = (s: string) => el("span", "gold", s);
const large = (s: string) => el("strong", "prominent", s);
const stats = ["ap", "dp", "sp"] as const;
const labels = ["Attack", "Defence", "Speed"];
export function offText(v: WbViews): string {
  return v.otherVersion ? "The companion needs the US/Europe or Japanese cartridge." : "Start a game to see Shion's journey.";
}

function icon(v: V, name: string, big = false): HTMLElement {
  const data = v.guide?.icons[name];
  const palette = v.gameStyle?.palette.split(",");
  const frame = el("span", big ? "icon hero" : "icon");
  frame.setAttribute("aria-hidden", "true");
  if (data && palette) {
    const canvas = el("canvas");
    canvas.width = canvas.height = 16;
    const g = canvas.getContext("2d");
    if (g)
      for (let i = 0; i < 256; i++) {
        const colour = palette[Number.parseInt(data[i], 16)];
        if (!colour) continue;
        g.fillStyle = colour;
        g.fillRect((i >> 7) * 8 + (i & 7), (i >> 3) & 15, 1, 1);
      }
    frame.append(canvas);
  }
  return frame;
}

// The game's quarters really matter on the last heart. Show both the exact
// count and the unfilled part, even for the first three quarters.
export function heartsText(quarters: number, largest: number): string {
  const whole = Math.floor(quarters / 4);
  const part = quarters % 4;
  return part ? `${whole} and ${part}/4 of ${largest / 4}` : `${whole} of ${largest / 4}`;
}
function life(v: V) {
  const row = group("hearts");
  row.setAttribute("aria-label", heartsText(v.health, v.largest) + " hearts");
  for (let i = 0; i < v.largest; i += 4) {
    const h = el("i");
    h.style.setProperty("--fill", Math.min(4, Math.max(0, v.health - i)) * 25 + "%");
    row.append(h);
  }
  const frac = v.health % 4;
  const whole = Math.floor(v.health / 4);
  const amount = (whole || !frac ? String(whole) : "") + (whole && frac ? " " : "") + (frac ? frac + "/4" : "");
  return group("line vitals", group("line life", row, large(amount + " of " + v.largest / 4)), gold(money(v.gold) + " gold"));
}
function scores(box: HTMLElement, s: Stats, after?: Stats) {
  const small = box.classList.contains("tight");
  const row = group("scores");
  for (const [i, key] of stats.entries()) {
    const delta = (after?.[key] ?? s[key]) - s[key];
    const change = el("span", delta > 0 ? "good" : delta < 0 ? "bad" : "quiet", delta ? (delta > 0 ? "+" : "") + delta : "");
    const value = group("value", large(String(small && after ? after[key] : s[key])));
    const label = note(small ? key.toUpperCase() : labels[i]);
    if (delta) {
      change.classList.add("delta");
      if (small) label.append(" ", change);
      else value.append(" to ", large(String(after![key])), change);
    }
    const cell = group("score", label, value);
    cell.title = labels[i] + " " + s[key] + (delta ? " to " + after![key] : "");
    cell.setAttribute("aria-label", cell.title);
    row.append(cell);
  }
  return row;
}

export function goal(v: V, here = false) {
  const text = v.goal ?? "";
  const tune = /^Door (\d)\s+([ABC ]+)$/.exec(text);
  if (tune) {
    const direction = v.guide?.ocarinaSide;
    return group(
      "quest",
      gold("Door " + tune[1] + "   Hold A + " + direction),
      group("notes", ...tune[2].split(" ").map((s) => el("b", "key " + s, s))),
      note("Wait for the message, then play the notes."),
    );
  }
  if (v.area === 7 && v.room === 6 && text.includes("torch switches")) {
    return group(
      "quest",
      gold("Jump on the switches"),
      group("notes", ...["2", "3", "1", "4"].map((s) => el("b", "key", s))),
      note("Count the torches from the left."),
    );
  }
  return group("quest", gold(here ? v.guide!.place : "Next step"), large(text || "No route note for this room."));
}

function quick(v: V) {
  return group(
    "pair shortcuts",
    ...v.quick.map((name, i) => {
      const magic = v.magic.find((m) => m.name === name);
      const use = magic ? "   " + magic.left + "/" + magic.full : "";
      return group(
        "quick",
        note(i ? "A + Right" : "A + Left"),
        group("item", ...(name ? [icon(v, name)] : []), el("span", "", name ? name + use : "Empty")),
      );
    }),
  );
}

function panel(
  id: string,
  name: string,
  key: (v: V) => unknown,
  draw: (root: HTMLElement, v: V, tools?: PanelTools) => void,
): PagePanel<V> {
  return {
    id,
    title: name,
    draw(root, v, size, tools) {
      let box = root.querySelector<HTMLElement>(".wb." + id);
      if (!box) {
        box = group("wb " + id);
        root.replaceChildren(box);
      }
      if (drewAlready(box, [v.on, v.otherVersion, v.gameStyle?.palette, key(v)], size)) return;
      fitBox(box, size);
      const pos = box.scrollTop;
      const active = box.contains(document.activeElement)
        ? Array.from(box.querySelectorAll("button")).indexOf(document.activeElement as HTMLButtonElement)
        : -1;
      box.replaceChildren();
      if (!v.on || !v.guide) box.append(group("empty", title(name), note(offText(v))));
      else draw(box, v, tools);
      if (active >= 0) box.querySelectorAll("button")[active]?.focus({ preventScroll: true });
      box.scrollTop = pos;
    },
  };
}
export function fitBox(box: HTMLElement, size: PanelSize) {
  const narrow = size.width / size.mm < 105;
  box.classList.toggle("narrow", narrow);
  // A short place beside the game can be less than half the height of the
  // column. Keep the numbers on screen using the console's own AP, DP, SP.
  box.classList.toggle("tight", narrow && size.height / size.mm < 105);
}

export const statusPanel = panel(
  "status",
  "Status",
  (v) => [
    v.health,
    v.largest,
    v.gold,
    v.stats,
    v.goal,
    v.guide?.place,
    v.room,
    v.guide?.battle,
    v.guide?.elixir,
    v.slots,
    v.quick,
    v.magic,
    v.guide?.twoHands,
    v.guide?.small,
  ],
  (box, v, tools) => {
    const g = v.guide!;
    const fight = g.battle;
    box.append(life(v));
    if (v.health <= 4) {
      const msg = v.health === 0 ? "No hearts left" : g.elixir ? "Low health   Elixir in pack" : "Low health   No Elixir";
      box.append(group("warning", msg));
    }
    if (fight) {
      const gauges = group("pair battle");
      for (const [i, hp] of fight.health.entries()) {
        const bar = el("meter");
        bar.min = 0;
        bar.max = fight.full;
        bar.value = hp;
        const label = fight.health.length === 1 ? fight.name : i === 0 ? "Left" : "Right";
        bar.setAttribute("aria-label", label + " health");
        gauges.append(group("enemy", group("line", title(label), large(Math.ceil((100 * hp) / fight.full) + "%")), bar));
      }
      box.append(gauges);
    }
    box.append(goal(v, true));
    if (!fight) {
      const worn = group("pair worn");
      for (const [i, slot] of v.slots.entries()) {
        const n = g.gear[i].find((item) => item.worn)?.name;
        const dim = slot.kind === "Shield" && g.twoHands;
        const caption = dim ? "Both hands full" : (n ?? "No " + slot.kind.toLowerCase());
        const entry = group("item" + (dim ? " quiet" : ""), ...(n ? [icon(v, n)] : []), el("span", "label", caption));
        entry.title = caption;
        entry.setAttribute("aria-label", caption);
        worn.append(entry);
      }
      box.append(worn);
    }
    box.append(scores(box, v.stats));
    if (fight && v.quick.some(Boolean))
      box.append(group("line", ...v.quick.flatMap((name, i) => (name ? [note("A + " + (i ? "Right" : "Left") + "   " + name)] : []))));
    box.append(group("actions", ...["Gear", "Pack", "Map"].map((s) => btn(s, () => tools?.show(s.toLowerCase())))));
  },
);

function tabs(box: HTMLElement, labels: string[], show: (index: number) => void) {
  const nav = group("actions tabs");
  const select = (i: number) => {
    box.dataset.tab = String(i);
    for (const [j, b] of Array.from(nav.children).entries()) b.setAttribute("aria-pressed", String(i === j));
    show(i);
  };
  for (const [i, label] of labels.entries()) nav.append(btn(label, () => select(i)));
  box.append(nav);
  select(Math.min(Number(box.dataset.tab ?? 0), labels.length - 1));
}
function pages<T>(list: T[], count: number, box: HTMLElement, draw: (items: T[]) => HTMLElement, key: string) {
  const total = Math.ceil(list.length / count);
  const slot = group("page");
  const foot = group("actions pager");
  const update = (page: number) => {
    const n = (page + total) % total;
    box.dataset[key] = String(n);
    slot.replaceChildren(draw(list.slice(n * count, (n + 1) * count)));
    label.textContent = n + 1 + " / " + total;
  };
  const label = el("span");
  if (total > 1)
    foot.append(
      btn("Back", () => update(Number(box.dataset[key]) - 1)),
      label,
      btn("Next", () => update(Number(box.dataset[key]) + 1)),
    );
  if (total) update(Math.min(total - 1, Number(box.dataset[key] ?? 0)));
  return group("pages", slot, foot);
}

export const gearPanel = panel(
  "gear",
  "Gear",
  (v) => [v.stats, v.guide?.gear, v.guide?.twoHands, v.guide?.small, v.guide?.menu],
  (box, v) => {
    const guide = v.guide!;
    if (guide.menu && guide.menu.tab < 4) {
      box.dataset.tab = String(guide.menu.tab);
      if (guide.menu.choice !== undefined) box.dataset["choice" + guide.menu.tab] = String(guide.menu.choice);
    }
    box.append(
      group("line", title("Equipment"), note(guide.small ? "Small form" : guide.menu ? "Following cursor" : "Compare with worn gear")),
    );
    const body = group("choice");
    tabs(box, ["Weapon", "Armour", "Shield", "Boots"], (i) => {
      const alternatives = guide.gear[i];
      const compact = alternatives.length > 4 || box.classList.contains("tight");
      const grid = group("pair geargrid" + (compact ? " many" : ""));
      const preview = group("choice");
      const show = (n: number) => {
        box.dataset["choice" + i] = String(n);
        const pick = alternatives[n];
        let msg = pick?.worn ? "Worn now" : "Equip in the game menu.";
        if (!pick) msg = "None carried";
        else if (guide.small) msg = "Small form uses the Pygmy set.";
        else if (pick.pygmy) msg = "Only worn in small form.";
        else if (pick.spear) msg = "Uses both hands. No shield.";
        else if (guide.twoHands && i === 2) msg = "A spear leaves no hand for a shield.";
        const name = pick?.name ?? "No " + v.slots[i].kind.toLowerCase();
        preview.replaceChildren(
          group("selected", icon(v, name, true), group("caption", title(name), note(msg))),
          scores(box, v.stats, pick?.stats),
        );
        for (const [j, b] of Array.from(grid.children).entries()) b.setAttribute("aria-pressed", String(j === n));
      };
      for (const [j, item] of alternatives.entries()) {
        const b = btn("", () => show(j), "item");
        const art = icon(v, item.name);
        b.append(art);
        if (!compact || !art.firstChild) b.append(el("span", "", item.name));
        b.setAttribute("aria-label", item.name);
        b.title = item.name;
        grid.append(b);
      }
      body.replaceChildren(preview, grid);
      const current = alternatives.findIndex((a) => a.worn);
      const chosen = Number(box.dataset["choice" + i] ?? current);
      show(chosen >= 0 && chosen < alternatives.length ? chosen : Math.max(0, current));
    });
    box.append(body);
  },
);

export const packPanel = panel(
  "pack",
  "Pack",
  (v) => [v.items, v.magic, v.quick, v.guide?.menu],
  (box, v) => {
    if (v.guide!.menu && v.guide!.menu.tab >= 4) box.dataset.tab = v.guide!.menu.tab === 4 ? "1" : "0";
    box.append(quick(v));
    const body = group("choice");
    tabs(box, ["Magic", "Items"], (i) => {
      const list = i
        ? v.items.map((m) => ({ name: m.name, value: "x" + m.count }))
        : v.magic.map((m) => ({ name: m.name, value: m.left + " / " + m.full }));
      if (!list.length) {
        body.replaceChildren(group("empty", note(i ? "No items carried." : "No spells learnt.")));
        return;
      }
      body.replaceChildren(
        pages(
          list,
          box.classList.contains("tight") ? 3 : list.length > 6 ? 4 : 6,
          box,
          (part) =>
            group(
              "pair inventory",
              ...part.map((m) => group("item", icon(v, m.name), group("caption", el("span", "", m.name), gold(m.value)))),
            ),
          "packPage",
        ),
      );
    });
    box.append(body);
  },
);

function stockName(house: number) {
  const names: Record<number, string> = { 2: "Castle wall", 4: "Alsedo", 9: "Lilypad", 10: "Lilypad", 19: "Purapril" };
  return names[house] ?? "Shop " + house;
}
function offerCard(box: HTMLElement, v: V, item: Stock) {
  const result = item.owned
    ? "Already owned"
    : v.gold >= item.price
      ? money(v.gold - item.price) + " gold left"
      : money(item.price - v.gold) + " gold short";
  const card = group(
    "choice",
    group("selected", icon(v, item.name, true), group("caption", title(item.name), gold(money(item.price) + " gold"))),
    group("answer " + (item.owned ? "quiet" : v.gold >= item.price ? "good" : "bad"), large(result)),
  );
  if (item.stats) {
    card.append(scores(box, v.stats, item.stats));
    const shield = item.kind === 2 && v.guide?.twoHands;
    if (shield) card.append(note("A spear leaves no hand for a shield."));
    else if (!stats.some((k) => item.stats![k] !== v.stats[k])) card.append(note("No change to attack, defence or speed."));
  }
  return card;
}

export const shopPanel = panel(
  "shop",
  "Shop",
  (v) => [v.gold, v.shop, v.guide?.shops, v.guide?.counter, v.stats, v.slots],
  (box, v) => {
    const s = v.shop,
      o = s.offer;
    const { counter, shops } = v.guide!;
    const live = !!o || counter.length > 0;
    const stock = live ? counter : shops;
    const banner = title(live ? stockName(s.house) : "Shop notes");
    box.append(group("line", banner, gold(money(v.gold) + " gold")));
    const body = group("choice");
    box.append(body);
    if (o) {
      const current = counter.find((item) => item.name === o.name) ?? shops.find((item) => item.house === s.house && item.name === o.name);
      body.append(
        offerCard(box, v, {
          ...current,
          house: s.house,
          name: o.name,
          price: o.price,
          owned: o.change?.owned ?? false,
          stats: current?.stats ?? o.change?.then,
        }),
      );
      const others = counter.filter((item) => item.name !== o.name);
      if (others.length)
        body.append(
          group(
            "pair",
            ...others.map((item) => group("item", icon(v, item.name), group("caption", item.name, gold(money(item.price) + " gold")))),
          ),
        );
      return;
    }
    if (!stock.length) {
      body.append(
        group("empty", title("Find a shop"), note("Stand by an item and press Up. You can check prices again here after you leave.")),
      );
      return;
    }
    const update = () => {
      const back = btn("All prices", () => {
        delete box.dataset.offer;
        update();
      });
      const item = stock.find((x) => x.house + "/" + x.name === box.dataset.offer);
      if (item) {
        banner.textContent = stockName(item.house);
        body.replaceChildren(offerCard(box, v, item), back);
        return;
      }
      banner.textContent = live ? stockName(s.house) : "Shop notes";
      body.replaceChildren(
        note(
          live
            ? "Tap to compare. Press Up in the shop to buy."
            : box.classList.contains("tight")
              ? "Usual prices"
              : "Usual prices at shops you have visited.",
        ),
        pages(
          stock,
          box.classList.contains("tight") ? 2 : stock.length > 4 ? 3 : 4,
          box,
          (part) =>
            group(
              "stock",
              ...part.map((entry) => {
                const line = btn(
                  "",
                  () => {
                    box.dataset.offer = entry.house + "/" + entry.name;
                    update();
                    back.focus({ preventScroll: true });
                  },
                  "item",
                );
                line.append(
                  icon(v, entry.name),
                  group("caption", el("span", "", entry.name), ...(live ? [] : [note(stockName(entry.house))])),
                );
                const result = entry.owned ? "Owned" : entry.price <= v.gold ? "Can buy" : money(entry.price - v.gold) + " short";
                line.append(
                  group(
                    "caption",
                    gold(money(entry.price) + " gold"),
                    el("span", entry.owned ? "quiet" : entry.price <= v.gold ? "good" : "bad", result),
                  ),
                );
                return line;
              }),
            ),
          "stockPage",
        ),
      );
    };
    update();
  },
);
export function roomsList(v: V, box: HTMLElement) {
  return pages(
    v.visited,
    4,
    box,
    (part) =>
      group("stock", ...part.map((a) => group("record", gold(placeName(a.area) + "  " + a.area), note("Rooms  " + a.rooms.join("  "))))),
    "roomPage",
  );
}
