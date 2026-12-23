// Browser side of the player: runs the game in our own runtime and draws it on a canvas.
// Served with its type annotations stripped (see routes.ts), at the same path it has in the
// repository, so its imports are the same in the browser and in Node. A page that also has a
// companion's panels can mount it too; it then feeds them.
//
//   import { mountPlayer } from "/packages/player/player.ts";
//   import { game } from "/game.js";              // the game module the server chose for the ROM
//   mountPlayer(document.getElementById("somewhere"), game);
//
// The player knows the console and nothing about any game. What is true of one game only (how
// to recognise its cartridge, when its title screen listens) comes from the game module
// (packages/machine/src/game.ts).
//
// What the player sees is the game and nothing else. Everything the player can change is in one
// menu (Esc, the button in the corner, or View/Back with Start on a controller), which pauses
// the game while it is open and works with keys, mouse, touch and controller alike. What the
// menu is made of is in menu.ts; what the keys and buttons mean is in controls.ts.

import { createAudioOutput } from "./audio.ts";
import { debugAddress } from "./autosave.ts";
import { NavRepeater, keyName, newKeyMap, newPadMap, padActions, padFor } from "./controls.ts";
import { MenuNav } from "./menu.ts";
import { TV_FILTER_DEFAULT } from "./filters.ts";
import { TYPEBAR_STYLE } from "./typebar.ts";
import { RewindHistory, rewindCapacity } from "./rewind.ts";
import { FramePacer } from "./speed.ts";
import { NO_GAME } from "../machine/src/game.ts";
import type { GameModule } from "../machine/src/game.ts";
import { buttonMask } from "../machine/src/genesis.ts";
import { STAGE, STYLE } from "./style.ts";
import { SLOT_NAME } from "./states.ts";
import type { PlayerHandle, PlayerPlace, TweakNow, Transport } from "./types.ts";
import { tweakRows } from "./tweaks.ts";
import { newAutosaveClock, newInputState, newLoopState, newPlayerState, newRewindKeys, newSaveRecords, newSpeedState } from "./state.ts";
import { companionLink } from "./companionlink.ts";
import { playerDisplay } from "./display.ts";
import { saveRecords } from "./records.ts";
import { saveStates } from "./saves.ts";
import { speedControl } from "./speedcontrol.ts";
import { rewindControl } from "./rewindcontrol.ts";
import { menuControl } from "./menucontrol.ts";
import { padInput } from "./pad.ts";
import { keyboardInput } from "./keyboard.ts";
import { frameLoop } from "./frameloop.ts";
import { debugTools } from "./debugtools.ts";
import { quickMap } from "./quickmap.ts";
import { tweakPatches } from "./tweakpatch.ts";
import { playerSettings } from "./settings.ts";
import { FRAME_MS, powerControl } from "./poweron.ts";
import { canOpenWindow, offersThird, windowControl } from "./windows.ts";
import { menuActions } from "./menuactions.ts";
import { markReport } from "./markreport.ts";
import { gameMenuInput } from "./gamemenu.ts";
import { gameButtons } from "./buttons.ts";
import { playerSession } from "./session.ts";
import { touchControls } from "./touch.ts";

// What callers outside this folder import from the player, kept here where they expect it.
export type { ExtraSetting, PlayerHandle, PlayerPlace, QuickView, TweakNow, Transport } from "./types.ts";
export { houseSettingOn, loadedHouseValue, readOutcome, settledPrompt, tweakPrompt, tweakRows } from "./tweaks.ts";
export { aidPlacement } from "./aid.ts";
export type { AidMark } from "./aid.ts";

/** The corner button fades and the mouse pointer hides after this long without the mouse moving. */
const IDLE_MS = 3000;

export function mountPlayer(host: HTMLElement, game: GameModule = NO_GAME, place: PlayerPlace = {}): PlayerHandle {
  if (!document.getElementById("sfp-style")) {
    const style = document.createElement("style");
    style.id = "sfp-style";
    style.textContent = STYLE + TYPEBAR_STYLE;
    document.head.appendChild(style);
  }
  host.innerHTML = `<div class="sfp"><div class="sfp-stage">${STAGE}</div><pre class="sfp-log" data-id="logview" hidden></pre><div class="sfp-overlay" data-id="overlay" hidden><div class="sfp-card" data-id="card" tabindex="-1" role="dialog" aria-modal="true"></div></div></div>`;
  const part = (id: string) => host.querySelector(`[data-id="${id}"]`) as HTMLElement;
  const root = host.querySelector(".sfp") as HTMLElement;
  const canvas = host.querySelector("canvas") as HTMLCanvasElement;
  const stage = canvas.parentElement as HTMLElement;
  const ctx = canvas.getContext("2d")!;
  const statusEl = part("status");
  const inputEl = part("input");
  const inputWarnEl = part("inputwarn");
  const infoEl = part("info");
  const logView = part("logview");
  const hintEl = part("hint");
  const noticeEl = part("notice");
  const noSaveEl = part("nosave");
  const badgeEl = part("badge");
  const toastsEl = part("toasts");
  const overlay = part("overlay");
  const card = part("card");
  const query = new URLSearchParams(location.search);
  // Normally frames are driven by the display. With ?bg=1 a timer drives them instead, so the
  // game also runs in a hidden or throttled tab (used for automated checks).
  const timed = query.get("bg") === "1";
  /** The page's parts on `window`, for the developer tools: only at a test address (autosave.ts). */
  const debug = debugAddress(query) ? (window as unknown as Record<string, unknown>) : null;
  const request: Transport =
    place.transport ??
    ((url, init) => {
      const headers = new Headers(init?.headers);
      headers.set("x-sf-game", place.gameId ?? game.id);
      return fetch(url, { ...init, headers });
    });
  /** Save pictures already fetched through the transport, by path; each with the address it was fetched for (that changes when a slot is saved again). */
  const pictureUrls = new Map<string, { at: string; url: string }>();
  /** With a transport an <img> cannot ask for a save's picture by itself: fetch each one and show it from memory. */
  const loadPictures = (): void => {
    if (!place.transport) return;
    for (const img of Array.from(host.querySelectorAll<HTMLImageElement>("img.sfp-thumb[data-src]"))) {
      const at = img.dataset.src!;
      const path = at.split("?")[0];
      const known = pictureUrls.get(path);
      if (known && known.at === at) {
        img.src = known.url;
        continue;
      }
      void request(at)
        .then((res) => (res.ok ? res.blob() : null))
        .then((blob) => {
          if (!blob) return;
          const old = pictureUrls.get(path);
          const url = old && old.at === at ? old.url : URL.createObjectURL(blob);
          // The slot's older picture is let go: only the newest is kept in memory.
          if (old && old.url !== url) URL.revokeObjectURL(old.url);
          pictureUrls.set(path, { at, url });
          if (img.isConnected) img.src = url;
        })
        .catch(() => undefined);
    }
  };

  const {
    remembered,
    remember,
    forget,
    settings,
    wideAvailable,
    unexploredChosen,
    panelRightChosen,
    houseRules,
    extraSettings,
    viewChoices,
  } = playerSettings({ game, place, query });
  const keyMap = newKeyMap(!!game.sixButton);
  keyMap.load(remembered("keys"));
  const padMap = newPadMap();
  padMap.load(remembered("pad"));
  const keepMaps = () => {
    let keys = keyMap.save();
    if (keys && input.mapKeyLent && keyMap.get("map").join() === input.mapKeyLent) {
      const diff = JSON.parse(keys) as Record<string, string[]>;
      delete diff.map;
      keys = Object.keys(diff).length ? JSON.stringify(diff) : null;
    }
    const pad = padMap.save();
    if (keys) remember("keys", keys);
    else forget("keys");
    if (pad) remember("pad", pad);
    else forget("pad");
  };
  /** The key now set for one of the player's own functions, as printed, for texts that name it. */
  const keyOf = (action: string) => keyName(action, keyMap);
  /** A controller button's name inside a sentence: "the left shoulder", but "Y" and "Start" as they are. */
  const padThe = (label: string) =>
    label.length <= 1 || label === "Start" || /^(Button|D-pad)/.test(label) ? label : `the ${label[0].toLowerCase()}${label.slice(1)}`;

  // Sound: the machine makes samples at the rate the browser plays them.
  const audio = createAudioOutput();
  const audioL = new Float32Array(4096);
  const audioR = new Float32Array(4096);
  const applyVolume = () => {
    const v = Number(settings.volume);
    audio.setMuted(v === 0);
    audio.setVolume(v);
  };
  applyVolume();
  if (debug) debug.sfAudio = audio;

  const state = newPlayerState();
  const input = newInputState();
  /** Where the menu is: open or not, its pages and the focus (menu.ts). */
  const nav = new MenuNav();
  const records = newSaveRecords();
  const clock = newAutosaveClock();
  const fastForward = newSpeedState();
  const rewindKeys = newRewindKeys();
  const loop = newLoopState(FRAME_MS);
  /** Turns real time into game frames (speed.ts); reset when the game jumps to another moment. */
  const pacer = new FramePacer();
  // Rewind (rewind.ts): the history, and what holding the key has done so far.
  const history = new RewindHistory(rewindCapacity(Number(settings.rewind)));
  const {
    log,
    showLog,
    logLines,
    report,
    say,
    notice,
    startFailed,
    warnSave,
    warnRead,
    savedOk,
    saveFailedSaid,
    setOwner,
    send,
    fetchBytes,
    unreadable,
    readSave,
  } = playerSession({
    state,
    request,
    logView,
    toastsEl,
    noticeEl,
    noSaveEl,
    withoutSaving: place.withoutSaving,
    superseded: () => {
      closeMenu();
      hintEl.hidden = true;
      notice("This game was opened in another window or tab, so this one has stopped.");
      statusEl.textContent = "stopped: open elsewhere";
      showBadge();
    },
  });

  const display = playerDisplay({
    game,
    state,
    settings,
    part,
    canvas,
    ctx,
    stage,
    query,
    log,
    report,
    placeTouch: () => placeTouch(),
    menuOpen: () => nav.isOpen,
    renderMenu: () => renderMenu(),
  });
  const { glCanvas, present, presentMode, surface, focusPicture, chipFrame, chipLine } = display;
  const { worldZoom, hasWorldMap, effectiveZoom, syncWorldZoom, fillZoom } = display;
  const { applyPicture, layoutChanged } = display;
  // A first visit with television-shaped pixels starts with the filter that suits them (filters.ts).
  if (present && remembered("filter") === null && settings.shape === "tv") settings.filter = TV_FILTER_DEFAULT;

  const { slotEvent, saveBattery, syncViewRecord, flushSaves, hasPending } = saveRecords({
    state,
    records,
    send,
    fetchBytes,
    unreadable,
    log,
    warnSave,
    warnRead,
    savedOk,
  });

  const { houseRefused, syncHouseRules } = tweakPatches({ state, settings, houseRules, log, say });

  const powerOn = powerControl({
    game,
    place,
    state,
    records,
    clock,
    loop,
    history,
    settings,
    query,
    timed,
    debug,
    audio,
    display,
    remembered,
    unexploredChosen,
    panelRightChosen,
    request,
    fetchBytes,
    readSave,
    setOwner,
    saveBattery,
    slotEvent,
    applyCompanion: (mode, fromUser) => applyCompanion(mode, fromUser),
    refreshAutos: () => refreshAutos(),
    finishRewind: () => finishRewind(),
    welcome: () => welcome(),
    notice,
    say,
    log,
    report,
  });

  const companionFast = (): boolean => {
    if (!loop.autoFast) return false;
    try {
      return loop.autoFast() === true;
    } catch (error) {
      loop.autoFast = null; // a companion's fault never leaves the game fast
      log(`auto fast removed: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  };
  const menuInputOn = () => (!game.menuInput?.typingOnly && settings.menuinput === "on" ? state.menuSession : null);
  /** The session's typing box is offered (typebar.ts): the setting is on and the game's module has one. */
  const typeBarOn = () =>
    (game.menuInput?.typingOnly ? settings.menuinput : settings.typebar) === "on" &&
    !!state.menuSession?.typingPrompt &&
    !!state.menuSession.typeText;
  const repeater = new NavRepeater();

  /** The console buttons that answer the game's title screen, as the game module names them. */
  const TITLE_BUTTONS = game.titleButtons ?? ["Start"];
  const TITLE_BITS = buttonMask(TITLE_BUTTONS);
  /** No game in progress, by the game module's rule; without one a game is always in progress. */
  const atTitle = () => !!state.machine && !!game.atTitle && game.atTitle(state.machine);

  const { showInfo, refreshInputLine, buttonsForFrame } = gameButtons({
    game,
    state,
    input,
    clock,
    loop,
    settings,
    titleBits: TITLE_BITS,
    touchMask: () => touch.mask(),
    statusEl,
    inputEl,
    inputWarnEl,
    infoEl,
  });

  // On-screen buttons (touch.ts).
  const touch = touchControls({
    game,
    settings,
    part,
    root,
    stage,
    surface,
    markNow: () => markNow(),
    openMenu: (page) => openMenu(page),
    toggleQuick: () => toggleQuick(),
  });
  const { el: touchEl, release: releaseTouch, place: placeTouch, sync: syncTouch, noteKey } = touch;

  const typeBar = gameMenuInput({
    state,
    settings,
    nav,
    stage,
    canvas,
    glCanvas,
    surface,
    touch,
    menuInputOn,
    typeBarOn,
    quickIsOpen: () => quickIsOpen(),
    toggleFullscreen: () => toggleFullscreen(),
    say,
    log,
  });

  // The corner button fades, and the mouse pointer hides over the picture, when the mouse has
  // been still for a few seconds. Moving the mouse or touching the picture brings both back.
  let idleTimer = 0;
  const wake = () => {
    root.classList.remove("sfp-idle");
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => root.classList.add("sfp-idle"), IDLE_MS) as unknown as number;
  };
  stage.addEventListener("pointermove", wake);
  stage.addEventListener("pointerdown", wake);
  // A tap on the picture resumes a pause (the badge says so when no key or button is near).
  canvas.addEventListener("pointerdown", () => {
    if (!state.paused || nav.isOpen || state.superseded) return;
    setDevice("pointer");
    togglePause();
  });
  wake();
  part("menubtn").addEventListener("click", () => {
    setDevice("pointer");
    openMenu("main");
  });

  const { quickView, setView, quickIsOpen, openQuick, closeQuick, toggleQuick, lendQuickKey } = quickMap({
    state,
    input,
    fastForward,
    rewindKeys,
    keyMap,
    nav,
    part,
    touchEl,
    keyOf,
    releaseTouch,
    finishRewind: () => finishRewind(),
    togglePause: () => togglePause(),
    setDevice: (now) => setDevice(now),
    focusPicture,
    wake,
    log,
  });

  const { showBadge, refreshBadge, togglePause, toggleFast, heldFast, setStep, stepDown, stepHeld, stepUp } = speedControl({
    state,
    fastForward,
    input,
    settings,
    badgeEl,
    keyOf,
    padOf: (action) => padFor(action, padMap),
    log,
    companionFast,
    rewindText: () => rewindLabelNow(),
    finishRewind: () => finishRewind(),
  });

  /**
   * After the machine was put back to another moment (a state loaded, or the end of a rewind),
   * what goes with that moment: no sound left over, no opening to skip, the title's readiness
   * unknown until the next frame, and the companion told of the jump with the playthrough of
   * that moment (CompanionFeed.loaded).
   * The game's battery memory is part of the machine's state and comes back with it; what had not
   * yet been written to its file is written first (jumpingFrom), so the file never loses a save the
   * game made just before.
   */
  const afterJump = (tag: string) => {
    if (!state.machine || !state.feed) return;
    audio.clear();
    state.skippingOpening = false;
    loop.titleReady = false;
    if (state.watch) state.watch.reset();
    loop.worldZoomJump = true;
    state.feed.loaded(tag);
    pacer.reset();
  };
  /** Before the machine is put back: battery memory the game wrote but that is not yet in its file goes there now, and so does the wide view's playthrough record (taken before its first await, under the tag being left). */
  const jumpingFrom = () => {
    if (state.machine && state.machine.batteryDirty) void saveBattery();
    void syncViewRecord();
  };

  const {
    rewindIsOff,
    startRewind,
    rewindStep,
    finishRewind,
    label: rewindLabelNow,
  } = rewindControl({
    state,
    history,
    audio,
    audioL,
    audioR,
    frameMs: () => loop.frameMs,
    syncWorldZoom,
    layoutChanged,
    jumpingFrom,
    afterJump,
    releaseInput: () => {
      input.held = 0;
      input.owedFrames.clear();
      releaseTouch();
      for (const code of input.keysDown) input.keysSwallowed.add(code);
      input.padSwallow = true;
    },
    showBadge,
    say,
    log,
  });

  const saves = saveStates({
    canSave: () => unreadable.size === 0,
    state,
    clock,
    settings,
    query,
    history,
    request,
    send,
    fetchBytes,
    remember,
    say,
    log,
    warnSave,
    savedOk,
    saveFailedSaid,
    flushSaves,
    present,
    chipFrame,
    atTitle,
    finishRewind,
    jumpingFrom,
    afterJump,
    menuOpen: () => nav.isOpen,
    menuPage: () => nav.page,
    renderMenu: () => renderMenu(),
  });
  const { slots, autos, autosaveOk, autosaving, undo, refreshSlots, chooseSlot, slotWhen, stepStateSlot, saveState, loadState } = saves;
  const { undoLoadState, undoSaveState, loadAuto, refreshAutos, autosave, quickLoad } = saves;
  const { exitInfo, saveExitState, loadExitState, loadExitOnStart } = saves;

  const { applyCompanion, toggleCompanion, toggleFullscreen, closePanels } = windowControl({
    game,
    state,
    settings,
    nav,
    remember,
    layoutChanged,
    focusPicture,
    renderMenu: () => renderMenu(),
    say,
    log,
  });

  logView.hidden = settings.log !== "on";
  showInfo();

  const menu = menuControl({
    game,
    place,
    state,
    input,
    settings,
    houseRules,
    keyMap,
    padMap,
    keepMaps,
    nav,
    card,
    overlay,
    pageView: () => ({
      game,
      place,
      state,
      settings,
      extraSettings,
      viewChoices,
      wideAvailable,
      hasWorldMap,
      houseRules,
      houseRefused,
      slowWatch: loop.slowWatch,
      menuSession: state.menuSession,
      quickView: quickView(),
      present,
      presentMode,
      report,
      atTitle,
      canOpenWindow,
      offersThird,
      slots: slots(),
      slotWhen,
      undo,
      autos: autos(),
      exitInfo: exitInfo(),
      autosaveOk,
      keyMap,
      padMap,
      keyOf,
      padThe,
    }),
    runItem: (id) => runItem(id),
    setSetting: (key, value) => setSetting(key, value),
    chooseSlot,
    finishRewind,
    autosave,
    atTitle,
    autos,
    refreshSlots,
    releaseHeld: () => {
      input.held = 0;
      input.owedFrames.clear();
      releaseTouch();
      fastForward.fastHeld = false;
      rewindKeys.rewindKey = false;
      repeater.reset(input.padNavBits);
    },
    swallowHeld: () => {
      // What is still held from the menu (the Enter or the button that chose "Resume") is not for the game.
      for (const code of input.keysDown) input.keysSwallowed.add(code);
      input.padSwallow = true;
    },
    showBadge,
    remember,
    focusPicture,
    wake,
    loadPictures,
    log,
  });
  const { ask, confirmYes, welcome, renderMenu, openMenu, closeMenu, menuBack, setDevice, menuInput, changeSetting } = menu;
  const { bind, endCapture, captureKey, capturePad } = menu;

  const link = companionLink({ state, send, log });

  const { markNow, saveReport, syncMarkButton } = markReport({
    state,
    settings,
    report,
    logLines,
    present,
    presentMode,
    effectiveZoom,
    fillZoom,
    worldZoom,
    touchEl,
    say,
    log,
  });

  const { setSetting, runItem } = menuActions({
    state,
    fastForward,
    settings,
    extraSettings,
    layout: place.layout,
    history,
    keyMap,
    padMap,
    nav,
    bind,
    logView,
    report,
    remember,
    keepMaps,
    lendQuickKey,
    ask,
    confirmYes,
    renderMenu,
    closeMenu,
    menuBack,
    applyVolume,
    applyPicture,
    presentMode,
    chipLine,
    layoutChanged,
    syncWorldZoom,
    syncTouch,
    syncMarkButton,
    refreshInputLine,
    showLog,
    setStep,
    showBadge,
    toggleFullscreen,
    applyCompanion,
    closePanels,
    powerOn,
    startFailed,
    // Leaving the game (Change game, Quit app, the Saves page): the Exit state too, when it is on.
    flushSaves: () => Promise.all([saveExitState(), flushSaves()]).then(() => {}),
    saveFailed: () => saves.exitFailed() || hasPending(),
    willSaveExit: saves.willSaveExit,
    saveState,
    loadState,
    loadExitState,
    undoLoadState,
    undoSaveState,
    loadAuto,
    chooseSlot,
    slotWhen,
    autos,
    markNow,
    saveReport,
    say,
    log,
  });
  const pollPads = padInput({
    rightStick: game.rightStick,
    input,
    fastForward,
    rewindKeys,
    settings,
    padMap,
    nav,
    repeater,
    setDevice,
    openMenu,
    closeMenu,
    menuInput,
    endCapture,
    capturePad,
    quickIsOpen,
    closeQuick,
    toggleQuick,
    togglePause,
    markNow,
    saveState,
    quickLoad,
    stepStateSlot,
    toggleCompanion,
    stepPanels: (delta) => loop.panelStep?.(delta),
    stepDown,
    stepHeld,
    stepUp,
    setStep,
    rewindIsOff,
  });

  keyboardInput({
    state,
    input,
    fastForward,
    rewindKeys,
    settings,
    keyMap,
    nav,
    typeBar,
    noticeEl,
    menuInputOn,
    noteKey,
    releaseTouch,
    setDevice,
    openMenu,
    menuInput,
    endCapture,
    captureKey,
    quickIsOpen,
    openQuick,
    closeQuick,
    toggleFullscreen,
    togglePause,
    toggleFast,
    toggleCompanion,
    stepPanels: (delta) => loop.panelStep?.(delta),
    markNow,
    saveState,
    quickLoad,
    stepStateSlot,
    stepDown,
    stepHeld,
    stepUp,
    setStep,
    rewindIsOff,
    showBadge,
    say,
    log,
  });

  const tick = frameLoop({
    game,
    state,
    input,
    clock,
    loop,
    fastForward,
    rewindKeys,
    settings,
    keyMap,
    padMap,
    history,
    pacer,
    nav,
    timed,
    display,
    canvas,
    stage,
    statusEl,
    hintEl,
    audio,
    audioL,
    audioR,
    link,
    titleButtons: TITLE_BUTTONS,
    pollPads,
    buttonsForFrame,
    syncTouch,
    menuInputOn,
    typeBarOn,
    companionFast,
    atTitle,
    autosave,
    syncHouseRules,
    showBadge,
    refreshBadge,
    heldFast,
    setStep,
    stepHeld,
    startRewind,
    rewindStep,
    finishRewind,
    log,
    say,
    notice,
    report,
  });

  applyPicture();
  if (debug) debugTools(debug, { state, settings, clock, history, display, audioL, audioR, atTitle, autos, autosaveOk, autosaving });
  void powerOn()
    .then(async () => {
      // A bad Exit state is refused; the game starts again from power-on rather than from a half-loaded state.
      if ((await loadExitOnStart()) !== "bad") return;
      await powerOn();
      say("The Exit state could not be loaded: started from power-on.", 5000);
    })
    .catch(startFailed)
    .then(() => {
      if (!nav.isOpen) focusPicture();
      if (timed) setInterval(() => tick(performance.now()), 8);
      else requestAnimationFrame(tick);
    });
  const tweaksNow = (): TweakNow[] =>
    tweakRows(houseRules, state.wideView?.aid).map((row) => ({
      id: row.id,
      label: row.label,
      value: settings[row.id] ?? "off",
      choices: row.choices,
      refused: houseRefused.has(row.id.slice(6)),
    }));
  return {
    machine: () => state.machine,
    saveState: (slot) => (SLOT_NAME.test(slot) ? saveState(slot) : Promise.resolve(false)),
    loadState: (slot) => (SLOT_NAME.test(slot) ? loadState(slot) : Promise.resolve(false)),
    stateSlot: () => settings.slot,
    setStateSlot: (slot) => {
      if (!SLOT_NAME.test(slot)) return false;
      chooseSlot(slot);
      if (nav.isOpen) renderMenu();
      return true;
    },
    canUndo: () => ({ load: undo.canUndoLoad, save: undo.canUndoSave }),
    undoLoadState: () => undoLoadState(),
    undoSaveState: () => undoSaveState(),
    paused: () => state.paused,
    setPaused: (on, by) => {
      if (state.superseded || state.paused === on) return false;
      togglePause(by);
      return true;
    },
    tweaks: tweaksNow,
    setTweak: (key, value) => {
      const row = tweaksNow().find((r) => r.id === key);
      if (!row || row.refused || !row.choices.some((c) => c.value === value)) return false;
      changeSetting(key, value);
      if (nav.isOpen) renderMenu();
      return true;
    },
    setAutoPad: (fn) => {
      loop.autoPad = fn;
    },
    setAutoFast: (fn) => {
      loop.autoFast = fn;
    },
    setBetweenFrames: (fn) => {
      loop.betweenFrames = fn;
    },
    padActions: (pad) => padActions(pad, padMap),
    setPanelStep: (fn) => {
      loop.panelStep = fn;
    },
    setQuickView: setView,
    setLayoutZoom: (zoom) => display.setLayoutZoom(zoom),
    setQuickOpen: (on) => {
      if (on === quickIsOpen()) return false;
      if (on) openQuick();
      else closeQuick();
      return on === quickIsOpen();
    },
    quickOpen: () => quickIsOpen(),
    saveFailed: () => warnSave(),
  };
}
