// The About page and the Saves page (export and import of every game's saves).

import { aboutHtml, aboutInfo } from "../player/menu.ts";
import { ALL_GAMES } from "../games/index.ts";
import type { KeyStore } from "./routes.ts";
import {
  type Backup,
  backupClashes,
  backupFileName,
  backupGames,
  readBackup,
  restoreBackup,
  UnreadableSave,
  writeBackup,
} from "./backup.ts";
import { desktopApi } from "./desktop.ts";
import { ImportStopped, recoverImport, SaveUnreadable, stoppedText, unreadableText } from "./safeimport.ts";
import type { Stopped } from "./safeimport.ts";
import { PLAYED_AT_KEY, PLAYED_KEY, mergePlayed } from "./timeplayed.ts";
import { bridgeFolder, folderBridge, forgetSeen, localPlayed, SkippedSaves, syncFolder } from "./savesfolder.ts";
import type { FolderBridge, SavesFolder } from "./savesfolder.ts";
import { ask, dialogOf, esc, nav, quitRow, setNavAgain, wireQuit } from "./nav.ts";
import type { NavMore } from "./nav.ts";
import { problemHtml } from "./startcheck.ts";

/** Every setting this page keeps (localStorage: the player's, the companions', the list's). */
function allSettings(): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    const value = key === null ? null : localStorage.getItem(key);
    if (key !== null && value !== null) out[key] = value;
  }
  return out;
}

const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const gameTitle = (id: string) => ALL_GAMES.find((g) => g.game.id === id)?.game.title ?? id;

/** One setting from a saves file. Time played keeps the larger total, so doing it twice changes nothing. */
export function importSetting(key: string, value: string): void {
  const merged = key === PLAYED_KEY || key === PLAYED_AT_KEY;
  localStorage.setItem(key, merged ? mergePlayed(localStorage.getItem(key), value) : value);
}

/** What the player is told of an import that stopped. */
export const importStoppedText = (stopped: Stopped): string => stoppedText(stopped, gameTitle);

/** The Android app takes a saves file in pieces, then opens its save dialog (MainActivity.Bridge.backupBegin). */
interface BackupBridge {
  backupBegin(): boolean;
  backupPart(text: string): boolean;
  backupEnd(name: string): void;
  backupCancel(): void;
}

/** That bridge, when the page is inside the app. */
function backupBridge(): BackupBridge | null {
  const app = (window as unknown as Record<string, Partial<BackupBridge> | undefined>).megadriveApp;
  return app && typeof app.backupBegin === "function" ? (app as BackupBridge) : null;
}

export function aboutPage(host: HTMLElement, haveGames: boolean): void {
  document.title = "About";
  const backHref = haveGames ? "/?choose=1" : "/?pick=1";
  const backLabel = haveGames ? "Back" : "Add games";
  host.innerHTML = `<main class="psc-page"><h1>About</h1><div class="psc-about">${aboutHtml(aboutInfo())}${problemHtml()}</div>
<ul><li><a class="psc-item" href="${backHref}"><span class="t">${backLabel}</span></a></li>${quitRow()}</ul></main>`;
  wireQuit(host);
  const items = [...host.querySelectorAll<HTMLElement>(".psc-item")];
  const more: NavMore = { back: () => (location.href = backHref) };
  nav(items, 0, more);
  setNavAgain(() => nav(items, 0, more));
}

/**
 * Export and import of every game's saves (backup.ts). No game runs on this page, so nothing can
 * write over an import before the next game starts and reads it.
 */
export function savesPage(host: HTMLElement, store: KeyStore, haveGames: boolean, folderAtStart: SavesFolder | null): void {
  document.title = "Saves";
  const bridge = backupBridge();
  // The Android app's saves folder (savesfolder.ts): a row of its own, only inside the app.
  const folders = folderBridge();
  const folderName = () => {
    try {
      return folders?.savesFolderName() ?? "";
    } catch {
      return "";
    }
  };
  // `store` is the app's own; an import sends its saves to the folder, when it is on, once it counts.
  let folder = folderAtStart;
  const folderRow = folders
    ? `<li><button class="psc-item" data-id="folder"><span class="t">Sync folder</span><span class="n" data-id="folder-note"></span></button></li>`
    : "";
  host.innerHTML = `<main class="psc-page"><h1>Saves</h1>
<input type="file" accept=".json,application/json" hidden data-id="file">
<ul><li><button class="psc-item" data-id="export"><span class="t">Export saves</span><span class="n">Back up saves, states, panel records and settings in one file. Keep your ROMs separately.</span></button></li>
<li><button class="psc-item" data-id="import"><span class="t">Import saves</span></button></li>
${folderRow}
<li><a class="psc-item" data-id="back" href="${haveGames ? "/?choose=1" : "/?pick=1"}"><span class="t">Back</span></a></li>${quitRow()}</ul>
<p data-id="said" role="status"></p></main>`;
  const part = (id: string) => host.querySelector(`[data-id="${id}"]`) as HTMLElement;
  const said = part("said");
  const say = (text: string) => (said.textContent = text);
  // One export, import or folder sync at a time: they share the saves, and the app has one file on its
  // way out. Every row that would start another, or leave the page, waits for the one under way.
  let working = false;
  // The Android app's save dialog is open, or it is writing: the file is not done until it says how it ended.
  let choosing = false;
  const busy = () => {
    if (!working && !choosing) return false;
    say("Still working on your saves…");
    return true;
  };
  const work = async (job: () => Promise<unknown>) => {
    if (busy()) return;
    working = true;
    try {
      await job();
    } finally {
      working = false;
    }
  };
  wireQuit(host, busy);
  part("back").addEventListener("click", (event) => {
    if (busy()) event.preventDefault();
  });
  const input = part("file") as HTMLInputElement;
  const items = [...host.querySelectorAll<HTMLElement>(".psc-item")];
  nav(items, 0);
  setNavAgain(() =>
    nav(
      items,
      Math.max(
        0,
        items.findIndex((el) => el.classList.contains("sel")),
      ),
    ),
  );

  // The Android app says how its save dialog ended: "writing" once a place is chosen, then "ok",
  // "fail", "lost" or "unfinished" (PendingExport); or "cancel" (MainActivity).
  (window as unknown as Record<string, unknown>).megadriveBackupSaved = (result: string) => {
    choosing = result === "writing";
    say(
      {
        writing: "Exporting saves…",
        ok: "Saves exported.",
        cancel: "Nothing exported.",
        lost: "Export failed. Any older file you replaced is lost. Export again under a new name.",
        unfinished: "This backup cannot be imported. Delete it. Any older file you replaced is lost. Export again under a new name.",
      }[result] ?? "Couldn't write the saves file. Nothing was exported.",
    );
  };

  if (folders) folderChoice(folders, folderName, part, say, store, (f) => (folder = f), work, busy);

  const exportSaves = async () => {
    say("Gathering saves…");
    const now = new Date();
    const name = backupFileName(now);
    if (bridge && !bridge.backupBegin()) return say("Could not start the backup. Finish any open save and try again.");
    // Outside the app the pieces wait as Blobs, which a browser keeps out of the page's own memory.
    const pieces: Blob[] = [];
    let refused = false;
    let done: { files: number; games: number };
    try {
      done = await writeBackup(
        store,
        allSettings(),
        (text) => {
          if (!bridge) pieces.push(new Blob([text]));
          else if (!bridge.backupPart(text)) {
            refused = true;
            throw new Error("the app could not write the file");
          }
        },
        now,
      );
    } catch (error) {
      bridge?.backupCancel();
      if (error instanceof UnreadableSave) return say(`${error.message}. No backup was made. Check that file in the Saves folder.`);
      return say(
        refused
          ? "No backup made. Check free space and try again."
          : "Could not read all saves and settings. No backup was made. Check storage and try again.",
      );
    }
    const count = many(done.files, "file");
    const games = many(done.games, "game");
    if (bridge) {
      say(`${count} for ${games}: choose where to save.`);
      choosing = true;
      bridge.backupEnd(name);
      return;
    }
    const url = URL.createObjectURL(new Blob(pieces, { type: "application/json" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    // The PC program says how its save dialog ended (megadriveBackupSaved); a browser says nothing.
    say(desktopApi() ? `Ready to export ${count} for ${games}.` : `Downloading ${count} for ${games} as ${name}.`);
  };
  part("export").addEventListener("click", () => work(exportSaves));

  part("import").addEventListener("click", () => {
    if (!busy()) input.click();
  });
  const importSaves = async () => {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    let backup: Backup;
    try {
      backup = readBackup(await file.text());
    } catch (e) {
      say(e instanceof Error ? e.message : String(e));
      return;
    }
    const count = many(Object.keys(backup.files).length, "file");
    const names = backupGames(backup).map(gameTitle);
    let clashes: number;
    try {
      clashes = await backupClashes(store, backup);
    } catch {
      say("Could not check existing saves. Check folder access and try again. Nothing imported.");
      return;
    }
    const made = backup.made ? new Date(backup.made).toLocaleString() : "an unknown time";
    const replace = clashes ? `Importing replaces ${many(clashes, "matching file")} on this device, including any newer saves. ` : "";
    // Settings are taken from the file whether or not a save clashes: said, so it is no surprise.
    const settingsNote = Object.keys(backup.settings).length ? "The backup replaces matching settings. The higher play time is kept. " : "";
    const confirm = dialogOf(`<form method="dialog"><h2>Import these saves?</h2>
<p>Backup from ${esc(made)} · ${count} · ${many(Object.keys(backup.settings).length, "setting")}</p>
<p>${esc(replace)}${settingsNote}Other saves stay as they are.</p>
<p>${esc(names.join(", ") || "No games listed")}</p>
<ul><li><button class="psc-item" value="import"><span class="t">Import saves</span></button></li>
<li><button class="psc-item" value=""><span class="t">Cancel</span></button></li></ul></form>`);
    // Always start on Cancel: an import replaces settings even with no save of the same name.
    if ((await ask(confirm, 1)) !== "import") {
      say("Nothing imported.");
      return;
    }
    say("Importing saves…");
    let done: Awaited<ReturnType<typeof restoreBackup>>;
    try {
      done = await restoreBackup(store, backup, importSetting, folder);
    } catch (e) {
      if (e instanceof ImportStopped) say(`Could not write a save. Check free space. ${importStoppedText(e)}`);
      else say(e instanceof SaveUnreadable ? unreadableText(e, gameTitle) : (e as Error).message);
      return;
    }
    const missing = haveGames ? "" : " Add your game files to play.";
    say(
      done.failed.length
        ? `Imported ${many(done.files, "file")} and ${many(done.settings, "setting")}. Could not import ${many(done.failed.length, "item")}. Check the backup and free space.`
        : `Imported ${many(done.files, "file")} and ${many(done.settings, "setting")}.${missing} ${names.join(", ")}`.trim(),
    );
  };
  input.addEventListener("change", () => work(importSaves));
}

/**
 * The saves folder row: Off, or the folder's name. Turning it on puts the store and the folder in
 * step at once (every save here goes there, and what is there comes in); turning it off asks first
 * and leaves the folder's files where they are.
 */
function folderChoice(
  folders: FolderBridge,
  folderName: () => string,
  part: (id: string) => HTMLElement,
  say: (text: string) => void,
  ownStore: KeyStore,
  setFolder: (f: SavesFolder | null) => void,
  work: (job: () => Promise<unknown>) => Promise<void>,
  busy: () => boolean,
): void {
  const note = part("folder-note");
  const show = () => {
    const name = folderName();
    note.textContent = name ? `On · ${name}` : "Off · Sync starts as soon as you choose a folder.";
  };
  show();
  (window as unknown as Record<string, unknown>).megadriveSavesFolder = async (result: string) => {
    show();
    if (result !== "ok" || !folderName()) {
      say(result === "cancel" ? "No folder chosen." : "That folder could not be used.");
      return;
    }
    const folder = bridgeFolder(folders);
    await work(async () => {
      setFolder(null);
      say("Syncing…");
      // An import whose putting back failed: half-imported saves must not reach the folder, which would
      // hold them as the newer ones. The sync then waits for the next start.
      const stopped = await recoverImport(ownStore, importSetting, null);
      if (stopped && (stopped.failed || stopped.left.length)) {
        await forgetSeen(ownStore).catch(() => {});
        setFolder(folder);
        return say(importStoppedText(stopped));
      }
      const undone = stopped ? `${importStoppedText(stopped)} ` : "";
      try {
        await forgetSeen(ownStore);
        const done = await syncFolder(ownStore, folder, localPlayed());
        say(`${undone}Synced with ${folderName()}: ${many(done.sent.length, "file")} sent, ${many(done.taken.length, "file")} received.`);
      } catch (error) {
        if (!(error instanceof SkippedSaves)) return say(`${undone}The folder could not be read or written. Choose another.`);
        say(undone + error.message);
      }
      setFolder(folder);
    });
  };
  part("folder").addEventListener("click", async () => {
    if (busy()) return;
    if (!folderName()) {
      say("Waiting for a folder…");
      folders.pickSavesFolder();
      return;
    }
    const confirm = dialogOf(`<form method="dialog"><h2>Stop syncing saves?</h2>
<p>Existing saves stay in the app and in ${esc(folderName())}.</p>
<ul><li><button class="psc-item" value="stop"><span class="t">Stop syncing</span></button></li>
<li><button class="psc-item" value=""><span class="t">Cancel</span></button></li></ul></form>`);
    if ((await ask(confirm, 1)) !== "stop") return;
    folders.forgetSavesFolder();
    setFolder(null);
    show();
    say("Sync off. Existing files kept.");
  });
}
