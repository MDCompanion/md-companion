// What each of the player's settings can be, as the menu offers them. The defaults are in settings.ts.
// The player's choice for each is kept between visits under "sfp.<name>".

import { COMPANION_CHOICES } from "./menu.ts";
import type { MenuChoice } from "./menu.ts";

export const CONSOLE_CHOICES: MenuChoice[] = [
  { value: "auto", label: "Auto" },
  { value: "60", label: "60 Hz" },
  { value: "50", label: "50 Hz" },
  { value: "japan", label: "Japan" },
];
export const VIEW: MenuChoice[] = [
  { value: "fill", label: "Fill" },
  { value: "original", label: "Original" },
];
export const ZOOM: MenuChoice[] = [
  { value: "0", label: "Auto" },
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => ({ value: String(n), label: `${n}x` })),
];
export const ZOOM_STEPS: MenuChoice[] = ZOOM.slice(1);
export const WORLD_ZOOM_DEFAULT = "3";
export const SCALING: MenuChoice[] = [
  { value: "fit", label: "Fit" },
  { value: "whole", label: "Whole pixels" },
];
export const PANELS: MenuChoice[] = [
  { value: "edges", label: "At the edges" },
  { value: "middle", label: "In the middle" },
];
export const SPRITES: MenuChoice[] = [
  { value: "console", label: "As the console" },
  { value: "all", label: "Show all" },
];
export const VOLUME: MenuChoice[] = [
  { value: "0", label: "Off" },
  { value: "0.25", label: "Quiet" },
  { value: "0.5", label: "Normal" },
  { value: "1", label: "Loud" },
];
export const OFF_ON: MenuChoice[] = [
  { value: "off", label: "Off" },
  { value: "on", label: "On" },
];
export const TOUCH: MenuChoice[] = [
  { value: "auto", label: "Auto" },
  { value: "on", label: "On" },
  { value: "off", label: "Off" },
];
/** The setting "unexplored": the stored values are those of OFF_ON ("on" = shown). */
export const UNEXPLORED: MenuChoice[] = [
  { value: "on", label: "Shown" },
  { value: "off", label: "Hidden" },
];
/** The setting "panelright" (WideViewRules.panelAtRight): the stored values are those of OFF_ON. */
export const PANEL_RIGHT: MenuChoice[] = [
  { value: "off", label: "In the middle" },
  { value: "on", label: "At the right edge" },
];
export const COMPANION: MenuChoice[] = [...COMPANION_CHOICES];
export const values = (choices: MenuChoice[]) => choices.map((c) => c.value);
