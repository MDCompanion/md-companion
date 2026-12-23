// Zoom and drag for a cell map in a companion panel: + and -, a pinch, the mouse wheel, a drag and
// Centre. Each game says how it lays out its window for a zoom (`PlanOf`); the arithmetic and the
// pointer handling are here, once (Phantasy Star II/III/IV and Shadowrun).

/** The largest zoom: screen pixels a cell. */
export const ZOOM_MAX_CELL = 64;

/** A closer look at the map: `cell` pixels a cell, the window's middle at `centre` in cells (null: on the party). */
export interface MapZoom {
  cell: number;
  centre: { x: number; y: number } | null;
}

/** What a game's layout gives for a zoom (null: the fit): the cell drawn, the window's middle, and whether it is zoomed. */
export interface ZoomPlan {
  cell: number;
  centre: { x: number; y: number };
  zoomed: boolean;
}

export type PlanOf = (zoom: MapZoom | null) => ZoomPlan;

/** The next zoom from a button: double or halve the cell; back at the fit it is null. Pure. */
export function stepZoom(plan: PlanOf, zoom: MapZoom | null, inwards: boolean): MapZoom | null {
  const now = plan(zoom);
  if (inwards) {
    const cell = Math.min(ZOOM_MAX_CELL, Math.max(now.cell + 1, now.cell * 2));
    return cell <= now.cell ? zoom : { cell, centre: zoom?.centre ?? null };
  }
  if (!now.zoomed) return null;
  const cell = Math.floor(now.cell / 2);
  return cell <= plan(null).cell ? null : { cell, centre: zoom?.centre ?? null };
}

/** A drag under way: where the pointer went down, the window's centre and cell then, and cells per CSS pixel (`k`, 1 / cell when absent). */
export interface MapDrag {
  x: number;
  y: number;
  centre: { x: number; y: number };
  cell: number;
  k?: number;
}

/**
 * One pointer move of a drag: the start stays put, so small moves add up, and moves
 * only by what the map's edge held back (over half a cell), so the way back owes nothing. Pure.
 */
export function dragStep(plan: PlanOf, drag: MapDrag, x: number, y: number): { zoom: MapZoom; drag: MapDrag } {
  const k = drag.k ?? 1 / drag.cell;
  const want = { x: drag.centre.x - (x - drag.x) * k, y: drag.centre.y - (y - drag.y) * k };
  const now = plan({ cell: drag.cell, centre: want });
  if (!now.zoomed) return { zoom: { cell: drag.cell, centre: want }, drag };
  const held = (d: number) => (Math.abs(d) > 0.5 ? d : 0);
  const fix = { x: held(now.centre.x - want.x), y: held(now.centre.y - want.y) };
  return {
    zoom: { cell: drag.cell, centre: { x: want.x + fix.x, y: want.y + fix.y } },
    drag: { ...drag, centre: { x: drag.centre.x + fix.x, y: drag.centre.y + fix.y } },
  };
}

/** `zoom` with its window pinned where it is now (the party no longer moves it), for a map that does not snap to the party. Pure. */
export function pinCentre(plan: PlanOf, zoom: MapZoom | null): MapZoom | null {
  if (!zoom || zoom.centre) return zoom;
  const now = plan(zoom);
  return now.zoomed ? { cell: zoom.cell, centre: now.centre } : zoom;
}

/** What `attachZoom` needs from a panel. `plan` is null while there is nothing to draw; `ratio` is device pixels a CSS pixel when the plan counts device pixels. */
export interface ZoomHost {
  plan(): PlanOf | null;
  get(): MapZoom | null;
  set(zoom: MapZoom | null): void;
  render(): void;
  ratio?(): number;
  /** False when the map does not snap to the party: a zoom then stays where it was put (absent: snaps). */
  snap?(): boolean;
}

/**
 * Wires a drag, a two-finger pinch and the wheel on `canvas`; returns `zoomBy` for the + and -
 * buttons. The canvas should carry OWN_DRAG_ATTR, so a drag does not turn the panel.
 */
export function attachZoom(canvas: HTMLCanvasElement, host: ZoomHost): (inwards: boolean) => void {
  const zoomBy = (inwards: boolean) => {
    const plan = host.plan();
    if (!plan) return;
    put(plan, stepZoom(plan, host.get(), inwards));
    host.render();
  };
  const put = (plan: PlanOf, zoom: MapZoom | null) => host.set(host.snap?.() === false ? pinCentre(plan, zoom) : zoom);
  const pointers = new Map<number, { x: number; y: number }>();
  let drag: MapDrag | null = null;
  let pinch: { distance: number; cell: number } | null = null;
  const distance = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  canvas.addEventListener("pointerdown", (e) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture?.(e.pointerId);
    const plan = host.plan();
    if (!plan) return;
    const now = plan(host.get());
    if (pointers.size === 2) {
      drag = null;
      pinch = { distance: Math.max(1, distance()), cell: now.cell };
    } else if (pointers.size === 1 && now.zoomed) {
      drag = { x: e.clientX, y: e.clientY, centre: now.centre, cell: now.cell, k: (host.ratio?.() ?? 1) / now.cell };
    }
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const plan = host.plan();
    if (!plan) return;
    if (pinch && pointers.size === 2) {
      const cell = Math.round(Math.min(ZOOM_MAX_CELL, pinch.cell * (distance() / pinch.distance)));
      const zoom = host.get();
      const now = plan(zoom);
      put(plan, cell <= plan(null).cell ? null : { cell, centre: zoom?.centre ?? (now.zoomed ? now.centre : null) });
      host.render();
    } else if (drag) {
      const step = dragStep(plan, drag, e.clientX, e.clientY);
      drag = step.drag;
      host.set(step.zoom);
      host.render();
    }
  });
  const up = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) drag = null;
  };
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      zoomBy(e.deltaY < 0);
    },
    { passive: false },
  );
  return zoomBy;
}
