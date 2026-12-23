// The Panel text setting of the Display menu: Compact, Medium or Large text on Starflight's
// second-screen and side-column panels, kept in the browser's storage and followed by every panel.

import type { PanelDisplaySetting } from "../../../companion-kit/src/pagepanels.ts";
import { read, keep, ui, live } from "./panelstate.ts";
import { pagedFill } from "./pager.ts";

/** Display-menu option for second-screen and side-column panel text size (default: Compact, so more fits). */
export const PANEL_TEXT_SETTING = "starflight.panelText";
export const PANEL_TEXT_KEY = `sfp.${PANEL_TEXT_SETTING}`;
export type PanelTextSize = "compact" | "medium" | "large";

let fallbackPanelText: PanelTextSize = "compact";

function parsePanelText(value: string | null | undefined): PanelTextSize {
  return value === "medium" || value === "large" ? value : "compact";
}

export function keptPanelText(): PanelTextSize {
  return parsePanelText(read(PANEL_TEXT_KEY) ?? fallbackPanelText);
}

export function panelTextScale(size: PanelTextSize = keptPanelText()): number {
  return size === "large" ? 1 : size === "medium" ? 0.88 : 0.76;
}

export function keepPanelText(size: string): void {
  const next = parsePanelText(size);
  fallbackPanelText = next;
  keep(PANEL_TEXT_KEY, next);
  applyPanelTextSize();
}

function applyPanelTextSize(): void {
  const cls = `ts-${keptPanelText()}`;
  for (const m of live()) {
    if (!ui.keys) {
      const wrap = m.el.parentElement;
      if (wrap) {
        wrap.classList.remove("ts-compact", "ts-medium", "ts-large");
        wrap.classList.add(cls);
      }
    }
    m.fill();
    if (!ui.keys) for (const box of m.el.querySelectorAll<HTMLElement>(".scroll")) pagedFill(box);
  }
}

let storageListening = false;
export function listenPanelTextStorage(): void {
  if (storageListening || typeof window === "undefined") return;
  storageListening = true;
  window.addEventListener("storage", (e) => {
    if (e.key === PANEL_TEXT_KEY) applyPanelTextSize();
    if (e.key === GAME_TEXT_KEY) easyText(e.newValue !== "game");
  });
}

/** Display-menu option: the scanner's ore on the surface map (default: on; it shows only what the game holds). */
export const ORE_MAP_SETTING = "starflight.oreMap";
const ORE_MAP_KEY = `sfp.${ORE_MAP_SETTING}`;
export const oreOnMap = (): boolean => read(ORE_MAP_KEY) !== "off";

/** Display-menu option: the game's own lines in sentence case (the default) or in its capitals. */
const GAME_TEXT_SETTING = "starflight.logText";
const GAME_TEXT_KEY = `sfp.${GAME_TEXT_SETTING}`;
export function easyText(on: boolean): void {
  ui.textEasy = on;
  for (const m of live()) m.fill();
}

export const DISPLAY_SETTINGS: readonly PanelDisplaySetting[] = [
  {
    key: PANEL_TEXT_SETTING,
    label: "Panel text size",
    choices: [
      { value: "compact", label: "Compact" },
      { value: "medium", label: "Medium" },
      { value: "large", label: "Large" },
    ],
    normal: "compact",
    hint: () => "Text size in Starflight's panels. Compact fits the most.",
    changed: (value) => keepPanelText(value),
  },
  {
    key: ORE_MAP_SETTING,
    label: "Ore on surface map",
    choices: [
      { value: "on", label: "On" },
      { value: "off", label: "Off" },
    ],
    normal: "on",
    hint: () => "Show scanned ore on the surface map, coloured by element, brighter where a dig is likelier to work.",
    changed: (value) => {
      keep(ORE_MAP_KEY, value === "off" ? "off" : "on");
      for (const m of live()) m.fill();
    },
  },
  {
    key: GAME_TEXT_SETTING,
    label: "Messages",
    choices: [
      { value: "easy", label: "Easy to read" },
      { value: "game", label: "As in the game" },
    ],
    normal: "easy",
    hint: () =>
      "The game's lines on the panels: in sentence case, or in the game's own capitals (the Game theme's letters are capitals either way).",
    changed: (value) => {
      keep(GAME_TEXT_KEY, value);
      easyText(value !== "game");
    },
  },
];
