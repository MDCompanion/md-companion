// Drawing Shadowrun's notebook of people and the game's Tips & Clues (notebook.ts gives the
// view). Browser only, except contactLine, which is pure. Shared by the panels (pagepanels.ts) and
// the column beside the game on the PC (page.ts); sizes in `var(--mm)`.

import type { NotebookContact, NotebookView } from "../notebook.ts";

export const NOTEBOOK_STYLE = `
  .sr-book { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); height: 100%; min-height: 0; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5); }
  .sr-book .sr-sum { color: #c4cad6; flex: none; }
  .sr-scroll { flex: 1; min-height: 0; overflow-y: auto; }
  .sr-people { margin: 0; padding: 0; list-style: none; }
  .sr-book h3 { margin: calc(var(--mm) * 2) 0 calc(var(--mm) * 0.5) 0; font-size: inherit; font-weight: 650; color: #f2d16b; }
  .sr-clues p { margin: 0 0 calc(var(--mm) * 0.5) 0; color: #dfe4ec; font-size: calc(var(--mm) * 3.5); line-height: calc(var(--mm) * 4.4); }
  .sr-people > li { border-top: 1px solid #262c3a; padding: calc(var(--mm) * 1) 0; }
  .sr-people li b { font-weight: 650; }
  .sr-people .role { color: #f2d16b; }
  .sr-people .where { color: #9aa3b5; font-size: calc(var(--mm) * 3.5); line-height: calc(var(--mm) * 4.4); }
  .sr-people ul { margin: calc(var(--mm) * 0.5) 0 0 0; padding-left: calc(var(--mm) * 4); color: #dfe4ec; font-size: calc(var(--mm) * 3.5); line-height: calc(var(--mm) * 4.4); }
  .sr-book.small .sr-people > li { padding: calc(var(--mm) * 0.6) 0; }
  .sr-book.small .sr-people .offers, .sr-book.small .sr-clues p { color: #c4cad6; font-size: calc(var(--mm) * 3.4); line-height: calc(var(--mm) * 4.2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** Where a contact joined, in our words. Pure. */
export function contactLine(c: NotebookContact): string {
  return c.where ? `Met: ${c.where}` : c.at ? "Met: place not known" : "Held when the companion first looked";
}

/**
 * The contacts held now: each one's name, role, where they joined and what they offer; then the
 * game's Tips & Clues held. On a small panel (the Duo's bottom screen) the offers and each clue
 * are one line, and the list scrolls.
 */
export function drawNotebook(root: HTMLElement, v: NotebookView, small = false): void {
  const host = el("div", `sr-book${small ? " small" : ""}`);
  const n = v.contacts.length;
  const k = v.clues.length;
  host.append(
    el(
      "div",
      "sr-sum",
      !v.on
        ? "Start a game to see this."
        : n
          ? `${n} contact${n === 1 ? "" : "s"} held.`
          : "No contacts yet: people who give you their number join here.",
    ),
  );
  const scroll = el("div", "sr-scroll");
  const list = el("ul", "sr-people");
  for (const c of v.contacts) {
    const li = el("li");
    const head = el("div");
    head.append(el("b", "", c.name), document.createTextNode(c.role ? " " : ""), el("span", "role", c.role));
    li.append(head, el("div", "where", contactLine(c)));
    if (small) li.append(el("div", "offers", c.offers.join("; ")));
    else if (c.offers.length) {
      const offers = el("ul");
      for (const o of c.offers) offers.append(el("li", "", o));
      li.append(offers);
    }
    li.title = [c.name, c.role, contactLine(c), ...c.offers].filter(Boolean).join("\n");
    list.append(li);
  }
  scroll.append(list);
  if (v.on) {
    scroll.append(el("h3", "", k ? `Tips & Clues (${k})` : "Tips & Clues"));
    if (!k) scroll.append(el("div", "where", "None yet: what people tell you that matters is kept here, as in the Pocket Secretary."));
    const clues = el("ul", "sr-people sr-clues");
    for (const c of v.clues) {
      const li = el("li");
      for (const para of small ? [c.join(" ")] : c) li.append(el("p", "", para));
      li.title = c.join("\n");
      clues.append(li);
    }
    scroll.append(clues);
  }
  host.append(scroll);
  root.replaceChildren(host);
}
