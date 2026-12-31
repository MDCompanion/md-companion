// "Second screen theme: Game / Standard" for any game with `GameStyleFacts` (gamestyle.ts): a
// Display option (Game by default) and a wrapper that draws a game's panels in its own window look
// once the game page has read it. The last good look read (`fits`) is kept on the device, so later sessions wear it
// from the first draw; before any (title screen, before the first window) the panels show the
// Standard look and switch by themselves. The game's own panels, its pause pages and the Saves and
// Tweaks every game gets (PagePanels.dress) are all wrapped, so the tab row never drops the look. Browser only.
//
// - The font is made at run time (pixelfont.ts) and drawn at whole-number scales only: one game
//   pixel is k device pixels (called Size k). Body text takes the largest k at which it is no
//   bigger than the Standard body text was; names and headings take theirs from a bigger size, and
//   a game may name small print, drawn one step under the body.
// - The frame is the game's own corner, edge and fill tiles as a CSS nine-slice (`border-image`) at
//   the names' scale; buttons and the page's tab row wear the same frame two steps smaller, and
//   smaller still on a button so low that its lines would reach the words (buttonframes.ts). The
//   panel's padding widens to the frame and the panel is drawn at the size left inside it, so
//   nothing is cut off; touch targets keep their sizes.
// - Colours are the window's own; colours that carry meaning (bars, poisoned, down) keep theirs,
//   unless the game names its own for them (GameStyleFacts.accents, set here as --gs-<name>).

import type { PagePanel, PanelDisplaySetting } from "../../companion-kit/src/pagepanels.ts";
import { base64ToBytes } from "./artmap.ts";
import { LINE_MARK, frameDepth, keepFramesClear } from "./buttonframes.ts";
import type { GameStyleFacts, GameStyleView } from "./gamestyle.ts";
import { GAME_STYLE_EVENT, contrast, parseHex, gameStyleFromEvent, styleGlyphs } from "./gamestyle.ts";
import { forgetDrawn } from "./panelfit.ts";
import { buildPixelFont } from "./pixelfont.ts";

/**
 * What a game's panels say about their text: the Standard sizes in layout units (`--mm`,
 * panelpage.ts panelUiMm) and which elements are which. On the Duo's bottom screen, 8.13 device
 * pixels a unit, a body of 5 to 5.2 units gives Size 4 (40 pixels to the em), headings of 6.2 to
 * 6.4 Size 5 (50) and small print Size 3 (30).
 */
export interface PanelStyleText {
  /** The size most text should match, in layout units. */
  bodyMm: number;
  /** Names and headings: their size in layout units and their selectors. */
  headMm: number;
  heads: string[];
  /** Small print (notes, keys, crowded rows): one whole-number scale under the body's. */
  small?: string[];
  /** Secondary text, drawn in the window's text colour a little dimmed. */
  muted: string[];
  /** Buttons, framed like the game's windows. */
  buttons: string[];
  /**
   * For a font whose 1 is much narrower than its other digits: numbers are set close, each digit its own
   * width, but for these selectors (tables), whose digits stand under each other.
   */
  digitColumns?: string[];
  /** A named colour of the game (its facts' `accents`) to draw the panels and their frames on instead of the window's own colour: the screen around its boxes. */
  backAccent?: string;
  /** The game's own test of a look read, on top of readable letters: false for a screen that is not its boxes' (Starflight's naming and surface screens). */
  accept?(look: GameStyleView): boolean;
  /**
   * Show the frame and no words until the game's letters are ready, rather than the app's letters first. It ends
   * after `LETTERS_WAIT_MS` when no look comes or the font cannot be made.
   */
  waitForLetters?: boolean;
  /** More rules for this game's panels; `on` holds while the theme shows, `surface` is the panel page around it (its tab row). */
  extraCss?(on: string, surface: string): string;
}

/** The looks a game's logic gives its panels. */
export interface StyleViews {
  /** The last look read from the game: worn, and kept on the device. */
  gameStyle?: GameStyleView | null;
  /** The look of the place the player is in now (a shop's own windows): worn while it is given, never kept. */
  passingStyle?: GameStyleView | null;
}

export interface PanelStyle {
  display: PanelDisplaySetting;
  wrap<V>(panel: PagePanel<V>): PagePanel<V & StyleViews>;
  css: string;
}

/** Marks a panel's first element while the game theme shows; every rule hangs off it. */
const MARK = "gs-on";
/** How long a game that waits for its letters shows no words, at most. */
export const LETTERS_WAIT_MS = 1500;

/** A local redraw can replace the child marked by the panel wrapper. */
export function redrawWithStyle(root: HTMLElement, draw: () => void): void {
  const marked = root.firstElementChild?.classList.contains(MARK);
  draw();
  if (marked) root.firstElementChild?.classList.add(MARK);
}
/**
 * The theme's rules for one game: its panel body carries the game's id, so the rules of a game shown
 * earlier (the panel page keeps every game's styles it has added) never reach the next game's panels.
 */
const onFor = (game: string) => `.pp-body[data-gs-game="${game}"]:has(> .${MARK})`;
/** The panel page around it (packages/standalone/panelpage.ts): its tab row takes the theme too. */
const surfaceFor = (game: string) => `.pp-surface:has(.pp-body[data-gs-game="${game}"] > .${MARK})`;

export function panelStyle(game: string, facts: Pick<GameStyleFacts, "charOf" | "lowerTile">, text: PanelStyleText): PanelStyle {
  const ON = onFor(game);
  const SURFACE = surfaceFor(game);
  const setting = `${game}.panelStyle`;
  const key = `sfp.${setting}`;
  let fallback = "game";
  const chosen = () => {
    let value = fallback;
    try {
      value = localStorage.getItem(key) ?? fallback;
    } catch {
      // no storage: the choice lasts until the page closes
    }
    // "plain" is a second stored name for the Standard look.
    return value !== "standard" && value !== "plain";
  };

  const fits = (look: GameStyleView) => lookFits(look, text);
  // The last good look read, kept on this device (the player's own storage, never the repository).
  const lookKey = `sfp.${game}.lastLook`;
  let keptText: string | null | undefined;
  let keptLook: GameStyleView | null = null;
  const lookFor = (read: GameStyleView | null | undefined): GameStyleView | null => {
    const style = read && fits(read) ? read : null;
    try {
      if (style) {
        const text = JSON.stringify(style);
        if (text !== keptText) localStorage.setItem(lookKey, text);
        [keptText, keptLook] = [text, style];
      } else if (keptText === undefined) {
        keptText = localStorage.getItem(lookKey);
        const fields: unknown = keptText ? JSON.parse(keptText) : null;
        const look =
          fields && typeof fields === "object"
            ? gameStyleFromEvent({ kind: GAME_STYLE_EVENT, frame: 0, fields: fields as Record<string, string>, data: new Uint8Array(0) })
            : null;
        // A kept look is worn only if it passes the same check.
        keptLook = look && fits(look) ? look : null;
      }
    } catch {
      // no storage, or a kept look that is not one: the running game's look only
      keptText = null;
    }
    return style ?? keptLook;
  };

  /** Draws the last panel again: after a change of the option, or once the font has loaded. */
  let last: (() => void) | null = null;
  const waiting = new Set<HTMLElement>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let gaveUp = false;
  const hold = (host: HTMLElement, wait: boolean) => {
    if (!text.waitForLetters) return;
    if (wait && !gaveUp) {
      host.dataset.gsWait = game;
      waiting.add(host);
      timer ??= setTimeout(() => {
        gaveUp = true;
        for (const held of waiting) delete held.dataset.gsWait;
        waiting.clear();
        last?.();
      }, LETTERS_WAIT_MS);
      return;
    }
    delete host.dataset.gsWait;
    waiting.delete(host);
    if (!waiting.size) {
      clearTimeout(timer);
      timer = undefined;
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", (e) => {
      if (e.key === key) last?.();
    });
  }

  let font: { key: string; family: string | null; failed?: boolean } | null = null;
  const fontFamily = (style: GameStyleView): string | null => {
    if (font?.key === style.glyphs) return font.family;
    const entry: NonNullable<typeof font> = { key: style.glyphs, family: null };
    font = entry;
    const glyphs = styleGlyphs(facts, style);
    // A look with no letters (a Japanese build's): all of the text in the page's own font, its marks and spaces too.
    if (!glyphs.length || typeof FontFace === "undefined") {
      entry.failed = true;
      return null;
    }
    const family = `${game}-window-${hash(style.glyphs).toString(36)}`;
    const faces = text.digitColumns
      ? [
          new FontFace(family, buildPixelFont(family, glyphs, "close")),
          new FontFace(`${family}-columns`, buildPixelFont(`${family}-columns`, glyphs, "columns")),
        ]
      : [new FontFace(family, buildPixelFont(family, glyphs))];
    void Promise.all(faces.map((face) => face.load()))
      .then((loaded) => {
        for (const face of loaded) document.fonts.add(face);
        entry.family = family;
        if (font === entry) last?.();
      })
      .catch((error: unknown) => {
        console.error("The game's font could not be made", error);
        entry.failed = true;
        if (font === entry) last?.();
      });
    return null;
  };

  const frames = new Map<string, string>();
  const frameUrl = (style: GameStyleView, k: number): string => {
    const id = `${style.frame}|${style.palette}|${k}`;
    const known = frames.get(id);
    if (known) return known;
    const indices = base64ToBytes(style.frame);
    const colours = style.palette.split(",");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 24 * k;
    const ctx = canvas.getContext("2d");
    if (!indices || !ctx) return "none";
    for (let i = 0; i < 24 * 24; i++) {
      const c = colours[indices[i]!];
      if (!c) continue;
      ctx.fillStyle = c;
      ctx.fillRect((i % 24) * k, Math.floor(i / 24) * k, k, k);
    }
    if (frames.size > 8) frames.clear();
    const url = `url(${canvas.toDataURL()})`;
    frames.set(id, url);
    return url;
  };

  const display: PanelDisplaySetting = {
    key: setting,
    label: "Theme",
    choices: [
      { value: "game", label: "Game" },
      { value: "standard", label: "Standard" },
    ],
    normal: "game",
    hint: () => "Use the game's colours, frame and font when available. Until then, panels use the app's Standard style.",
    changed: (value) => {
      fallback = value;
      last?.();
    },
  };

  function wrap<V>(panel: PagePanel<V>): PagePanel<V & StyleViews> {
    const draw: PagePanel<V & StyleViews>["draw"] = (root, views, size, tools) => {
      last = () => {
        forgetDrawn(root);
        draw(root, views, size, tools);
      };
      root.dataset.gsGame = game;
      const passing = views?.passingStyle;
      const found = chosen() ? (passing && fits(passing) ? passing : lookFor(views?.gameStyle)) : null;
      const style = found && onScreen(found, text.backAccent);
      // On the panel page's surface, so its tab row can use them; on the panel itself elsewhere.
      const host = root.closest<HTMLElement>(".pp-surface") ?? root;
      if (!style) {
        for (const marked of root.querySelectorAll(`:scope > .${MARK}`)) marked.classList.remove(MARK);
        // Without the theme no scale is in use (a panel drawing a canvas reads it to choose its font).
        delete host.dataset.gsScale;
        // No look yet: the Game theme waits for one, Standard shows at once.
        hold(host, chosen());
        panel.draw(root, views, size, tools);
        return;
      }
      const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
      const scales = styleScales(size.mm, dpr, text);
      const { body: k, head: kHead, button: kButton } = scales;
      const css = (devicePx: number) => `${devicePx / dpr}px`;
      const frameCss = (8 * kHead) / dpr;
      // The panel's own padding, read while this look's (set below) is not on it.
      const basePad =
        root.querySelector(`:scope > .${MARK}`) && root.dataset.gsBasePad
          ? Number(root.dataset.gsBasePad)
          : Number.parseFloat(getComputedStyle(root).paddingLeft) || 0;
      root.dataset.gsBasePad = String(basePad);
      const extra = Math.max(0, frameCss - basePad);
      const family = fontFamily(style);
      hold(host, !family && !font?.failed);
      const set = (name: string, value: string) => host.style.setProperty(name, value);
      set("--gs-back", style.back);
      set("--gs-text", style.text);
      set("--gs-light", frameLight(style));
      // The game's named colours, each as --gs-<name> (only "#rrggbb" values from the reader are taken).
      for (const pair of (style.accents ?? "").split(",")) {
        const [name, colour] = pair.split("=");
        if (name && /^[a-z]+$/.test(name) && /^#[0-9a-f]{6}$/.test(colour ?? "")) set(`--gs-${name}`, colour!);
      }
      set("--gs-font", family ? `"${family}"` : "inherit");
      if (text.digitColumns) set("--gs-font-columns", family ? `"${family}-columns"` : "inherit");
      set("--gs-body", css(10 * k));
      set("--gs-head", css(10 * kHead));
      set("--gs-small", css(10 * scales.small));
      set("--gs-large", css(10 * scales.large));
      // One Size and the Sizes as numbers, so a game can draw at another whole Size (one up, or its own text-size option).
      set("--gs-step", css(10));
      set("--gs-kb", String(k));
      set("--gs-kh", String(kHead));
      set("--gs-ks", String(scales.small));
      // The scales in use, for a check in the page: body and headings (game pixels to device pixels).
      host.dataset.gsScale = `${k},${kHead}`;
      set("--gs-pad", `${basePad + extra}px`);
      set("--gs-frame", frameUrl(style, kHead));
      set("--gs-slice", String(8 * kHead));
      set("--gs-fw", css(8 * kHead));
      set("--gs-button", frameUrl(style, kButton));
      set("--gs-button-slice", String(8 * kButton));
      set("--gs-button-fw", css(8 * kButton));
      const inner = { ...size, width: Math.max(0, size.width - 2 * extra), height: Math.max(0, size.height - 2 * extra) };
      panel.draw(root, views, inner, tools);
      const drawn = root.firstElementChild;
      for (const marked of root.querySelectorAll(`:scope > .${MARK}`)) if (marked !== drawn) marked.classList.remove(MARK);
      // A panel measures its text as it draws, in this look only once its element has the mark: a new
      // element is marked and drawn again, or its sizes would be the Standard look's.
      if (drawn && !drawn.classList.contains(MARK)) {
        drawn.classList.add(MARK);
        forgetDrawn(root);
        panel.draw(root, views, inner, tools);
        root.firstElementChild?.classList.add(MARK);
      }
      keepFramesClear(host, {
        selector: framedButtons,
        depth: frameDepth(style),
        dpr,
        key: `${style.frame}|${style.palette}|${kButton}|${dpr}`,
        room: `${size.width}x${size.height}x${size.mm}|${family ?? ""}`,
      });
    };
    return { ...panel, draw };
  }

  const all = (prefix: string, selectors: string[]) => selectors.map((sel) => `${prefix} ${sel}`).join(", ");
  const framed =
    "background: var(--gs-back); color: var(--gs-text); border-color: transparent; border-image: var(--gs-button) var(--gs-button-slice) fill / var(--gs-button-fw) round; image-rendering: pixelated;";
  const tabButtons = [".pp-nav .pp-name", ".pp-tabs button", ".pp-list button", ".pp-back-game"];
  const framedButtons = [...tabButtons, ".kit button", ...text.buttons].join(", ");
  const css = `
  ${ON} { background: var(--gs-back); color: var(--gs-text); font-family: var(--gs-font), system-ui, sans-serif; padding: var(--gs-pad);
    border-image: var(--gs-frame) var(--gs-slice) fill / var(--gs-fw) round; image-rendering: pixelated; }
  ${ON} * { font-weight: normal; font-synthesis: none; font-size: var(--gs-body); }
  ${text.heads.length ? `${all(ON, text.heads)} { font-size: var(--gs-head); }` : ""}
  ${text.small?.length ? `${all(ON, text.small)} { font-size: var(--gs-small); }` : ""}
  ${text.digitColumns?.length ? `${all(ON, text.digitColumns)} { font-family: var(--gs-font-columns), system-ui, sans-serif; }` : ""}
  ${text.muted.length ? `${all(ON, text.muted)} { color: var(--gs-text); opacity: 0.8; }` : ""}
  ${text.buttons.length ? `${all(ON, text.buttons)} { ${framed} }` : ""}
  ${SURFACE} { background: var(--gs-back); }
  ${SURFACE} .pp-nav, ${SURFACE} .pp-tabs, ${SURFACE} .pp-list { background: var(--gs-back); font-family: var(--gs-font), system-ui, sans-serif; color: var(--gs-text); }
  ${SURFACE} .pp-nav *, ${SURFACE} .pp-tabs *, ${SURFACE} .pp-list * { font-weight: normal; font-synthesis: none; }
  ${all(SURFACE, tabButtons)} { ${framed} }
  ${SURFACE} .pp-title { color: var(--gs-text); font-size: var(--gs-body); }
  ${SURFACE} .pp-nav .pp-chev { background: transparent; color: var(--gs-text); }
  ${ON} .kit * { font-size: var(--gs-large); }
  ${ON} .kit button { ${framed} }
  ${ON} .kit button:disabled { opacity: 0.4; }
  ${ON} .kit .line, ${ON} .kit .slot span { font-size: var(--gs-body); line-height: 1.15; }
  ${ON} .kit .line:not(.bad), ${ON} .kit .slot span { color: var(--gs-text); }
  ${ON} .kit .slot span * { font-size: var(--gs-body); color: var(--gs-text); }
  ${ON} .kit .slot.current { border-color: var(--gs-light); background: transparent; }
  /* Two Size 4 lines fit the current bar without the grid cells' extra leading. */
  ${ON} .kit-saves .slot.current span { line-height: 1; }
  ${ON} .kit .tweak button.on { color: var(--gs-light); }
  ${text.extraCss ? text.extraCss(ON, SURFACE) : ""}
${text.waitForLetters ? `  [data-gs-wait="${game}"] * { visibility: hidden !important; }\n  [data-gs-wait="${game}"] .pp-body { visibility: visible !important; }` : ""}
  /* A button too low for the frame at any scale: a plain line round its edge. */
  ${ON} [${LINE_MARK}], ${SURFACE} [${LINE_MARK}] { border-image: none !important; box-shadow: inset 0 0 0 2px var(--gs-light) !important; }
`;
  return { display, wrap, css };
}

/** The parts of a panel by role, on one scale for every game. */
export type SizeRole = "body" | "small" | "heading" | "figures" | "tab" | "button" | "map";

/**
 * Data for a game's style guide page (tools/dev/styleguide.ts), kept beside the game's panel style:
 * the facts and sizes the panels use, how to reach the look headless, and for each role the scale
 * it is drawn at, where, and one real line (our own words or the panels' own; no game text).
 */
export interface StyleGuideData {
  title: string;
  facts: GameStyleFacts;
  text: PanelStyleText;
  capitalsOnly?: boolean;
  /** Run the console with sound, for a game that stops without its sound processor. */
  sound?: boolean;
  /** Buttons held from power-on, in turn, until the game has shown its look: [frames, button or ""]. */
  presses: [number, string][];
  roles: Partial<
    Record<SizeRole, { scale: "body" | "head" | "small" | "large"; up?: number; where: string; sample: [text: string, colour?: string][] }>
  >;
  /** What each colour means: "text", "back" and the facts' accents. */
  meanings: Record<string, string>;
}

/**
 * The whole-number scales (one game pixel = k device pixels) the theme draws at, for a panel of `mm`
 * CSS pixels per layout unit at device-pixel ratio `dpr`: body, headings, small print, the larger
 * figures, and the frame of buttons (the panel's own frame is at the headings' scale).
 */
export function styleScales(mm: number, dpr: number, text: Pick<PanelStyleText, "bodyMm" | "headMm">) {
  // A letter is 7 game pixels tall in a 10-pixel em (pixelfont.ts): text of 10k device pixels.
  const scale = (size: number) => Math.max(1, Math.floor((mm * size * dpr) / 10));
  const body = scale(text.bodyMm);
  const head = Math.max(body, scale(text.headMm));
  return { body, head, small: Math.max(1, body - 1), large: body + 1, button: Math.max(1, head - 2) };
}

/**
 * Whether a look read is worn and kept: its letters read on the panels' back at 4.5 to 1 (WCAG AA) and the
 * game accepts it. A fade or a screen that is not the game's boxes (white on white, dark blue on black, a
 * purple planet) would otherwise be kept and shown at every start.
 */
export function lookFits(look: GameStyleView, text: Pick<PanelStyleText, "backAccent" | "accept">): boolean {
  return contrast(onScreen(look, text.backAccent).back, look.text) >= 4.5 && (text.accept?.(look) ?? true);
}

/** A named colour of the look ("#rrggbb"), or undefined. */
export function accentOf(style: GameStyleView, name: string): string | undefined {
  const colour = (style.accents ?? "")
    .split(",")
    .find((pair) => pair.startsWith(`${name}=`))
    ?.slice(name.length + 1);
  return colour && /^#[0-9a-f]{6}$/.test(colour) ? colour : undefined;
}

/** The look with the window's colour replaced by the named accent's everywhere (panels and frames), or as it is. */
export function onScreen(style: GameStyleView, accent: string | undefined): GameStyleView {
  const colour = accent && accentOf(style, accent);
  if (!colour) return style;
  const palette = style.palette.split(",").map((c) => (c === style.back ? colour : c));
  return { ...style, back: colour, palette: palette.join(",") };
}

function frameLight(style: GameStyleView): string {
  const indices = base64ToBytes(style.frame) ?? new Uint8Array(0);
  const colours = style.palette.split(",");
  let best = style.text;
  let bestLevel = -1;
  for (const i of new Set(indices)) {
    const c = colours[i];
    if (!c || c === style.back || c === style.text) continue;
    const level = parseHex(c)?.reduce((sum, value) => sum + value, 0) ?? -1;
    if (level > bestLevel) [best, bestLevel] = [c, level];
  }
  return best;
}

function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}
