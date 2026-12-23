// The Duo preview: the Retroid Pocket Duo's two screens stacked on the PC, to see
// the second screen's pages without building the app. Served by `cli/serve.ts --source` at `/duo`.
//
// Each screen is a frame of this same origin holding the app's own page: the top one `/` (the
// chooser, then the game, as the Android app's main web view shows it), the bottom one the panel
// page at the address the app gives it (`/?panel=1&size=1280x960&mm=14.02`, DisplayRule.address).
// They talk on the panel channel (BroadcastChannel), as the app's two web views do.
//
// So that each page lays out as on the device, every page served by `serve.ts` carries a small
// script (`frameShim`) that does something only inside this preview: it gives the page the Duo
// web view's devicePixelRatio, makes it a touch screen (pointer: coarse, a mouse press counted as
// a finger) and, for the game, the handheld starting settings the app's build writes. Each frame
// is sized in CSS pixels as that web view is (its real pixels over the ratio) and scaled on the PC
// to one of two sizes: Pixel (one monitor pixel per Duo pixel) or Real size (each screen as wide as
// the glass, from its pixels per inch and the monitor's).
//
// Plain logic first (tested in Node, test/duopreview.test.ts); the browser part is `mountDuoPreview`.

/** One of the Duo's screens: its real pixels and pixels per inch. */
export interface DuoScreen {
  width: number;
  height: number;
  ppi: number;
}

export const DUO_TOP: DuoScreen = { width: 1920, height: 1080, ppi: 401 };
export const DUO_BOTTOM: DuoScreen = { width: 1280, height: 960, ppi: 356 };

/**
 * The web views' devicePixelRatio when nothing is set. Estimated, not measured on the device:
 * Android's density over 160, from the screens' ppi rounded to the usual
 * density steps (400 and 360 dpi). The page lets both be changed once the device's are read (the
 * top one is in the player's test report, "Screen ... devicePixelRatio").
 */
export const DUO_DPR_DEFAULT = { top: 2.5, bottom: 2.25 };
/** A 32-inch 4K monitor: 3840 pixels across about 27.9 inches. */
export const MONITOR_PPI_DEFAULT = 138;

export type PreviewMode = "pixel" | "real";

export interface PreviewSettings {
  mode: PreviewMode;
  monitorPpi: number;
  topDpr: number;
  bottomDpr: number;
}

/** The keys the preview keeps its choices under (this origin's localStorage). */
export const PREVIEW_KEYS = {
  mode: "duoPreview.mode",
  monitorPpi: "duoPreview.monitorPpi",
  topDpr: "duoPreview.topDpr",
  bottomDpr: "duoPreview.bottomDpr",
} as const;

function inRange(text: string | null, low: number, high: number, fallback: number): number {
  const n = Number(text);
  return text !== null && text.trim() !== "" && Number.isFinite(n) && n >= low && n <= high ? n : fallback;
}

/** The kept choices, each falling back to its default when missing or not believable. */
export function readSettings(read: (key: string) => string | null): PreviewSettings {
  return {
    mode: read(PREVIEW_KEYS.mode) === "real" ? "real" : "pixel",
    monitorPpi: inRange(read(PREVIEW_KEYS.monitorPpi), 50, 400, MONITOR_PPI_DEFAULT),
    topDpr: inRange(read(PREVIEW_KEYS.topDpr), 1, 4, DUO_DPR_DEFAULT.top),
    bottomDpr: inRange(read(PREVIEW_KEYS.bottomDpr), 1, 4, DUO_DPR_DEFAULT.bottom),
  };
}

export function writeSettings(s: PreviewSettings, write: (key: string, value: string) => void): void {
  write(PREVIEW_KEYS.mode, s.mode);
  write(PREVIEW_KEYS.monitorPpi, String(s.monitorPpi));
  write(PREVIEW_KEYS.topDpr, String(s.topDpr));
  write(PREVIEW_KEYS.bottomDpr, String(s.bottomDpr));
}

/** A screen's CSS viewport as its web view reports it: real pixels over the ratio. */
export function viewport(screen: DuoScreen, dpr: number): { width: number; height: number } {
  return { width: screen.width / dpr, height: screen.height / dpr };
}

/**
 * How many of the PC's CSS pixels one of the frame's CSS pixels takes. Pixel: one monitor pixel per
 * Duo pixel. Real size: the screen's inches across (pixels over ppi) times the monitor's ppi,
 * in monitor pixels, over the PC's own ratio (Windows display scaling).
 */
export function frameScale(mode: PreviewMode, screen: DuoScreen, duoDpr: number, pcDpr: number, monitorPpi: number): number {
  const pc = pcDpr > 0 ? pcDpr : 1;
  return mode === "real" ? (duoDpr * monitorPpi) / (screen.ppi * pc) : duoDpr / pc;
}

/** Monitor pixels across the screen takes in a mode (what a ruler or a screenshot measures). */
export function monitorWidth(mode: PreviewMode, screen: DuoScreen, monitorPpi: number): number {
  return mode === "real" ? (screen.width / screen.ppi) * monitorPpi : screen.width;
}

/** The panel page's address for the bottom screen, as the Android app builds it (DisplayRule.address). */
export function panelAddress(screen: DuoScreen = DUO_BOTTOM): string {
  return `/?panel=1&size=${screen.width}x${screen.height}&mm=${(screen.ppi / 25.4).toFixed(2)}`;
}

/** The game frame's address: the chooser, or one game when the preview was asked for it (`/duo?play=<id>`). */
export function gameAddress(search: string): string {
  const play = new URLSearchParams(search).get("play");
  return play && /^[a-z0-9-]{1,60}$/.test(play) ? `/?play=${play}` : "/";
}

/** The one line under the screens: the mode and the scale used. */
export function noteLine(s: PreviewSettings, pcDpr: number): string {
  const pc = pcDpr > 0 ? pcDpr : 1;
  const scaling = `Windows scaling ${Math.round(pc * 100)}%`;
  const ratios = `web view ratio ${s.topDpr} top, ${s.bottomDpr} bottom`;
  if (s.mode === "pixel") return `Pixel: one monitor pixel per Duo pixel (top 1920 x 1080, bottom 1280 x 960); ${scaling}; ${ratios}.`;
  const inches = (d: DuoScreen) => (d.width / d.ppi).toFixed(2);
  const px = (d: DuoScreen) => Math.round(monitorWidth("real", d, s.monitorPpi));
  return `Real size at ${s.monitorPpi} ppi: top ${inches(DUO_TOP)} in across (${px(DUO_TOP)} monitor pixels), bottom ${inches(DUO_BOTTOM)} in (${px(DUO_BOTTOM)}); ${scaling}; ${ratios}.`;
}

/** The name the preview page gives its settings on `window`, read by `frameShim` in each frame. */
export const PREVIEW_GLOBAL = "__duoPreview";

/**
 * The script every page served by `serve.ts` carries in its head, before the page's own modules.
 * Outside the preview (no parent of the same origin offering PREVIEW_GLOBAL) it does nothing. A
 * plain script, no module: it must run before the page's code reads the ratio.
 */
export function frameShim(): string {
  return `(function () {
  var s;
  try { if (window.parent === window) return; s = window.parent[${JSON.stringify(PREVIEW_GLOBAL)}]; } catch (e) { return; }
  if (!s) return;
  var panel = /[?&]panels?=1(&|$)/.test(location.search);
  var dpr = panel ? s.bottomDpr : s.topDpr;
  Object.defineProperty(window, "devicePixelRatio", { configurable: true, get: function () { return dpr; } });
  Object.defineProperty(Navigator.prototype, "maxTouchPoints", { configurable: true, get: function () { return 5; } });
  var media = window.matchMedia.bind(window);
  window.matchMedia = function (q) {
    return media(String(q)
      .replace(/\\((any-)?pointer:\\s*coarse\\)/g, "(min-width: 0px)")
      .replace(/\\((any-)?pointer:\\s*fine\\)/g, "(min-width: 1000000px)")
      .replace(/\\((any-)?hover:\\s*none\\)/g, "(min-width: 0px)")
      .replace(/\\((any-)?hover:\\s*hover\\)/g, "(min-width: 1000000px)"));
  };
  var type = Object.getOwnPropertyDescriptor(PointerEvent.prototype, "pointerType");
  if (type && type.get) {
    var real = type.get;
    Object.defineProperty(PointerEvent.prototype, "pointerType", { configurable: true, get: function () { var t = real.call(this); return t === "mouse" ? "touch" : t; } });
  }
  if (!panel) document.documentElement.setAttribute("data-defaults", "handheld");
})();`;
}

/** Puts `frameShim` into a page's HTML, first thing in its head. */
export function withShim(html: string): string {
  const tag = `<script>${frameShim()}</script>`;
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + tag) : tag + html;
}

/** The preview page itself. */
export function duoPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Duo preview</title>
<style>
  :root { color-scheme: dark; }
  html, body { margin: 0; background: #0b0d12; color: #c5cad6; font: 14px/1.4 system-ui, "Segoe UI", sans-serif; }
  .dp-bar { display: flex; flex-wrap: wrap; gap: 6px 16px; align-items: center; padding: 6px 12px; border-bottom: 1px solid #262c3a; }
  .dp-bar button { font: inherit; color: #fff; background: #182a44; border: 1px solid #6af; border-radius: 4px; padding: 3px 10px; cursor: pointer; }
  .dp-bar label { display: inline-flex; gap: 6px; align-items: center; }
  .dp-bar input { width: 4.5em; font: inherit; color: #fff; background: #1b202b; border: 1px solid #333a4a; border-radius: 4px; padding: 2px 4px; }
  .dp-stack { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; padding: 8px 0; width: max-content; min-width: 100%; }
  .dp-box { position: relative; flex: none; margin: 0 auto; overflow: hidden; background: #000; outline: 1px solid #333a4a; }
  .dp-box iframe { position: absolute; left: 0; top: 0; border: 0; transform-origin: 0 0; display: block; }
  .dp-note { text-align: center; color: #9aa3b5; padding: 0 12px 8px; }
</style>
</head>
<body>
<div class="dp-bar">
  <button type="button" id="dp-mode"></button>
  <label>Monitor ppi <input id="dp-ppi" type="number" min="50" max="400" step="0.1"></label>
  <label>Duo ratio top <input id="dp-top" type="number" min="1" max="4" step="0.025"></label>
  <label>bottom <input id="dp-bottom" type="number" min="1" max="4" step="0.025"></label>
  <span>Click a screen, then play with the keyboard or a pad.</span>
</div>
<div class="dp-stack">
  <div class="dp-box" id="dp-topbox"><iframe id="dp-top-frame" title="Top screen" allow="fullscreen; gamepad"></iframe></div>
  <div class="dp-box" id="dp-bottombox"><iframe id="dp-bottom-frame" title="Bottom screen" allow="gamepad"></iframe></div>
</div>
<div class="dp-note" id="dp-note"></div>
<script type="module">import { mountDuoPreview } from "/packages/standalone/duopreview.ts"; mountDuoPreview();</script>
</body>
</html>`;
}

/** The preview page's browser part: sizes the two frames, the button, the fields and the note. */
export function mountDuoPreview(): void {
  const store = {
    read(key: string): string | null {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    write(key: string, value: string): void {
      try {
        localStorage.setItem(key, value);
      } catch {
        // not kept: the defaults come back next time
      }
    },
  };
  let s = readSettings(store.read);
  const shared = { topDpr: s.topDpr, bottomDpr: s.bottomDpr };
  (window as unknown as Record<string, unknown>)[PREVIEW_GLOBAL] = shared;
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const topFrame = $<HTMLIFrameElement>("dp-top-frame");
  const bottomFrame = $<HTMLIFrameElement>("dp-bottom-frame");
  const modeButton = $<HTMLButtonElement>("dp-mode");
  const ppi = $<HTMLInputElement>("dp-ppi");
  const top = $<HTMLInputElement>("dp-top");
  const bottom = $<HTMLInputElement>("dp-bottom");

  const place = (frame: HTMLIFrameElement, box: HTMLElement, screen: DuoScreen, dpr: number) => {
    const view = viewport(screen, dpr);
    const k = frameScale(s.mode, screen, dpr, devicePixelRatio, s.monitorPpi);
    frame.style.width = `${view.width}px`;
    frame.style.height = `${view.height}px`;
    frame.style.transform = `scale(${k})`;
    box.style.width = `${view.width * k}px`;
    box.style.height = `${view.height * k}px`;
  };
  const layout = () => {
    place(topFrame, $("dp-topbox"), DUO_TOP, s.topDpr);
    place(bottomFrame, $("dp-bottombox"), DUO_BOTTOM, s.bottomDpr);
    modeButton.textContent = s.mode === "pixel" ? "Pixel (switch to Real size)" : "Real size (switch to Pixel)";
    $("dp-note").textContent = noteLine(s, devicePixelRatio);
  };
  const change = (next: PreviewSettings) => {
    const reload = next.topDpr !== s.topDpr || next.bottomDpr !== s.bottomDpr;
    s = next;
    writeSettings(s, store.write);
    shared.topDpr = s.topDpr;
    shared.bottomDpr = s.bottomDpr;
    layout();
    // A page reads its ratio once, when it starts: a new ratio needs both pages started again.
    if (reload) {
      topFrame.contentWindow?.location.reload();
      bottomFrame.contentWindow?.location.reload();
    }
  };

  ppi.value = String(s.monitorPpi);
  top.value = String(s.topDpr);
  bottom.value = String(s.bottomDpr);
  modeButton.addEventListener("click", () => {
    change({ ...s, mode: s.mode === "pixel" ? "real" : "pixel" });
    topFrame.contentWindow?.focus(); // the game keeps the keys
  });
  const fields = () =>
    change(
      readSettings((key) =>
        key === PREVIEW_KEYS.mode
          ? s.mode
          : key === PREVIEW_KEYS.monitorPpi
            ? ppi.value
            : key === PREVIEW_KEYS.topDpr
              ? top.value
              : bottom.value,
      ),
    );
  for (const input of [ppi, top, bottom]) input.addEventListener("change", fields);
  // The PC's own ratio changes when the window moves to another monitor or the scaling changes.
  const watchRatio = () =>
    matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener("change", () => (layout(), watchRatio()), { once: true });
  watchRatio();

  // On the Duo the panel screen never takes the keys from the game:
  // after each press on the bottom screen the keyboard goes back to the top one.
  bottomFrame.addEventListener("load", () => {
    const give = () => setTimeout(() => topFrame.contentWindow?.focus(), 0);
    bottomFrame.contentWindow?.addEventListener("pointerup", give);
    bottomFrame.contentWindow?.addEventListener("pointercancel", give);
  });

  layout();
  topFrame.src = gameAddress(location.search);
  bottomFrame.src = panelAddress();
}
