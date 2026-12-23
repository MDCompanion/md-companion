// Makes a game's second-screen style guide: one self-contained HTML page showing the game's own
// font at each whole-number size (one game pixel = k device pixels), each part of the panels by its
// size role with a real line in place, the theme's colours and its frame, sized to be true on the
// Duo's bottom screen. The game runs headless from power-on, driven by button presses only, and its
// own watchers (the game module's `watch`) read the look as they do for the panels. The page holds
// the game's font, so it must stay out of git (write it under local/).
//
//   node tools/dev/styleguide.ts <game> [out.html]
//
// Give the module id or folder name of any game with the Game look and a `companion/styleguide.ts` (StyleGuideData) beside its panel
// style. Default output: local/style-guide/<game>.html.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { Genesis, buttonMask } from "../../packages/machine/src/genesis.ts";
import { readCartridge } from "../../packages/machine/src/cartridge.ts";
import type { GameModule } from "../../packages/machine/src/game.ts";
import { versionRegister } from "../../packages/machine/src/game.ts";
import { cartridgeImage } from "../../packages/games/romfile.ts";
import { findGames } from "../../packages/games/library.ts";
import type { GameStyleFacts, GameStyleView } from "../../packages/games/shared/gamestyle.ts";
import { gameStyleFromEvent, glyphRows, styleGlyphs } from "../../packages/games/shared/gamestyle.ts";
import { buildPixelFont } from "../../packages/games/shared/pixelfont.ts";
import { base64ToBytes, bytesToBase64 } from "../../packages/games/shared/artmap.ts";
import type { SizeRole, StyleGuideData } from "../../packages/games/shared/panelstyle.ts";
import { onScreen, styleScales } from "../../packages/games/shared/panelstyle.ts";
import { DUO_BOTTOM, DUO_DPR_DEFAULT, MONITOR_PPI_DEFAULT } from "../../packages/standalone/duopreview.ts";
import { panelUiMm, surfaceSize } from "../../packages/standalone/panelpage.ts";

/** The roles in the order the page lists them, with their plain names. */
const ROLES: [SizeRole, string][] = [
  ["body", "Body text"],
  ["small", "Small print"],
  ["heading", "Headings"],
  ["figures", "Figures"],
  ["tab", "Tab names"],
  ["button", "Buttons"],
  ["map", "Map labels"],
];

/** Runs the game from power-on by the guide's presses until its watchers send its look. */
export function captureLook(module: GameModule, rom: Uint8Array, presses: [number, string][], sound = false): GameStyleView {
  if (!module.watch) throw new Error(`${module.id} has no watchers to read its look`);
  // The cartridge as the game's module describes it (Wonder Boy in Monster World's serial save chip changes its title).
  // Sound only for a game that asks (Aerobiz Supersonic waits on the sound processor); it changes other games' timing.
  // The console the game's module lists for this cartridge (a European one needs a 50 Hz console).
  const listed = module.region?.(rom);
  const machine = new Genesis(rom, {
    render: false,
    sound,
    cartridge: readCartridge(rom, module.cartridge),
    ...(listed ? { version: versionRegister(listed) } : {}),
  });
  let look: GameStyleView | null = null;
  let n = 0;
  const feed = {
    holding: false,
    push: (kind: string, fields: Record<string, string>, data?: Uint8Array) => {
      look = gameStyleFromEvent({ frame: n, kind, fields, data: data ?? new Uint8Array(0) }) ?? look;
    },
  };
  // Watchers time themselves by performance.now(); headless frames run faster, so they get a frame clock.
  const wall = performance.now;
  performance.now = () => (n * 1000) / 60;
  try {
    const watch = module.watch(machine, feed as never);
    for (const [count, button] of presses) {
      for (let i = 0; i < count; i++) {
        machine.setButtons(0, button ? buttonMask(button as never) : 0);
        machine.runFrame();
        n++;
        watch.afterFrame();
        if (look) return look;
      }
    }
  } finally {
    performance.now = wall;
  }
  throw new Error(`no look read in ${n} frames: change the presses in the game's companion/styleguide.ts`);
}

/** Rows from the top to the bottom of the capitals, in game pixels. */
export function capitalRows(style: GameStyleView, facts: Pick<GameStyleFacts, "charOf" | "lowerTile">): number {
  const bytes = base64ToBytes(style.glyphs) ?? new Uint8Array(0);
  const rows = glyphRows(facts);
  let top = 8;
  let bottom = -1;
  for (let code = 1; code * rows <= bytes.length; code++) {
    if (!/[A-Z]/.test(facts.charOf(code))) continue;
    // The first 8 rows: in letters two tiles tall the rest is under the baseline (a capital F's tail).
    for (let r = 0; r < 8; r++) if (bytes[(code - 1) * rows + r]) [top, bottom] = [Math.min(top, r), Math.max(bottom, r)];
  }
  return bottom < top ? 0 : bottom - top + 1;
}

/** The scales the panels use on the Duo's bottom screen, as the app opens the panel page there. */
export function duoScales(guide: Pick<StyleGuideData, "text">) {
  const screen = DUO_BOTTOM;
  const dpr = DUO_DPR_DEFAULT.bottom;
  const query = new URLSearchParams(`size=${screen.width}x${screen.height}&mm=${(screen.ppi / 25.4).toFixed(2)}`);
  const mm = panelUiMm(surfaceSize(query, { width: 0, height: 0 }, dpr).mm);
  return { unit: mm * dpr, ...styleScales(mm, dpr, guide.text) };
}

export function guidePage(game: string, guide: StyleGuideData, read: GameStyleView): string {
  // As the panels draw it: on the game's screen colour when the game names one for them.
  const style = onScreen(read, guide.text.backAccent);
  const screen = DUO_BOTTOM;
  const { unit, ...scales } = duoScales(guide);
  const cap = capitalRows(style, guide.facts);
  const family = `${game}-guide`;
  const font = bytesToBase64(buildPixelFont(family, styleGlyphs(guide.facts, style)));
  const accents = Object.fromEntries(
    (style.accents ?? "")
      .split(",")
      .filter(Boolean)
      .map((p) => p.split("=") as [string, string]),
  );
  const colours: Record<string, string> = { text: style.text, back: read.back, ...accents };
  const screenColour = colours.screen ?? style.back;
  const chars = Array.from({ length: guide.facts.lastCode }, (_, i) => guide.facts.charOf(i + 1)).filter((c) => c.length === 1);
  const letters = chars.filter((c) => /[A-Za-z]/.test(c)).join("");
  const others = chars.filter((c) => !/[A-Za-z]/.test(c)).join(" ");
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const mm = (px: number, places = 1) => ((px / screen.ppi) * 25.4).toFixed(places);
  const roles = ROLES.flatMap(([role, name]) => {
    const r = guide.roles[role];
    return r ? [{ role, name, k: scales[r.scale] + (r.up ?? 0), ...r }] : [];
  });
  const line = (sample: [string, string?][]) =>
    sample.map(([t, c]) => (c ? `<span style="color:${colours[c] ?? style.text}">${esc(t)}</span>` : esc(t))).join("");

  const sizes = [1, 2, 3, 4, 5, 6]
    .map((k) => {
      const uses = roles.filter((r) => r.k === k);
      const used = uses.length
        ? `Used today: ${esc(uses.map((u) => `${u.name.toLowerCase()} (${u.where})`).join("; "))}.`
        : "Not used by any panel today.";
      return `<section class="size" data-k="${k}">
  <h2>Size ${k}: each game pixel is a ${k} x ${k} block of screen pixels</h2>
  <p class="facts">Letter box ${8 * k} x ${glyphRows(guide.facts) * k} pixels. A capital is ${cap * k} pixels tall (${mm(cap * k)} mm on the Duo).
  ${Math.floor(screen.width / (8 * k))} letters fit across the whole screen. <b class="${uses.length ? "now" : ""}">${used}</b></p>
  <p class="g">${esc(letters)}</p>
  <p class="g">${esc(others)}</p>
  <div class="place">${roles.map((r) => (r.role === "button" ? `<div class="button g">${line(r.sample)}</div>` : `<p class="g">${line(r.sample)}</p>`)).join("\n    ")}</div>
</section>`;
    })
    .join("\n");

  const table = roles
    .map(
      (r) =>
        `<tr><td>${esc(r.name)}</td><td>Size ${r.k}</td><td>${r.k * cap} px, ${mm(r.k * cap)} mm</td><td>${Math.floor(screen.width / (8 * r.k))}</td><td>${esc(r.where)}</td><td class="g" data-k="${r.k}">${line(r.sample)}</td></tr>`,
    )
    .join("\n");

  // The Duo's bottom screen in plain CSS pixels, so a viewer that runs no script (a phone's file or
  // Drive viewer) still shows every Size; the script below redoes them for the screen it is on.
  const dpr = DUO_DPR_DEFAULT.bottom;
  const at = (device: number) => `${+(device / dpr).toFixed(3)}px`;
  const frameSvg = (k: number) => {
    const bin = base64ToBytes(style.frame) ?? new Uint8Array(0);
    const cols = style.palette.split(",");
    let rects = "";
    for (let i = 0; i < 576; i++) {
      const col = cols[bin[i] ?? 0];
      if (col) rects += `<rect x="${(i % 24) * k}" y="${Math.floor(i / 24) * k}" width="${k}" height="${k}" fill="${col}"/>`;
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${24 * k}" height="${24 * k}" shape-rendering="crispEdges">${rects}</svg>`;
    return `url("data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}")`;
  };
  const framedCss = (k: number) => `border-image: ${frameSvg(k)} ${8 * k} fill / ${at(8 * k)} round; padding: ${at(8 * k)};`;
  const duoCss = [
    ...[1, 2, 3, 4, 5, 6].map(
      (k) => `.size[data-k="${k}"] .g, td.g[data-k="${k}"] { font-size: ${at(10 * k)}; line-height: ${at(10 * k)}; }`,
    ),
    `.place { ${framedCss(scales.head)} }`,
    `.button { ${framedCss(scales.button)} height: ${at(12 * unit)}; }`,
    `.window { font-size: ${at(10 * scales.head)}; line-height: ${at(10 * scales.head)}; min-height: ${at(12 * unit)}; }`,
    `.window[data-frame="${scales.head}"] { ${framedCss(scales.head)} }`,
    `.window[data-frame="${scales.button}"] { ${framedCss(scales.button)} }`,
  ].join("\n");
  const data = JSON.stringify({
    frame: style.frame,
    palette: style.palette,
    frameK: scales.head,
    buttonK: scales.button,
    unit,
    monitorPpi: MONITOR_PPI_DEFAULT,
    ppi: screen.ppi,
  });
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(guide.title)} second screen style guide</title>
<style>
@font-face { font-family: "${family}"; src: url(data:font/ttf;base64,${font}) format("truetype"); }
:root { color-scheme: dark; }
body { margin: 0; background: ${screenColour}; color: #ddd; font: 16px/1.4 system-ui, sans-serif; }
main { padding: 16px; max-width: 1600px; }
h1 { font-size: 22px; margin: 0 0 8px; } h2 { font-size: 18px; margin: 24px 0 4px; }
.note { background: #1c1f26; padding: 8px 12px; border-radius: 6px; }
.facts b.now { color: #7cfc5a; font-weight: 600; } .facts b { color: #aaa; font-weight: 400; }
.g { font-family: "${family}"; font-weight: normal; font-synthesis: none; color: ${style.text}; margin: 6px 0; overflow-wrap: anywhere;${guide.capitalsOnly ? " text-transform: uppercase;" : ""} }
.place { display: inline-block; box-sizing: border-box; image-rendering: pixelated; background: ${style.back}; max-width: 100%; }
.place p.g { background: ${screenColour}; padding: 0 4px; }
.button { display: flex; align-items: center; justify-content: center; background: ${style.back}; image-rendering: pixelated; box-sizing: border-box; }
table { border-collapse: collapse; } td, th { border: 1px solid #444; padding: 4px 8px; text-align: left; vertical-align: middle; }
.swatches { display: flex; flex-wrap: wrap; gap: 8px; }
.sw { width: 220px; border: 1px solid #444; } .sw i { display: block; height: 48px; } .sw p { margin: 4px 8px; font-size: 14px; }
.window { display: inline-flex; align-items: center; justify-content: center; image-rendering: pixelated; box-sizing: border-box; margin: 4px; }
button.real { font: inherit; padding: 6px 12px; margin-top: 6px; }
${duoCss}
</style></head><body><main>
<h1>${esc(guide.title)}: second screen style guide</h1>
<div class="note">
<p>Every size here is exact on the screen it is shown on: Size k draws each pixel of the game's font as a k x k block of the screen's own pixels.
On the Duo's bottom screen (${screen.width} x ${screen.height}, ${screen.ppi} pixels an inch) that is what the panels draw.
Open this file on the Duo in a browser at 100% zoom.</p>
<p>On a PC the same pixels are bigger, because a monitor has fewer pixels to the inch. To see the Duo's real size on a ${MONITOR_PPI_DEFAULT}-ppi monitor, press the button (the letters are then no longer whole pixels, as in the Duo preview's Real size).
Panels measure in their own unit: ${unit.toFixed(2)} pixels (${mm(unit, 2)} mm) on the Duo; anything to tap is 12 units tall (${Math.round(12 * unit)} pixels, ${mm(12 * unit)} mm).</p>
<button class="real" type="button">Show at the Duo's real size on a ${MONITOR_PPI_DEFAULT}-ppi monitor</button>
</div>
<h2>Each part of the panels and its size today</h2>
<table><tr><th>Part</th><th>Size</th><th>Capital on the Duo</th><th>Letters across the screen</th><th>Where</th><th>As drawn</th></tr>
${table}
</table>
${sizes}
<h2>Colours</h2>
<div class="swatches">${Object.entries(colours)
    .map(
      ([name, hex]) =>
        `<div class="sw"><i style="background:${hex}"></i><p><b>${esc(name)}</b> ${hex}</p><p>${esc(guide.meanings[name] ?? "")}</p></div>`,
    )
    .join("")}</div>
<p>The window's palette line (the frame is drawn from these):</p>
<div class="swatches">${style.palette
    .split(",")
    .map(
      (hex, i) =>
        `<div class="sw" style="width:60px"><i style="background:${hex || "transparent"}"></i><p>${i}${hex ? "" : " clear"}</p></div>`,
    )
    .join("")}</div>
<h2>The frame and window</h2>
<p>The game's own corner, edge and fill tiles: round each panel at Size ${scales.head}, round buttons and tabs at Size ${scales.button}.</p>
<div class="window g" data-frame="${scales.head}">${esc(guide.title)}</div>
<div class="window g" data-frame="${scales.button}">${line(guide.roles.button?.sample ?? [["OK"]])}</div>
</main>
<script>
const D = ${data};
let real = 1;
function px(device) { return (device * real) / (window.devicePixelRatio || 1) + "px"; }
function frameUrl(k) {
  const bin = atob(D.frame), cols = D.palette.split(","), c = document.createElement("canvas");
  c.width = c.height = 24 * k;
  const x = c.getContext("2d");
  for (let i = 0; i < 576; i++) { const col = cols[bin.charCodeAt(i)]; if (!col) continue; x.fillStyle = col; x.fillRect((i % 24) * k, Math.floor(i / 24) * k, k, k); }
  return "url(" + c.toDataURL() + ")";
}
function framed(el, k) {
  el.style.borderImage = frameUrl(k) + " " + 8 * k + " fill / " + px(8 * k) + " round";
  el.style.padding = px(8 * k);
}
function sized(g, k) { g.style.fontSize = px(10 * k); g.style.lineHeight = px(10 * k); }
function lay() {
  for (const s of document.querySelectorAll(".size")) {
    const k = Number(s.dataset.k);
    for (const g of s.querySelectorAll(".g")) sized(g, k);
    framed(s.querySelector(".place"), D.frameK);
    const b = s.querySelector(".button");
    if (b) { framed(b, D.buttonK); b.style.height = px(12 * D.unit); }
  }
  for (const g of document.querySelectorAll("td.g")) sized(g, Number(g.dataset.k));
  for (const w of document.querySelectorAll(".window")) {
    framed(w, Number(w.dataset.frame));
    sized(w, D.frameK);
    w.style.minHeight = px(12 * D.unit);
  }
}
document.querySelector(".real").onclick = (e) => {
  real = real === 1 ? D.monitorPpi / D.ppi : 1;
  e.target.textContent = real === 1 ? "Show at the Duo's real size on a " + D.monitorPpi + "-ppi monitor" : "Show whole pixels again";
  lay();
};
matchMedia("(resolution: " + (window.devicePixelRatio || 1) + "dppx)").addEventListener("change", lay);
lay();
</script></body></html>
`;
}

if (import.meta.main) {
  const game = process.argv[2] ?? "";
  if (!/^[a-z0-9-]+$/.test(game)) throw new Error("usage: node tools/dev/styleguide.ts <game> [out.html]");
  const found = findGames().find((g) => g.known.game.id === game || basename(dirname(g.known.path)) === game);
  if (!found) throw new Error(`no ROM found for ${game} (local/config.json)`);
  const folder = basename(dirname(found.known.path));
  const { STYLE_GUIDE: guide } = (await import(`../../packages/games/${folder}/companion/styleguide.ts`)) as {
    STYLE_GUIDE: StyleGuideData;
  };
  const style = captureLook(found.known.game, cartridgeImage(new Uint8Array(readFileSync(found.path))), guide.presses, guide.sound);
  const out = process.argv[3] ?? `local/style-guide/${game}.html`;
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, guidePage(game, guide, style));
  console.log(`wrote ${out}`);
}
