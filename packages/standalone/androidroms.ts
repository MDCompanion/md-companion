// The Android app's ROM folder: one folder the player grants once with Android's own folder picker,
// read only, the way other emulators on Android use a ROM folder. The page lists its game files by
// name and reads one file when a game is added or played, through the app's own paths
// (AssetClient.java). Nothing is copied into the app: the store of desktop.ts (folderRoms) keeps
// only which file each added game came from, as in the PC program. Plain: tested in Node.

import type { RomFile, RomFolderApi } from "./desktop.ts";

/** What the Android app's bridge offers for the ROM folder (MainActivity.Bridge). */
export interface RomFolderBridge {
  /** The picked folder's name, or "" when none is picked (or its access was taken back). */
  romFolderName(): string;
  /** Opens Android's folder picker; the page hears back through `megadriveRomFolder`. */
  pickRomFolder(): void;
}

/** The app's paths for the ROM folder (AssetClient.java). */
export const ROMS_LIST_PATH = "/__roms/list";
export const ROMS_FILE_PATH = "/__roms/file";

/** The page function the app calls when its folder picker closes: "ok", "cancel" or "fail". */
export const PICKED_CALLBACK = "megadriveRomFolder";

/** The app's ROM folder bridge on this page, or null outside the Android app (or in an app built before it). */
export function romFolderBridge(scope: object = globalThis): RomFolderBridge | null {
  const app = (scope as Record<string, unknown>).megadriveApp as Partial<RomFolderBridge> | undefined;
  if (!app || typeof app.romFolderName !== "function" || typeof app.pickRomFolder !== "function") return null;
  return app as RomFolderBridge;
}

/** The ROM folder through the bridge, in the shape the picker and folderRoms use. */
export function androidRomFolder(bridge: RomFolderBridge, get: typeof fetch = fetch, scope: object = globalThis): RomFolderApi {
  const name = () => {
    try {
      return bridge.romFolderName();
    } catch {
      return "";
    }
  };
  return {
    folders: () => ({ roms: name() }),
    async listRoms(): Promise<RomFile[]> {
      const res = await get(ROMS_LIST_PATH, { cache: "no-store" });
      if (!res.ok) return [];
      const v = (await res.json()) as unknown;
      if (!Array.isArray(v)) return [];
      return v.filter((f): f is RomFile => !!f && typeof f.name === "string" && typeof f.size === "number");
    },
    async readRom(path) {
      const res = await get(`${ROMS_FILE_PATH}?path=${encodeURIComponent(path)}`, { cache: "no-store" });
      return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
    },
    chooseRomFolder() {
      return new Promise<string | null>((resolve) => {
        const page = scope as Record<string, unknown>;
        page[PICKED_CALLBACK] = (result: string) => {
          delete page[PICKED_CALLBACK];
          resolve(result === "ok" ? name() || null : null);
        };
        try {
          bridge.pickRomFolder();
        } catch {
          delete page[PICKED_CALLBACK];
          resolve(null);
        }
      });
    },
  };
}

/** The ROM folder when the page is inside an Android app that has one; null everywhere else. */
export function androidRoms(scope: object = globalThis): RomFolderApi | null {
  const bridge = romFolderBridge(scope);
  return bridge ? androidRomFolder(bridge, fetch, scope) : null;
}
