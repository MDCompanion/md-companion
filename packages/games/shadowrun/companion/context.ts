// Context for the map at the terminal, the notebook in conversation, and
// the stock list at the counter. The drawings are shared by both page hosts.
import type { PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import type { FieldGuide } from "../fieldguide.ts";
import type { PanelViews } from "../panels.ts";
import type { Readout } from "../screen.ts";
import { action, deck, div, line, nav, photo, price, present, pages } from "./terminal.ts";
import { shopPick } from "./shopsdraw.ts";
import { contactLine } from "./notebookdraw.ts";

export const inMatrix = (guide?: FieldGuide) =>
  guide?.screen === "programs" || guide?.screen === "matrix" || guide?.screen === "cyberspace";

export function connection(guide: FieldGuide): HTMLElement {
  const who = guide.crew[guide.selected] ?? guide.crew[0];
  const box = div("sr-glass sr-details");
  const missing = !guide.deck
    ? "Collect the deck from Michael's lockbox at the motel."
    : !who.hasJack
      ? "This character needs a datajack. Try a street doc or a hired decker."
      : "";
  box.append(
    line(div("sr-title", "Cyberspace"), div("sr-price", guide.deck ? "Deck" : "No deck")),
    line(div("", who.name), div(!who.hasJack ? "sr-dangertext" : "sr-note", who.hasJack ? "Datajack" : "No datajack")),
  );
  if (missing) box.append(div("", missing));
  else box.append(div("sr-note", guide.codes.length ? guide.codes.join(" / ") : "No passcodes. Try a system search."));
  return box;
}
function programNumber(text = ""): string {
  return text.match(/\d+/)?.[0] ?? "—";
}

export function matrix(size: PanelSize, guide: FieldGuide, display?: Readout): HTMLElement {
  const body = deck(size);
  const values = display?.screen === guide.screen ? display.lines : [];
  const title = guide.screen === "matrix" ? "Matrix" : guide.screen === "programs" ? "Programs" : "Jack in";
  const character = guide.crew[guide.selected] ?? guide.crew[0];
  const head = line(div("sr-title", title), div("sr-price", character.name));
  head.className = "sr-banner";
  body.append(head);
  if (guide.screen === "cyberspace") {
    body.append(connection(guide));
    if (guide.deck && character.hasJack) body.append(div("sr-note", "Choose a system. Check your programs before you enter the host."));
    return body;
  }
  const card = div("sr-person"),
    pic = photo(character.face),
    details = div("sr-details");
  if (pic) card.append(pic);
  card.append(details);
  if (guide.screen === "programs") {
    const icon = display?.image && photo(display.image, 24, 8);
    const number = programNumber(values[0]);
    const label = line(div("sr-title", values[6] || "Selection"), div("sr-price", "Rating " + number));
    if (icon) {
      icon.style.width = "calc(var(--mm)*15)";
      label.prepend(icon);
    }
    details.append(label);
    const metric = (label: string, i: number, unit: string) =>
      details.append(line(div("", label), div("sr-note", programNumber(values[i]) + unit)));
    metric("Size", 1, " Mp");
    metric("Free memory", 2, " Mp");
    metric("Load time", 3, " s");
    const plan = div("sr-glass sr-details");
    plan.append(line(div("", "Success"), div("sr-price", values[4] || "—")), line(div("", "Defence"), div("sr-price", values[5] || "—")));
    body.append(card, plan, div("sr-note", "Set up your deck, then press Start to enter the host."));
  } else {
    const [nodeName, rating, ice, alert] = values;
    details.append(
      div("sr-title", nodeName?.replace(/\s+\?+$/, "") || "Connecting"),
      div("sr-price", !rating || /^\?+$/.test(rating) ? "Unidentified" : rating),
      div("", ice || "—"),
      div(alert && !/^No Alert$/i.test(alert) ? "sr-dangertext" : "sr-note", alert || "—"),
    );
    body.append(
      card,
      div(
        "sr-glass",
        nodeName?.startsWith("SAN")
          ? "System access node. Use Analyze to identify the security here."
          : "Check the alert before moving on. Use Analyze to identify the local defences.",
      ),
    );
    if (guide.codes.length) body.append(div("sr-note", guide.codes.join(" / ")));
  }
  return body;
}

type BookViews = Pick<PanelViews, "notebook"> & Partial<PanelViews>;
type BookState = { people: boolean; page: number; count: number };
const books = new WeakMap<HTMLElement, BookState>();
export function people(root: HTMLElement, size: PanelSize, v: BookViews): void {
  const { contacts, clues } = v.notebook;
  const talk = v.guide?.screen === "fixer";
  const state = books.get(root) ?? { people: contacts.length > 0 && !clues.length, page: 0, count: 0 };
  if (state.count !== clues.length) {
    state.count = clues.length;
    state.people = false;
    state.page = Math.max(0, clues.length - 1);
  }
  books.set(root, state);
  const draw = () => {
    const body = deck(size);
    if (talk) {
      const card = div("sr-person"),
        info = div("sr-details"),
        pic = v.display?.screen === "fixer" ? photo(v.display.image, 56, 72) : null;
      if (pic) card.append(pic);
      info.append(
        div("sr-title", v.map?.area === 13 ? "Jump House" : "Fixer"),
        div("sr-price", v.map?.area === 13 ? "Mr. Gunderson" : "Mr. Johnson"),
      );
      if (v.map?.area === 13) info.append(div("", "A   Ask for information"), div("", "B   Ask for work"), div("", "C   Leave"));
      card.append(info);
      body.append(card);
    }
    const tabs = div("sr-selector");
    for (const people of [false, true]) {
      const name = people ? "Contacts" : "Clues";
      const b = action(name + "  " + (people ? contacts.length : clues.length), "Show " + name, () => {
        state.people = people;
        draw();
      });
      b.setAttribute("aria-pressed", String(people === state.people));
      tabs.append(b);
    }
    body.append(tabs);
    if (state.people) {
      if (!contacts.length) body.append(div("sr-glass", "When someone gives you a number, their details appear here."));
      const entries: HTMLElement[] = [];
      for (const contact of contacts) {
        const card = div("sr-glass sr-details");
        card.append(line(div("sr-title", contact.name), div("sr-price", contact.role)), div("sr-tag", contactLine(contact)));
        for (const offer of contact.offers) card.append(div("", offer));
        entries.push(card);
      }
      body.append(pages(entries, 1, "contacts"));
    } else if (clues.length) {
      const i = Math.min(state.page, clues.length - 1);
      body.append(
        nav("Clue " + (i + 1) + " of " + clues.length, "Pocket Secretary", "clue", (by) => {
          state.page = (i + by + clues.length) % clues.length;
          draw();
        }),
      );
      const box = div("sr-glass sr-details");
      for (const paragraph of clues[i]) box.append(div("sr-note", paragraph));
      body.append(box);
    } else body.append(div("sr-glass", v.goals?.current?.body || "New clues from your Pocket Secretary appear here."));
    present(root, body);
  };
  draw();
}

type ShopViews = Pick<PanelViews, "shops"> & Partial<PanelViews>;
type Choice = { shop: number; section: number; cursor: string };
const chosenStock = new WeakMap<HTMLElement, Choice>();
export function stock(root: HTMLElement, size: PanelSize, v: ShopViews): void {
  const shops = v.shops.shops;
  const counter = v.guide?.counter;
  const choice = chosenStock.get(root) ?? { shop: -1, section: 0, cursor: "" };
  const cursor = JSON.stringify(counter);
  if (choice.cursor !== cursor) {
    choice.cursor = cursor;
    if (counter) {
      choice.shop = counter.shop;
      choice.section = Math.max(0, counter.section);
    }
  }
  chosenStock.set(root, choice);
  const draw = () => {
    const body = deck(size);
    const at = Math.max(
      0,
      shops.findIndex((s) => s.n === shopPick(v.shops, choice.shop)),
    );
    const shop = shops[at];
    const wallet = v.party?.[0]?.nuyen;
    const here = v.shops.districts[shop.district] || "";
    body.append(
      nav(shop.name, here + "  " + (at + 1) + "/" + shops.length, "shop", (by) => {
        choice.shop = shops[(at + by + shops.length) % shops.length].n;
        choice.section = 0;
        draw();
      }),
    );
    const sections = shop.sections;
    const selected = sections[choice.section] ? choice.section : 0;
    if (sections.length > 1) {
      const tabs = div("sr-selector");
      sections.forEach((s, i) => {
        const name = s.title.split(" (")[0].replace("Cyberdecks", "Decks");
        const button = action(name, "Browse " + name, () => {
          choice.section = i;
          draw();
        });
        button.setAttribute("aria-pressed", String(i === selected));
        tabs.append(button);
      });
      body.append(tabs);
    }
    const section = sections[selected];
    const live = counter?.shop === shop.n && counter.section === selected && counter.row >= 0 ? counter : null;
    const pick = live ? section?.items[live.row] : null;
    if (live && pick && live.quote !== null) {
      const card = div("sr-person"),
        info = div("sr-details");
      const art = v.display?.item === [live.shop, live.section, live.row].join("/") ? v.display : null;
      const icon = art?.image && photo(art.image, 64, 32);
      if (icon) card.append(icon);
      info.append(div("sr-title", pick.name), line(div("sr-price", price(live.quote)), div("", pick.note)));
      if (wallet !== undefined)
        info.append(
          line(
            div("", price(wallet) + " held"),
            div(
              wallet < live.quote ? "sr-dangertext" : "sr-note",
              wallet < live.quote ? price(live.quote - wallet) + " short" : price(wallet - live.quote) + " left",
            ),
          ),
        );
      card.append(info);
      body.append(card);
      const gun = v.guide?.crew[v.guide.selected];
      if (pick.capacity) {
        const equipped = gun?.capacity ? "  /  Equipped " + gun.capacity : "";
        body.append(div("sr-glass", "Rounds per clip   " + pick.capacity + equipped));
      }
    } else if (wallet !== undefined)
      body.append(
        line(
          div("sr-price", price(wallet) + " held"),
          div("", v.shops.off ? "Negotiation  −" + Math.round(v.shops.off * 100) + "%" : "List prices"),
        ),
      );
    if (section?.title.startsWith("Programs")) body.append(div("sr-tag", "Program prices depend on level."));
    const rows: HTMLElement[] = [];
    for (const item of section?.items ?? []) {
      if (item === pick) continue;
      const row = line(div("", item.name), div("sr-price", item.price ? price(item.price) : ""));
      row.classList.add("sr-stockline");
      if (item.note) row.append(div("sr-tag", item.note));
      rows.push(row);
    }
    const count =
      size.width < 100 * size.mm
        ? pick
          ? 1
          : 3
        : size.height < size.mm * 120
          ? pick
            ? 2
            : section?.items.some((i) => i.note)
              ? 4
              : 5
          : 7;
    body.append(pages(rows, count, pick ? "Other prices" : "Stock", "div", "sr-stocks"));
    present(root, body);
  };
  draw();
}
