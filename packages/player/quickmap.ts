// A game's map over the picture (QuickView, given by the game's companion): opening it pauses
// the game, it is drawn again a few times a second, and its key or Esc closes it. The game's own
// map key is lent to the "map" action while the player has given that action none.

import type { Keymap } from "./keymap.ts";
import type { MenuNav } from "./menu.ts";
import type { InputState, PlayerState, RewindKeys, SpeedState } from "./state.ts";
import { controllerFirst } from "./touch.ts";
import type { QuickView } from "./types.ts";

export interface QuickParts {
  state: PlayerState;
  input: InputState;
  fastForward: SpeedState;
  rewindKeys: RewindKeys;
  keyMap: Keymap;
  nav: MenuNav;
  /** The stage's part with this data-id. */
  part: (id: string) => HTMLElement;
  /** The touch buttons' box (touch.ts), which has the map's own button. */
  touchEl: HTMLElement;
  keyOf: (action: string) => string;
  releaseTouch: () => void;
  finishRewind: () => void;
  togglePause: () => void;
  setDevice: (now: "keys" | "pad" | "pointer") => void;
  focusPicture: () => void;
  wake: () => void;
  log: (text: string) => void;
}

export function quickMap(parts: QuickParts) {
  const { state, input, fastForward, rewindKeys, keyMap, nav, part, touchEl, keyOf, releaseTouch, finishRewind, togglePause } = parts;
  const { setDevice, focusPicture, wake, log } = parts;

  let quickView: QuickView | null = null;
  let quickTimer = 0;
  /** True when opening the picture paused the game, so closing it lets the game run again. */
  let quickPausedIt = false;
  const quickEl = part("quick");
  const quickRoot = part("quickroot");
  const quickBtn = part("quickbtn");
  const quickTouch = touchEl.querySelector(`[data-touch="quick"]`) as HTMLElement;
  function quickIsOpen(): boolean {
    return !quickEl.hidden;
  }
  const drawQuick = () => {
    if (!quickView || quickEl.hidden) return;
    try {
      quickView.draw(quickRoot, { width: quickRoot.clientWidth, height: quickRoot.clientHeight });
    } catch (err) {
      log(`quick view: ${String(err)}`); // a companion's fault never stops the game
    }
  };
  /** Puts the game's own map key on the "map" action while the player has given it none and the key is free (QuickView.key). */
  function lendQuickKey(): void {
    if (input.mapKeyLent && keyMap.get("map").join() !== input.mapKeyLent) input.mapKeyLent = ""; // the player chose another
    const key = quickView?.key;
    if (!key || input.mapKeyLent || keyMap.codes("map").length || keyMap.find(key)) return;
    if (keyMap.rebind("map", 0, key).ok) input.mapKeyLent = key;
  }
  const syncQuick = () => {
    lendQuickKey();
    quickBtn.hidden = !quickView;
    quickTouch.hidden = !quickView;
    if (!quickView) return;
    const key = keyOf("map");
    quickBtn.title = key ? `${quickView.label} (${key})` : quickView.label;
    quickBtn.setAttribute("aria-label", quickView.label);
    quickTouch.setAttribute("aria-label", quickView.label);
  };
  function openQuick(): void {
    if (!quickView || state.superseded || nav.isOpen || quickIsOpen()) return;
    if (state.rewinding) finishRewind();
    // Nothing held goes on being pressed in the game behind the picture.
    input.held = 0;
    input.owedFrames.clear();
    releaseTouch();
    fastForward.fastHeld = false;
    rewindKeys.rewindKey = false;
    quickPausedIt = !state.paused;
    if (!state.paused) togglePause();
    part("quicktitle").textContent = quickView.label;
    const key = keyOf("map");
    // A handheld: Select + Start always closes it (pad.ts), wherever Menu is bound.
    part("quicknote").textContent = controllerFirst()
      ? "Paused. Select + Start or this button closes it."
      : `Paused. ${key ? `${key}, ` : ""}Esc or this button closes it.`;
    quickEl.hidden = false;
    drawQuick();
    quickTimer = setInterval(drawQuick, 250) as unknown as number;
    log("quick view opened");
  }
  function closeQuick(): void {
    if (!quickIsOpen()) return;
    quickEl.hidden = true;
    clearInterval(quickTimer);
    if (quickPausedIt && state.paused) togglePause();
    quickPausedIt = false;
    // What is still held (the key or button that closed it) is not for the game.
    for (const code of input.keysDown) input.keysSwallowed.add(code);
    input.padSwallow = true;
    log("quick view closed");
    focusPicture();
    wake();
  }
  function toggleQuick(): void {
    if (quickIsOpen()) closeQuick();
    else openQuick();
  }
  quickBtn.addEventListener("click", () => {
    setDevice("pointer");
    openQuick();
  });
  part("quickclose").addEventListener("click", () => closeQuick());
  syncQuick();
  /** A game's map is given (or taken away) by its companion (PlayerHandle.setQuickView). */
  const setView = (view: QuickView | null) => {
    if (!view) closeQuick();
    quickView = view;
    syncQuick();
    if (quickIsOpen()) drawQuick();
  };
  return { quickView: () => quickView, setView, quickIsOpen, openQuick, closeQuick, toggleQuick, lendQuickKey };
}
