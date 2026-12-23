// Moving about in a picture by hand: drag, pinch, the mouse wheel, and a tap. Browser only. The map
// and the battlefield both use it.

import { type ViewTransform, zoomAt } from "./mapview.ts";

export interface DragZoom {
  view(): ViewTransform;
  /** The picture moved to here. */
  moved(view: ViewTransform, dragged: boolean): void;
  range(): [least: number, most: number];
  tap?(x: number, y: number): void;
  ready?(): boolean;
}

/** How far a finger may slip (CSS pixels) and still be a tap. */
const SLIP = 8;

export function dragZoom(el: HTMLElement, on: DragZoom): void {
  const fingers = new Map<number, { x: number; y: number }>();
  let start: { x: number; y: number } | null = null;
  const local = (e: { clientX: number; clientY: number }) => {
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  el.addEventListener("pointerdown", (e) => {
    if ((e.target as HTMLElement).closest("button") || on.ready?.() === false) return;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // capture is a nicety
    }
    fingers.set(e.pointerId, local(e));
    start = fingers.size === 1 ? local(e) : null;
  });
  el.addEventListener("pointermove", (e) => {
    const was = fingers.get(e.pointerId);
    if (!was) return;
    const now = local(e);
    if (start && Math.hypot(now.x - start.x, now.y - start.y) < SLIP) return;
    start = null;
    const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
    fingers.set(e.pointerId, now);
    const v = on.view();
    if (!other) {
      on.moved({ z: v.z, tx: v.tx + now.x - was.x, ty: v.ty + now.y - was.y }, true);
      return;
    }
    const d0 = Math.hypot(was.x - other.x, was.y - other.y);
    const d1 = Math.hypot(now.x - other.x, now.y - other.y);
    const [mx, my] = [(was.x + other.x) / 2, (was.y + other.y) / 2];
    const z = d0 > 4 ? zoomAt(v, d1 / d0, mx, my, ...on.range()) : v;
    on.moved({ z: z.z, tx: z.tx + (now.x - was.x) / 2, ty: z.ty + (now.y - was.y) / 2 }, true);
  });
  const lift = (e: PointerEvent) => {
    if (e.type === "pointerup" && start && fingers.has(e.pointerId)) on.tap?.(start.x, start.y);
    start = null;
    fingers.delete(e.pointerId);
  };
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) el.addEventListener(type, lift);
  el.addEventListener(
    "wheel",
    (e) => {
      if (on.ready?.() === false) return;
      e.preventDefault();
      const at = local(e);
      on.moved(zoomAt(on.view(), Math.exp(-e.deltaY * 0.0015), at.x, at.y, ...on.range()), false);
    },
    { passive: false },
  );
}
