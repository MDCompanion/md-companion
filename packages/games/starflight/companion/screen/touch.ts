// Moving a drawn map by hand: one finger or the mouse drags, two fingers or the wheel zoom, a tap
// picks. Places are given in the canvas's own pixels.

import { OWN_DRAG_ATTR } from "../../../../companion-kit/src/pagepanels.ts";

export interface Hands {
  tap(x: number, y: number): void;
  drag?(dx: number, dy: number): void;
  zoom?(by: number, x: number, y: number): void;
}

/** How far a finger may slip (CSS pixels) and still be a tap. */
const SLIP = 8;

export function hands(canvas: HTMLCanvasElement, on: Hands): void {
  canvas.setAttribute(OWN_DRAG_ATTR, "");
  const fingers = new Map<number, { x: number; y: number }>();
  let start: { x: number; y: number } | null = null;
  const at = (e: MouseEvent) => {
    const r = canvas.getBoundingClientRect(),
      k = canvas.width / (r.width || 1);
    return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k };
  };
  canvas.addEventListener("pointerdown", (e) => {
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // a pointer that cannot be captured still works inside the canvas
    }
    fingers.set(e.pointerId, at(e));
    start = fingers.size === 1 ? { x: e.clientX, y: e.clientY } : null;
  });
  canvas.addEventListener("pointermove", (e) => {
    const was = fingers.get(e.pointerId);
    if (!was || (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) < SLIP)) return;
    start = null;
    const now = at(e),
      other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
    fingers.set(e.pointerId, now);
    if (!other) return on.drag?.(now.x - was.x, now.y - was.y);
    const before = Math.hypot(was.x - other.x, was.y - other.y),
      after = Math.hypot(now.x - other.x, now.y - other.y);
    if (before > 4) on.zoom?.(after / before, (now.x + other.x) / 2, (now.y + other.y) / 2);
    on.drag?.((now.x - was.x) / 2, (now.y - was.y) / 2);
  });
  const lift = (e: PointerEvent) => {
    if (e.type === "pointerup" && start && fingers.has(e.pointerId)) {
      const p = at(e);
      on.tap(p.x, p.y);
    }
    start = null;
    fingers.delete(e.pointerId);
  };
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) canvas.addEventListener(type, lift);
  canvas.addEventListener(
    "wheel",
    (e) => {
      if (!on.zoom) return;
      e.preventDefault();
      const p = at(e);
      on.zoom(Math.exp(-e.deltaY * 0.0015), p.x, p.y);
    },
    { passive: false },
  );
}
