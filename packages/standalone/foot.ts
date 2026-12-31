// The line at the foot of the pages with no game on them, and the letters of those pages: the game
// list, Add games, the saves, About, and the questions over them. The line names the controls that
// work now on the device in the player's hands. Browser only.

import { padButtonLabel } from "../player/keymap.ts";
import { esc, kbd } from "../player/pagekit.ts";
import { HAND_LETTERS, HELD_LETTERS, HELD_SCREEN } from "../player/style.ts";
import { HAND_SCREEN, controllerFirst, controllerOnly, touchOffered } from "../player/touch.ts";
import { DIALOG_STYLE, PAD_NUMBERS, PAGE, onInput, onMove } from "./nav.ts";
import type { NavState, PadPress } from "./nav.ts";

/** What the player works the page with: a controller, keys and a mouse, or a finger alone. */
export type Device = "pad" | "keys" | "touch";
/** One control of the foot: its buttons (none for keys, a mouse or a finger, whose words say it all), and what it does. */
export type Control = [buttons: string[], does: string];

/** A control of a controller: its buttons, by the app's one name for each, and what they do. */
export const button = (does: string, ...presses: PadPress[]): Control => [presses.map((p) => padButtonLabel(PAD_NUMBERS[p])), does];
export const says = (...words: string[]): Control[] => words.map((w) => [[], w]);

export const footHtml = (controls: Control[]): string =>
  controls.map(([buttons, does]) => `<span>${buttons.length ? `${kbd(buttons)} ` : ""}${esc(does)}</span>`).join("");

/** The pages and their questions in letters of one size, on a screen held in the hands. */
const inHand = (page: string, size: string) => `
  ${[".gl", ".psc-page", ".psc-foot", ".psc-dialog"].map((part) => `${page}.gl-on ${part}`).join(", ")} { font-size: ${size}; }
  ${page}.gl-on .psc-dialog::backdrop { bottom: calc(2.05 * ${size}); }`;

export const FOOT_STYLE = `${DIALOG_STYLE}
/* The page and its dialog share one mark. Moving it never resizes a row. */
:is(.psc-page, .psc-dialog) .psc-item.sel { border-color: #93baff; background: #25385a; color: #fff; }
:is(.psc-page, .psc-dialog) .psc-item.sel .n { color: #fff; }
:is(.psc-page, .psc-dialog) .psc-item:focus-visible { outline: 1px dotted #bbc9e0; outline-offset: -4px; }
:is(.psc-page, .psc-dialog) .psc-item.sel:focus-visible { outline: 2px solid #93baff; outline-offset: -2px; }
.gl kbd, .psc-foot kbd { flex: none; display: inline-block; min-width: 1.5em; text-align: center; background: #191f2b; border: 1px solid #52627e; border-radius: 6px; padding: 0 .35em; font: 600 1em/1.4 system-ui, "Segoe UI", Roboto, sans-serif; color: #fff; }
/* The controls that work now: whole ones only; what has no room is left out rather than cut. */
.gl-foot { box-sizing: border-box; flex: none; height: 2.05em; overflow: hidden; display: flex; flex-wrap: wrap; column-gap: 1em; padding: 0 .6em; border-top: 1px solid #2a3040; background: #0d1018; }
.gl-foot > span { flex: none; height: 2.05em; display: flex; align-items: center; gap: .35em; white-space: nowrap; }
.gl-foot.gl-words > span + span::before { content: "·"; margin-right: .65em; }
.psc-foot { position: fixed; left: 0; right: 0; bottom: 0; color: #e6e9f0; font: 18px/1.3 system-ui, "Segoe UI", Roboto, sans-serif; }
.gl-on .psc-page { border-bottom: 2.05em solid transparent; }
/* Questions stand above the foot, which goes on naming the buttons. */
.gl-on .psc-dialog { margin-bottom: 2.6em; max-height: calc(100vh - 3.4em); min-width: min(20em, 90vw); }
.gl-on .psc-dialog::backdrop { bottom: 37px; }
.gl-on .psc-dialog form { max-height: calc(100vh - 5.4em); overflow: auto; }
.gl-on .psc-dialog .psc-folder { height: calc(100vh - 5.4em); }
@media ${HELD_SCREEN} {${inHand("html.gl-held", HELD_LETTERS)} }
@media ${HAND_SCREEN} {${inHand("html", HAND_LETTERS)} }
`;

/** Gives this page the letters of the screen it is on. */
function setLetters(): void {
  document.documentElement.classList.toggle("gl-held", controllerFirst());
  document.documentElement.classList.add("gl-on");
}

/** Whether the player last used a controller or keys here: a page is told of a controller only once a button of it is pressed. */
const INPUT_KEY = "psc.list.input";

export interface Hands {
  /** A window with a mouse. */
  pc: boolean;
  device(): Device;
  uses(now: Device): void;
}

/** Follows what the player works this page with; `changed` runs when it is something else. On a handheld it is always its controller, as in the menu. */
export function watchHands(changed: () => void): Hands {
  setLetters();
  const pc = !controllerOnly() && !(typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches);
  const kept = (value?: Device): string | null => {
    try {
      if (value) localStorage.setItem(INPUT_KEY, value);
      return localStorage.getItem(INPUT_KEY);
    } catch {
      return null;
    }
  };
  const first = () => ((kept() ?? (controllerFirst() ? "pad" : "keys")) === "pad" ? "pad" : "keys");
  let used: Device = pc || !touchOffered() ? first() : "touch";
  const uses = (now: Device) => {
    if (used === now) return;
    used = now;
    if (now !== "touch") kept(now);
    changed();
  };
  onInput((now, key) => {
    // On a touch screen a key in a box is the system's own keyboard, worked by a finger.
    if (pc || (key?.target as HTMLElement | null | undefined)?.tagName !== "INPUT") uses(now);
  });
  return { pc, device: () => (controllerOnly() ? "pad" : used), uses };
}

/** What works on a page or a question of rows (nav.ts), with the mark on this row. */
export function rowControls(device: Device, { item, count, more }: NavState): Control[] {
  const box = item?.querySelector<HTMLInputElement>('input[type="checkbox"]');
  // A box to type in is for a finger or keys: a controller's button does not type there.
  const typed = item?.tagName === "INPUT";
  const does = typed ? "" : box ? (box.checked ? "Untick" : "Tick") : (item?.dataset.does ?? "Choose");
  const start = more.start?.word() ?? "";
  const back = more.back ? (more.backWord ?? "Back") : "";
  if (device === "touch") return says(box ? "Tap a line to tick it" : "Tap a line to choose it");
  if (device === "keys")
    return says(
      ...(count > 1 ? ["Up and Down move"] : []),
      typed ? "Type to narrow the list" : item?.dataset.does ? `Enter: ${does}` : `Enter ${does.toLowerCase()}s`,
      ...(count > PAGE ? [`Page Up and Page Down move ${PAGE} rows`] : []),
      ...(back ? [back === "Back" ? "Esc goes back" : `Esc ${back.toLowerCase()}s`] : []),
    );
  return [
    ...(count > 1 ? ([[["D-pad"], "Move"]] as Control[]) : []),
    ...(does ? [button(does, "a")] : []),
    ...(count > PAGE ? [button(`${PAGE} rows`, "l1", "r1")] : []),
    ...(start ? [button(start, "start")] : []),
    ...(back ? [button(back, "b")] : []),
  ];
}

/** Puts the foot under a page of rows, and keeps it true as the mark moves, a question opens or the device in use changes. */
export function pageFoot(): void {
  const foot = document.createElement("footer");
  foot.className = "gl-foot psc-foot";
  document.body.appendChild(foot);
  let now: NavState | null = null;
  const draw = () => {
    foot.classList.toggle("gl-words", hands.device() !== "pad");
    foot.innerHTML = now ? footHtml(rowControls(hands.device(), now)) : "";
  };
  const hands = watchHands(draw);
  onMove((state) => {
    now = state;
    draw();
  });
  addEventListener("pointerdown", (e) => hands.uses((e as PointerEvent).pointerType === "mouse" ? "keys" : "touch"));
}
