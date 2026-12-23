// One kept record in a game's companion storage (PanelStore: IndexedDB in the page, the app's own
// storage on Android), as JSON under a name. The Saves page carries the whole companion storage,
// so a record kept this way is exported and imported with the saves.

import type { PanelStore } from "./pagepanels.ts";

/** What was kept under `name`: null when nothing, or when it does not read as JSON. */
export async function readStoreRecord(store: PanelStore, name: string): Promise<unknown> {
  try {
    const bytes = await store.get(name);
    return bytes ? JSON.parse(new TextDecoder().decode(bytes)) : null;
  } catch {
    return null;
  }
}

/** Keeps `value` under `name`. Never throws; a write that fails is lost this time. */
export function writeStoreRecord(store: PanelStore, name: string, value: unknown): void {
  try {
    void store.set(name, new TextEncoder().encode(JSON.stringify(value))).catch(() => {});
  } catch {
    // not kept this time
  }
}
