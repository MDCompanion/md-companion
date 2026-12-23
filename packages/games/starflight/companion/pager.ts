// Pages instead of a scrolling list on a Starflight panel surface: Previous and Next beside the list,
// "page of pages", a swipe or the wheel to turn. Browser only; the page sums are in pages.ts.

import { clipOf, pagesOf, rowsOf } from "./pages.ts";
import type { Row } from "./pages.ts";

/**
 * On a panel surface a list is read a page at a time: the list keeps its place but does not scroll
 * by itself; a column beside it has Previous and Next (targets of 10 layout units, 8.5 at Panel text Compact) and "page of
 * pages". A page ends before the first row it would cut, so no line is shown half. A finger drags
 * the list with it and, let go, it glides to the page it was dragged to (an eighth of the box's
 * height turns one); the mouse wheel turns pages too, and a button the pad reaches is still brought
 * into sight (scrollIntoView works inside a box that hides its overflow).
 */
const pagers = new WeakMap<HTMLElement, () => void>();
export function paged(box: HTMLElement): void {
  const row = document.createElement("div");
  row.className = "pagerow";
  box.replaceWith(row);
  const bar = document.createElement("div");
  bar.className = "pager";
  bar.innerHTML =
    '<button type="button" data-pg="-1" aria-label="Previous page">&#9650;</button><span class="pgn"></span><button type="button" data-pg="1" aria-label="Next page">&#9660;</button>';
  row.append(box, bar);
  const [up, down] = bar.querySelectorAll<HTMLButtonElement>("button"),
    count = bar.querySelector<HTMLElement>(".pgn")!;
  // A list marked "free" (the Systems panel's, whose planets open long facts) follows the finger and
  // stays where it is let go, as a web page does: no snapping to a page, no half line hidden.
  const free = box.classList.contains("free");
  // The list's rows (pages.ts): each line of text, and each button, box or picture with what sits beside it.
  const rows = (): Row[] => {
    const base = box.getBoundingClientRect().top - box.scrollTop,
      spans: Row[] = [];
    const add = (r: DOMRect) => r.height > 0 && spans.push({ top: r.top - base, bottom: r.bottom - base });
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent!.trim() || n.parentElement?.closest("button, .pp-skip")) continue;
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) add(r);
    }
    for (const e of box.querySelectorAll<HTMLElement>("button, input, canvas, img, svg, .box, .vit, .pn, .sdot, .otick"))
      add(e.getBoundingClientRect());
    return rowsOf(spans);
  };
  let fixing = false;
  // While a finger drags the list or it glides to its page, it is left where it is.
  let moving = false;
  const update = () => {
    const h = box.clientHeight;
    // Room below the last line, so a page can start at any line; it is not a page of its own.
    if (!free && box.style.paddingBottom !== h + "px") box.style.paddingBottom = h + "px";
    const rs = rows();
    if (moving) {
      box.style.clipPath = "";
      return;
    }
    if (!free && !fixing && rs.length) {
      // A list moved some other way (opened at its end, a line brought into sight) is put at the start of its page.
      // A list scrolled to (or past) the end of its lines is on its last page.
      const { starts, index } = pagesOf(rs, box.scrollTop, h),
        end = box.scrollTop + h >= rs[rs.length - 1].bottom - 1;
      const want = end ? starts[starts.length - 1] : starts[index];
      if (Math.abs(want - box.scrollTop) > 1.5) {
        fixing = true;
        box.scrollTop = want;
        fixing = false;
      }
    }
    const top = box.scrollTop;
    const clip = clipOf(rs, top, h);
    box.style.clipPath = !free && clip > 0.5 ? `inset(0 0 ${clip}px 0)` : "";
    const { starts, index } = pagesOf(rs, top, h);
    bar.hidden = starts.length < 2;
    if (starts.length < 2) return;
    count.textContent = index + 1 + "/" + starts.length;
    up.disabled = top <= 0.5;
    down.disabled = free ? top + h >= box.scrollHeight - 1 : index === starts.length - 1;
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
      if (free) return; // the wheel scrolls it as any page
      ev.preventDefault();
      turn(ev.deltaY > 0 ? 1 : -1);
    },
    { passive: false },
  );
  // A drag: the list follows the finger once it has moved 8 pixels (a tap stays a tap), then glides.
  let swipe: { y: number; id: number; top: number; dragging: boolean } | null = null;
  box.addEventListener("pointerdown", (ev) => (swipe = { y: ev.clientY, id: ev.pointerId, top: box.scrollTop, dragging: false }));
  box.addEventListener("pointermove", (ev) => {
    const s = swipe;
    if (!s || s.id !== ev.pointerId) return;
    const dy = ev.clientY - s.y;
    if (!s.dragging && Math.abs(dy) > 8) {
      s.dragging = moving = true;
      try {
        box.setPointerCapture(ev.pointerId);
      } catch {
        // a pointer the browser no longer tracks: the drag still follows its moves over the list
      }
    }
    if (s.dragging) box.scrollTop = s.top - dy;
  });
  const settle = () => {
    moving = false;
    update();
  };
  const release = (ev: PointerEvent) => {
    const s = swipe;
    swipe = null;
    if (!s || s.id !== ev.pointerId || !s.dragging) return;
    if (free) return settle();
    const dy = ev.clientY - s.y;
    const { starts, index } = pagesOf(rows(), s.top, box.clientHeight);
    const to = starts[Math.max(0, Math.min(starts.length - 1, index + (Math.abs(dy) > box.clientHeight / 8 ? (dy < 0 ? 1 : -1) : 0)))];
    glide(to);
  };
  // Our own glide, 0.18 s and eased (none with reduced motion), so it always ends on the page even
  // where animation frames are held back (the browser's own smooth scroll can stop short there).
  const glide = (to: number) => {
    const from = box.scrollTop,
      t0 = performance.now(),
      time = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 180;
    let done = false;
    const end = () => {
      if (done) return;
      done = true;
      box.scrollTop = to;
      settle();
    };
    const step = (now: number) => {
      if (done) return;
      const p = time ? Math.min(1, (now - t0) / time) : 1;
      box.scrollTop = from + (to - from) * (1 - (1 - p) ** 3);
      if (p < 1) requestAnimationFrame(step);
      else end();
    };
    requestAnimationFrame(step);
    setTimeout(end, time + 250);
  };
  box.addEventListener("pointerup", release);
  box.addEventListener("pointercancel", release);
  box.addEventListener("scroll", update);
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(update).observe(box);
  pagers.set(box, update);
}
/** Brings a list's page count up to date after its rows changed. */
export function pagedFill(box: HTMLElement): void {
  pagers.get(box)?.();
}
