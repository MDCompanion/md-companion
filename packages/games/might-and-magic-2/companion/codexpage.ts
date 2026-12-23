// Paging a list on the second screen by whole lines (the codex). The arithmetic is Starflight's
// (packages/games/starflight/companion/pages.ts, imported as it is: a page ends before the first
// row it would cut, so no line is shown half); this is the small piece of drawing glue that
// measures the rows of a box and moves it, with Previous and Next (targets of 10 layout units) and
// "page of pages". A swipe up or down and the mouse wheel turn pages too. Browser only.

import { clipOf, pagesOf, rowsOf } from "../../starflight/companion/pages.ts";
import type { Row } from "../../starflight/companion/pages.ts";

/**
 * Wraps `box` (a block with a fixed height that hides its overflow) in a row with a pager beside it.
 * Returns the row (to show or hide) and `update`, to call after the box's content changed or it was shown.
 */
export function pagedBox(box: HTMLElement): { row: HTMLElement; update(): void } {
  const row = document.createElement("div");
  row.className = "pagerow";
  box.replaceWith(row);
  const bar = document.createElement("div");
  bar.className = "pager";
  bar.innerHTML =
    '<button type="button" data-pg="-1" aria-label="Previous page">&#9650;</button><span class="pgn"></span><button type="button" data-pg="1" aria-label="Next page">&#9660;</button>';
  row.append(box, bar);
  const [up, down] = bar.querySelectorAll<HTMLButtonElement>("button");
  const count = bar.querySelector<HTMLElement>(".pgn")!;
  // The rows: each line of text, and each button with what sits beside it.
  const rows = (): Row[] => {
    const base = box.getBoundingClientRect().top - box.scrollTop;
    const spans: Row[] = [];
    const add = (r: DOMRect) => r.height > 0 && spans.push({ top: r.top - base, bottom: r.bottom - base });
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent!.trim() || n.parentElement?.closest("button")) continue;
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) add(r);
    }
    for (const e of box.querySelectorAll<HTMLElement>("button")) add(e.getBoundingClientRect());
    const rs = rowsOf(spans);
    // A line's text box starts a little below the top of its line box: the first row starts at the top of the list, or a short list would get a page of its own.
    if (rs.length && rs[0].top > 0 && rs[0].top < box.clientHeight / 20) rs[0].top = 0;
    return rs;
  };
  let fixing = false;
  const update = () => {
    const h = box.clientHeight;
    if (h <= 0) return;
    // Room below the last line, so a page can start at any line; it is not a page of its own.
    if (box.style.paddingBottom !== h + "px") box.style.paddingBottom = h + "px";
    const rs = rows();
    if (!fixing && rs.length) {
      const { starts, index } = pagesOf(rs, box.scrollTop, h);
      const end = box.scrollTop + h >= rs[rs.length - 1].bottom - 1;
      const want = end ? starts[starts.length - 1] : starts[index];
      if (Math.abs(want - box.scrollTop) > 1.5) {
        fixing = true;
        box.scrollTop = want;
        fixing = false;
      }
    }
    const top = box.scrollTop;
    const clip = clipOf(rs, top, h);
    box.style.clipPath = clip > 0.5 ? `inset(0 0 ${clip}px 0)` : "";
    const { starts, index } = pagesOf(rs, top, h);
    bar.hidden = starts.length < 2;
    if (starts.length < 2) return;
    count.textContent = `${index + 1}/${starts.length}`;
    up.disabled = top <= 0.5;
    down.disabled = index === starts.length - 1;
  };
  const turn = (dir: number) => {
    const { starts, index } = pagesOf(rows(), box.scrollTop, box.clientHeight);
    fixing = true;
    box.scrollTop = starts[Math.max(0, Math.min(starts.length - 1, index + dir))];
    fixing = false;
    update();
  };
  bar.addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>("[data-pg]");
    if (b) turn(Number(b.dataset.pg));
  });
  box.addEventListener(
    "wheel",
    (ev) => {
      ev.preventDefault();
      turn(ev.deltaY > 0 ? 1 : -1);
    },
    { passive: false },
  );
  let swipe: { y: number; id: number } | null = null;
  box.addEventListener("pointerdown", (ev) => (swipe = { y: ev.clientY, id: ev.pointerId }));
  box.addEventListener("pointerup", (ev) => {
    const s = swipe;
    swipe = null;
    const dy = s && s.id === ev.pointerId ? ev.clientY - s.y : 0;
    if (Math.abs(dy) > box.clientHeight / 8) turn(dy < 0 ? 1 : -1);
  });
  box.addEventListener("scroll", update);
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(update).observe(box);
  return { row, update };
}
