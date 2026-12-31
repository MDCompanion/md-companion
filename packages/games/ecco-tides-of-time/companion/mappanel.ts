// Ecco: The Tides of Time's Map panel. With "Map marks" Off it is the shared Ecco map
// (shared/eccomappanel.ts) and nothing else. Otherwise the same map in the same frame, with the
// glyphs Ecco has met (or every key and barrier glyph, if asked), where a clue was heard, the place
// of his last breath while air is under half, the player's own mark, one line that says the most
// pressing thing, a key with words for every kind of mark on the map now, and one button. Marks
// are places, never a way: nothing is drawn between Ecco and a mark.
//
// The map is exactly as large as with marks Off, in every panel and whatever is marked. Where the
// panel is wider than the map needs (the handheld's lower screen), the key and the button stand in
// the room at the map's left. Elsewhere a Key button stands at the end of the line under the map
// and lays the key over the map's corner, with the mark's button, until it is pressed again (as
// Dune's map does with its options); where a wide level leaves room under its picture the mark's
// button stands there without a press. Browser only, except the option and `markLook`, which are plain.

import type { PagePanel, PanelDisplaySetting, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { ArtMapCanvas } from "../../shared/artmappanel.ts";
import { drawArrow } from "../../shared/arrow.ts";
import { eccoPagePanels, picture } from "../../shared/eccomappanel.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { TIDES_MAP } from "../map.ts";
import { NOTE_PLAIN, kindKnown, legendFor, noteFor, shownMarks } from "./guide.ts";
import type { GlyphMark, LegendEntry, MarksMode, TidesViews } from "./guide.ts";

/** The shared map, as it was before any marks. */
const plainMap = eccoPagePanels(TIDES_MAP).panels[0];

const MARKS_SETTING = "ecco2.map-marks";
const MARKS_KEY = `sfp.${MARKS_SETTING}`;
const MODES: readonly MarksMode[] = ["off", "met", "all"];
let fallback: MarksMode = "met";
let redraw: (() => void) | null = null;
/** The key is laid over the map: until the Key button is pressed again, or the page closes. */
let keyOpen = false;

function kept(): string | null {
  try {
    return localStorage.getItem(MARKS_KEY);
  } catch {
    return null;
  }
}

/** The chosen "Map marks": what the player picked, else What Ecco has met. */
export function marksMode(value: string | null = kept()): MarksMode {
  return MODES.includes(value as MarksMode) ? (value as MarksMode) : fallback;
}

export const MARKS_DISPLAY: PanelDisplaySetting = {
  key: MARKS_SETTING,
  label: "Map marks",
  choices: [
    { value: "off", label: "Off" },
    { value: "met", label: "What Ecco has met" },
    { value: "all", label: "Every glyph" },
  ],
  normal: "met",
  hint: () =>
    "What Ecco has met keeps glyphs you've seen, barriers hit or opened, key song sources and your mark. It shows Ecco's last breath when air runs low. Every glyph reveals all key and barrier glyphs. Off hides marks.",
  changed: (value) => {
    fallback = marksMode(value);
    try {
      localStorage.setItem(MARKS_KEY, value);
    } catch {
      // no storage: the choice lasts until the page closes
    }
    redraw?.();
  },
};

if (typeof window !== "undefined")
  window.addEventListener("storage", (e) => {
    if (e.key === MARKS_KEY) redraw?.();
  });

/** The colour of each kind of mark, on the map and in the key. */
const COLOUR = {
  seen: "#ffffff",
  barrier: "#ff5a4a",
  key: "#ffd84a",
  opened: "#7ad97a",
  clue: "#c9a2ff",
  breath: "#7fe3ff",
  pin: "#ff7ad9",
} as const;

/** The room the shared map leaves under itself for its one line, and the gap inside it: the same here, so the map's size is the same. */
const NOTE_MM = 7;
const GAP_MM = 1.5;
/** The least room at the map's side, in layout units, and the least height, for the key and the button to stand there. */
const SIDE_MM = 21;
const SIDE_HIGH_MM = 80;
/** The least room under a wide level's picture for the button to stand there. */
const LOW_MM = 11;

export const MARKS_STYLE = `
  .eccomap.tides { position: relative; }
  .eccomap.tides .foot { flex: none; box-sizing: border-box; height: calc(var(--mm) * ${NOTE_MM - GAP_MM}); display: flex; align-items: center; gap: calc(var(--mm) * 2); }
  .eccomap.tides .foot .note { flex: 1 1 0; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .eccomap.tides button { box-sizing: border-box; font: inherit; text-transform: inherit; cursor: pointer; color: #dfe4ec; background: #1b202b; border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); }
  .eccomap.tides .foot button { position: relative; flex: none; height: 100%; padding: 0 calc(var(--mm) * 1.5); font-size: calc(var(--mm) * 3.6); line-height: 1; white-space: nowrap; }
  .eccomap.tides .foot button::before { content: ""; position: absolute; inset: calc(var(--mm) * -4.5) 0 0 calc(var(--mm) * -2); }
  .eccomap.tides .side { position: absolute; z-index: 1; right: 0; bottom: calc(var(--mm) * ${NOTE_MM}); display: flex; flex-direction: column; align-items: stretch; max-width: 100%; }
  .eccomap.tides.open .side { box-sizing: border-box; gap: var(--mm); padding: var(--mm); background: var(--gs-back, #0b0d12); border: 2px solid var(--gs-border, #333a4a); }
  .eccomap.tides .side button { flex: none; min-height: calc(var(--mm) * 9); padding: 0 calc(var(--mm) * 2); font-size: calc(var(--mm) * 4); line-height: 1.25; }
  .eccomap.tides .key { flex: 0 1 auto; min-height: 0; overflow-x: hidden; overflow-y: auto; display: flex; flex-direction: column; gap: calc(var(--mm) * 0.5); font-size: calc(var(--mm) * 3.6); line-height: 1.25; color: #9aa3b5; }
  .eccomap.tides .key .entry { flex: none; display: flex; align-items: center; gap: var(--mm); min-width: 0; }
  .eccomap.tides .key .sw { flex: none; box-sizing: border-box; width: 0.62em; height: 0.62em; border: 0.14em solid currentColor; }
  .eccomap.tides .key .sw.seen, .eccomap.tides .key .sw.barrier, .eccomap.tides .key .sw.key, .eccomap.tides .key .sw.opened { transform: rotate(45deg) scale(0.85, 1.1); }
  .eccomap.tides .key .sw.barrier, .eccomap.tides .key .sw.key { background: currentColor; }
  .eccomap.tides .key .sw.breath { border-radius: 50%; }
  .eccomap.tides .key .sw.pin { border: 0; width: auto; height: auto; font-weight: 700; line-height: 1; }
  .eccomap.tides.beside .side { left: 0; right: auto; top: 0; bottom: auto; justify-content: space-between; gap: calc(var(--mm) * 2); }
  .eccomap.tides.beside .side button { min-height: calc(var(--mm) * 10); margin-top: auto; padding: var(--mm); }
`;

export const PIN_LABEL = "Mark here";
export const UNPIN_LABEL = "Clear mark";
export const KEY_LABEL = "Key";

/** How one mark is drawn: its colour and whether it is filled. A glyph not yet met is a plain white outline. */
export function markLook(mark: GlyphMark, mode: MarksMode): { colour: string; filled: boolean } {
  if (!kindKnown(mark, mode)) return { colour: COLOUR.seen, filled: false };
  if (mark.kind === "key") return { colour: COLOUR.key, filled: true };
  return mark.open ? { colour: COLOUR.opened, filled: false } : { colour: COLOUR.barrier, filled: true };
}

function diamond(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  look: { colour: string; filled: boolean },
  line: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r * 0.7, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r * 0.7, y);
  ctx.closePath();
  ctx.lineWidth = line * 3;
  ctx.strokeStyle = "#000000";
  ctx.stroke();
  if (look.filled) {
    ctx.fillStyle = look.colour;
    ctx.fill();
  }
  ctx.lineWidth = line;
  ctx.strokeStyle = look.colour;
  ctx.stroke();
}

interface Built {
  box: HTMLElement;
  canvas: HTMLCanvasElement;
  note: HTMLElement;
  /** Shows and hides the key where it does not stand beside the map. */
  keyButton: HTMLButtonElement;
  side: HTMLElement;
  key: HTMLElement;
  button: HTMLButtonElement;
  viewport: ArtMapCanvas;
  tools: PanelTools | undefined;
  pinned: boolean;
}

const built = new WeakMap<HTMLElement, Built>();

function part<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  return e;
}

function build(root: HTMLElement): Built {
  const box = part("div", "eccomap tides");
  const canvas = document.createElement("canvas");
  const foot = part("div", "foot");
  const note = part("div", "note");
  const keyButton = part("button", "keyb");
  const side = part("div", "side");
  const key = part("div", "key");
  const button = part("button", "mark");
  button.type = keyButton.type = "button";
  keyButton.textContent = KEY_LABEL;
  side.append(key, button);
  foot.append(note, keyButton);
  box.append(canvas, side, foot);
  root.replaceChildren(box);
  const b: Built = {
    box,
    canvas,
    note,
    keyButton,
    side,
    key,
    button,
    viewport: new ArtMapCanvas(canvas, "fit"),
    tools: undefined,
    pinned: false,
  };
  button.onclick = () => b.tools?.act({ type: b.pinned ? "ecco2-unpin" : "ecco2-pin" });
  keyButton.onclick = () => {
    keyOpen = !keyOpen;
    b.tools?.redraw();
  };
  built.set(root, b);
  return b;
}

/** Writes the key: one entry a kind, a small sign in the mark's colour and its words. */
function writeKey(key: HTMLElement, entries: LegendEntry[]): void {
  key.hidden = entries.length === 0;
  key.replaceChildren(
    ...entries.map((entry) => {
      const row = document.createElement("div");
      row.className = "entry";
      if (entry.kind !== "ecco") {
        const sign = document.createElement("span");
        sign.className = `sw ${entry.kind}`;
        sign.style.color = COLOUR[entry.kind];
        if (entry.kind === "pin") sign.textContent = "X";
        row.append(sign);
      }
      const words = document.createElement("span");
      words.textContent = entry.label;
      row.append(words);
      return row;
    }),
  );
}

/**
 * The room the whole level leaves beside its picture and under it, in device pixels, with the map
 * given the height it has with marks Off.
 */
function roomRound(views: TidesViews, size: PanelSize): { beside: number; under: number } {
  const v = views.map;
  const viewH = size.height - NOTE_MM * size.mm;
  if (v.width <= 0 || v.height <= 0 || viewH <= 0) return { beside: 0, under: 0 };
  const scale = Math.min(size.width / v.width, viewH / v.height);
  return { beside: Math.max(0, (size.width - v.width * scale) / 2), under: Math.max(0, (viewH - v.height * scale) / 2) };
}

function paint(b: Built, views: TidesViews, size: PanelSize, mode: MarksMode): void {
  const v = views.map;
  const guide = views.guide;
  const air = views.status?.air ?? 1;
  const sq = Math.max(1, v.square);
  const marks = shownMarks(guide, mode);
  b.viewport.update({
    areaKey: `${v.levelWidth}x${v.levelHeight}:${v.width}x${v.height}`,
    picture: picture(b.box, v),
    viewW: Math.max(1, Math.floor(size.width)),
    // The room the shared map has, whatever is marked.
    viewH: Math.max(1, Math.floor(size.height - NOTE_MM * size.mm)),
    target: v.at ? { x: v.at.x / sq, y: v.at.y / sq } : null,
    overlay(o) {
      const { ctx, dpr } = o;
      const line = Math.max(1, Math.round(dpr));
      const r = Math.max(Math.round(2.4 * size.mm * dpr), 6);
      if (v.screen) {
        const tl = o.toCanvas(v.screen.x / sq, v.screen.y / sq);
        const br = o.toCanvas((v.screen.x + v.screen.width) / sq, (v.screen.y + v.screen.height) / sq);
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = line;
        ctx.strokeRect(Math.round(tl.x) + line / 2, Math.round(tl.y) + line / 2, Math.round(br.x - tl.x), Math.round(br.y - tl.y));
      }
      for (const m of marks) {
        const p = o.toCanvas(m.x / sq, m.y / sq);
        diamond(ctx, p.x, p.y, r, markLook(m, mode), line);
      }
      // Where a clue was heard: a small square.
      for (const c of guide.clues) {
        const p = o.toCanvas(c.x / sq, c.y / sq);
        const half = Math.round(r * 0.55);
        for (const [colour, width] of [
          ["#000000", line * 3],
          [COLOUR.clue, line],
        ] as const) {
          ctx.lineWidth = width;
          ctx.strokeStyle = colour;
          ctx.strokeRect(Math.round(p.x) - half, Math.round(p.y) - half, half * 2, half * 2);
        }
      }
      if (guide.lastAir && air < 0.5) {
        const p = o.toCanvas(guide.lastAir.x / sq, guide.lastAir.y / sq);
        for (const [colour, width] of [
          ["#000000", line * 3],
          [COLOUR.breath, line],
        ] as const) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, r * 0.8, 0, Math.PI * 2);
          ctx.lineWidth = width;
          ctx.strokeStyle = colour;
          ctx.stroke();
        }
      }
      if (guide.pin) {
        const p = o.toCanvas(guide.pin.x / sq, guide.pin.y / sq);
        for (const [colour, width] of [
          ["#000000", line * 3],
          [COLOUR.pin, line],
        ] as const) {
          ctx.beginPath();
          ctx.moveTo(p.x - r * 0.7, p.y - r * 0.7);
          ctx.lineTo(p.x + r * 0.7, p.y + r * 0.7);
          ctx.moveTo(p.x + r * 0.7, p.y - r * 0.7);
          ctx.lineTo(p.x - r * 0.7, p.y + r * 0.7);
          ctx.lineWidth = width;
          ctx.strokeStyle = colour;
          ctx.stroke();
        }
      }
      // The arrow's tip at Ecco's head, at least 3 units long, over every mark.
      if (v.at) {
        const pt = o.toCanvas(v.at.x / sq, v.at.y / sq);
        drawArrow(ctx, pt.x, pt.y, v.at.angle, Math.max(Math.round(3 * size.mm * dpr), Math.round((96 / sq) * o.scale * dpr)));
      }
    },
  });
}

/** The Map panel: the shared map when marks are Off or no level is on screen, else the map with its marks. */
export const tidesMap: PagePanel<TidesViews> = {
  id: plainMap.id,
  title: plainMap.title,
  ownDrags: plainMap.ownDrags,
  draw(root, views, size, tools) {
    redraw = () => {
      built.delete(root);
      root.replaceChildren();
      tidesMap.draw(root, views, size, tools);
    };
    const mode = marksMode();
    if (mode === "off" || !views.map.on) {
      if (built.has(root)) {
        built.delete(root);
        root.replaceChildren();
      }
      plainMap.draw(root, views.map, size, tools);
      return;
    }
    let b = built.get(root);
    if (!b || b.box.parentElement !== root) b = build(root);
    b.tools = tools;
    // Air matters here only as under a half (the ring) and under a quarter (the line).
    const air = views.status?.air ?? 1;
    if (drewAlready(b.box, [views.map, views.guide, air < 0.25 ? 2 : air < 0.5 ? 1 : 0, mode, keyOpen], size)) return;
    b.pinned = views.guide.pin !== null;
    b.button.textContent = b.pinned ? UNPIN_LABEL : PIN_LABEL;
    const note = noteFor(views.guide, air, mode, NOTE_PLAIN);
    b.note.textContent = note;
    const room = roomRound(views, size);
    const beside = room.beside >= SIDE_MM * size.mm && size.height >= (SIDE_HIGH_MM + NOTE_MM) * size.mm;
    const open = !beside && keyOpen;
    // One class at a time: the theme keeps its own mark on this element.
    b.box.classList.toggle("beside", beside);
    b.box.classList.toggle("open", open);
    // Beside the map the key leaves out what the line already says; laid over it, it names every kind.
    writeKey(b.key, legendFor(views.guide, air, mode, beside ? note : "", NOTE_PLAIN));
    b.keyButton.hidden = beside;
    b.keyButton.setAttribute("aria-expanded", String(open));
    if (!beside && !open) b.key.hidden = true;
    b.side.hidden = !beside && !open && room.under < LOW_MM * size.mm;
    const high = `${Math.floor(size.height - NOTE_MM * size.mm)}px`;
    b.side.style.width = beside ? `${Math.floor(room.beside - size.mm)}px` : "";
    b.side.style.height = beside ? high : "";
    b.side.style.maxHeight = high;
    paint(b, views, size, mode);
  },
};
