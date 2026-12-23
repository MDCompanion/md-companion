// The codex pane of the Party panel of Might and Magic II.

import { CODEX_SECTIONS } from "../../codex.ts";
import type { PageViews } from "../../views.ts";
import { pagedBox } from "../codexpage.ts";
import { drawCodexDetail } from "../draw.ts";
import { el } from "../../../shared/dom.ts";
import { changed, latest, nextOf, part, setting } from "./shared.ts";
import type { PanelAct } from "./shared.ts";

/** The codex pane of the Party panel: section buttons, the search box, the list and the detail, each list paged by whole lines. */
interface CodexParts {
  pane: HTMLElement;
  sections: HTMLElement;
  /** Steps through the sections, as every setting's button steps through its values. */
  section: HTMLButtonElement;
  input: HTMLInputElement;
  back: HTMLButtonElement;
  head: HTMLElement;
  title: HTMLElement;
  list: HTMLElement;
  detail: HTMLElement;
  listPage: { row: HTMLElement; update(): void };
  detailPage: { row: HTMLElement; update(): void };
}
const codexParts = new WeakMap<HTMLElement, CodexParts>();

export function buildCodex(made: HTMLElement, leave: () => void): HTMLElement {
  const pane = el("div", "codexpane");
  pane.hidden = true;
  // One row: the section button (it steps Foes, Items, Spells, Skills, Towns, with the entries it holds) and the search box.
  const sections = el("div", "buttons codexrow2");
  const section = el("button", "codexsection");
  section.addEventListener("click", () =>
    setting(latest.get(made)!.act, { codexSection: nextOf(CODEX_SECTIONS, latest.get(made)!.v.codex.section), codexEntry: -1 }),
  );
  // On the Codex half the row of halves gives its room to the list: this button goes back to them.
  const parts = el("button", "codexparty", "Party");
  parts.addEventListener("click", leave);
  sections.append(parts, section);
  const input = el("input", "codexsearch");
  input.type = "search";
  input.maxLength = 40;
  input.placeholder = "Search names";
  input.autocomplete = "off";
  input.setAttribute("aria-label", "Search the codex by name");
  input.addEventListener("input", () => setting(latest.get(made)!.act, { codexQuery: input.value, codexEntry: -1 }));
  for (const type of ["keydown", "keyup", "keypress"]) input.addEventListener(type, (e) => e.stopPropagation());
  sections.append(input);
  const head = el("div", "codexhead");
  const title = el("div", "ct");
  const back = el("button", "", "Back");
  back.addEventListener("click", () => setting(latest.get(made)!.act, { codexEntry: -1 }));
  head.append(back, title);
  const list = el("div", "scroll codexlist grid");
  const detail = el("div", "scroll codexdetail");
  pane.append(sections, head, list, detail);
  const listPage = pagedBox(list);
  const detailPage = pagedBox(detail);
  codexParts.set(pane, { pane, sections, section, input, head, title, back, list, detail, listPage, detailPage });
  return pane;
}

export function drawCodexPane(box: HTMLElement, v: PageViews, _act: PanelAct): void {
  const p = codexParts.get(part(box, ".codexpane"))!;
  const c = v.codex;
  const tab = c.tabs.find((t) => t.value === c.section);
  p.section.textContent = tab ? `${tab.label} ${c.query && !c.hidden ? `${c.entries.length}/${tab.count}` : tab.count} ›` : "";
  // The box keeps what was typed while it has the focus; otherwise it shows the search in the settings.
  if (globalThis.document.activeElement !== p.input && p.input.value !== v.settings.codexQuery) p.input.value = v.settings.codexQuery;
  const open = !!c.detail;
  p.head.hidden = !open;
  p.sections.hidden = open;
  p.listPage.row.hidden = open;
  p.detailPage.row.hidden = !open;
  if (changed(p.list, [c.entries, c.hidden, c.empty, c.section])) {
    p.list.replaceChildren();
    if (c.hidden || c.entries.length === 0) p.list.append(el("div", "dim", c.hidden || c.empty));
    for (const e of c.entries) {
      const b = el("button", "codexentry");
      b.textContent = e.name;
      b.title = e.name;
      b.addEventListener("click", () => setting(latest.get(box)!.act, { codexEntry: e.id }));
      p.list.append(b);
    }
    p.list.scrollTop = 0;
  }
  if (changed(p.detail, c.detail)) {
    drawCodexDetail(p.detail, c);
    // The name goes beside Back, so the lines get the rest of the panel.
    p.title.textContent = p.detail.querySelector("h2")?.textContent ?? "";
    p.detail.querySelector("h2")?.remove();
    p.detail.scrollTop = 0;
  }
  p.listPage.update();
  p.detailPage.update();
}
