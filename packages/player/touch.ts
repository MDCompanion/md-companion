// On-screen buttons. Each finger is its own pointer, so a direction and a face button can be
// held together. The mask is read with the keys and the controller (mountPlayer's buttonsForFrame).

import type { GameModule } from "../machine/src/game.ts";
import { buttonMask } from "../machine/src/genesis.ts";

/** On-screen buttons are offered except in the PC program (a PC or the Deck), which has keys or a pad. */
export const touchOffered = () => !("desktop" in globalThis);

type ControllerHint = "controllerPresent" | "builtInController";

/** A device whose controller is part of it (a Retroid handheld, a page marked as a handheld): its help speaks of buttons, not keys. */
export const controllerFirst = () =>
  nativeController(globalThis, "builtInController") ||
  (typeof document !== "undefined" && document.documentElement?.dataset?.defaults === "handheld");

export function nativeController(scope: object = globalThis, hint: ControllerHint = "controllerPresent"): boolean {
  const app = (scope as { megadriveApp?: Partial<Record<ControllerHint, () => boolean>> }).megadriveApp;
  try {
    return app?.[hint]?.() === true;
  } catch {
    return false;
  }
}

export interface TouchParts {
  game: GameModule;
  settings: Record<string, string>;
  /** The stage's part with this data-id. */
  part: (id: string) => HTMLElement;
  root: HTMLElement;
  stage: HTMLElement;
  /** The canvas that shows the picture now. */
  surface: () => HTMLCanvasElement;
  markNow: () => void;
  openMenu: (page: string) => void;
  toggleQuick: () => void;
}

export function touchControls({ game, settings, part, root, stage, surface, markNow, openMenu, toggleQuick }: TouchParts) {
  const touchEl = part("touch");
  const dpadEl = touchEl.querySelector(`[data-touch="pad"]`) as HTMLElement;
  const faceEl = part("face");
  let touchMask = 0;
  let hideForKey = false;
  let sawTouch = false;
  // A tap can dismiss a phone's false controller report, but a handheld's built-in pad stays.
  const builtInPad = nativeController(globalThis, "builtInController");
  let nativePad = nativeController();
  const fingers = new Map<number, { kind: string; x: number; y: number; el: HTMLElement }>();
  if (game.sixButton) faceEl.classList.add("sfp-sixpad");

  const coarseScreen = () => navigator.maxTouchPoints > 0 || window.matchMedia("(pointer: coarse)").matches || sawTouch;
  const padConnected = () => {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const pad of pads) if (pad && pad.connected !== false) return true;
    return nativePad;
  };
  const touchWanted = () => {
    if (!touchOffered() || settings.touch === "off") return false;
    if (settings.touch === "on") return true;
    return !builtInPad && coarseScreen() && !padConnected() && !hideForKey;
  };
  /** A slide on the pad: past the middle is a direction; both axes together is a diagonal. */
  const padBits = (el: HTMLElement, x: number, y: number): number => {
    const box = el.getBoundingClientRect();
    const dx = x - (box.left + box.width / 2);
    const dy = y - (box.top + box.height / 2);
    const dead = box.width * 0.18;
    if (dx * dx + dy * dy < dead * dead) return 0;
    let mask = 0;
    const ax = Math.abs(dx);
    const ay = Math.abs(dy);
    if (ay > dead * 0.65 && ay > ax * 0.4) mask |= buttonMask(dy < 0 ? "Up" : "Down");
    if (ax > dead * 0.65 && ax > ay * 0.4) mask |= buttonMask(dx < 0 ? "Left" : "Right");
    return mask;
  };
  const paintTouch = () => {
    dpadEl.classList.toggle("sfp-down", (touchMask & buttonMask(["Up", "Down", "Left", "Right"])) !== 0);
    for (const btn of touchEl.querySelectorAll<HTMLElement>(".sfp-tbtn, .sfp-tstart")) {
      const name = btn.getAttribute("data-touch");
      btn.classList.toggle("sfp-down", !!name && (touchMask & buttonMask(name)) !== 0);
    }
  };
  const rebuildTouch = () => {
    let mask = 0;
    for (const finger of fingers.values()) {
      mask |= finger.kind === "pad" ? padBits(finger.el, finger.x, finger.y) : buttonMask(finger.kind);
    }
    touchMask = mask;
    paintTouch();
  };
  const releaseTouch = () => {
    fingers.clear();
    touchMask = 0;
    paintTouch();
  };
  /** Puts each cluster in the margin beside the picture when that margin is wide enough. */
  const placeTouch = () => {
    if (touchEl.hidden) return;
    const st = stage.getBoundingClientRect();
    const pic = surface().getBoundingClientRect();
    const gapL = pic.left - st.left;
    const gapR = st.right - pic.right;
    const gapB = st.bottom - pic.bottom;
    const dWant = Math.max(108, Math.min(168, Math.round(Math.min(st.width, st.height) * 0.34)));
    const btn = Math.max(48, Math.round(dWant * 0.42));
    // A margin that can hold a 44px control gets the cluster; otherwise the cluster sits on the corner.
    const fits = (gap: number, count: number, want: number) => {
      const room = gap - 16;
      const size = Math.floor((room - 8 * (count - 1)) / count);
      if (size < 44) return 0;
      return Math.min(want, size);
    };
    const d = fits(gapL, 1, dWant) || dWant;
    const columns = game.sixButton ? 3 : 1;
    const rows = game.sixButton ? 2 : 3;
    const faceBtn = fits(gapR, columns, btn) || btn;
    dpadEl.style.width = `${d}px`;
    dpadEl.style.height = `${d}px`;
    faceEl.style.setProperty("--s", `${faceBtn}px`);
    const faceW = faceBtn * columns + 8 * (columns - 1);
    const faceH = faceBtn * rows + 8 * (rows - 1);
    if (gapL >= d + 16) {
      dpadEl.style.left = `${Math.max(8, (gapL - d) / 2)}px`;
      dpadEl.style.bottom = `${Math.max(8, (st.height - d) / 2)}px`;
    } else {
      dpadEl.style.left = "12px";
      dpadEl.style.bottom = "12px";
    }
    if (gapR >= faceW + 16) {
      faceEl.style.right = `${Math.max(8, (gapR - faceW) / 2)}px`;
      faceEl.style.bottom = `${Math.max(8, (st.height - faceH) / 2)}px`;
    } else {
      faceEl.style.right = "12px";
      faceEl.style.bottom = "12px";
    }
    const start = touchEl.querySelector(`[data-touch="Start"]`) as HTMLElement;
    start.style.left = "50%";
    start.style.width = `${Math.round(btn * 1.35)}px`;
    start.style.height = `${btn}px`;
    start.style.transform = "translateX(-50%)";
    start.style.bottom = gapB >= btn + 12 ? `${Math.max(8, (gapB - btn) / 2)}px` : "8px";
    const menu = touchEl.querySelector(`[data-touch="menu"]`) as HTMLElement;
    menu.style.top = "10px";
    menu.style.right = "10px";
    menu.style.width = "44px";
    menu.style.height = "44px";
  };
  const syncTouch = () => {
    const show = touchWanted();
    const was = !touchEl.hidden;
    touchEl.hidden = !show;
    root.classList.toggle("sfp-touchon", show);
    if (!show) {
      if (touchMask || fingers.size) releaseTouch();
      return;
    }
    if (!was) placeTouch();
  };
  const noteKey = () => {
    if (settings.touch !== "auto" || hideForKey) return;
    hideForKey = true;
    syncTouch();
  };
  const touchTarget = (e: Event) => (e.target as HTMLElement | null)?.closest?.("[data-touch]") as HTMLElement | null;
  const touchDown = (e: PointerEvent) => {
    const el = touchTarget(e);
    if (!el || !touchEl.contains(el)) return;
    e.preventDefault();
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* the pointer is not one the browser is tracking */
    }
    const kind = el.getAttribute("data-touch") ?? "";
    if (kind === "menu") {
      openMenu("main");
      return;
    }
    if (kind === "quick") {
      toggleQuick();
      return;
    }
    if (kind === "mark") {
      markNow();
      return;
    }
    fingers.set(e.pointerId, { kind, x: e.clientX, y: e.clientY, el });
    rebuildTouch();
  };
  const touchMove = (e: PointerEvent) => {
    const finger = fingers.get(e.pointerId);
    if (!finger) return;
    e.preventDefault();
    finger.x = e.clientX;
    finger.y = e.clientY;
    rebuildTouch();
  };
  const touchUp = (e: PointerEvent) => {
    if (!fingers.delete(e.pointerId)) return;
    rebuildTouch();
  };
  touchEl.addEventListener("pointerdown", touchDown);
  touchEl.addEventListener("pointermove", touchMove);
  touchEl.addEventListener("pointerup", touchUp);
  touchEl.addEventListener("pointercancel", touchUp);
  touchEl.addEventListener("contextmenu", (e) => e.preventDefault());
  stage.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "touch" && e.pointerType !== "pen") return;
    // Android can report a controller that the WebView cannot use. A real web pad still takes priority.
    nativePad = false;
    sawTouch = true;
    hideForKey = false;
    syncTouch();
  });
  window.addEventListener("controllerchange", () => {
    nativePad = nativeController();
    syncTouch();
  });
  window.addEventListener("gamepadconnected", () => syncTouch());
  window.addEventListener("gamepaddisconnected", () => syncTouch());
  syncTouch();

  return {
    el: touchEl,
    /** The buttons the fingers hold now. */
    mask: () => touchMask,
    /** Whether the screen has been touched (a touch screen, whatever it reports). */
    sawTouch: () => sawTouch,
    release: releaseTouch,
    place: placeTouch,
    sync: syncTouch,
    noteKey,
  };
}
