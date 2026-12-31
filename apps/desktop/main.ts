// The PC program: one window around the no-server page. The page is loaded through
// app:// from the build folder beside this file. The page has no Node access.
import { readFile, realpath, stat } from "node:fs/promises";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, extname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  app,
  BrowserWindow,
  Menu,
  dialog,
  ipcMain,
  protocol,
  screen,
  session,
  shell,
  webContents,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type BrowserWindowConstructorOptions,
  type WebContents,
} from "electron";
import { CFG_NAME, CHROMIUM_FOLDER, FOLDER_KEYS, portableDir } from "./cfg.ts";
import type { FolderKey } from "./cfg.ts";
import { storeFor, readRomFile, listRomFiles, safeBytes, safeKey, STORE_BYTES_MAX } from "./files.ts";
import { LaunchStaging, pickLaunchArg, serveLaunch } from "./launch.ts";
import { copyOlder, declineOlder, DECK_FOLDER, finishBringing, isWaiting, olderToOffer } from "./older.ts";
import { askView, copyingView, doneView, failedView, OLDER_PAGE, showView, stuckView, type OlderView } from "./olderpage.ts";
import { IncompleteFolderCopy, isEmpty, NOT_WRITABLE, PageStore, tryOpenPortable } from "./portable.ts";
import type { Portable } from "./portable.ts";
import {
  APP_ORIGIN,
  APP_TITLE,
  allowFullscreen,
  trustedSender,
  CONTENT_SECURITY_POLICY,
  DECK_SIZE,
  deckWindowAsked,
  fileInside,
  onSteamDeck,
  onWayland,
  handheldPage,
  onSomeScreen,
  PANEL_SIZE,
  panelPlace,
  panelWindowAllowed,
  staysInApp,
} from "./guard.ts";

const here = fileURLToPath(new URL(".", import.meta.url));
const wwwRoot = resolve(here, "www");
// Windows can supply an 8.3 path while realpath returns the long name of the same directory.
let wwwReal: string | undefined;
const preloadPath = resolve(here, "preload.js");
const boundsFile = () => join(portable.dirs.settings, "window.json");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
};

app.setName(APP_TITLE);
if (
  app.isPackaged &&
  ["no-sandbox", "disable-web-security", "remote-debugging-port", "remote-debugging-pipe"].some((flag) => app.commandLine.hasSwitch(flag))
) {
  dialog.showErrorBox(APP_TITLE, "Remove sandbox, web security or remote debugging overrides before starting the player.");
  process.exit(1);
}
// The Deck test window (`--deck`): a page of exactly the Deck's 1280x800 real pixels at any Windows
// scaling, marked as a handheld. Chromium's own switch makes one window unit one real pixel; sizing
// cannot, since 1280 / 1.5 is no whole number. It keeps its own profile, as the Deck has its own
// storage: the handheld's starting settings and its saves never reach the normal window's.
const deck = deckWindowAsked(process.argv);
if (deck) app.commandLine.appendSwitch("force-device-scale-factor", "1");
// A handheld's page: the Deck test window, or the program started by Steam on a real Deck. Only the
// test window is held at 1280x800 and kept in its own profile; on the Deck the screen is that size.
const handheld = deck || onSteamDeck(process.env);
// The portable folder: mdcompanion.cfg and the folders it names (ROMs, Saves, Settings). It is the
// folder the program was started from; `npm run desktop` names a development one (--portable-dir=),
// and DESKTOP_USER_DATA a scratch one for a check. Nothing is read from anywhere else on the computer,
// but for an older folder beside a new one (older.ts).
const override = process.env.DESKTOP_USER_DATA || null;
const devDir = process.argv.find((arg) => arg.startsWith("--portable-dir="))?.slice("--portable-dir=".length) || null;
const started = portableDir(process.execPath);
const base = override ?? devDir ?? (deck ? join(started, DECK_FOLDER) : started);
const firstStart = !existsSync(join(base, CFG_NAME));
function open(): Portable {
  const opened = tryOpenPortable(base, romFolderArg());
  if (opened) return opened;
  // Shown as a box on Windows before the program is ready (on Linux it goes to the terminal), then nothing else starts.
  dialog.showErrorBox(APP_TITLE, NOT_WRITABLE);
  process.exit(1);
}
let portable = open();
const notes = [...portable.notes];
// Chromium's own working files go in one plainly named folder in Settings, with no disk caches.
app.setPath("userData", join(portable.dirs.settings, CHROMIUM_FOLDER));
app.commandLine.appendSwitch("disable-http-cache");
app.commandLine.appendSwitch("disable-gpu-shader-disk-cache");
const readPageStore = () =>
  new PageStore(portable, () =>
    dialog.showErrorBox(
      APP_TITLE,
      "Could not read or save settings or play time. Check settings.json, records.json, free space and folder access.",
    ),
  );
let pageStore = readPageStore();
// One copy per profile: a second would write its older saves over the first one's.
if (!app.requestSingleInstanceLock()) app.exit(0);
const launch = new LaunchStaging();
const initialArg = pickLaunchArg(process.argv, { defaultApp: Boolean(process.defaultApp), cwd: process.cwd() });
let pendingLaunch = initialArg !== null ? launch.stageFile(initialArg) : null;
let mainWin: BrowserWindow | null = null;
// False while an older folder's saves are offered or moved in: nothing may be written over them then.
let settled = true;
app.on("second-instance", (_event, argv, workingDirectory) => {
  const arg = pickLaunchArg(argv, { defaultApp: Boolean(process.defaultApp), cwd: workingDirectory });
  const staged = arg !== null ? launch.stageFile(arg) : null;
  if (!mainWin || mainWin.isDestroyed()) {
    if (staged) pendingLaunch = staged;
    return;
  }
  if (staged) void saveNow(mainWin).then(() => mainWin?.loadURL(launch.url(staged.id)));
  if (mainWin.isMinimized()) mainWin.restore();
  mainWin.focus();
});
protocol.registerSchemesAsPrivileged([
  {
    scheme: "app",
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
]);

interface SavedBounds {
  /** Left out when the saved place is on no screen now: the window is centred. */
  x?: number;
  y?: number;
  width: number;
  height: number;
  fullscreen?: boolean;
}

function readBounds(): SavedBounds | null {
  try {
    const data = JSON.parse(readFileSync(boundsFile(), "utf8")) as SavedBounds;
    if (!Number.isFinite(data.width) || !Number.isFinite(data.height)) return null;
    if (data.width < 320 || data.height < 240) return null;
    if (!Number.isFinite(data.x) || !Number.isFinite(data.y)) return null;
    // A monitor unplugged since: the place is dropped (the window is centred), the size kept.
    const work = screen.getAllDisplays().map((d) => d.workArea);
    return onSomeScreen({ x: data.x!, y: data.y!, width: data.width, height: data.height }, work)
      ? data
      : { width: data.width, height: data.height, fullscreen: data.fullscreen };
  } catch {
    return null;
  }
}

function writeBounds(win: BrowserWindow): void {
  if (win.isDestroyed()) return;
  // The place it has when not minimised, maximised or full screen.
  const b = win.getNormalBounds();
  const data: SavedBounds = { x: b.x, y: b.y, width: b.width, height: b.height, fullscreen: win.isFullScreen() };
  try {
    mkdirSync(portable.dirs.settings, { recursive: true });
    writeFileSync(boundsFile(), JSON.stringify(data));
  } catch {
    // A failed write only means the next open uses the default size.
  }
}

function webPreferences(): BrowserWindowConstructorOptions["webPreferences"] {
  return {
    preload: preloadPath,
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    webSecurity: true,
    backgroundThrottling: false,
    spellcheck: false,
  };
}

function windowOptions(extra: BrowserWindowConstructorOptions = {}): BrowserWindowConstructorOptions {
  return {
    title: APP_TITLE,
    autoHideMenuBar: true,
    backgroundColor: "#000000",
    show: true,
    webPreferences: webPreferences(),
    ...extra,
  };
}

const owned = new WeakSet<WebContents>();

function lock(contents: WebContents): void {
  contents.on("will-frame-navigate", (event) => {
    if (!event.isMainFrame || !staysInApp(event.url)) event.preventDefault();
  });
  contents.on("did-create-window", (child, details) => {
    if (contents === mainWin?.webContents && panelWindowAllowed(details.url)) owned.add(child.webContents);
  });
  contents.on("will-navigate", (event, url) => {
    if (!staysInApp(url)) event.preventDefault();
  });
  contents.on("will-redirect", (event, url) => {
    if (!staysInApp(url)) event.preventDefault();
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (handheld || contents !== mainWin?.webContents || !staysInApp(contents.getURL()) || !panelWindowAllowed(url))
      return { action: "deny" };
    return { action: "allow", overrideBrowserWindowOptions: windowOptions(placeForPanels()) };
  });
  contents.on("did-finish-load", () => {
    if (!panelWindowAllowed(contents.getURL())) return;
    const game = BrowserWindow.getAllWindows().find((win) => win.webContents !== contents);
    game?.focus();
  });
  contents.on("before-input-event", (event, input) => {
    if (deck || input.type !== "keyDown" || input.key !== "F11") return;
    const win = BrowserWindow.fromWebContents(contents);
    if (!win) return;
    win.setFullScreen(!win.isFullScreen());
    event.preventDefault();
  });
}

function notFound(): Response {
  return new Response("not found", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Content-Security-Policy": CONTENT_SECURITY_POLICY },
  });
}

async function serve(request: Request): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("method not allowed", {
      status: 405,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Content-Security-Policy": CONTENT_SECURITY_POLICY },
    });
  }
  const staged = serveLaunch(request, launch);
  if (staged) return staged;
  const file = fileInside(wwwRoot, request.url);
  if (!file) return notFound();
  let real: string;
  try {
    real = await realpath(file);
    wwwReal ??= await realpath(wwwRoot);
  } catch {
    return notFound();
  }
  const back = relative(wwwReal, real);
  if (back.startsWith("..") || isAbsolute(back)) return notFound();
  try {
    const info = await stat(real);
    if (!info.isFile()) return notFound();
    const bytes = request.method === "HEAD" ? null : await readFile(real);
    // A handheld's page carries the handheld mark (the file on disk is not changed).
    const marked = handheld && bytes && basename(real) === "index.html" ? handheldPage(bytes.toString("utf8")) : null;
    const body = marked ?? bytes;
    const type = MIME[extname(real).toLowerCase()] ?? "application/octet-stream";
    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": type,
        "Content-Security-Policy": CONTENT_SECURITY_POLICY,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return notFound();
  }
}

function romFolderArg(): string | null {
  const hit = process.argv.find((arg) => arg.startsWith("--rom-folder="));
  if (!hit) return null;
  const folder = hit.slice("--rom-folder=".length);
  return folder.length > 0 ? folder : null;
}

function placeForPanels(): BrowserWindowConstructorOptions {
  const game = BrowserWindow.getAllWindows()[0];
  if (!game) return {};
  // An ordinary window there: the player drags it to the other screen, and F11 fills that screen.
  if (onWayland(process.platform, process.env.XDG_SESSION_TYPE, app.commandLine.getSwitchValue("ozone-platform"))) return { ...PANEL_SIZE };
  const displays = screen
    .getAllDisplays()
    .map((d) => ({ id: d.id, x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height }));
  const on = screen.getDisplayMatching(game.getBounds());
  const b = game.getBounds();
  return panelPlace(displays, on.id, { x: b.x, y: b.y, width: b.width, height: b.height });
}

/** The page writes what it still holds (a save of the last two seconds, the Exit state): asked before it goes, two seconds at most. */
async function saveNow(win: BrowserWindow): Promise<void> {
  const page = win.webContents;
  if (page.isLoadingMainFrame() || !staysInApp(page.getURL())) return;
  const done = page.executeJavaScript("window.megadriveSaveNow?.()").catch(() => undefined);
  await Promise.race([done, new Promise((go) => setTimeout(go, 2000))]);
}

// True from the change to a Saves folder with saves of its own until the page has loaded again:
// nothing the old page still writes may go over them.
let outdated = false;

function allowed(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  const source = event.sender;
  return !source.isDestroyed() && trustedSender(owned.has(source), source.mainFrame, event.senderFrame);
}

function onDesktop(channel: string, run: (event: IpcMainEvent, ...args: unknown[]) => void) {
  ipcMain.on(channel, (event, ...args: unknown[]) => {
    if (!allowed(event)) {
      event.returnValue = null;
      return;
    }
    run(event, ...args);
  });
}

function handleDesktop(channel: string, run: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown) {
  ipcMain.handle(channel, (event, ...args: unknown[]) => {
    if (!allowed(event)) throw new Error("Untrusted application page");
    return run(event, ...args);
  });
}

function wireBridge(): void {
  const current = () => portable.dirs.roms;
  const folders = () => ({ ...portable.dirs, cfg: portable.cfgFile });
  onDesktop("desktop:folders", (event) => {
    event.returnValue = folders();
  });
  onDesktop("desktop:notes", (event) => {
    event.returnValue = notes.splice(0);
  });
  handleDesktop("desktop:open-cfg", () => shell.openPath(portable.cfgFile));
  // Another folder for ROMs, Saves or Settings: its files are copied across when it holds none
  // (the old folder keeps its own), and the cfg's line is changed. Chromium moves at the next start.
  handleDesktop("desktop:change-folder", async (_event, key: unknown) => {
    if (!FOLDER_KEYS.includes(key as FolderKey)) return null;
    const k = key as FolderKey;
    const picked = await dialog.showOpenDialog({ properties: ["openDirectory", "createDirectory"], title: APP_TITLE });
    const dir = picked.filePaths[0];
    if (picked.canceled || !dir || !allowed(_event)) return null;
    try {
      if (k === "saves" && relative(portable.dirs.saves, dir) === "") return null;
      const others = k === "saves" && !isEmpty(dir);
      if (others) {
        const answer = await dialog.showMessageBox({
          type: "question",
          title: APP_TITLE,
          message: "Use the saves in this folder?",
          detail:
            "This closes the current game. Cancel to save first. The folder already contains files, so your current saves stay in the old folder. Nothing is copied.",
          buttons: ["Use this folder", "Cancel"],
          defaultId: 1,
          cancelId: 1,
        });
        if (answer.response !== 0 || !allowed(_event)) return null;
      }
      if (k === "saves" && mainWin) await saveNow(mainWin);
      const change = pageStore.changeFolder(k, dir);
      if (!change) return null;
      portable = change.portable;
      if (others) {
        outdated = true;
        void mainWin?.loadURL(`${APP_ORIGIN}/`);
      }
      return { folders: folders(), copied: change.copied };
    } catch (error) {
      dialog.showErrorBox(
        APP_TITLE,
        error instanceof IncompleteFolderCopy
          ? error.message
          : "Could not change folders. Check free space and access to mdcompanion.cfg. If copying stopped, retry with another empty folder.",
      );
      return null;
    }
  });
  onDesktop("desktop:page-storage", (event) => {
    if (event.sender === mainWin?.webContents) outdated = false;
    // Only the first window copies the browser's storage in; a later one must not bring old values back.
    event.returnValue = { values: { ...portable.cfg.defaults, ...pageStore.all() }, fresh: pageStore.fresh };
    pageStore.fresh = false;
  });
  onDesktop("desktop:page-storage-set", (event, key: unknown, value: unknown) => {
    if (outdated || typeof key !== "string" || key.length > 200 || (value !== null && typeof value !== "string")) return;
    if (typeof value === "string" && value.length > STORE_BYTES_MAX) return;
    pageStore.set(key, value);
    for (const other of webContents.getAllWebContents())
      if (other !== event.sender && owned.has(other) && staysInApp(other.getURL())) other.send("desktop:page-storage-changed", key, value);
  });
  onDesktop("desktop:page-storage-import", (_event, all: unknown) => {
    if (typeof all !== "object" || all === null) return;
    for (const [k, v] of Object.entries(all)) if (typeof v === "string") pageStore.set(k, v);
    pageStore.flush();
  });
  handleDesktop("desktop:list-roms", () => {
    const dir = current();
    if (!dir) return [];
    try {
      return listRomFiles(dir);
    } catch {
      return [];
    }
  });
  // One file played once, as a frontend launch: nothing is added to the list and its path is not kept.
  handleDesktop("desktop:open-file", async (event) => {
    const picked = await dialog.showOpenDialog({
      properties: ["openFile", "dontAddToRecent"],
      title: APP_TITLE,
      filters: [{ name: "Game files", extensions: ["md", "gen", "bin", "smd", "sgd", "68k", "zip", "7z"] }],
    });
    const file = picked.filePaths[0];
    if (picked.canceled || !file || !allowed(event)) return false;
    const staged = launch.stageFile(file);
    void event.sender.loadURL(launch.url(staged.id));
    return true;
  });
  handleDesktop("desktop:read-rom", (_event, name: unknown) => {
    const dir = current();
    return dir ? readRomFile(dir, name) : null;
  });
  handleDesktop("desktop:store-get", (_event, key: unknown) => {
    const safe = safeKey(key);
    return safe ? storeFor(safe, portable.dirs).get(safe) : null;
  });
  handleDesktop("desktop:store-set", (_event, key: unknown, bytes: unknown, savedAt: unknown) => {
    const safe = safeKey(key);
    const body = safeBytes(bytes, STORE_BYTES_MAX);
    if (outdated || !safe || !body) return false;
    try {
      storeFor(safe, portable.dirs).set(
        safe,
        body,
        typeof savedAt === "number" && Number.isFinite(savedAt) && savedAt > 0 ? savedAt : undefined,
      );
      return true;
    } catch {
      return false;
    }
  });
  handleDesktop("desktop:store-delete", (_event, key: unknown) => {
    const safe = safeKey(key);
    if (outdated || !safe) return false;
    storeFor(safe, portable.dirs).delete(safe);
    return true;
  });
  handleDesktop("desktop:store-keys", (_event, prefix: unknown) => {
    if (typeof prefix !== "string" || prefix.includes("..") || prefix.includes("\\")) return [];
    return storeFor(prefix, portable.dirs).keys(prefix);
  });
  onDesktop("desktop:version", (event) => {
    event.returnValue = app.getVersion();
  });
  // For the test report: Steam's SteamDeck variable as the program got it (null when not set).
  onDesktop("desktop:steam-deck", (event) => {
    event.returnValue = process.env.SteamDeck ?? null;
  });
  handleDesktop("desktop:quit", () => {
    for (const win of BrowserWindow.getAllWindows()) win.close();
  });
}

/**
 * An older MD Companion folder beside a new one: its saves are offered before anything else starts.
 * The window has no bridge, and its answer comes back as a button's number. Closed without an answer,
 * the program ends and asks again at the next start. Returns the window, closed once the game window is there.
 */
async function bringOlderSaves(): Promise<BrowserWindow | null> {
  // The development window, a scratch folder and the Deck test window start as they are.
  if (override || devDir || deck) return null;
  const older = isWaiting(base) ? null : olderToOffer(portable, firstStart);
  if (!older && !isWaiting(base)) return null;
  settled = false;
  const win = new BrowserWindow(
    windowOptions({ ...DECK_SIZE, useContentSize: true, show: false, webPreferences: { ...webPreferences(), preload: undefined } }),
  );
  win.once("ready-to-show", () => win.show());
  await win.loadURL(OLDER_PAGE);
  // A window closed here never answers: the program is on its way out.
  const show = (view: OlderView): Promise<number> =>
    win.isDestroyed() ? new Promise(() => {}) : win.webContents.executeJavaScript(showView(view)).catch(() => new Promise(() => {}));
  let done: OlderView | null = null;
  if (older) {
    let view = askView(older);
    for (;;) {
      if ((await show(view)) === 1) {
        portable = declineOlder(portable);
        notes.push("To use older saves later, close MD Companion and unpack this version over the older folder.");
        settled = true;
        return win;
      }
      try {
        void show(copyingView(0, 0));
        done = doneView(older, await copyOlder(portable, older, (at, all) => void show(copyingView(at, all))));
        break;
      } catch (error) {
        view = failedView(error);
      }
    }
  }
  // From here the copy counts. Until all of it is in place nothing else starts, now or at the next start.
  for (;;) {
    try {
      finishBringing(base);
      break;
    } catch {
      await show(stuckView());
    }
  }
  portable = open();
  pageStore = readPageStore();
  settled = true;
  if (done) await show(done);
  // A Settings folder of the player's own holds the lock that keeps a second copy out: start again under it.
  if (relative(join(portable.dirs.settings, CHROMIUM_FOLDER), app.getPath("userData")) !== "") {
    app.relaunch();
    app.exit(0);
  }
  return win;
}

app.on("web-contents-created", (_event, contents) => lock(contents));

app.whenReady().then(async () => {
  // Disabling spelling alone still lets Chromium fetch a dictionary on first launch.
  session.defaultSession.setSpellCheckerLanguages([]);
  wireBridge();
  Menu.setApplicationMenu(null);
  session.defaultSession.setPermissionCheckHandler(
    (contents, permission, origin, details) =>
      !!contents &&
      owned.has(contents) &&
      staysInApp(origin) &&
      allowFullscreen(permission, deck, details.isMainFrame, details.requestingUrl),
  );
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    callback(owned.has(contents) && allowFullscreen(permission, deck, details.isMainFrame, details.requestingUrl));
  });
  // A saves file or a test report: the page hears how its save dialog ended, as in the Android app.
  session.defaultSession.on("will-download", (_event, item, contents) => {
    const name = item.getFilename();
    const answer = name.endsWith(".txt") ? "megadriveReportSaved" : name.endsWith(".json") ? "megadriveBackupSaved" : null;
    if (!answer) return;
    item.once("done", (_done, state) => {
      const said = state === "completed" ? "ok" : state === "cancelled" ? "cancel" : "fail";
      if (!contents.isDestroyed()) void contents.executeJavaScript(`window.${answer}?.("${said}")`).catch(() => undefined);
    });
  });
  protocol.handle("app", (request) => serve(request).catch(() => notFound()));
  if (!existsSync(join(wwwRoot, "index.html"))) console.error("The page build is missing.");

  const asked = await bringOlderSaves();
  // The test window has a fixed size and remembers no place (the normal window's stays as it was).
  const saved = deck ? null : readBounds();
  const win = new BrowserWindow(
    windowOptions({
      // A saved size is the whole window's (getNormalBounds); the first start's 1280x800 is the page's.
      width: saved?.width ?? DECK_SIZE.width,
      height: saved?.height ?? DECK_SIZE.height,
      useContentSize: !saved,
      x: saved?.x,
      y: saved?.y,
      show: false,
      ...(deck ? { resizable: false, maximizable: false, fullscreenable: false } : {}),
    }),
  );
  mainWin = win;
  owned.add(win.webContents);
  asked?.destroy();
  win.on("closed", () => {
    if (mainWin === win) mainWin = null;
  });
  let written = false;
  win.on("close", (event) => {
    if (written) return;
    event.preventDefault();
    void saveNow(win).then(() => {
      written = true;
      if (!win.isDestroyed()) win.close();
    });
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(() => writeBounds(win), 200);
  };
  if (!deck) {
    win.on("resize", later);
    win.on("move", later);
    win.on("close", () => {
      clearTimeout(timer);
      writeBounds(win);
    });
  }
  win.once("ready-to-show", () => {
    if (saved?.fullscreen) win.setFullScreen(true);
    win.show();
  });
  const first = pendingLaunch;
  pendingLaunch = null;
  void win.loadURL(first ? launch.url(first.id) : `${APP_ORIGIN}/`);
});

app.on("window-all-closed", () => app.quit());
app.on("will-quit", () => {
  if (settled) pageStore.flush();
});
