// Paging a list on a panel surface by whole lines: the arithmetic, pure (tested in Node,
// test/panels.test.ts); pager.ts measures the lines and moves the list.
//
// A "row" is a stretch of the list's height that must be seen whole: one line of text, or a
// button or picture with whatever text sits beside it. A page starts at the top of a row and
// shows only the rows that end inside it; what is below the last whole row is hidden (`clip`),
// so no line is ever shown half, at the top or at the bottom.

export interface Row {
  top: number;
  bottom: number;
}

/** Spans (in the list's own pixels) made into rows: spans that overlap well are one row; sorted from the top. */
export function rowsOf(spans: readonly Row[]): Row[] {
  const sorted = spans
    .filter((s) => s.bottom - s.top > 0.5)
    .map((s) => ({ ...s }))
    .sort((a, b) => a.top - b.top);
  const rows: Row[] = [];
  for (const s of sorted) {
    const last = rows[rows.length - 1];
    // Text boxes of one line run a pixel or two into the next: only an overlap of a third of the smaller span joins two spans.
    const overlap = last ? Math.min(last.bottom, s.bottom) - s.top : 0;
    if (last && overlap > Math.min(last.bottom - last.top, s.bottom - s.top) / 3) last.bottom = Math.max(last.bottom, s.bottom);
    else rows.push(s);
  }
  return rows;
}

/** How much of the bottom of a page starting at `top`, `h` tall, to hide: everything after the last row that ends inside it. */
export function clipOf(rows: readonly Row[], top: number, h: number): number {
  let end = top;
  for (const r of rows) {
    if (r.top < top - 0.5) continue;
    if (r.bottom <= top + h + 0.5) end = r.bottom;
    else {
      // A row taller than the page is shown as far as it goes.
      if (end === top && r.top <= top + 0.5) return 0;
      break;
    }
  }
  return end === top ? 0 : Math.max(0, top + h - end);
}

/** Where the page after the one at `top` starts: the first row it does not show whole. */
export function nextTop(rows: readonly Row[], top: number, h: number): number {
  const cut = rows.find((r) => r.top > top + 0.5 && r.bottom > top + h + 0.5);
  return cut ? cut.top : top + h;
}

/** The start of the last page: the first row from which every row to the end fits. */
export function lastTop(rows: readonly Row[], h: number): number {
  if (!rows.length) return 0;
  const end = rows[rows.length - 1].bottom;
  const first = rows.find((r) => end - r.top <= h + 0.5);
  return first ? first.top : rows[rows.length - 1].top;
}

/**
 * The pages from the top, as their starts: each the first row the page before does not show
 * whole, the last one at `lastTop` (so it ends with the list); and which of them `top` is (the
 * last start at or above it). Turning a page goes to the next or the previous start.
 */
export function pagesOf(rows: readonly Row[], top: number, h: number): { starts: number[]; index: number } {
  const starts = [0];
  if (rows.length && h > 0) {
    const last = lastTop(rows, h);
    for (let at = 0, n = 0; at < last - 0.5 && n < 500; n++) {
      at = Math.min(nextTop(rows, at, h), last);
      starts.push(at);
    }
  }
  let index = 0;
  for (let i = 0; i < starts.length; i++) if (starts[i] <= top + 1.5) index = i;
  return { starts, index };
}
