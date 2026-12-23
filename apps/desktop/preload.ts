// Sandboxed preload. It runs as a plain script, so Electron is loaded with require:
// an import statement is not available in the sandbox. The page gets one object and nothing else.
const { contextBridge, ipcRenderer } = require("electron") as typeof import("electron");

function bytesOf(value: unknown): Uint8Array | null {
  if (value == null) return null;
  if (value instanceof Uint8Array) return value;
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return null;
}

// The page's localStorage is kept as files beside the program (Settings), not in the browser's own
// storage: the same calls, answered from a copy here; each change goes to the main process, which
// writes it and tells the other windows (a "storage" event, as the browser would).
const kept = ipcRenderer.sendSync("desktop:page-storage") as { values: Record<string, string>; fresh: boolean };
contextBridge.executeInMainWorld({
  func: (
    values: Record<string, string>,
    fresh: boolean,
    send: (key: string, value: string | null) => void,
    importOld: (all: Record<string, string>) => void,
    listen: (on: (key: string, value: string | null) => void) => void,
  ) => {
    const map = new Map(Object.entries(values));
    // The first start: what the browser's own storage holds moves into the files once.
    if (fresh) {
      const real = window.localStorage;
      const old: Record<string, string> = {};
      for (let i = 0; i < real.length; i++) {
        const k = real.key(i);
        if (k !== null) old[k] = real.getItem(k) ?? "";
      }
      for (const [k, v] of Object.entries(old)) map.set(k, v);
      importOld(old);
    }
    const store = {
      get length() {
        return map.size;
      },
      key: (i: number) => [...map.keys()][i] ?? null,
      getItem: (k: string) => map.get(String(k)) ?? null,
      setItem: (k: string, v: string) => {
        map.set(String(k), String(v));
        send(String(k), String(v));
      },
      removeItem: (k: string) => {
        if (map.delete(String(k))) send(String(k), null);
      },
      clear: () => {
        for (const k of map.keys()) send(k, null);
        map.clear();
      },
    };
    Object.defineProperty(window, "localStorage", { value: store, configurable: true });
    listen((key, value) => {
      const oldValue = map.get(key) ?? null;
      if (value === null) map.delete(key);
      else map.set(key, value);
      window.dispatchEvent(new StorageEvent("storage", { key, oldValue, newValue: value }));
    });
  },
  args: [
    kept.values,
    kept.fresh,
    (key: string, value: string | null) => ipcRenderer.send("desktop:page-storage-set", key, value),
    (all: Record<string, string>) => ipcRenderer.send("desktop:page-storage-import", all),
    (on: (key: string, value: string | null) => void) =>
      ipcRenderer.on("desktop:page-storage-changed", (_event, key: string, value: string | null) => on(key, value)),
  ],
});

type Folders = { roms: string; saves: string; settings: string; cfg: string };
let folders = ipcRenderer.sendSync("desktop:folders") as Folders;

contextBridge.exposeInMainWorld("desktop", {
  folders: () => folders,
  /** Notes for the player (cfg lines skipped): given once, then empty. */
  notes: () => ipcRenderer.sendSync("desktop:notes") as string[],
  changeFolder: async (key: string) => {
    const done = (await ipcRenderer.invoke("desktop:change-folder", key)) as { folders: Folders; copied: boolean } | null;
    if (done) folders = done.folders;
    return done ? { copied: done.copied } : null;
  },
  openCfg: () => ipcRenderer.invoke("desktop:open-cfg"),
  version: ipcRenderer.sendSync("desktop:version") as string,
  steamDeck: ipcRenderer.sendSync("desktop:steam-deck") as string | null,
  quit: () => ipcRenderer.invoke("desktop:quit"),
  listRoms: () => ipcRenderer.invoke("desktop:list-roms"),
  openFile: () => ipcRenderer.invoke("desktop:open-file"),
  readRom: async (name: string) => bytesOf(await ipcRenderer.invoke("desktop:read-rom", name)),
  chooseRomFolder: async () => {
    const done = (await ipcRenderer.invoke("desktop:change-folder", "roms")) as { folders: Folders } | null;
    if (done) folders = done.folders;
    return done ? done.folders.roms : null;
  },
  store: {
    get: async (key: string) => {
      const entry = (await ipcRenderer.invoke("desktop:store-get", key)) as { bytes: unknown; savedAt: number } | null;
      if (!entry) return null;
      const bytes = bytesOf(entry.bytes);
      return bytes ? { bytes, savedAt: entry.savedAt } : null;
    },
    // The main process answers false for a write it refused; the page's store throws then, as IndexedDB does.
    set: async (key: string, bytes: Uint8Array, savedAt?: number) => {
      if (!(await ipcRenderer.invoke("desktop:store-set", key, bytes, savedAt))) throw new Error("could not save");
    },
    delete: (key: string) => ipcRenderer.invoke("desktop:store-delete", key),
    keys: (prefix: string) => ipcRenderer.invoke("desktop:store-keys", prefix),
  },
});
