// The pause screen's own pages as panels: each is the game's picture of that page, made by the
// hidden console in ../pauseshots.ts, stretched to fill the panel as the game's picture is on the
// main screen (B-Mission's at a whole-number scale instead, centred). The page's companion keeps
// the latest pictures as PAUSE_NAME; a panel on show asks for its own page about once a second (the
// watcher stops a few seconds after the last ask), so a page not on show keeps the picture it last
// had.
//
// B-Mission is the Mission page's central frame alone, live: each new picture comes in the views
// (StrikeViews.missionShot), and a tap on its left or right half, or a drag to the right or left,
// asks for the target before or the next, which the hidden console presses as Left or Right.

import { OWN_DRAG_ATTR } from "../../../companion-kit/src/pagepanels.ts";
import type { PagePanel, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { base64ToBytes } from "../../shared/artmap.ts";
import { el } from "../../shared/dom.ts";
import type { StrikeViews } from "../panels.ts";
import { PAUSE_PAGES, unpackPicture } from "../pauseshots.ts";
import type { PausePage } from "../pauseshots.ts";

/** The latest pictures as the page's companion keeps them: `{ serial, pages: { map: base64, ... } }`. */
export const PAUSE_NAME = "pauseshots.json";
const ASK_MS = 1000;

const canvases = new Map<PausePage, HTMLCanvasElement>();
let shown = 0;
let loading = 0;
const asked: Partial<Record<PausePage, number>> = {};

function load(serial: number, tools: PanelTools): void {
  const store = tools.store;
  if (!store || serial === shown || serial === loading) return;
  loading = serial;
  void store
    .get(PAUSE_NAME)
    .then((kept) => {
      const record = kept ? (JSON.parse(new TextDecoder().decode(kept)) as { serial?: number; pages?: Record<string, string> }) : null;
      if (loading !== serial) return;
      loading = 0;
      if (!record || typeof record.serial !== "number" || !record.pages) return;
      for (const { id } of PAUSE_PAGES) {
        const b64 = record.pages[id];
        const bytes = typeof b64 === "string" ? base64ToBytes(b64) : null;
        const pic = bytes ? unpackPicture(bytes) : null;
        if (!pic) continue;
        const canvas = canvases.get(id) ?? el("canvas", "pause-shot");
        canvas.width = pic.width;
        canvas.height = pic.height;
        canvas.getContext("2d")!.putImageData(new ImageData(pic.rgba, pic.width, pic.height), 0, 0);
        canvases.set(id, canvas);
      }
      shown = record.serial;
      tools.redraw();
    })
    .catch(() => {
      loading = 0;
    });
}

/** A finger that moved less than this (in layout units) tapped; more, and it dragged. */
const TAP_MM = 5;
let missionShown = "";
let mission = { act: (_action: unknown): void => {}, mm: 1 };

/** The step a touch on the Mission picture asks for: a drag to the left is the next target (as a page turns), a tap steps to its own side. */
export function missionStepOf(dx: number, x: number, width: number, mm: number): -1 | 1 {
  if (Math.abs(dx) > TAP_MM * mm) return dx < 0 ? 1 : -1;
  return x < width / 2 ? -1 : 1;
}

function showMission(b64: string | undefined): void {
  if (!b64) {
    canvases.delete("mission");
    missionShown = "";
    return;
  }
  if (b64 === missionShown) return;
  missionShown = b64;
  const bytes = base64ToBytes(b64);
  const pic = bytes ? unpackPicture(bytes) : null;
  if (!pic) return;
  let canvas = canvases.get("mission");
  if (!canvas) {
    canvas = el("canvas", "pause-shot");
    // Its drags step the targets, so they never change panel.
    canvas.setAttribute(OWN_DRAG_ATTR, "");
    const c = canvas;
    let down: number | null = null;
    c.addEventListener("pointerdown", (e) => (down = e.clientX));
    c.addEventListener("pointercancel", () => (down = null));
    c.addEventListener("pointerup", (e) => {
      if (down === null) return;
      const box = c.getBoundingClientRect();
      mission.act({ missionStep: missionStepOf(e.clientX - down, e.clientX - box.left, box.width, mission.mm) });
      down = null;
    });
    canvases.set("mission", canvas);
  }
  if (canvas.width !== pic.width) canvas.width = pic.width;
  if (canvas.height !== pic.height) canvas.height = pic.height;
  canvas.getContext("2d")!.putImageData(new ImageData(pic.rgba, pic.width, pic.height), 0, 0);
}

function pausePanel(id: PausePage, title: string): PagePanel<StrikeViews> {
  return {
    id: `pause-${id}`,
    title,
    draw(root, views, size, tools) {
      if (!views.pauseShots) {
        canvases.delete("map");
        canvases.delete("status");
        shown = 0;
        loading = 0;
      }
      if (id === "mission") {
        if (tools) mission = { act: tools.act, mm: size.mm };
        showMission(views.missionShot);
      }
      if (tools) {
        const now = performance.now();
        if (now - (asked[id] ?? -Infinity) > ASK_MS) {
          asked[id] = now;
          tools.act({ pauseShots: id });
        }
        if (views.pauseShots) load(views.pauseShots, tools);
      }
      const canvas = canvases.get(id);
      if (canvas && id === "mission") wholeScale(canvas, size);
      const want = canvas ?? root.querySelector(".pause-wait") ?? el("div", "pause-wait");
      if (!canvas) want.textContent = views.status.on ? "Loading…" : "Start a mission to see this.";
      if (root.firstChild !== want || root.childNodes.length !== 1) root.replaceChildren(want);
    },
  };
}

/**
 * The Mission picture at the largest whole number of device pixels per game pixel that fits the
 * panel, centred on whole device pixels, so every game pixel is the same size and its edges crisp.
 */
export function wholeScale(
  canvas: HTMLCanvasElement,
  size: { width: number; height: number },
  dpr = globalThis.devicePixelRatio || 1,
): number {
  const k = Math.max(1, Math.floor(Math.min((size.width * dpr) / canvas.width, (size.height * dpr) / canvas.height)));
  const px = (n: number) => `${n / dpr}px`;
  canvas.style.width = px(canvas.width * k);
  canvas.style.height = px(canvas.height * k);
  canvas.style.margin = `${px(Math.floor((size.height * dpr - canvas.height * k) / 2))} 0 0 ${px(Math.floor((size.width * dpr - canvas.width * k) / 2))}`;
  canvas.dataset.scale = String(k);
  return k;
}

export const PAUSE_PANELS = PAUSE_PAGES.map((p) => pausePanel(p.id, p.title));

/** Stretched to fill, as the main screen stretches the game's 4:3 picture; pixels kept square-edged. */
export const PAUSE_STYLE = `
.pause-shot { display: block; width: 100%; height: 100%; image-rendering: pixelated; }
.pause-wait { padding: 1em; }
`;
