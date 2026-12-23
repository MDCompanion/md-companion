// Starflight's Map panel: the galaxy map with its pins, the route and the trip picker, and the game's
// own surface map drawn from the picture the companion keeps. Browser only; the drawing is map.ts.

import { OWN_DRAG_ATTR } from "../../../companion-kit/src/pagepanels.ts";
import { shipAt } from "./html.ts";
import { pickHtml, tipHtml } from "./html/leads.ts";
import { ArtMapCanvas } from "../../shared/artmappanel.ts";
import { surfacePlanet } from "../surfacemap.ts";
import { gaveUp, surfacePicture } from "./surfacepicture.ts";
import type { SurfaceMapView } from "../surfacemap.ts";
import type { SessionView } from "../session.ts";
import { drawMap, drawSurfaceMarks, oreKeyHtml, mapScale, pickView, surfaceInfo, toMap, toScreen } from "./map.ts";
import type { MapUnits } from "./map.ts";
import { keep, ui, refresh, act, put, $, pending, planTo, openLeadInList } from "./panelstate.ts";
import type { Mount } from "./panelstate.ts";
import { oreOnMap, panelTextScale } from "./paneltext.ts";

function mapUnits(m: Mount): MapUnits {
  const dpr = devicePixelRatio || 1;
  if (ui.keys) return { u: dpr, minText: 0 };
  const s = panelTextScale();
  const units: MapUnits = { u: (dpr * m.size.mm * 5 * s) / 16, minText: m.size.mm * 4 * s * dpr };
  // With the game's look on (shared/panelstyle.ts marks its surface), labels are its font at the small Size.
  const host = m.root.closest<HTMLElement>(".pp-surface") ?? m.root;
  if (host.dataset.gsScale) {
    // Read inside the panel, where Display > Panel text has moved the Sizes (panelstyle.ts).
    const css = getComputedStyle(m.el);
    const family = css.getPropertyValue("--gs-font").trim().replace(/"/g, "");
    const px = Number.parseFloat(css.getPropertyValue("--gs-small")) * dpr;
    if (family && family !== "inherit" && px > 0) units.game = { family, px: Math.round(px) };
  }
  return units;
}
/** A pointer's place on the canvas, in canvas pixels. */
function canvasPoint(cv: HTMLCanvasElement, ev: { clientX: number; clientY: number }): [number, number] {
  const r = cv.getBoundingClientRect();
  return [(ev.clientX - r.left) * (cv.width / (r.width || 1)), (ev.clientY - r.top) * (cv.height / (r.height || 1))];
}
function pinAt(m: Mount, x: number, y: number): string | null {
  let best: string | null = null,
    bd = 22 * (m.units?.u ?? 1); // generous for fingers
  for (const p of m.drawn?.pins ?? []) {
    const d = Math.min(Math.hypot(p.x - x, p.y - y), Math.hypot(p.px - x, p.py - y));
    if (d < bd) {
      bd = d;
      best = p.id;
    }
  }
  return best;
}

export function buildMap(m: Mount): void {
  m.el.innerHTML =
    '<canvas class="cv"></canvas><canvas class="art" hidden></canvas>' +
    '<div class="maptop"><div class="seg"><button type="button" data-view="galaxy">Galaxy</button><button type="button" data-view="system">System</button><button type="button" data-view="surface">Surface</button></div>' +
    '<div class="seg pinseg"><button type="button" class="vpins" data-toggle="pins" title="Show or hide the leads on the map">Leads</button><button type="button" class="vrings" data-toggle="rings" title="Show or hide how far the fuel reaches">Range</button></div><span class="maptitle">Galaxy map</span></div>' +
    '<div class="pintip" hidden></div>' +
    '<div class="mapfoot"><div class="pick" hidden></div><div class="range"></div><div class="range orekey"></div></div>' +
    '<div class="mapbtns"><button type="button" data-zoom="in" aria-label="Zoom in">+</button><button type="button" data-zoom="out" aria-label="Zoom out">&minus;</button><button type="button" data-zoom="centre" aria-label="Centre on ship">&#9678;</button></div>';
  const cv = $<HTMLCanvasElement>(m, ".cv");
  m.art = new ArtMapCanvas($<HTMLCanvasElement>(m, ".art"), "fit");
  m.el.addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>("button");
    if (!b) return;
    if (b.dataset.view) {
      ui.mapView = b.dataset.view as typeof ui.mapView;
      ui.mapManual = true;
    } else if (b.dataset.toggle === "pins") {
      ui.pinsOn = !ui.pinsOn;
      keep("sfc.pins", ui.pinsOn ? "1" : "0");
      if (!ui.pinsOn) ui.tip = null;
    } else if (b.dataset.toggle === "rings") {
      ui.ringsOn = !ui.ringsOn;
      keep("sfc.rings", ui.ringsOn ? "1" : "0");
    } else if (b.dataset.zoom === "in") ui.view.scale = Math.min(24, ui.view.scale * 1.4);
    else if (b.dataset.zoom === "out") ui.view.scale = Math.max(1.2, ui.view.scale / 1.4);
    else if (b.dataset.zoom === "centre" && m.el.classList.contains("surfart")) return m.art?.centre();
    else if (b.dataset.zoom === "centre") ui.view.follow = true;
    else if (b.dataset.pk && ui.picked) {
      if (b.dataset.pk === "close") ui.picked = null;
      else if (b.dataset.pk === "route") act({ on: "plan", body: { do: "add", x: ui.picked.x, y: ui.picked.y } });
      else if (b.dataset.pk === "home") act({ on: "plan", body: { do: "home", x: ui.picked.x, y: ui.picked.y } });
      else if (b.dataset.pk === "fly") act({ on: "pilot", do: "fly", x: ui.picked.x, y: ui.picked.y, star: ui.picked.star });
      else if (b.dataset.pk === "stop") act({ on: "pilot", do: "stop" });
    } else if (b.hasAttribute("data-tipopen") && ui.tip) return openLeadInList(ui.tip.id);
    else if (b.hasAttribute("data-tipplan") && ui.tip) {
      const l = m.views.campaign.leads.find((x) => x.id === ui.tip!.id);
      ui.tip = null;
      if (l && l.system) return planTo(l.system.x, l.system.y, "lead", l.id);
    } else return;
    refresh();
  });
  // On a small map the tip can cover it: a tap on the tip puts it away.
  $(m, ".pintip").addEventListener("click", (ev) => {
    if ((ev.target as HTMLElement).closest("button")) return;
    ui.tip = null;
    refresh();
  });
  let drag: { x: number; y: number; cx: number; cy: number; moved: boolean } | null = null;
  // Two fingers on the galaxy map pinch to zoom (as the wheel and + and - do); a pinch is never a tap.
  const fingers = new Map<number, { x: number; y: number }>();
  let pinch: { distance: number; scale: number } | null = null;
  const spread = () => {
    const [a, b] = [...fingers.values()];
    return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
  };
  const lift = (ev: PointerEvent) => {
    fingers.delete(ev.pointerId);
    if (fingers.size < 2) pinch = null;
  };
  cv.setAttribute(OWN_DRAG_ATTR, "");
  cv.addEventListener("pointerdown", (ev) => {
    fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (fingers.size === 2 && ui.mapView === "galaxy") {
      pinch = { distance: spread(), scale: ui.view.scale };
      if (drag) drag.moved = true; // the first finger's tap is cancelled
      return;
    }
    drag = { x: ev.clientX, y: ev.clientY, cx: ui.view.cx, cy: ui.view.cy, moved: false };
    try {
      cv.setPointerCapture(ev.pointerId);
    } catch {
      // a pointer that cannot be captured still drags inside the canvas
    }
  });
  cv.addEventListener("pointermove", (ev) => {
    if (fingers.has(ev.pointerId)) fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pinch && fingers.size === 2) {
      ui.view.scale = Math.min(24, Math.max(1.2, pinch.scale * (spread() / pinch.distance)));
      m.fill();
      return;
    }
    if (!drag) {
      // Hovering a pin (mouse or pen) shows its message; a tap does the same on touch, in pointerup.
      if (ev.pointerType === "touch" || ui.mapView !== "galaxy" || ui.tip?.pinned) return;
      const id = pinAt(m, ...canvasPoint(cv, ev));
      cv.style.cursor = id ? "pointer" : "";
      if ((ui.tip?.id ?? null) !== id) {
        ui.tip = id ? { id, pinned: false } : null;
        m.fill();
      }
      return;
    }
    const dx = ev.clientX - drag.x,
      dy = ev.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 6) {
      drag.moved = true;
      ui.view.follow = false;
    }
    if (drag.moved && ui.mapView === "galaxy") {
      const r = cv.getBoundingClientRect(),
        k = mapScale(ui, m.units ?? mapUnits(m)) * (r.width / (cv.width || 1)); // CSS pixels a map unit
      ui.view.cx = drag.cx - dx / k;
      ui.view.cy = drag.cy + dy / k;
      m.fill();
    }
  });
  cv.addEventListener("pointercancel", (ev) => {
    lift(ev);
    drag = null;
  });
  cv.addEventListener("pointerup", (ev) => {
    const pinched = !!pinch || fingers.size > 1;
    lift(ev);
    if (pinched) {
      if (fingers.size === 0) drag = null;
      return;
    }
    const was = drag;
    drag = null;
    if (!was || was.moved) return;
    const [px, py] = canvasPoint(cv, ev),
      units = m.units ?? mapUnits(m),
      state = m.views.state;
    if (ui.mapView === "system" && m.drawn?.at && state) {
      let best: number | null = null,
        bd = 28 * units.u;
      for (const o of state.location.systemObjects.slice(1)) {
        const [x, y] = m.drawn.at(o.x, o.y),
          d = Math.hypot(x - px, y - py);
        if (d < bd) {
          bd = d;
          best = o.index;
        }
      }
      ui.sysPick = best;
    } else if (ui.mapView === "galaxy") {
      const pin = pinAt(m, px, py);
      if (pin) {
        // a pin before the stars under it
        ui.selLead = pin;
        ui.tip = { id: pin, pinned: true };
      } else if (ui.tip?.pinned) {
        // a tap away from a pinned tip only puts the tip away
        ui.tip = null;
        ui.selLead = null;
      } else {
        const [mx, my] = toMap(cv, ui, units, px, py);
        let best: { x: number; y: number } | null = null,
          bd = 24 / ui.view.scale; // 24 px pick radius, so stars are easy to hit by touch
        for (const s of m.views.stars) {
          const d = Math.hypot(s.x - mx, s.y - my);
          if (d < bd) {
            bd = d;
            best = s;
          }
        }
        // A star, or else any point on the map, becomes the destination; off the map, none.
        const rx = Math.round(mx),
          ry = Math.round(my);
        ui.picked = best
          ? { x: best.x, y: best.y, star: true, lead: null }
          : rx >= 0 && ry >= 0 && rx <= 250 && ry <= 220
            ? { x: rx, y: ry, star: false, lead: null }
            : null;
      }
    } else return;
    refresh();
  });
  cv.addEventListener("pointerleave", (ev) => {
    if (ev.pointerType !== "touch" && ui.tip && !ui.tip.pinned) {
      ui.tip = null;
      cv.style.cursor = "";
      m.fill();
    }
  });
  cv.addEventListener(
    "wheel",
    (ev) => {
      ev.preventDefault();
      ui.view.scale = Math.min(24, Math.max(1.2, ui.view.scale * (ev.deltaY < 0 ? 1.2 : 1 / 1.2)));
      m.fill();
    },
    { passive: false },
  );
  // The map can change size without anything else doing so (a card opening above it).
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => m.el.isConnected && m.fill()).observe(m.el);
}

// ---- the game's own surface map: its picture from the companion's storage (surfacepicture.ts), drawn by the shared canvas

/** The same planet at another hour keeps its zoom. */
const planetOf = surfacePlanet;

/**
 * The vehicle's latitude and longitude by the game's own sum (ROM $AEF8: 2,048 less the world
 * pixel, times 360 or 720, over 8,192), and where the ship is from it in tiles of the game's Map.
 */
export function surfaceLine(s: SurfaceMapView): string {
  const v = s.vehicle;
  if (!v) return "";
  const half = s.world / 2,
    wrap = (d: number) => ((((d + half) % s.world) + s.world) % s.world) - half;
  const lat = Math.trunc((wrap(half - v.y) * 360) / (s.world * 2)),
    lon = Math.trunc((wrap(half - v.x) * 720) / (s.world * 2));
  let line = `${Math.abs(lat)}${lat >= 0 ? "N" : "S"} ${Math.abs(lon)}${lon >= 0 ? "W" : "E"}`;
  if (s.ship) {
    const dx = wrap(s.ship.x - v.x),
      dy = wrap(s.ship.y - v.y),
      d = Math.hypot(dx, dy) / 32;
    line +=
      ` · ship ${d < 10 ? d.toFixed(1) : Math.round(d)} squares away` +
      (d > 0.5 ? `, bearing ${(Math.round((Math.atan2(dx, -dy) * 180) / Math.PI) + 360) % 360}°` : "");
  }
  return line;
}

/**
 * Draws the game's own surface map when the views and storage give it; false to draw the grid instead.
 * While its picture is still being read the map keeps the same edge-to-edge box, empty, so nothing
 * changes size when the picture arrives; only a map that has no picture to wait for gets the grid.
 */
function fillSurfaceArt(m: Mount): boolean {
  const v = m.views,
    s = v.surfaceMap;
  const art = m.art!,
    artCv = $<HTMLCanvasElement>(m, ".art");
  const shown = pickView(v, ui) === "surface" && !!s;
  const picture = shown ? surfacePicture(s!, m.tools) : null;
  const waiting = shown && !picture && !!m.tools?.store && !gaveUp(s!.key);
  const on = !!(picture || waiting);
  m.el.classList.toggle("surfart", on);
  m.el.parentElement?.classList.toggle("surfart", on && !ui.keys);
  artCv.hidden = !picture;
  $(m, ".cv").hidden = on;
  if (!on) return false;
  if (!picture) return true; // waiting: the box and its buttons, the picture follows
  // The canvas fills the map; the buttons and the line lie over it (style.ts).
  const r = m.el.getBoundingClientRect();
  if (!r.width || !r.height) return true;
  const mm = ui.keys ? 4 : m.size.mm;
  const perPixel = s!.world / picture!.width;
  art.update({
    areaKey: planetOf(s!.key),
    picture: picture!,
    viewW: r.width,
    viewH: r.height,
    target: s!.vehicle ? { x: s!.vehicle.x / perPixel, y: s!.vehicle.y / perPixel } : null,
    // The vehicle always moves a little: a drag, pinch or wheel holds the view a while, then it follows again.
    holdMs: 6000,
    // The planet wraps east and west as in the game: a drag goes round it and the view follows the
    // vehicle across the edge; the picture repeats beside itself (artmappanel.ts).
    wrapX: true,
    overlay: (o) => {
      // A mark is 1 unit with the whole planet in view, growing slowly once the map is zoomed in
      // (to 2.5).
      const cell = o.scale * o.dpr * 8;
      const unit = Math.max(1 * mm * o.dpr, Math.min(cell * 0.3, 2.5 * mm * o.dpr));
      // The marks on every copy of the planet in sight.
      const w = o.toCanvas(o.mapW, 0).x - o.toCanvas(0, 0).x;
      const copies = w > 0 ? Math.ceil(o.ctx.canvas.width / w) + 1 : 0;
      for (let k = -copies; k <= copies; k++) {
        const left = o.toCanvas(0, 0).x + k * w;
        if (left > o.ctx.canvas.width || left + w < 0) continue;
        drawSurfaceMarks(
          o.ctx,
          oreOnMap() ? s! : { ...s!, ore: [] },
          (x, y) => {
            const p = o.toCanvas(x / perPixel, y / perPixel);
            return [Math.round(p.x + k * w), Math.round(p.y)];
          },
          unit,
        );
      }
    },
  });
  return true;
}

/**
 * The Map tab's name on a panel surface, where the map's own title line is hidden (style.ts): the
 * view on show, short ("Galaxy map", "System 12, 34", "Planet surface"); null before a game is in play.
 */
export function mapTabLabel(v: SessionView): string | null {
  if (!v.state) return null;
  const view = pickView(v, ui),
    g = v.state.location.galaxy;
  return view === "surface" ? "Planet surface" : view === "system" ? (g ? `System ${g.x}, ${g.y}` : "Star system") : "Galaxy map";
}

export function fillMap(m: Mount): void {
  if (fillSurfaceArt(m)) {
    for (const b of m.el.querySelectorAll<HTMLElement>("[data-view]")) b.classList.toggle("on", b.dataset.view === ui.mapView);
    m.el.classList.remove("picked", "galaxy");
    m.el.parentElement?.classList.remove("picking");
    $(m, ".mapbtns").hidden = false;
    $(m, '[data-zoom="centre"]').setAttribute("aria-label", "Centre on the vehicle");
    $(m, '[data-zoom="centre"]').textContent = "Centre";
    $(m, ".pinseg").hidden = true;
    $(m, ".pick").hidden = true;
    $(m, ".pintip").hidden = true;
    $(m, ".maptitle").textContent = "Planet surface";
    $(m, ".range").textContent = surfaceLine(m.views.surfaceMap!) || surfaceInfo(m.views);
    $(m, ".orekey").innerHTML = oreKeyHtml(m.views.surfaceMap!, oreOnMap());
    m.drawn = { title: "Planet surface", range: "", pins: [], at: null };
    return;
  }
  $(m, '[data-zoom="centre"]').setAttribute("aria-label", "Centre on ship");
  $(m, '[data-zoom="centre"]').textContent = "\u25ce";
  if (!ui.keys) {
    // On a panel surface the destination card takes the place of the view buttons and the status
    // line, never the map's; the zoom buttons stand beside the map, not on it (style.ts).
    const picked = ui.mapView === "galaxy" && !!ui.picked;
    m.el.classList.toggle("picked", picked);
    m.el.classList.toggle("galaxy", ui.mapView === "galaxy");
    m.el.parentElement?.classList.toggle("picking", picked);
  }
  const cv = $<HTMLCanvasElement>(m, ".cv"),
    r = cv.getBoundingClientRect(),
    dpr = devicePixelRatio || 1;
  const w = Math.round(r.width * dpr),
    h = Math.round(r.height * dpr);
  if (!w || !h) return; // hidden: nothing to draw
  if (cv.width !== w || cv.height !== h) {
    cv.width = w;
    cv.height = h;
  }
  const units = mapUnits(m),
    v = m.views;
  if (pending.fit && ui.picked) {
    pending.fit = false;
    // Fit the ship and the destination with a margin, unless both are already in view.
    const g = shipAt(v),
      p = ui.picked;
    if (g) {
      const [sx, sy] = toScreen(cv, ui, units, g.x, g.y),
        [dx, dy] = toScreen(cv, ui, units, p.x, p.y),
        mg = 40 * units.u;
      const inView = (x: number, y: number) => x > mg && y > mg && x < w - mg && y < h - mg;
      if (!inView(sx, sy) || !inView(dx, dy)) {
        ui.view.follow = false;
        ui.view.cx = (g.x + p.x) / 2;
        ui.view.cy = (g.y + p.y) / 2;
        const span = Math.max(
          Math.abs(g.x - p.x) / Math.max(1, w / units.u - 100),
          Math.abs(g.y - p.y) / Math.max(1, h / units.u - 140),
          1e-6,
        );
        ui.view.scale = Math.min(24, Math.max(1.2, 1 / span));
      }
    }
  }
  const d = drawMap(cv, v, ui, units);
  m.drawn = d;
  m.units = units;
  const galaxy = ui.mapView === "galaxy";
  for (const b of m.el.querySelectorAll<HTMLElement>("[data-view]")) b.classList.toggle("on", b.dataset.view === ui.mapView);
  $(m, ".vpins").classList.toggle("on", ui.pinsOn);
  $(m, ".vpins").setAttribute("aria-pressed", String(ui.pinsOn));
  $(m, ".vrings").classList.toggle("on", ui.ringsOn);
  $(m, ".vrings").setAttribute("aria-pressed", String(ui.ringsOn));
  $(m, ".mapbtns").hidden = !galaxy; // only the galaxy map zooms and pans
  $(m, ".pinseg").hidden = !galaxy; // lead pins are on the galaxy map only
  m.el.classList.toggle("narrow", ui.keys && (r.width < 560 || r.height < 380)); // the destination box keeps small
  $(m, ".maptitle").textContent = d.title;
  $(m, ".range").textContent = d.range;
  $(m, ".orekey").innerHTML = "";
  const pick = $(m, ".pick"),
    html = pickHtml(v, ui);
  pick.hidden = !html;
  if (html) put(pick, html);
  // The tip of a lead's pin: beside the pin where it fits; on a narrow map below it (or above), so the pin stays in sight.
  const tip = $(m, ".pintip"),
    lead = galaxy && ui.tip ? v.campaign.leads.find((l) => l.id === ui.tip!.id) : null;
  if (!lead) {
    if (!galaxy || (ui.tip && !lead)) ui.tip = null;
    tip.hidden = true;
    return;
  }
  put(tip, tipHtml(v, lead, ui.tip!.pinned, ui));
  tip.classList.toggle("pinned", ui.tip!.pinned);
  tip.hidden = false;
  const hit = d.pins.find((p) => p.id === lead.id);
  if (!hit) {
    tip.style.visibility = "hidden"; // off the map for now (panned away)
    return;
  }
  tip.style.visibility = "";
  const s = r.width / w,
    ox = cv.offsetLeft,
    oy = cv.offsetTop,
    p = { x: ox + hit.x * s, y: oy + hit.y * s, py: oy + hit.py * s },
    gap = 14 * (units.u / dpr);
  const W = m.el.clientWidth,
    H = m.el.clientHeight,
    tw = tip.offsetWidth,
    th = tip.offsetHeight;
  let x = p.x + gap,
    y = p.y - th / 2;
  if (x + tw > W - 8) x = p.x - gap - tw;
  if (x < 8) {
    x = Math.max(8, Math.min(W - tw - 8, p.x - tw / 2));
    y = p.py + 8 + th <= H - 8 ? p.py + 8 : p.y - 12 - th;
  }
  x = Math.max(8, Math.min(W - tw - 8, x));
  y = Math.max(oy + 50, Math.min(H - th - 8, y));
  tip.style.left = x + "px";
  tip.style.top = y + "px";
}
