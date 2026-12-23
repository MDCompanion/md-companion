// The start of the player with no server. Browser only.
//
// It does what the Node server does for the page: keeps the player's ROM files (picked once, a
// copy kept in the page's own storage), shows the chooser or the ROM picker, and answers the
// player's requests for the ROM and its saves from that storage (routes.ts): the player is given
// that as its transport. The player itself (packages/player/player.ts) is the same file.
//
// <html data-defaults="handheld"> (written by cli/build.ts --handheld) gives a handheld's starting
// settings where the player has chosen none (library.ts, HANDHELD_DEFAULTS).
//
// Companion panels with no server: a game with page panels
// (KnownGame.pagePanels) gets a page host here, fed by the player's own companion snapshots, which
// draws the Companion column beside the game and posts the views on the panel channel; `/?panel=1`
// is the panel page that listens to it (panelfeed.ts).
//
// Inside the Android app (android.ts), the menu has Display > Second screen > Panels: On the
// second screen: the app then shows the panel page on a second screen of the device, in a WebView
// of the same origin.
//
// Every game page, with panels or without, also has a GameRemote
// (remote.ts): its state slots, pause and Tweaks posted on the same channel under a session of
// its own, and the panel page's commands obeyed through the player's own paths.

import { mountPlayer } from "../player/player.ts";
import type { Transport } from "../player/player.ts";
import { quitAction } from "../player/menu.ts";
import { controllerFirst, touchOffered } from "../player/touch.ts";
import { debugAddress } from "../player/autosave.ts";
import { PLAYED_KEY, countPlayTime, formatPlayed, parsePlayed } from "./timeplayed.ts";
import { ALL_GAMES, GAMES } from "../games/index.ts";
import {
  copyLabel,
  inChooserOrder,
  knownFor,
  pageFor,
  removeGame,
  romKeyFor,
  seedDefaults,
  storagePrefix,
  storedGames,
  tagFor,
} from "./library.ts";
import type { StoredGame } from "./library.ts";
import { openStore } from "./idb.ts";
import { gameKeys, localPlayed, savesFolderOn, SkippedSaves, syncFolder, withSavesFolder } from "./savesfolder.ts";
import type { SavesFolder } from "./savesfolder.ts";
import { MemoryStore, answer, companionStore, isRoute, tellingStore } from "./routes.ts";
import type { KeyStore, PanelFeed } from "./routes.ts";
import type { KnownGame } from "../games/index.ts";
import type { PageObserver, PagePanels, PanelStore } from "../companion-kit/src/pagepanels.ts";
import { quickMm } from "../companion-kit/src/pagepanels.ts";
import { PageHost } from "./pagehost.ts";
import { openPanelChannel } from "./panelchannel.ts";
import type { PanelChannel, PanelMessage, ViewsMessage } from "./panelchannel.ts";
import { choosePlaces, isDocked, layoutRects, layoutsFor, screenShape } from "../player/layouts.ts";
import type { LayoutId, ScreenShape } from "../player/layouts.ts";
import type { PageLayout } from "../player/types.ts";
import { pageLayout } from "./pagelayout.ts";
import type { LayoutStore } from "./pagelayout.ts";
import { isHandheld } from "../player/windows.ts";
import { PanelSurface, cycle, screenMm } from "./panelpage.ts";
import type { PanelLetters } from "./panelpage.ts";
import { mountPanelPage } from "./panelfeed.ts";
import { mountOverLayer, layerSettings } from "./overlayer.ts";
import { BESIDE_KEY, BESIDE_SETTING, consolePicture, MARGIN_KEY, MARGIN_SETTING, marginChoice, mountMargin } from "./margin.ts";
import { GameRemote, REMOTE_LOOK_MS, isSlotKey, keptSlots, newSession, watchedStore } from "./remote.ts";
import {
  SECOND_SCREEN_SETTING,
  androidApp,
  firstOpen,
  firstSquares,
  firstSquaresNote,
  panelsElsewhere,
  secondDisplay,
  secondScreenSettings,
  refreshRateSettings,
  singleTriggerDevice,
} from "./android.ts";
import { copyOnce, desktopApi, folderRoms } from "./desktop.ts";
import { androidRoms } from "./androidroms.ts";
import { picker } from "./picker.ts";
import { aboutPage, savesPage } from "./infopages.ts";
import { fetchLaunch, launchErrorMessage, launchToken, prepareLaunch, withLaunchedRom } from "./launch.ts";
import { ask, dialogOf, esc, nav, setNavAgain } from "./nav.ts";
import type { NavMore } from "./nav.ts";

const STYLE = `
  :root { color-scheme: dark; }
  html, body { height: 100%; margin: 0; background: #000; overflow: hidden; }
  body { display: flex; flex-direction: column; }
  #game { flex: 1; min-height: 0; display: flex; }
  .psc-page { margin: auto; min-width: min(22em, 90vw); max-width: 90vw; color: #ddd; font: 18px/1.4 system-ui, sans-serif; overflow: auto; max-height: 100vh; box-sizing: border-box; padding: 1em 0; }
  .psc-page h1 { font-size: 1.1em; font-weight: 600; color: #aaa; margin: 0 0 .8em; }
  .psc-page ul { list-style: none; margin: 0; padding: 0; }
  .psc-item { display: flex; flex-direction: column; width: 100%; box-sizing: border-box; padding: .7em 1em; margin: .3em 0; border-radius: 6px; color: inherit; font: inherit; text-align: left; text-decoration: none; border: 2px solid #333; background: #111; cursor: pointer; }
  .psc-item.sel, .psc-item:hover, .psc-item:focus { border-color: #6af; background: #182030; outline: none; }
  .psc-item .t { font-size: 1.15em; color: #fff; }
  .psc-item .n { font-size: .8em; color: #999; }
  .psc-item .g { font-size: .6em; color: #9cf; border: 1px solid #357; border-radius: 4px; padding: 0 .4em; margin-left: .4em; vertical-align: middle; white-space: nowrap; }
  .psc-page li.line { margin: .4em 0; }
  .psc-page li.line .psc-item { padding: .4em 1em; }
  .psc-page p { color: #888; font-size: .8em; margin-top: 1.2em; }
  .psc-page .psc-about p { color: #ddd; font-size: .95em; margin: .45em 0; }
  .psc-page .bad { color: #e99; }
  .psc-page .good { color: #9e9; }
  .psc-page [hidden] { display: none !important; }
  body.psc-companion { flex-direction: row; }
  body.psc-companion #game { min-width: 0; }
  #psc-companion { flex: none; width: clamp(280px, 28vw, 520px); min-height: 0; border-left: 1px solid #262c3a; background: #141821; }
  #psc-companion .psc-place { flex: none; min-height: 0; overflow: hidden; }
  #psc-companion .psc-pinned { box-sizing: border-box; border-bottom: 1px solid #262c3a; }
  #psc-companion .psc-tabs { flex: 1 1 0; }
  body.sf-gameonly #psc-companion { display: none; }
  body.psc-companion.psc-left #psc-companion { order: -1; }
  /* A long press opens the game's menu, not the system's text selection or link menu. */
  .psc-page .psc-item { -webkit-touch-callout: none; user-select: none; }
  /* The game's menu, the confirmation and an archive's list: native dialogs, fully on screen at 833x469. */
  .psc-dialog { box-sizing: border-box; max-width: min(36em, calc(100vw - 1em)); max-height: calc(100vh - 1em); padding: .8em 1em; border: 2px solid #357; border-radius: 8px; background: #111; color: #ddd; font: 16px/1.35 system-ui, sans-serif; }
  .psc-dialog::backdrop { background: rgba(0, 0, 0, .7); }
  .psc-dialog form { display: flex; flex-direction: column; max-height: calc(100vh - 3em); }
  .psc-dialog h2 { font-size: 1em; font-weight: 600; color: #fff; margin: 0 0 .5em; }
  .psc-dialog p { font-size: .85em; color: #bbb; margin: 0 0 .5em; }
  .psc-dialog ul { list-style: none; margin: 0; padding: 0; }
  .psc-dialog .psc-scroll { overflow: auto; min-height: 0; flex: 1; }
  .psc-dialog .psc-item { display: block; width: 100%; box-sizing: border-box; padding: .35em .7em; margin: .2em 0; border-radius: 6px; color: inherit; font: inherit; text-align: left; border: 2px solid #333; background: #181818; cursor: pointer; -webkit-touch-callout: none; user-select: none; }
  .psc-dialog .psc-item.sel, .psc-dialog .psc-item:hover, .psc-dialog .psc-item:focus { border-color: #6af; background: #182030; outline: none; }
  .psc-dialog .psc-check .t { color: #fff; }
  .psc-dialog .psc-check .n { font-size: .8em; color: #9cf; }
  .psc-dialog .psc-buttons { display: flex; gap: .5em; margin-top: .4em; }
  .psc-dialog .psc-buttons .psc-item { flex: 1; text-align: center; }
  /* The ROM folder's list: wide enough for long file names, its rows scroll between the box and the buttons. */
  .psc-dialog:has(.psc-folder) { width: min(52em, calc(100vw - 1em)); max-width: none; }
  .psc-dialog .psc-folder { height: calc(100vh - 3em); }
  .psc-dialog .psc-folder input[type="search"] { cursor: text; }
  .psc-dialog .psc-folder .g { font-size: .7em; color: #9cf; border: 1px solid #357; border-radius: 4px; padding: 0 .4em; white-space: nowrap; }
  .psc-dialog .psc-folder .n { font-size: .8em; color: #999; }
  .psc-dialog .psc-folder li.line { font-size: .85em; color: #bbb; margin: .4em 0; }
`;

/** What the ROM picker says when the page's storage could not be opened. */
const NOT_KEPT = "Can't store games or saves here. Allow this page to store data (a private window can't), then open it again.";

/** Where the last game played is remembered, so the list starts on it. */
const LAST_KEY = "psc.lastGame";

/** The page's storage for Display > Layout's choices (pagelayout.ts); nothing is kept where storage is refused. */
const localLayoutStore: LayoutStore = {
  get: (key) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch {
      // nothing kept: the defaults apply
    }
  },
  forget: (key) => {
    try {
      localStorage.removeItem(key);
    } catch {
      // nothing was kept
    }
  },
};

function remember(key: string, value?: string): string | null {
  try {
    if (value !== undefined) localStorage.setItem(key, value);
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Where the chooser's games live. */
interface ListPlace {
  store: KeyStore;
  /** True with a ROM folder (the PC program, the Android app): a game's ROM is the player's own file, not a copy kept by the app. */
  folder: boolean;
}

function chooser(host: HTMLElement, games: StoredGame[], place: ListPlace): void {
  document.title = "Choose a game";
  const quit = quitAction();
  const played = parsePlayed(remember(PLAYED_KEY));
  host.innerHTML = `<main class="psc-page"><h1>Choose a game</h1>
<p>${listHelp()}</p><ul>${games
    .map((g) => {
      const tag = tagFor(g);
      const note = g.copies?.[0]?.note ?? g.note;
      const time = formatPlayed(played[g.id]);
      return `<li><a class="psc-item" href="/?play=${esc(g.id)}" data-id="${esc(g.id)}"><span class="t">${esc(g.title)}${tag ? ` <span class="g">${esc(tag)}</span>` : ""}</span>${time ? `<span class="n">Played ${time}</span>` : ""}${note ? `<span class="n">${esc(note)}</span>` : ""}</a></li>`;
    })
    .join(
      "",
    )}<li><a class="psc-item" href="/?pick=1"><span class="t">Add games</span><span class="n">Pick ROMs to add, or another copy of a game.</span></a></li>
<li><a class="psc-item" href="/?saves=1"><span class="t">Export or import saves</span><span class="n">Every game's saves in one file, for a backup or another device.</span></a></li>
<li><a class="psc-item" href="/?about=1"><span class="t">About</span><span class="n">App name, version and licence.</span></a></li>${quit ? `<li><button class="psc-item" data-id="quit"><span class="t">Quit app</span></button></li>` : ""}</ul></main>`;
  const quitBtn = host.querySelector<HTMLElement>('[data-id="quit"]');
  if (quitBtn && quit) quitBtn.addEventListener("click", () => quit());
  const items = [...host.querySelectorAll<HTMLElement>(".psc-item")];
  const gameOf = (el: HTMLElement) => games.find((g) => g.id === el.dataset.id);
  for (const el of items) {
    const game = gameOf(el);
    if (!game) continue;
    if ((game.copies?.length ?? 0) > 1) {
      el.addEventListener("click", (e) => {
        e.preventDefault();
        copyChoice(host, games, game, place);
      });
    }
    // Right click, and a long press on a touch screen (both fire "contextmenu"), open the game's menu.
    el.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      void gameMenu(host, game, place);
    });
  }
  const more: NavMore = {
    menu: (el) => {
      const game = gameOf(el);
      if (game) void gameMenu(host, game, place);
    },
  };
  const last = remember(LAST_KEY);
  const start = Math.max(
    0,
    games.findIndex((g) => g.id === last),
  );
  nav(items, start, more);
  setNavAgain(() =>
    nav(
      items,
      Math.max(
        0,
        items.findIndex((el) => el.classList.contains("sel")),
      ),
      more,
    ),
  );
}

/** Shown when a file launched from an external frontend cannot be played: short message and Back, never the game list. */
function launchError(host: HTMLElement, name: string, reason: string): void {
  const { title, body } = launchErrorMessage(name, reason);
  document.title = title;
  const quit = quitAction();
  const back = () => {
    if (quit) quit();
    else history.back();
  };
  host.innerHTML = `<main class="psc-page"><h1>${esc(title)}</h1><p class="bad">${esc(body)}</p><ul><li><button class="psc-item" data-id="back"><span class="t">Back</span><span class="n">Return to the previous app.</span></button></li></ul></main>`;
  const btn = host.querySelector<HTMLElement>('[data-id="back"]')!;
  btn.addEventListener("click", back);
  const items = [btn];
  const more: NavMore = { back };
  nav(items, 0, more);
  setNavAgain(() => nav(items, 0, more));
}

/** The line above the list of games, naming the input this device has. */
function listHelp(): string {
  if (controllerFirst()) return "A to play, X to remove a game. In a game, Select + Start opens the menu; Change game comes back here.";
  if (!touchOffered())
    return "Enter or A to play; Delete, X or right-click to remove a game. In a game, Esc (Select + Start on a controller) opens the menu; Change game comes back here.";
  return "Tap a game to play, or long-press it to remove it. In a game, the menu's Change game comes back here.";
}

/** The small menu on a game of the list, then the plain confirmation (a native <dialog> each). */
async function gameMenu(host: HTMLElement, game: StoredGame, place: ListPlace): Promise<void> {
  const menu = dialogOf(`<form method="dialog"><h2>${esc(game.title)}</h2><ul>
<li><button class="psc-item" value="remove"><span class="t">Remove from list</span></button></li>
<li><button class="psc-item" value=""><span class="t">Cancel</span></button></li></ul></form>`);
  if ((await ask(menu)) !== "remove") return;
  const file = place.folder ? "Your ROM file stays in its folder." : "Your own ROM file is not touched; only the app's copy goes.";
  const confirm = dialogOf(`<form method="dialog"><h2>Remove ${esc(game.title)} from the list?</h2>
<p>${esc(file)} Saves and save states are kept unless you tick the box, so adding it again carries on.</p>
<ul><li><label class="psc-item psc-check" tabindex="0"><input type="checkbox" data-id="saves"> <span>Also remove its saves and states</span></label></li>
<li><button class="psc-item" value="remove"><span class="t">Remove</span></button></li>
<li><button class="psc-item" value=""><span class="t">Cancel</span></button></li></ul></form>`);
  const saves = confirm.querySelector<HTMLInputElement>('[data-id="saves"]')!;
  // Start on Cancel: nothing is removed by pressing A twice.
  if ((await ask(confirm, 2)) !== "remove") return;
  try {
    await removeGame(place.store, game.id, { saves: saves.checked });
  } catch {
    await ask(
      dialogOf(
        '<form method="dialog"><p>Removal was interrupted. Check storage and try again.</p><button class="psc-item">OK</button></form>',
      ),
      0,
    );
    return;
  }
  const games = inChooserOrder(await storedGames(place.store));
  if (!games.length) {
    location.href = "/?pick=1";
    return;
  }
  chooser(host, games, place);
}

function copyChoice(host: HTMLElement, games: StoredGame[], game: StoredGame, place: ListPlace): void {
  host.innerHTML = `<main class="psc-page"><h1>${esc(game.title)}: which copy?</h1><ul>${(game.copies ?? [])
    .map((c, i) => `<li><a class="psc-item" href="/?play=${esc(game.id)}&amp;copy=${i}"><span>${esc(copyLabel(c))}</span></a></li>`)
    .join("")}<li><button class="psc-item" data-id="back"><span>Back to the games</span></button></li></ul></main>`;
  const items = [...host.querySelectorAll<HTMLElement>(".psc-item")];
  host.querySelector('[data-id="back"]')!.addEventListener("click", () => chooser(host, games, place));
  nav(items, 0, { back: () => chooser(host, games, place) });
}

/**
 * The player's transport with no server: its requests for the ROM and its saves answered from the
 * store (routes.ts). A write the store refuses is answered 500, which the player shows as a save
 * that failed. Anything that is not one of the server's routes goes to the network.
 */
function standInForServer(store: KeyStore, gameId: string, romKey: string, feed?: PanelFeed): Transport {
  const network = window.fetch.bind(window);
  return async (input: string, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(input, location.href);
    if (url.origin !== location.origin || !isRoute(url.pathname)) return network(input, init);
    const body = init.body == null ? null : new Uint8Array(await new Response(init.body).arrayBuffer());
    try {
      const a = await answer(
        store,
        gameId,
        { method: (init.method ?? "GET").toUpperCase(), path: url.pathname, query: url.searchParams, body },
        romKey,
        feed,
      );
      if (!a) return network(input, init);
      return new Response(a.status === 204 ? null : (a.body as BodyInit | null), {
        status: a.status,
        headers: a.type ? { "content-type": a.type } : {},
      });
    } catch {
      return new Response("could not save", { status: 500, headers: { "content-type": "text/plain" } });
    }
  };
}

/** The page's parts on `globalThis`, for the developer tools: only at a test address (autosave.ts). */
const debug =
  typeof location !== "undefined" && debugAddress(new URLSearchParams(location.search)) ? (globalThis as Record<string, unknown>) : null;

/**
 * The game page's one end of the panel channel: its session, and everyone on the page who listens.
 * `own` hears what the page itself posts, and `deliver` hands a message to the page's listeners as
 * if it came from the channel: the over layer (overlayer.ts) talks to its own page that way.
 */
interface GamePage {
  session: string;
  post(message: PanelMessage): void;
  listen(fn: (message: PanelMessage) => void): void;
  own(fn: (message: PanelMessage) => void): void;
  deliver(message: PanelMessage): void;
  /** True once a panel page on another screen or window has said hello on the channel. */
  heardPanels(): boolean;
}

function openGamePage(): GamePage {
  const listeners: ((message: PanelMessage) => void)[] = [];
  const owners: ((message: PanelMessage) => void)[] = [];
  const deliver = (m: PanelMessage) => {
    for (const fn of listeners) fn(m);
  };
  let heard = false;
  const channel: PanelChannel | null = openPanelChannel((m) => {
    if (m.kind === "hello") heard = true;
    deliver(m);
  });
  const post = (m: PanelMessage) => {
    channel?.post(m);
    for (const fn of owners) fn(m);
  };
  return {
    session: newSession(),
    post,
    listen: (fn) => void listeners.push(fn),
    own: (fn) => void owners.push(fn),
    deliver,
    heardPanels: () => heard,
  };
}

/**
 * The game page's remote (remote.ts): its state slots, pause and Tweaks on the channel, and the
 * panel page's commands obeyed. The shelf is read again a moment after the page writes a slot
 * (the state, then its picture), whoever saved it: the menu, a key or a panel.
 */
function startRemote(game: StoredGame, store: KeyStore, page: GamePage, panels: boolean): { store: KeyStore; remote: GameRemote } {
  const remote = new GameRemote({ id: game.id, title: game.title }, page.session, page.post, {
    panels,
    slots: () => keptSlots(store, game.id),
  });
  page.listen((m) => void remote.receive(m));
  let due: ReturnType<typeof setTimeout> | null = null;
  const watched = watchedStore(store, (key) => {
    if (!isSlotKey(key, game.id) || due) return;
    due = setTimeout(() => {
      due = null;
      void remote.refreshSlots();
    }, 300);
  });
  void remote.refreshSlots();
  setInterval(() => remote.look(), REMOTE_LOOK_MS);
  if (!panels) addEventListener("pagehide", () => page.post({ kind: "bye", game: game.id, session: page.session }));
  if (debug) debug.gameRemote = remote;
  return { store: watched, remote };
}

/** The game whose panels draw a views message: any game with page panels. */
const panelsOf = (gameId: string): PagePanels | undefined => ALL_GAMES.find((g) => g.game.id === gameId)?.pagePanels;
/**
 * True for a game whose module names Tweaks (house rules): its panels include the Tweaks from the
 * start. A Tweak only the player's menu adds (a picture aid, Gauntlet IV's "Exit pointer") brings
 * the Tweaks panel once the game page's state lists it (panelpage.ts `offersTweaks`).
 */
const hasTweaks = (gameId: string): boolean => (ALL_GAMES.find((g) => g.game.id === gameId)?.game.houseRules?.length ?? 0) > 0;

/**
 * The page host for a game with page panels: the Companion column beside the game (hidden until
 * the player's Companion setting shows it; the player puts "sf-gameonly" on the body), and the
 * views posted on the panel channel for a panel page in another window or on another screen.
 * A game whose companion keeps things between sessions keeps them in this page's storage, under
 * the game's id (companionStore). Returns where the player's deliveries go, and the companion's
 * own presses when it has any (PageObserver.pad: a walk the player asked for on a panel).
 */
async function startPageHost(
  known: KnownGame,
  panels: PagePanels,
  store: KeyStore,
  kept: PanelStore,
  romKey: string,
  page: GamePage,
): Promise<{
  feed: PanelFeed;
  pad: PageObserver<unknown>["pad"];
  fast?: () => boolean;
  between?: PageObserver<unknown>["between"];
  views: () => unknown;
  step: (delta: number) => void;
  /** Where the layout's own zoom goes (the player's), once the player is made. */
  layoutZoom: (fn: (zoom: number) => void) => void;
  /** What Display > Layout shows and changes for this game on this shape of screen. */
  layout: PageLayout;
  /** The shape of screen the page started on (its layout and letters are kept per shape). */
  shape: ScreenShape;
}> {
  document.body.classList.add("psc-companion", "sf-gameonly");
  const column = document.createElement("aside");
  column.id = "psc-companion";
  document.body.appendChild(column);
  // This window in real pixels, and the layouts it offers (layouts.ts).
  const screen = () => {
    const dpr = globalThis.devicePixelRatio || 1;
    const width = Math.round(innerWidth * dpr);
    const height = Math.round(innerHeight * dpr);
    return { width, height, offered: layoutsFor(screenShape(width, height, isHandheld()), width, height) };
  };
  const first = screen();
  const shape = screenShape(first.width, first.height, isHandheld());
  // Display > Layout's choices for this game on this shape of screen (pagelayout.ts).
  const layout = pageLayout({
    gameId: known.game.id,
    shape,
    tabs: cycle(panels).map((p) => ({ id: p.id, title: p.title })),
    quick: panels.quick?.panel,
    store: localLayoutStore,
    screen,
    fills: () => shownFills,
    showing: (i) => surfaceAt[i]?.shownPanel() ?? null,
    arrange: () => arrange(),
  });
  // Its letters come from the screen and the Panel letters step, not from the column's width: a
  // column a quarter of the window wide writes the same letters as a wider one.
  const sizeOf = (box: HTMLElement) => ({
    width: box.clientWidth,
    height: box.clientHeight,
    mm: screenMm(layout.chosen().letters as PanelLetters, globalThis.devicePixelRatio ?? 1),
  });
  let host: PageHost | null = null;
  const surfaceOptions = {
    storeFor: (id: string) => (id === known.game.id ? kept : null),
    act: (_id: string, action: unknown) => host?.act(action),
  };
  // The places in the column (layouts.ts). On a monitor the column is a quarter or a third of the
  // window, in places: the first pinned to the game's map (or first panel), the last the tabs place
  // with the rest, which follows the game and is the one Panel left / right step. Elsewhere (a
  // handheld, an ultra-wide, a window too narrow) it is one column of every panel.
  const ids = cycle(panels).map((p) => p.id);
  let places: { box: HTMLElement; surface: PanelSurface }[] = [];
  /** What each place of the layout on screen shows (null: left empty), and its surface. */
  let shownFills: ReturnType<typeof choosePlaces> = [];
  let surfaceAt: (PanelSurface | null)[] = [];
  let letters = "";
  let stepped: PanelSurface | null = null;
  let arranged = "";
  let lastViews: ViewsMessage | null = null;
  let layoutZoom: (zoom: number) => void = () => undefined;
  const resizeAll = () => {
    for (const p of places) p.surface.resize(sizeOf(p.box));
  };
  const watcher = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resizeAll) : null;
  const build = (key: string, fills: ReturnType<typeof choosePlaces>) => {
    watcher?.disconnect();
    arranged = key;
    if (key === "column") {
      column.replaceChildren();
      places = [{ box: column, surface: new PanelSurface(column, panelsOf, sizeOf(column), surfaceOptions) }];
    } else {
      // A pinned place shows its one panel whatever the game does; the tabs place the rest, following the game.
      const shown = fills
        .filter((f) => f !== null)
        .map((fill) => {
          const box = document.createElement("div");
          const pinned = "pinned" in fill;
          box.className = pinned ? "psc-place psc-pinned" : "psc-place psc-tabs";
          const keep = pinned ? [fill.pinned] : fill.tabs;
          const lookup = (gameId: string): PagePanels | undefined => {
            const group = panelsOf(gameId);
            if (!group) return group;
            // One Menu per split column. Keep references and detail links by the other
            // panels so the context view stays visible while consulting them.
            const withMenu = group.context && !keep.includes(group.context.slot);
            const own = group.panels.filter((p) => keep.includes(p.id) || (withMenu && p.menuOnly));
            return pinned ? { ...group, panels: own, follow: undefined, temporary: undefined } : { ...group, panels: own };
          };
          return { box, lookup, remember: pinned ? "pinned" : "panel" };
        });
      column.replaceChildren(...shown.map((p) => p.box));
      places = shown.map((p) => ({
        box: p.box,
        surface: new PanelSurface(p.box, p.lookup, sizeOf(p.box), {
          ...surfaceOptions,
          remember: p.remember,
          showOther: (id) => {
            for (const peer of places) if (peer.box !== p.box) peer.surface.choose(id);
          },
        }),
      }));
    }
    // Panel left / right step the cycling place (the whole column when it is one); none when every place is pinned.
    let n = 0;
    surfaceAt = fills.map((f) => (f ? (places[n++]?.surface ?? null) : null));
    const cycling = fills.findIndex((f) => f !== null && "tabs" in f);
    stepped = key === "column" ? (places[0]?.surface ?? null) : cycling >= 0 ? surfaceAt[cycling] : null;
    for (const p of places) {
      if (lastViews) p.surface.update(lastViews);
      else p.surface.idle("Waiting for the game");
      watcher?.observe(p.box);
    }
  };
  const arrange = () => {
    const dpr = globalThis.devicePixelRatio || 1;
    const { width, height, offered } = screen();
    const mode = document.body.dataset.companion;
    const shown = isDocked(mode);
    const wanted: LayoutId = mode === "third" ? "third" : "quarter";
    const chosen = layout.chosen();
    const layoutNow = shown && offered.includes(wanted) ? layoutRects(wanted, width, height, chosen.side) : null;
    const fills = layoutNow ? choosePlaces(ids, panels.quick?.panel, layoutNow.places, chosen.places) : [];
    // A saved pin can name an old secondary page. If both places resolve to
    // the same primary panel, show the remaining one in the cycling place.
    if (
      panels.context &&
      fills.length === 2 &&
      fills[0] &&
      fills[1] &&
      "pinned" in fills[0] &&
      "pinned" in fills[1] &&
      fills[0].pinned === fills[1].pinned
    ) {
      const pinned = fills[0].pinned;
      fills[1] = { tabs: ids.filter((id) => id !== pinned) };
    }
    shownFills = fills;
    const key = layoutNow ? `${layoutNow.id}:${fills.map((f) => (f ? ("pinned" in f ? f.pinned : "tabs") : "-")).join(",")}` : "column";
    // The column stands at the chosen side (the game's space is what it leaves).
    document.body.classList.toggle("psc-left", !!layoutNow && chosen.side === "left");
    const style = column.style;
    if (layoutNow) {
      // Real pixels to CSS pixels: on 1920 x 1080 at 100% the column is 480 or 640 wide, its top place square or half.
      style.width = `${layoutNow.places[0].w / dpr}px`;
      style.boxSizing = "border-box";
      // No edge line: the places are exactly the layout's width (the game's black meets the panels).
      style.borderLeft = "none";
      style.display = "flex";
      style.flexDirection = "column";
    } else {
      style.width = style.boxSizing = style.borderLeft = style.display = style.flexDirection = "";
    }
    if (key !== arranged) build(key, fills);
    else if (chosen.letters !== letters) resizeAll();
    letters = chosen.letters;
    if (layoutNow) {
      // Each place has the layout's height, whichever panel it shows; the last takes what is left. A line between places.
      const shownPlaces = layoutNow.places.filter((_, n) => fills[n]);
      shownPlaces.forEach((place, i) => {
        const box = places[i]?.box;
        if (!box) return;
        const last = i === shownPlaces.length - 1;
        box.style.flex = last ? "1 1 0" : "none";
        box.style.height = last ? "" : `${place.h / dpr}px`;
        box.style.boxSizing = "border-box";
        box.style.borderBottom = last ? "none" : "1px solid #262c3a";
      });
    }
    layoutZoom(layoutNow?.zoom ?? 0);
  };
  arrange();
  new MutationObserver(arrange).observe(document.body, { attributes: true, attributeFilter: ["data-companion"] });
  addEventListener("resize", arrange);
  // A window moved to a screen of another scaling keeps its CSS size, so the ratio is watched too.
  const watchRatio = () =>
    globalThis
      .matchMedia?.(`(resolution: ${globalThis.devicePixelRatio ?? 1}dppx)`)
      .addEventListener("change", () => (arrange(), resizeAll(), watchRatio()), { once: true });
  watchRatio();
  const rom = panels.observe || panels.open ? ((await store.get(romKey))?.bytes ?? new Uint8Array(0)) : new Uint8Array(0);
  // Every message carries this game page's session, and an act for another game page is not this one's.
  const ready = await PageHost.open(
    { id: known.game.id, title: known.game.title },
    panels,
    (m) => page.post({ ...m, session: page.session } as PanelMessage),
    { rom, store: kept, now: () => Date.now() },
  );
  host = ready;
  page.listen((m) => {
    if (m.kind === "act" && m.session !== undefined && m.session !== page.session) return;
    ready.receive(m);
  });
  let latest: unknown = null;
  ready.listen((m) => {
    if (m.kind === "views") latest = m.views;
    lastViews = m;
    for (const p of places) p.surface.update(m);
  });
  setInterval(() => ready.beat(), 1000);
  addEventListener("pagehide", () => ready.bye());
  // What the host has cost so far.
  if (debug) debug.pageHost = ready;
  const observer = ready.observer;
  return {
    feed: (frame, ram, events) => {
      ready.offer(frame, ram, events);
    },
    pad: observer.pad ? (ram, held) => observer.pad!(ram, held) : undefined,
    // A companion that may ask for its presses to be played fast (Starflight's walk to a room) has `fast`.
    fast: observer.fast ? () => observer.fast!() : undefined,
    // The one way a panel may write the game's memory: called between frames (Dune uses it).
    between: observer.between ? (machine) => observer.between!(machine) : undefined,
    views: () => latest,
    step: (delta) => void stepped?.step(delta),
    layoutZoom: (fn) => {
      layoutZoom = fn;
      arrange();
    },
    layout,
    shape,
  };
}

/**
 * The panel page's way to a game's companion storage (to read a map's picture): the same
 * IndexedDB as the game page (one origin; one app on Android), opened the first time it is asked.
 */
function panelPageStore(): (gameId: string) => PanelStore | null {
  let opened: Promise<KeyStore | null> | null = null;
  const open = () => (opened ??= desktopApi() ? Promise.resolve(desktopApi()!.store) : openStore().catch(() => null));
  return (gameId) => ({
    get: async (key) => {
      const s = await open();
      return s ? companionStore(s, gameId).get(key) : null;
    },
    // The panel page only reads: everything is written by the game page's companion.
    set: async () => {},
    keys: async (prefix) => {
      const s = await open();
      return s ? companionStore(s, gameId).keys(prefix) : [];
    },
  });
}

/** The panel page's way to a state slot's small picture: the game page's saves, in the same IndexedDB. */
function slotPicture(): (gameId: string, slot: number) => Promise<Uint8Array | null> {
  let opened: Promise<KeyStore | null> | null = null;
  return async (gameId, slot) => {
    const api = desktopApi();
    const s = await (opened ??= api ? Promise.resolve(api.store) : openStore().catch(() => null));
    return s ? ((await s.get(`save/${gameId}/thumb${slot}.png`))?.bytes ?? null) : null;
  };
}

/**
 * While a game runs, the saves folder is put in step again each time the app comes back to the
 * front (another device may have saved meanwhile), leaving out the running game: it holds its saves
 * already and takes the folder's at its next start. Time played goes to the folder when the app leaves.
 */
function keepFolderInStep(disk: KeyStore, folder: SavesFolder, gameId: string): void {
  let busy = false;
  document.addEventListener("visibilitychange", () => {
    if (busy) return;
    busy = true;
    // After the play clock has stored this stretch (timeplayed.ts listens to the same change).
    setTimeout(() => {
      syncFolder(disk, folder, localPlayed(), gameKeys(gameId))
        .catch(() => console.warn("the saves folder could not be read"))
        .finally(() => (busy = false));
    }, 0);
  });
}

async function start(): Promise<void> {
  const style = document.createElement("style");
  style.textContent = STYLE;
  document.head.appendChild(style);
  const host = document.getElementById("game") as HTMLElement;
  // The panel page needs no ROM and no storage. "panels=1" is the address the player's
  // Display > Second screen > Panels: "In its own window" opens.
  const asked = new URLSearchParams(location.search);
  if (asked.get("panel") === "1" || asked.get("panels") === "1")
    return mountPanelPage(host, panelsOf, { storeFor: panelPageStore(), picture: slotPicture(), hasTweaks });
  // Ask that the saves are never cleared to make room (a browser may otherwise; an app's WebView keeps them anyway).
  void navigator.storage?.persist?.().catch(() => false);
  const api = desktopApi();
  let disk: KeyStore;
  let unkept = false;
  try {
    disk = api ? api.store : await openStore();
  } catch {
    disk = new MemoryStore();
    unkept = true;
    console.warn("no IndexedDB: nothing will be kept after this page closes");
  }
  if (api && !(await copyOnce(openStore, disk))) {
    await ask(
      dialogOf(
        '<form method="dialog"><p>Some old saves could not be copied. The app will try again next time it starts.</p><button class="psc-item">OK</button></form>',
      ),
      0,
    );
  }
  // The Android app's saves folder, when the player turned it on: put in step before anything reads a save.
  let folder = api || unkept ? null : savesFolderOn();
  const ownDisk = disk;
  if (folder) {
    try {
      await syncFolder(disk, folder, localPlayed());
    } catch (error) {
      const skipped = error instanceof SkippedSaves;
      if (!skipped) folder = null;
      const message = skipped
        ? error.message
        : "Could not sync the saves folder. Using the saves on this device only until you reopen the app.";
      await ask(dialogOf(`<form method="dialog"><p>${esc(message)}</p><button class="psc-item">OK</button></form>`), 0);
    }
    if (folder) disk = withSavesFolder(disk, folder);
  }
  const launch = launchToken(location.search);
  const launched = launch !== null;
  // The PC program and the Android app: games the player added are read from their own files in the
  // ROM folder when played. Nothing is read or added here, and no copy of a ROM is kept.
  const roms = api ?? (unkept ? null : androidRoms());
  const romFolder = roms ? folderRoms(disk, roms) : null;
  const store: KeyStore = romFolder ?? disk;
  if (document.documentElement.dataset.defaults === "handheld") {
    seedDefaults(
      (k) => {
        try {
          return localStorage.getItem(k);
        } catch {
          return null;
        }
      },
      (k, v) => {
        try {
          localStorage.setItem(k, v);
        } catch {
          // nothing remembered: the player's own defaults apply
        }
      },
      GAMES.map((g) => g.game.id),
    );
  }
  let game: StoredGame;
  let romKey: string;
  let playStore: KeyStore = store;
  if (launch !== null) {
    const loaded = await fetchLaunch(launch, fetch, !unkept);
    if (!loaded.ok) return launchError(host, loaded.name, loaded.reason);
    const prepared = await prepareLaunch(loaded);
    if (!prepared.ok) return launchError(host, prepared.name, prepared.reason);
    game = prepared.game;
    romKey = prepared.romKey;
    playStore = withLaunchedRom(store, romKey, prepared.rom);
  } else {
    let games: StoredGame[];
    try {
      // After an app update each added game is looked at again from its own file: said, as it can take a while.
      games = await storedGames(store, undefined, (done, total) => {
        if (romFolder && total > 3)
          host.innerHTML = `<main class="psc-page"><h1>Checking your games after the update</h1><p>${done + 1} of ${total}</p></main>`;
      });
    } catch {
      return launchError(host, "", "Could not read the game list. Check folder access and reopen the app.");
    }
    // Nothing survives the next page without storage, the chosen ROM files included: no game can be reached.
    if (unkept) return picker(host, store, NOT_KEPT, false, roms, romFolder);
    const page = pageFor(location.search, games);
    if (page.kind === "chooser") return chooser(host, page.games, { store, folder: !!romFolder });
    if (page.kind === "pick") {
      // Games added before whose files are not in today's ROM folder are not listed: say so once, where games are added.
      const away = romFolder ? (await store.keys("game/")).length - games.length : 0;
      const missing =
        away > 0
          ? roms?.folders?.().roms === ""
            ? `${away} game${away === 1 ? "" : "s"} you added now ${away === 1 ? "loads" : "load"} from your ROM folder: choose the folder, then add ${away === 1 ? "it" : "them"} again. Saves are kept.`
            : `${away} game${away === 1 ? " isn't" : "s aren't"} listed: ${away === 1 ? "its file is" : "their files are"} not in this ROM folder. Add ${away === 1 ? "it" : "them"} again to play; saves are kept.`
          : "";
      return picker(host, store, missing, games.length > 0, roms, romFolder);
    }
    if (page.kind === "saves") return savesPage(host, api ? store : ownDisk, games.length > 0, folder);
    if (page.kind === "about") return aboutPage(host, games.length > 0);
    if (!page.game) {
      const id = new URLSearchParams(location.search).get("play") ?? "";
      const name = ALL_GAMES.find((g) => g.game.id === id)?.game.title ?? "That game";
      return picker(host, store, `${name} is not on this device yet: choose its ROM file.`, games.length > 0, roms, romFolder);
    }
    game = page.game;
    const copy = Number(new URLSearchParams(location.search).get("copy") ?? 0) || 0;
    romKey = romKeyFor(game, copy);
  }
  const known = knownFor(game);
  const panels = game.plain ? undefined : known.pagePanels;
  const gamePage = openGamePage();
  const { store: watched, remote } = startRemote(game, playStore, gamePage, !!panels);
  // A companion's record that could not be written is shown as a save that failed, once the player is there.
  let warnOnStart = false;
  let saveFailed = () => {
    warnOnStart = true;
  };
  let readOnly = false;
  const companion = companionStore(playStore, game.id);
  const kept = tellingStore({ ...companion, set: (key, bytes) => (readOnly ? Promise.resolve() : companion.set(key, bytes)) }, () =>
    saveFailed(),
  );
  const pageHost = panels ? await startPageHost(known, panels, playStore, kept, romKey, gamePage) : undefined;
  const transport = standInForServer(watched, game.id, romKey, pageHost?.feed);
  document.title = game.title;
  if (!launched) remember(LAST_KEY, game.id);
  countPlayTime(game.id);
  if (folder) keepFolderInStep(ownDisk, folder, game.id);
  // "Change game" is always offered: it leads to the chooser, which also adds ROM files. Inside the
  // Android app the menu also has the second screen's settings (android.ts); nowhere else.
  const app = androidApp();
  // The first open stores the second screen and the squares from the number of displays, before the player reads them.
  const twoDisplays = secondDisplay(app);
  const storedSetting = (k: string): string | null => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  };
  firstOpen(
    storedSetting,
    (k, v) => {
      try {
        localStorage.setItem(k, v);
      } catch {
        // nothing remembered: the defaults apply
      }
    },
    twoDisplays,
    !!app,
  );
  const squaresFirst = firstSquares(twoDisplays, storedSetting(SECOND_SCREEN_SETTING));
  const shownElsewhere = () =>
    panelsElsewhere(app, gamePage.heardPanels()) ||
    (document.body.classList.contains("psc-companion") && isDocked(document.body.dataset.companion));
  const singleScreenTriggers = () =>
    !!panels && singleTriggerDevice(app, document.documentElement.dataset.defaults === "handheld") && !shownElsewhere();
  // F9 only where there is a keyboard to speak of.
  const panelKeys = () =>
    singleScreenTriggers() ? (controllerFirst() ? "L2 or R2" : "L2, R2 or F9") : controllerFirst() ? "L2 + R2" : "L2 + R2 or F9";
  const squaresNote = firstSquaresNote(!!app, twoDisplays, squaresFirst);
  let overLayer: ReturnType<typeof mountOverLayer> | null = null;
  let margin: ReturnType<typeof mountMargin> | null = null;
  let beside: { setChoice(choice: string): void } | null = null;
  // The shop helper's choice is kept per shape of screen, for every game (Display > Layout).
  const besideKey = pageHost ? `${BESIDE_SETTING}.${pageHost.shape}` : BESIDE_SETTING;
  const extraSettings = [
    // The dashboard beside the picture (margin.ts); only for a game that has one.
    ...(panels?.margin && pageHost
      ? [
          {
            key: MARGIN_KEY,
            page: "view" as const,
            stored: MARGIN_SETTING,
            label: "Dashboard beside the picture",
            choices: [
              { value: "on", label: "On" },
              { value: "off", label: "Off" },
            ],
            normal: "on",
            hint: () => "Show the game's stats and goal in the empty space at the left.",
            changed: (value: string) => margin?.setOn(marginChoice(value)),
          },
        ]
      : []),
    // A game's box beside the highlighted row of a list it has open (games/shared/rowhelper.ts).
    ...(panels?.beside && pageHost
      ? [
          {
            key: BESIDE_KEY,
            page: "layout" as const,
            stored: besideKey,
            label: panels.beside.label,
            choices: [
              { value: "auto", label: "Auto" },
              { value: "always", label: "Always" },
              { value: "off", label: "Off" },
            ],
            normal: "auto",
            hint: () => panels.beside?.hint ?? "",
            changed: (value: string) => beside?.setChoice(value),
          },
        ]
      : []),
    ...(app ? refreshRateSettings(app) : []),
    ...(app ? secondScreenSettings(app) : []),
    ...(panels?.displaySettings?.map((s) => ({ ...s, page: "second" as const })) ?? []),
    ...layerSettings(panels, squaresFirst, squaresNote, panelKeys, () => overLayer),
  ];
  const player = mountPlayer(host, known.game, {
    storagePrefix: storagePrefix(game.id),
    canChangeGame: !launched,
    withoutSaving: () => {
      readOnly = true;
    },
    layout: pageHost?.layout,
    extraSettings: extraSettings.length ? extraSettings : undefined,
    transport,
  });
  saveFailed = () => player.saveFailed();
  if (warnOnStart) saveFailed();
  remote.attach(player);
  // The column a third wide shows the game at its own zoom where Zoom is Auto (layouts.ts).
  pageHost?.layoutZoom((zoom) => player.setLayoutZoom(zoom));
  // A companion that presses buttons for the player (a walk asked for on a panel) does it through the player's own input path.
  const pad = pageHost?.pad;
  if (pad) player.setAutoPad((machine, held) => pad(machine.ram, held));
  if (pad && pageHost?.fast) player.setAutoFast(pageHost.fast);
  // Panel left / right buttons: this page's own column steps itself; the panel page and the over layer hear it on the channel.
  player.setPanelStep((delta) => {
    if (overLayer?.openOnStep()) return;
    pageHost?.step(delta);
    gamePage.post({ kind: "step", delta: delta > 0 ? 1 : -1, session: gamePage.session });
  });
  if (pageHost?.between) player.setBetweenFrames(pageHost.between);
  // One panel over the game at one tap or key (PagePanels.quick: Phantasy Star IV's map), drawn
  // from the latest views by the same code as the column's.
  const quick = panels?.quick;
  const quickPanel = quick ? panels!.panels.find((p) => p.id === quick.panel) : undefined;
  if (quick && quickPanel && pageHost) {
    if (panels!.style) document.head.appendChild(Object.assign(document.createElement("style"), { textContent: panels!.style }));
    player.setQuickView({
      label: quick.label,
      key: quick.key,
      draw(root, size) {
        const views = pageHost.views();
        if (views === null) {
          root.textContent = "Nothing to show yet";
          return;
        }
        const mm = quickMm(size.width, size.height);
        root.style.setProperty("--mm", `${mm}px`);
        quickPanel.draw(root, views, { ...size, mm });
      },
    });
  }
  if (panels?.margin && pageHost) {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(MARGIN_SETTING);
    } catch {
      // no storage: the default, on
    }
    margin = mountMargin({
      playerRoot: (host.querySelector(".sfp") as HTMLElement | null) ?? host,
      panel: panels.margin as never,
      style: panels.style,
      views: pageHost.views,
      on: marginChoice(stored),
      elsewhere: shownElsewhere,
    });
  }
  // The same panels over the game on one screen, fed by this page's own messages.
  overLayer = mountOverLayer({
    player,
    playerRoot: (host.querySelector(".sfp") as HTMLElement | null) ?? host,
    lookup: panelsOf,
    hasTweaks,
    picture: async (gameId, slot) => (await playStore.get(`save/${gameId}/thumb${slot}.png`))?.bytes ?? null,
    storeFor: (id) => (id === game.id ? kept : null),
    own: gamePage.own,
    deliver: gamePage.deliver,
    secondScreen: shownElsewhere,
    singleScreenTriggers,
  });
  if (debug) debug.overLayer = overLayer;
  if (panels?.beside && pageHost) {
    const playerRoot = (host.querySelector(".sfp") as HTMLElement | null) ?? host;
    beside = panels.beside.mount(
      {
        picture: () => {
          const shown = playerRoot.querySelector<HTMLElement>("canvas:not([hidden])");
          const renderer = player.machine?.()?.renderer;
          return shown && renderer ? consolePicture(shown.getBoundingClientRect(), renderer) : null;
        },
        elsewhere: shownElsewhere,
        covered: () => !!playerRoot.querySelector(".sfp-overlay:not([hidden])") || !!overLayer?.isOpen(),
        views: pageHost.views,
      },
      storedSetting(besideKey),
    );
  }
}

void start();
