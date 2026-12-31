// The Folders page (Advanced section), in the PC and Deck program only: where the ROMs, saves and
// settings are, as mdcompanion.cfg beside the program names them. On a PC each can be changed with
// the system's folder dialog; with a controller only, the page shows them and names the file.

import type { MenuItem, MenuPage } from "./menu.ts";
import type { PageView } from "./pagekit.ts";
import { esc } from "./pagekit.ts";
import { isHandheld } from "./windows.ts";

type FolderKey = "roms" | "saves" | "settings";
interface FolderBridge {
  folders(): Record<FolderKey | "cfg", string>;
  changeFolder(key: FolderKey): Promise<{ copied: boolean } | null>;
  openCfg(): Promise<unknown>;
  notes?(): string[];
}

/** The PC program's folders, or null anywhere else (the browser, the Android app). */
export function folderBridge(scope: unknown = globalThis): FolderBridge | null {
  const d = (scope as { desktop?: Partial<FolderBridge> }).desktop;
  return d && typeof d.folders === "function" && typeof d.changeFolder === "function" ? (d as FolderBridge) : null;
}

const ROWS: { key: FolderKey; label: string; hint: string }[] = [
  { key: "roms", label: "ROMs", hint: "Game files." },
  { key: "saves", label: "Saves", hint: "Saves, states, autosaves and panel records." },
  { key: "settings", label: "Settings", hint: "Preferences, window position and layouts." },
];

export function foldersPage(id: string, _v: PageView): MenuPage {
  const bridge = folderBridge();
  const at = bridge?.folders();
  const pad = !!bridge && isHandheld();
  const items: MenuItem[] = ROWS.map((r) => ({
    id: `folder-${r.key}`,
    label: r.label,
    kind: "action",
    detail: at?.[r.key] ?? "",
    disabled: pad,
    hint: pad
      ? `${r.hint} ${at?.[r.key] ?? ""}`
      : `${r.hint} Choose an empty folder to copy files. The originals stay here. ${at?.[r.key] ?? ""}`,
  }));
  if (!pad)
    items.push({
      id: "folder-cfg",
      label: "Open settings file",
      kind: "action",
      hint: "Edit folders and defaults in mdcompanion.cfg. Restart to apply changes.",
    });
  return {
    id,
    title: "Folders",
    body: pad
      ? `<p>On a PC or in desktop mode, edit <b>${esc(at?.cfg ?? "mdcompanion.cfg")}</b> and restart the app.</p>`
      : `<p><b>${esc(at?.cfg ?? "mdcompanion.cfg")}</b></p>`,
    items,
  };
}

/** Runs a Folders page row; false when `id` is not one of them. */
export function runFolderAction(id: string, say: (text: string) => void, redraw: () => void): boolean {
  const bridge = folderBridge();
  if (!bridge || !id.startsWith("folder-")) return false;
  if (id === "folder-cfg") {
    void bridge.openCfg();
    return true;
  }
  const key = id.slice("folder-".length) as FolderKey;
  if (!ROWS.some((r) => r.key === key) || isHandheld()) return true;
  void bridge.changeFolder(key).then((done) => {
    if (!done) return;
    const where = ROWS.find((r) => r.key === key)!.label;
    const more = key === "roms" ? " Choose Change game to add games." : key === "settings" ? " Restart to apply all settings." : "";
    say(`${where} folder changed${done.copied ? ", files copied" : ""}.${more}`);
    redraw();
  });
  return true;
}
