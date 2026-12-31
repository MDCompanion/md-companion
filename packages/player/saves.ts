// Save states and autosaves: the twelve slots (save, load, the slot chosen, one level of undo each
// way) and the autosaves the server keeps beside them, each with a small picture.

import type { MachineState } from "../machine/src/genesis.ts";
import { decodeState, encodeState } from "../machine/src/state.ts";
import { AUTOSAVE_NOTE_MS, autosaveAllowed, autosaveDue, autosNewestFirst, exitIsOld } from "./autosave.ts";
import type { AutoInfo } from "./autosave.ts";
import { savedWhen } from "./menu.ts";
import { copyMark, fromOtherCopy, OTHER_COPY_ASK, OTHER_COPY_EXIT, OTHER_COPY_LOADED, stateOrigin } from "./othercopy.ts";
import type { GlPresenter } from "./present.ts";
import type { AutosaveClock, PlayerState, SaveRecords } from "./state.ts";
import { stateText, StateUndo, stepSlot } from "./states.ts";
import type { RewindHistory } from "./rewind.ts";
import type { ExitInfo, SavedGame, SlotInfo, StateCopy, Transport } from "./types.ts";

export interface SavesParts {
  state: PlayerState;
  records: SaveRecords;
  /** Gives the cartridge's save file these bytes back (records.ts). */
  putBackBattery: (bytes: Uint8Array<ArrayBuffer>) => void;
  clock: AutosaveClock;
  settings: Record<string, string>;
  query: URLSearchParams;
  history: RewindHistory;
  request: Transport;
  send: (url: string, init: RequestInit) => Promise<Response>;
  fetchBytes: (url: string) => Promise<Uint8Array<ArrayBuffer> | null>;
  remember: (key: string, value: string) => void;
  say: (text: string, ms?: number, kind?: "news") => void;
  log: (text: string) => void;
  warnSave: () => void;
  canSave?: () => boolean;
  savedOk: () => void;
  saveFailedSaid: () => void;
  /** Writes everything kept beside the game's own saves (records.ts). */
  flushSaves: () => Promise<void>;
  present: GlPresenter | null;
  /** True when the picture the renderer last made has map pixels left for the GPU (display.ts). */
  chipFrame: () => boolean;
  atTitle: () => boolean;
  /** Rewind's part in a jump to another moment (a loaded state). */
  finishRewind: () => void;
  jumpingFrom: () => void;
  afterJump: (tag: string) => void;
  /** True when a Tweak changes the word at this address of the ROM (tweakpatch.ts). */
  tweakAt: (at: number) => boolean;
  /** Asks in the app's own confirmation, opened over the paused game; `run` on yes. */
  askInGame: (question: { title: string; body: string; yes: string; no: string }, run: () => void) => void;
  menuOpen: () => boolean;
  menuPage: () => string | null;
  renderMenu: () => void;
}

export function saveStates(parts: SavesParts) {
  const { state, clock, settings, query, history, request, send, fetchBytes, remember, say, log, warnSave, savedOk, saveFailedSaid } =
    parts;
  const { flushSaves, present, chipFrame, atTitle, finishRewind, jumpingFrom, afterJump, menuOpen, menuPage, renderMenu } = parts;
  // Autosave (autosave.ts): whether this address may write one, one under way, the last quiet note, and the autosaves there are.
  const autosaveOk = autosaveAllowed(query);
  /**
   * The load of another copy's state that is being played ("Load anyway"), or null: the machine it
   * went into, and what the cartridge's save file held then, for its undo. Such a game is probably
   * broken, so until the player saves a state of it, loads one of this copy, undoes the load or
   * starts again (a new machine), no autosave and no Exit state goes over the good ones. A new
   * object for each load, so a slow save can tell the game it was made in from a later one.
   */
  let foreign: { machine: PlayerState["machine"]; battery: Uint8Array<ArrayBuffer> | null } | null = null;
  let foreignBeforeLoad = false;
  const playingForeign = () => foreign !== null && foreign.machine === state.machine;
  const foreignNow = () => ({ machine: state.machine, battery: parts.records.batteryFile });
  /** True for a state of another copy of the game than the one played (othercopy.ts). */
  const otherCopy = (from: string | undefined): boolean => fromOtherCopy(from, state.rom, parts.tweakAt);
  const withOther = <T extends StateCopy>(info: T): T => (otherCopy(info.from) ? { ...info, other: true } : info);
  let autosaving = false;
  let lastAutoNote = -1e9;
  let autos: AutoInfo[] = [];
  /**
   * A small picture of the screen as it is now, to go with a saved state. Made from the game's
   * own pixels, not from what is on the screen, so it never carries a filter or screen effect
   * (and does not depend on which canvas is showing).
   */
  const thumbnail = async (): Promise<Blob | null> => {
    if (!state.image) return null;
    const full = document.createElement("canvas");
    full.width = state.image.width;
    full.height = state.image.height;
    // With the map left to the GPU, the renderer's pixels have holes: take the composed picture back from it.
    const whole =
      chipFrame() && present && present.chip && present.chip.width === state.image.width && present.chip.height === state.image.height
        ? new ImageData(new Uint8ClampedArray(present.chip.read().buffer), state.image.width, state.image.height)
        : state.image;
    full.getContext("2d")!.putImageData(whole, 0, 0);
    const small = document.createElement("canvas");
    small.width = 192;
    small.height = Math.max(1, Math.round((192 * full.height) / full.width));
    small.getContext("2d")!.drawImage(full, 0, 0, small.width, small.height);
    return new Promise((done) => small.toBlob(done, "image/png"));
  };

  let slots: SlotInfo[] = [];
  /** When the Exit state was saved (null: there is none), and whether it has a picture. */
  let exitInfo: ExitInfo = { savedAt: null, thumb: false };
  const refreshSlots = async () => {
    try {
      const res = await request("/save/slots");
      if (res.ok) slots = ((await res.json()) as SlotInfo[]).map(withOther);
      const exit = await request("/save/exitinfo");
      if (exit.ok) exitInfo = withOther((await exit.json()) as ExitInfo);
    } catch {
      // the server is away: the list stays as it was
    }
    if (menuPage() === "game" || menuPage() === "states" || menuPage() === "slotpage") renderMenu();
    await refreshAutos();
  };
  /** The slot that Save state, Load state, F5 and F8 use (the State slot row). */
  const chooseSlot = (slot: string) => {
    settings.slot = slot;
    remember("slot", slot);
  };
  /** One level of Undo load state and Undo save state, in memory only (states.ts). */
  const undo = new StateUndo();
  /** When a slot was saved, as the menu writes it, or null for an empty one (from the last list read). */
  const slotWhen = (slot: string | number): string | null => {
    const info = slots.find((s) => String(s.slot) === String(slot));
    return info && info.savedAt !== null ? savedWhen(info.savedAt, new Date()) : null;
  };
  /** F7 (Shift+F7 back) and View/Back with the D-pad: the next or previous slot, and what it holds. */
  const stepStateSlot = async (step: number) => {
    chooseSlot(stepSlot(settings.slot, step));
    const shown = settings.slot;
    say(stateText.slot(shown, slotWhen(shown)), 1800); // at once, from the list as last read
    await refreshSlots();
    if (settings.slot === shown) say(stateText.slot(shown, slotWhen(shown)), 1800);
  };
  /** The game as it is now, as a state file (for Undo load state). */
  const playNow = (): Uint8Array | null =>
    state.machine && state.feed ? encodeState(withView({ machine: state.machine.snapshot(), tag: state.feed.tag })) : null;
  const readState = (url: string) =>
    fetchBytes(url).catch(() => {
      say("Could not read the saved state. Check storage and try again.");
      return undefined;
    });

  /** A state to save, with the mark of its copy and what the wide view's rules keep for this moment, if anything. */
  const withView = (saved: SavedGame): SavedGame => ({
    ...saved,
    ...(state.rom ? { copy: copyMark(state.rom) } : {}),
    ...(state.wideView && state.wideView.stateSave ? { view: state.wideView.stateSave() } : {}),
  });

  const saveState = async (slot: string): Promise<boolean> => {
    if (!state.machine || !state.feed || state.superseded) return false;
    if (state.rewinding) finishRewind(); // saving takes up the moment shown
    const savedIn = foreign;
    const saved: SavedGame = withView({ machine: state.machine.snapshot(), tag: state.feed.tag });
    const picture = await thumbnail().catch(() => null);
    // What the slot holds now, so Undo save state can put it back (nothing, for an empty slot).
    try {
      const before = await fetchBytes(`/save/state${slot}`);
      const beforeThumb = before ? await fetchBytes(`/save/thumb${slot}`) : null;
      const res = await send(`/save/state${slot}`, { method: "PUT", body: encodeState(saved) });
      if (res.ok && picture) {
        const kept = await send(`/save/thumb${slot}`, { method: "PUT", body: picture }).catch(() => null);
        if (!kept || !kept.ok) log(`slot ${slot}: its picture could not be saved`);
      }
      if (res.ok) {
        chooseSlot(slot);
        // The player keeps this game: it plays on as any other. Not one loaded while this was being written.
        if (foreign === savedIn) foreign = null;
        savedOk();
        undo.saved(before ? { slot, state: before, thumb: beforeThumb } : null);
        void refreshSlots();
      } else saveFailedSaid();
      say(res.ok ? stateText.saved(slot) : stateText.saveFailed);
      return res.ok;
    } catch {
      saveFailedSaid();
      say(stateText.saveFailed);
      return false;
    }
  };

  /** Puts a saved state (a slot's or an autosave's file) into the machine. */
  const applySaved = (bytes: Uint8Array): boolean => {
    if (!state.machine || !state.feed || state.superseded) return false;
    try {
      const decoded = decodeState(bytes) as SavedGame | MachineState;
      // Files from before playthrough tags hold the machine alone.
      const saved: SavedGame = "machine" in decoded ? decoded : { machine: decoded, tag: "" };
      if (state.rewinding) finishRewind();
      jumpingFrom();
      const before = withView({ machine: state.machine.snapshot(), tag: state.feed.tag });
      try {
        state.machine.restore(saved.machine);
        state.wideView?.stateLoad?.(typeof saved.view === "string" ? saved.view : null);
      } catch (error) {
        // A bad state can fail after replacing the cartridge save.
        state.machine.restore(before.machine);
        state.wideView?.stateLoad?.(before.view ?? null);
        throw error;
      }
      afterJump(saved.tag); // a loaded state is past any opening, and brings its playthrough
      // The history belongs to the time just left, and the loaded moment is not new play.
      history.clear();
      clock.playMs = 0;
      clock.frames = 0;
      clock.touched = false;
      return true;
    } catch (e) {
      say(String(e));
      return false;
    }
  };

  /**
   * Loads a state the player chose and says so. One from another copy of the game asks first:
   * "asked" then, and the answer does the rest.
   */
  const loadChosen = (bytes: Uint8Array, said: string, loaded?: () => void, anyway = false): "loaded" | "bad" | "asked" => {
    const other = otherCopy(stateOrigin(bytes));
    if (other && !anyway) {
      parts.askInGame(OTHER_COPY_ASK, () => void loadChosen(bytes, said, loaded, true));
      return "asked";
    }
    const play = playNow();
    const before = playingForeign();
    if (!applySaved(bytes)) return "bad";
    if (play) undo.loading(play);
    foreignBeforeLoad = before;
    foreign = other ? foreignNow() : null;
    loaded?.();
    say(other ? `${said}. ${OTHER_COPY_LOADED}` : said, other ? 5000 : undefined);
    return "loaded";
  };

  const loadState = async (slot: string): Promise<boolean> => {
    if (!state.machine || !state.feed || state.superseded) return false;
    const bytes = await readState(`/save/state${slot}`);
    if (bytes === undefined) return false;
    if (!bytes) {
      say(stateText.empty(slot));
      return false;
    }
    return loadChosen(bytes, stateText.loaded(slot), () => chooseSlot(slot)) === "loaded";
  };

  /** Undo load state: back to the play that the last load left (once). */
  const undoLoadState = async (): Promise<boolean> => {
    if (!state.machine || !state.feed || state.superseded) return false;
    const play = undo.takeLoad();
    if (!play) {
      say(stateText.noUndoLoad);
      return false;
    }
    if (!applySaved(play)) {
      undo.loading(play);
      return false;
    }
    // What the other copy's game wrote as the cartridge's own save is undone in its file too; not
    // after a reset, when this copy may have saved there since.
    const battery = playingForeign() ? (foreign!.battery ?? state.machine.battery?.slice()) : null;
    if (battery && parts.records.batteryFile !== foreign!.battery) parts.putBackBattery(battery);
    foreign = foreignBeforeLoad ? foreignNow() : null;
    say(stateText.loadUndone);
    return true;
  };
  /** Undo save state: the slot the last save went over gets back what it held (once). */
  const undoSaveState = async (): Promise<boolean> => {
    if (state.superseded) return false;
    const before = undo.takeSave();
    if (!before) {
      say(stateText.noUndoSave);
      return false;
    }
    try {
      const res = await send(`/save/state${before.slot}`, { method: "PUT", body: before.state });
      if (!res.ok) throw new Error(String(res.status));
      if (before.thumb) {
        const kept = await send(`/save/thumb${before.slot}`, { method: "PUT", body: before.thumb }).catch(() => null);
        if (!kept || !kept.ok) log(`slot ${before.slot}: its picture could not be put back`);
      }
      say(stateText.saveUndone);
      void refreshSlots();
      return true;
    } catch {
      if (!undo.canUndoSave) undo.saved(before);
      say(stateText.saveFailed);
      return false;
    }
  };

  /** Loads autosave file `n` (the quick slot for F5 and F8 stays as it was). */
  const loadAuto = async (n: number): Promise<boolean> => {
    if (!state.machine || !state.feed || state.superseded) return false;
    const bytes = await readState(`/save/auto${n}`);
    if (bytes === undefined) return false;
    if (!bytes) {
      say("That autosave is no longer there.");
      void refreshAutos();
      return false;
    }
    return loadChosen(bytes, "Loaded the autosave") === "loaded";
  };

  // ---------------------------------------------------------------- Exit state
  // A state of its own (/save/exit, its picture /save/exitthumb), apart from the twelve slots and the
  // autosaves, so leaving at a bad moment never writes over a state the player made.

  let exitWrite: Promise<void> | null = null;
  let exitFailed = false;
  let unreadableExit = false;
  const exitEnabled = () => settings.exitsave === "on" && autosaveOk && parts.canSave?.() !== false;
  const exitEligible = () =>
    exitEnabled() &&
    !playingForeign() &&
    !!state.machine &&
    !!state.feed &&
    !state.superseded &&
    !state.machine.cpu.halted &&
    !state.rewinding &&
    !atTitle() &&
    !state.skippingOpening;
  /** Saves the Exit state when Auto save state on exit is on: never on the title screen, while rewinding, or at a test address. */
  const saveExitState = (): Promise<void> => {
    if (exitWrite) return exitWrite;
    if (!exitEligible() || !state.machine || !state.feed) return Promise.resolve();
    if (unreadableExit) {
      exitFailed = true;
      warnSave();
      return Promise.resolve();
    }
    const body = encodeState(withView({ machine: state.machine.snapshot(), tag: state.feed.tag }));
    const pictureDone = thumbnail().catch(() => null);
    exitWrite = (async () => {
      try {
        const res = await send("/save/exit", { method: "PUT", body });
        if (!res.ok) throw new Error(String(res.status));
        exitFailed = false;
        const picture = await pictureDone;
        if (picture) await send("/save/exitthumb", { method: "PUT", body: picture }).catch(() => null);
        log("saved the Exit state");
      } catch (e) {
        exitFailed = true;
        warnSave();
        log(`the Exit state was not saved: ${String(e)}`);
      } finally {
        exitWrite = null;
      }
    })();
    return exitWrite;
  };
  /** Loads the Exit state; a file that will not load is refused as any state is. At start one from another copy is left where it is. */
  const loadExitState = async (atStart = false): Promise<"none" | "loaded" | "bad" | "asked"> => {
    if (!state.machine || !state.feed || state.superseded) return "none";
    const bytes = await readState("/save/exit");
    unreadableExit = bytes === undefined;
    if (bytes === undefined) return "bad";
    if (!bytes) return "none";
    if (atStart && otherCopy(stateOrigin(bytes))) {
      say(OTHER_COPY_EXIT, 7000);
      return "none";
    }
    return loadChosen(bytes, "Loaded the Exit state");
  };
  /** Whether a slot, an autosave or the cartridge's save is newer than the Exit state (autosave.ts, exitIsOld). */
  const newerThanExit = async (): Promise<boolean> => {
    const read = async (url: string) => (await request(url)).json();
    try {
      const exit = (await read("/save/exitinfo")) as ExitInfo;
      const states = [...((await read("/save/slots")) as SlotInfo[]), ...((await read("/save/autos")) as AutoInfo[])];
      return exitIsOld(exit.savedAt, [exit.battery, ...states.map((s) => s.savedAt)], Date.now());
    } catch {
      return false; // the lists cannot be read: reading the Exit state itself says so
    }
  };
  /**
   * At start: the Exit state, only when Auto load state on start is on (and not at a test address),
   * and never one older than another save of this game. It stays in All states for the player to load.
   */
  const loadExitOnStart = async (): Promise<"none" | "loaded" | "bad" | "asked"> => {
    if (settings.exitload !== "on" || !autosaveOk) return "none";
    if (await newerThanExit()) {
      say("Your save is newer than the Exit state. To load the Exit state, use All states until you leave the game.", 7000);
      return "none";
    }
    return loadExitState(true);
  };

  /** The autosaves there are, newest first, from the server. */
  async function refreshAutos(): Promise<void> {
    try {
      const res = await request("/save/autos");
      if (res.ok) autos = autosNewestFirst((await res.json()) as AutoInfo[]).map(withOther);
    } catch {
      // the server is away: the list stays as it was
    }
    if (menuPage() === "autos" || menuPage() === "states" || menuPage() === "game") renderMenu();
  }

  let nextRetry = 0;
  /**
   * Writes an autosave if one is due (autosave.ts says when). The state and its picture are
   * taken at once; the server puts them in its own files (the last three are kept), never in
   * the twelve slots.
   */
  const autosave = (reason: "timer" | "menu" | "hidden") => {
    if (autosaving || playingForeign() || !state.machine || !state.feed || parts.canSave?.() === false) return;
    if (reason === "timer" && performance.now() < nextRetry) return;
    const due = autosaveDue({
      everyMinutes: Number(settings.autosave),
      playMs: clock.playMs,
      frames: clock.frames,
      reason,
      atTitle: atTitle() || state.skippingOpening,
      untouched: !clock.touched,
      settling: state.feed.settling,
      rewinding: state.rewinding,
      stopped: state.superseded || state.machine.cpu.halted,
      allowed: autosaveOk,
    });
    if (!due) return;
    autosaving = true;
    // The clock before this write, put back (with the play since) if the write fails, so the next try is not a whole interval away.
    const before = { playMs: clock.playMs, frames: clock.frames, touched: clock.touched };
    const restoreClock = () => {
      nextRetry = performance.now() + 5000;
      clock.playMs += before.playMs;
      clock.frames += before.frames;
      clock.touched = clock.touched || before.touched;
    };
    clock.playMs = 0;
    clock.frames = 0;
    clock.touched = false;
    const body = encodeState(withView({ machine: state.machine.snapshot(), tag: state.feed.tag }));
    const pictureDone = thumbnail().catch(() => null);
    void (async () => {
      try {
        const res = await send("/save/auto", { method: "PUT", body });
        if (!res.ok) {
          log(`autosave (${reason}) refused: ${res.status}`);
          restoreClock();
          warnSave();
          return;
        }
        savedOk();
        const { auto } = (await res.json()) as { auto: number };
        const picture = await pictureDone;
        if (picture) {
          const kept = await send(`/save/autothumb${auto}`, { method: "PUT", body: picture }).catch(() => null);
          if (!kept || !kept.ok) log(`autosave file ${auto}: its picture could not be saved`);
        }
        log(`autosaved (${reason}) into autosave file ${auto}`);
        // A quiet note, not more than once a minute, and only when it can be seen.
        if (reason === "timer" && !menuOpen() && !document.hidden && performance.now() - lastAutoNote > AUTOSAVE_NOTE_MS) {
          lastAutoNote = performance.now();
          say("Autosaved", 1600, "news");
        }
      } catch (e) {
        log(`autosave (${reason}) failed: ${String(e)}`);
        restoreClock();
        warnSave();
      } finally {
        autosaving = false;
        void refreshAutos();
      }
    })();
  };
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) return;
    autosave("hidden");
    void saveExitState(); // the app may be closed by the system after this
    void flushSaves();
  });

  // Load on one press, as other emulators do: Undo load state covers a mistake.
  const quickLoad = () => loadState(settings.slot);
  return {
    /** The slots as last read from the server. */
    slots: () => slots,
    /** The autosaves there are, newest first, as last read. */
    autos: () => autos,
    autosaveOk,
    otherCopy,
    /** True while no autosave is written because another version's state was loaded. */
    autosavePaused: playingForeign,
    /** True while an autosave is being written. */
    autosaving: () => autosaving,
    undo,
    refreshSlots,
    chooseSlot,
    slotWhen,
    stepStateSlot,
    saveState,
    loadState,
    undoLoadState,
    undoSaveState,
    loadAuto,
    exitInfo: () => exitInfo,
    willSaveExit: () => exitEligible() && !unreadableExit,
    /** True when leaving loses nothing: both exit settings are on, and the Exit state can be written or the title screen shows. */
    comesBack: () => exitEnabled() && settings.exitload === "on" && !unreadableExit && !playingForeign() && (exitEligible() || atTitle()),
    exitFailed: () => exitEnabled() && exitFailed,
    saveExitState,
    loadExitState: () => loadExitState(),
    loadExitOnStart,
    refreshAutos,
    autosave,
    quickLoad,
  };
}
