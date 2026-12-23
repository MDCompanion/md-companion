import type { PagePanel, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { base64ToBytes } from "../../shared/artmap.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { AREA_NAMES, REVEAL_LEVELS, type DizzyViews, type Pin } from "../companion.ts";
import { clue, packName, type Tier } from "./clues.ts";

export function button(label: string, action: () => void, css = "") {
  const b = el("button", css, label);
  b.type = "button";
  b.addEventListener("click", action);
  return b;
}

function picture(data: string | undefined) {
  const art = el("span", "illustration");
  const bytes = data && base64ToBytes(data);
  if (bytes && bytes.length === 1024) {
    const image = el("canvas", "icon");
    image.width = image.height = 16;
    image.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(bytes), 16, 16), 0, 0);
    art.append(image);
  }
  return art;
}

export function pinName(pin: Pin): string {
  const label = pin.kind === "drop" ? packName(pin.index) : "Star";
  const area = AREA_NAMES[pin.area] ?? "Area " + pin.area;
  return label + " in " + area;
}

export function pinList(list: HTMLElement, pins: Pin[], locate: (pin: Pin) => void) {
  list.replaceChildren();
  const stars = pins.filter((p) => p.kind === "star");
  for (const p of pins) {
    const n = stars.indexOf(p);
    list.append(button((n < 0 ? "" : n + 1 + ". ") + pinName(p), () => locate(p), "find"));
  }
  if (!pins.length) list.append(el("div", "note", "No drops or missed stars seen yet."));
}

type Page = "pack" | "clue" | "help" | "finds" | "quests";
interface Card {
  page: Page;
  tier: Tier;
  selected: number;
  key: string;
  views: DizzyViews;
  size: PanelSize;
  tools?: PanelTools;
}
const cards = new WeakMap<HTMLElement, Card>();

// The choice belongs to this panel, never the playthrough. Leaving the panel
// destroys its body. Reordering, losing or changing the subject closes it too.
export function clueKey(v: DizzyViews): string {
  return JSON.stringify([v.on, v.revision, v.lives, v.map?.area, v.reveal, v.moving, v.carried.map((c) => [c.slot, c.index])]);
}

function vitals(v: DizzyViews, size: PanelSize) {
  const stats = el("div", "stats");
  // Emphasise the last quarter before danger, with text as well as colour.
  const danger = v.air ? v.damage <= 16 : v.damage >= 48;
  const meter = el("div", "meter" + (danger ? " danger" : ""));
  const gauge = el("div", "bar");
  const fill = el("div");
  fill.style.width = (100 * v.damage) / v.damageMax + "%";
  gauge.append(fill);
  const label = v.air ? (danger ? "Low air" : "Air") : danger ? "Danger" : "Damage";
  meter.append(el("span", "", label), gauge, el("span", "count", v.damage + " of " + v.damageMax));
  const compact = size.height < size.mm * 76;
  const stars = el("span", "stars", v.starsLeft + (compact ? " left" : v.starsLeft === 1 ? " star left" : " stars left"));
  stars.setAttribute("aria-label", v.starsLeft + " stars left");
  const lives = el("span", "lives", compact ? String(v.lives) : "Lives " + v.lives);
  lives.setAttribute("aria-label", "Lives " + v.lives);
  stats.append(lives, stars, meter);
  stats.dataset.key = [v.damage, v.air, v.starsLeft].join();
  return stats;
}

function render(box: HTMLElement, card: Card) {
  const { views: v, size, tools } = card;
  const key = clueKey(v);
  if (card.key !== key) {
    if (card.page === "clue" || !v.on || (card.page === "quests" && v.reveal !== "full")) card.page = "pack";
    card.tier = "nudge";
    card.key = key;
  }
  const go = (page: Page) => {
    card.page = page;
    box.scrollTop = 0;
    render(box, card);
  };
  const back = () => go("pack");
  const { page } = card;
  // A change in the bar should not replace a button under a thumb.
  if (
    drewAlready(
      box,
      [
        key,
        v.practice,
        page === "pack" && v.goal,
        v.pins,
        v.picked,
        v.carried,
        page,
        card.selected,
        card.tier,
        page === "quests" && v.quests,
      ],
      size,
    )
  ) {
    const old = box.querySelector<HTMLElement>(".stats");
    if (old && old.dataset.key !== [v.damage, v.air, v.starsLeft].join()) old.replaceWith(vitals(v, size));
    return;
  }
  box.classList.toggle("narrow", size.width < size.mm * 110);
  box.classList.toggle("short", size.height < size.mm * 76);
  if (!v.on) {
    box.replaceChildren(
      el("div", "slot", v.practice ? "Practice" : "Adventure"),
      el("div", "practice", v.practice ?? "The pack fills as Dizzy picks things up."),
    );
    return;
  }
  const pack = el("div", "pack");
  const actions = el("div", "actions");
  const section = el("div", "details");
  const backButton = button("Back", back, "back");
  if (page === "finds" || page === "quests" || page === "help") {
    const heading = page === "finds" ? "Left items and seen stars" : page === "quests" ? "Quest items" : "Item help";
    const header = el("div", "row");
    header.append(el("span", "name", heading), backButton);
    if (page === "finds") {
      pinList(section, v.pins, (pin) => {
        tools?.act({ type: "locate", kind: pin.kind, index: pin.index });
        tools?.show("map");
      });
    } else if (page === "quests") {
      for (const q of v.quests ?? []) {
        const row = el("div", "entry");
        row.append(el("div", "slot", q.name), el("div", "note", q.place), el("div", "", q.help));
        section.append(row);
      }
    } else {
      const explain = [
        "Tap one item to ask for a clue.",
        "Show a gentle clue for the item at B.",
        "Show solutions, errands and map markers.",
      ];
      for (const [i, level] of REVEAL_LEVELS.entries()) {
        const b = button(
          level.value === "full" ? "Full help" : level.label,
          () => {
            tools?.act({ type: "reveal", level: level.value });
            back();
          },
          "level",
        );
        b.setAttribute("aria-pressed", String(v.reveal === level.value));
        section.append(b, el("div", "note", explain[i]));
      }
    }
    section.classList.add("library");
    const offset = box.querySelector(".library")?.scrollTop ?? 0;
    box.replaceChildren(header, section);
    section.scrollTop = offset;
    return;
  }
  const subject = page === "clue" ? v.carried.find((i) => i.index === card.selected) : undefined;
  if (subject) {
    const header = el("div", "row");
    const level = card.tier === "answer" ? "Answer" : card.tier === "more" ? "Stronger clue" : "First clue";
    header.append(el("div", "slot", level), backButton);
    const title = el("div", "subject");
    title.append(picture(subject.picture), el("div", "name", packName(subject.index)));
    const text = el("div", "answer", clue(subject, card.tier));
    const next = card.tier === "nudge" ? "more" : "answer";
    if (card.tier === "more") actions.classList.add("deliberate");
    if (card.tier !== "answer")
      actions.append(
        button(
          next === "more" ? "Stronger clue" : "Show answer",
          () => {
            card.tier = next;
            render(box, card);
          },
          "next",
        ),
      );
    else actions.append(button("Close answer", back));
    box.replaceChildren(header, title, text, actions);
    return;
  }

  const active = !v.moving && v.carried.find((i) => i.slot === 2);
  for (let slot = 0; slot < 3; slot++) {
    const c = v.carried.find((i) => i.slot === slot);
    const mark = active && slot === 2 ? "B" : String(slot + 1);
    const label = c ? packName(c.index) : "Empty";
    const b = button(
      "",
      () => {
        if (!c || v.moving) return;
        card.selected = c.index;
        card.tier = v.reveal === "full" ? "answer" : "nudge";
        go("clue");
      },
      "pocket" + (mark === "B" ? " active" : ""),
    );
    b.disabled = !c || v.moving;
    b.setAttribute("aria-label", mark + " " + label + (b.disabled ? "" : ", " + (v.reveal === "full" ? "answer" : "clue")));
    b.append(el("span", "badge", mark), picture(c?.picture), el("span", "item-name", label));
    pack.append(b);
  }
  const stats = vitals(v, size);
  const compact = size.height < size.mm * 76;
  actions.append(
    button("Help " + REVEAL_LEVELS.find((r) => r.value === v.reveal)!.label, () => go("help"), "reveal"),
    button("Finds", () => go("finds"), "finds"),
  );
  if (v.reveal === "full") actions.append(button("Quests", () => go("quests"), "toggle"));
  const recent = v.pins.find((p) => p.kind === "drop");
  if (v.reveal !== "full" && v.map && size.height >= 92 * size.mm && size.width >= 100 * size.mm) {
    const place = AREA_NAMES[v.map.area] ?? v.map.name;
    section.append(el("div", "location", place));
  }
  if (v.moving) section.append(el("div", "slot", "Items sliding"));
  else if (v.reveal === "full") section.append(el("div", "goal", v.goal ?? ""));
  else if (v.reveal === "hints" && active) section.append(el("div", "", clue(active, "nudge")));
  else if (recent && v.picked === undefined)
    section.append(
      button(
        "Left " + pinName(recent),
        () => {
          tools?.act({ type: "locate", kind: "drop", index: recent.index });
          tools?.show("map");
        },
        "find",
      ),
    );
  else if (v.picked !== undefined) section.append(el("div", "", "Picked up " + packName(v.picked)));
  else
    section.append(
      el(
        "div",
        "note",
        v.carried.length ? (v.carried.length === 3 ? "Pack full. " : "") + "Tap for a clue." : "New items slide in from the left.",
      ),
    );
  if (compact && !v.moving && v.reveal === "off" && !recent && v.picked === undefined) section.hidden = true;
  box.replaceChildren(stats, pack, section, actions);
}

export const statusPanel: PagePanel<DizzyViews> = {
  id: "status",
  title: "Dizzy",
  draw(root, views, size, tools) {
    let box = root.querySelector<HTMLElement>(".dizzy.status");
    if (!box) {
      box = el("div", "dizzy status");
      root.replaceChildren(box);
      cards.set(box, { page: "pack", tier: "nudge", selected: -1, key: "", views, size });
    }
    const card = cards.get(box)!;
    Object.assign(card, { views, size, tools });
    render(box, card);
  },
};
