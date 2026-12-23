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
  { key: "roms", label: "ROMs", hint: "Where your ROM files are." },
  { key: "saves", label: "Saves", hint: "Saves, save states, autosaves and panel records." },
  { key: "settings", label: "Settings", hint: "Settings, window position and layouts." },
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
      : `${r.hint} ${at?.[r.key] ?? ""}. Choose to move it: files are copied to an empty new folder, and the old one keeps its copy.`,
  }));
  if (!pad)
    items.push({
      id: "folder-cfg",
      label: "Open the settings file",
      kind: "action",
      hint: "Edit mdcompanion.cfg (folders and default settings). Changes apply at the next start.",
    });
  return {
    id,
    title: "Folders",
    body: pad
      ? `<p>To change a folder, edit <b>${esc(at?.cfg ?? "mdcompanion.cfg")}</b> on a PC or in desktop mode; it is read at every start.</p>`
      : `<p>Kept beside the program in <b>${esc(at?.cfg ?? "mdcompanion.cfg")}</b>.</p>`,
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
    const more = key === "roms" ? " Change game to see its games." : key === "settings" ? " Some take effect at the next start." : "";
    say(`${where} folder changed${done.copied ? ", files copied" : ""}.${more}`);
    redraw();
  });
  return true;
}
