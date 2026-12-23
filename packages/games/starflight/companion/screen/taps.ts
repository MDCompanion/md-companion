// What a tap on `data-do="name"` does, for every second-screen panel: one table, filled by each
// panel's module as it loads. Apart from engine.ts so that a panel the engine imports (lasttime.ts)
// can name its taps while the engine is still loading.

import type { Mount } from "../panelstate.ts";

export type Tap = (data: DOMStringMap, m: Mount, el: HTMLElement) => void;
export const taps: Record<string, Tap> = {};
/** Names what a tap on `data-do="name"` does. */
export function onTap(table: Record<string, Tap>): void {
  Object.assign(taps, table);
}
