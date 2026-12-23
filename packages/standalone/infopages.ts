// The About page and the Saves page (export and import of every game's saves).

import { aboutHtml, aboutInfo } from "../player/menu.ts";
import { ALL_GAMES } from "../games/index.ts";
import type { KeyStore } from "./routes.ts";
import { type Backup, backupClashes, backupFileName, backupGames, makeBackup, readBackup, restoreBackup } from "./backup.ts";
import { PLAYED_KEY, mergePlayed } from "./timeplayed.ts";
import {
  bridgeFolder,
  folderBridge,
  forgetSeen,
  localPlayed,
  mirrorStore,
  SkippedSaves,
  syncFolder,
  withSavesFolder,
} from "./savesfolder.ts";
import type { FolderBridge, SavesFolder } from "./savesfolder.ts";
import { ask, dialogOf, esc, nav, setNavAgain } from "./nav.ts";
import type { NavMore } from "./nav.ts";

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

/** The Android app's save dialog for a saves file (MainActivity.Bridge.saveBackup), when the page is inside it. */
function backupBridge(): { saveBackup(name: string, text: string): void } | null {
  const app = (window as unknown as Record<string, { saveBackup?: unknown } | undefined>).megadriveApp;
  return app && typeof app.saveBackup === "function" ? (app as { saveBackup(name: string, text: string): void }) : null;
}

export function aboutPage(host: HTMLElement, haveGames: boolean): void {
  document.title = "About";
  const backHref = haveGames ? "/?choose=1" : "/?pick=1";
  const backLabel = haveGames ? "Back to the games" : "Add games";
  host.innerHTML = `<main class="psc-page"><h1>About</h1><div class="psc-about">${aboutHtml(aboutInfo())}</div>
<ul><li><a class="psc-item" href="${backHref}"><span class="t">${backLabel}</span></a></li></ul></main>`;
  const items = [...host.querySelectorAll<HTMLElement>(".psc-item")];
  const more: NavMore = { back: () => (location.href = backHref) };
  nav(items, 0, more);
  setNavAgain(() => nav(items, 0, more));
}

/**
 * Export and import of every game's saves (backup.ts). No game runs on this page, so nothing can
 * write over an import before the next game starts and reads it.
 */
export function savesPage(host: HTMLElement, ownStore: KeyStore, haveGames: boolean, folderAtStart: SavesFolder | null): void {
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
  // `ownStore` is the app's own store; with the folder on, every save written here also goes there.
  let store: KeyStore = withSavesFolder(ownStore, folderAtStart);
  const folderRow = folders
    ? `<li><button class="psc-item" data-id="folder"><span class="t">Keep saves in a folder too</span><span class="n" data-id="folder-note"></span></button></li>`
    : "";
  host.innerHTML = `<main class="psc-page"><h1>Saves: export and import</h1>
<p>One file holds every game's saves, save states, autosaves, panel records and settings (no ROMs). Export it before removing the app, or to move to another device.</p>
<input type="file" accept=".json,application/json" hidden data-id="file">
<ul><li><button class="psc-item" data-id="export"><span class="t">Export saves</span><span class="n">${bridge ? "Choose where the file goes." : "The file is downloaded."}</span></button></li>
<li><button class="psc-item" data-id="import"><span class="t">Import saves</span><span class="n">Choose a saves file. Saves it doesn't hold are kept.</span></button></li>
${folderRow}
<li><a class="psc-item" href="${haveGames ? "/?choose=1" : "/?pick=1"}"><span class="t">${haveGames ? "Back to the games" : "Add games"}</span></a></li></ul>
<p data-id="said" role="status"></p></main>`;
  const part = (id: string) => host.querySelector(`[data-id="${id}"]`) as HTMLElement;
  const said = part("said");
  const say = (text: string) => (said.textContent = text);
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

  // The Android app says how its save dialog ended: "ok", "cancel" or "fail" (MainActivity).
  (window as unknown as Record<string, unknown>).megadriveBackupSaved = (result: string) =>
    say(result === "ok" ? "Saves exported." : result === "cancel" ? "Nothing exported." : "Couldn't write the saves file.");

  if (folders) folderChoice(folders, folderName, part, say, ownStore, (s) => (store = s));

  part("export").addEventListener("click", async () => {
    say("Gathering the saves…");
    let backup: Backup;
    try {
      backup = await makeBackup(store, allSettings());
    } catch {
      return say("Could not read all saves and settings. No backup was made. Check storage and try again.");
    }
    const name = backupFileName();
    const text = JSON.stringify(backup);
    const count = many(Object.keys(backup.files).length, "file");
    const games = many(backupGames(backup).length, "game");
    if (bridge) {
      say(`${count} for ${games}: choose where the file goes.`);
      try {
        bridge.saveBackup(name, text);
      } catch {
        say("The app did not take the saves file.");
      }
      return;
    }
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    say(`Exported ${count} for ${games} as ${name}.`);
  });

  part("import").addEventListener("click", () => input.click());
  input.addEventListener("change", async () => {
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
    const replace = clashes ? `${clashes} of them replace saves of the same name on this device. ` : "";
    // Settings are taken from the file whether or not a save clashes: said, so it is no surprise.
    const settingsNote = Object.keys(backup.settings).length
      ? "Settings here are replaced by the file's. Time played keeps the larger total. "
      : "";
    const confirm = dialogOf(`<form method="dialog"><h2>Import these saves?</h2>
<p>Made ${esc(made)}: ${count} for ${esc(names.join(", ") || "no game")}, and ${many(Object.keys(backup.settings).length, "setting")}. ${esc(replace)}${settingsNote}Everything else here is kept.</p>
<ul><li><button class="psc-item" value="import"><span class="t">Import</span></button></li>
<li><button class="psc-item" value=""><span class="t">Cancel</span></button></li></ul></form>`);
    // Always start on Cancel: an import replaces settings even with no save of the same name.
    if ((await ask(confirm, 1)) !== "import") {
      say("Nothing imported.");
      return;
    }
    say("Importing…");
    const done = await restoreBackup(store, backup, (k, v) =>
      localStorage.setItem(k, k === PLAYED_KEY ? mergePlayed(localStorage.getItem(k), v) : v),
    );
    const missing = haveGames ? "" : " Now add the games' ROM files: their saves are waiting.";
    say(
      done.failed.length
        ? `Imported ${many(done.files, "file")} and ${many(done.settings, "setting")}; ${done.failed.length} could not be written (the device may be full).`
        : `Imported ${many(done.files, "file")} and ${many(done.settings, "setting")} for ${names.join(", ") || "no game"}.${missing}`,
    );
  });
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
  setStore: (s: KeyStore) => void,
): void {
  const note = part("folder-note");
  const show = () => {
    const name = folderName();
    note.textContent = name
      ? `On: ${name}. A sync app can keep it matched with the PC program's Saves folder.`
      : "Off. Choose a folder to sync with the PC program's Saves folder (with Syncthing, say).";
  };
  show();
  (window as unknown as Record<string, unknown>).megadriveSavesFolder = async (result: string) => {
    show();
    if (result !== "ok" || !folderName()) {
      say(result === "cancel" ? "No folder chosen." : "That folder could not be used.");
      return;
    }
    const folder = bridgeFolder(folders);
    setStore(ownStore);
    say("Syncing…");
    try {
      await forgetSeen(ownStore);
      const done = await syncFolder(ownStore, folder, localPlayed());
      say(`Synced with ${folderName()}: ${many(done.sent.length, "file")} sent, ${many(done.taken.length, "file")} received.`);
    } catch (error) {
      if (!(error instanceof SkippedSaves)) return say("The folder could not be read or written. Choose another.");
      say(error.message);
    }
    setStore(mirrorStore(ownStore, folder));
  };
  part("folder").addEventListener("click", async () => {
    if (!folderName()) {
      say("Choose the folder.");
      folders.pickSavesFolder();
      return;
    }
    const confirm = dialogOf(`<form method="dialog"><h2>Stop keeping saves in the folder?</h2>
<p>The files already in ${esc(folderName())} stay where they are. Saves here are kept.</p>
<ul><li><button class="psc-item" value="stop"><span class="t">Stop</span></button></li>
<li><button class="psc-item" value=""><span class="t">Cancel</span></button></li></ul></form>`);
    if ((await ask(confirm, 1)) !== "stop") return;
    folders.forgetSavesFolder();
    setStore(ownStore);
    show();
    say("Saves are no longer kept in the folder.");
  });
}
