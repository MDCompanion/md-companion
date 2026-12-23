// The typing box for the system's own on-screen keyboard. Where the game asks for a
// name or an amount (MenuInputSession.typingPrompt), a small bar at the top of the picture holds a
// real text box: a tap on it brings up the keyboard the device already has (Android's, in the
// app's WebView), and Done gives the whole text to the game module, which types it with the game's
// own buttons (MenuInputSession.typeText). No letter panel or number pad of our own.
//
// Android's keyboard sends composition and `input` events, not key codes (keydown is "Unidentified",
// code 229), so the box's value is read on Done, never its keys. The box is focused only from the
// player's own tap (WebView shows the keyboard only for a focus that comes from a user gesture).
//
// When the bar is offered: the setting is on, the game is at a prompt, and the device is a touch
// screen or the Android app's bridge is there (barWanted). A game with no direct keyboard handler
// uses the same box on desktop.

import type { TypingPrompt } from "../machine/src/game.ts";

/** The name the Android app's bridge has in the page (apps/android MainActivity, packages/standalone/android.ts). */
export const APP_BRIDGE = "megadriveApp";

/** True when the bar is offered on this device at a prompt (see the file's note): the setting on, and a touch screen or the app. */
export function barWanted(o: { setting: string; touch: boolean; app: boolean; boxOnly?: boolean }): boolean {
  return o.setting === "on" && (o.touch || o.app || !!o.boxOnly);
}

/**
 * The text of the box as the game can take it: lower case counts as upper where the game has only
 * capitals; for an amount "," is the point and only the first point is kept; characters the game
 * does not have, and anything past its length, are dropped and returned.
 */
export function cleanTyped(prompt: Pick<TypingPrompt, "kind" | "chars" | "maxLength">, text: string): { text: string; dropped: string } {
  let out = "";
  let dropped = "";
  const hasLower = /[a-z]/.test(prompt.chars);
  for (const raw of text) {
    let ch = prompt.kind === "amount" && raw === "," ? "." : raw;
    if (!hasLower) ch = ch.toUpperCase();
    const ok = prompt.chars.includes(ch) && out.length < prompt.maxLength && !(prompt.kind === "amount" && ch === "." && out.includes("."));
    if (ok) out += ch;
    else dropped += raw;
  }
  return { text: out, dropped };
}

/** The dropped characters as the short message says them. */
export function droppedMessage(dropped: string): string {
  const shown = Array.from(new Set(Array.from(dropped)))
    .map((c) => (c === " " ? "space" : c))
    .join(" ");
  return shown ? `Not typed (not in the game's letters, or no room): ${shown}` : "";
}

export type BarState = "hidden" | "open" | "closed";
/** Reads in a row without the prompt before the bar goes (about 0.6 s at five reads a second). */
export const MISSING_READS = 3;

/**
 * What the bar shows, from the prompt the game is at and the player's taps. Pure. A new prompt
 * opens the bar (not focused: the keyboard waits for a tap); Done and Cancel fold it to a small
 * "Type" button that opens it again; the prompt going away hides it.
 */
export class BarModel {
  state: BarState = "hidden";
  prompt: TypingPrompt | null = null;
  private missing = 0;

  /**
   * The prompt as last read (null: none, or the bar is not wanted). True when what is shown changed.
   * A prompt must be missing from MISSING_READS reads in a row before the bar goes: while the game
   * redraws (the typing itself moves the game's digits) a read can miss it, and that must not open
   * the bar again as if for a new prompt.
   */
  update(prompt: TypingPrompt | null, wanted = true): boolean {
    const was = `${this.state}|${this.prompt?.id ?? ""}|${this.prompt?.hint ?? ""}`;
    if (!prompt || !wanted) {
      if (!wanted || ++this.missing >= MISSING_READS) {
        this.state = "hidden";
        this.prompt = null;
      }
    } else if (!this.prompt || this.prompt.id !== prompt.id) {
      this.state = "open";
      this.prompt = prompt;
    } else this.prompt = { ...prompt, text: this.prompt.text };
    if (prompt && wanted) this.missing = 0;
    return was !== `${this.state}|${this.prompt?.id ?? ""}|${this.prompt?.hint ?? ""}`;
  }

  /** The bar folds to its "Type" button. */
  close(): void {
    if (this.state === "open") this.state = "closed";
  }

  /**
   * Done or Cancel with the box holding `value`: the text to give the game (null for Cancel, or
   * with the bar not open), what was dropped from it, and whether the keyboard goes down and the
   * keys go back to the game (always, once the bar was open).
   */
  finish(how: "done" | "cancel", value: string): { send: string | null; dropped: string; release: boolean } {
    if (this.state !== "open" || !this.prompt) return { send: null, dropped: "", release: false };
    const clean = cleanTyped(this.prompt, value);
    this.close();
    return how === "done" ? { send: clean.text, dropped: clean.dropped, release: true } : { send: null, dropped: "", release: true };
  }

  reopen(): void {
    if (this.state === "closed") this.state = "open";
  }
}

export const TYPEBAR_STYLE = `
.sfp-typebar { position: absolute; top: 8px; left: 10px; right: 120px; z-index: 1002; display: flex; justify-content: center; pointer-events: none; }
.sfp-typebar[hidden] { display: none; }
.sfp-typeform { pointer-events: auto; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; background: #0b0d12f0; border: 1px solid #e8c170; border-radius: 12px; padding: 6px 8px; max-width: 100%; box-shadow: 0 6px 24px #000a; font: 600 15px/1.2 system-ui, "Segoe UI", Roboto, sans-serif; color: #fff; }
.sfp-typeform label { display: flex; flex-direction: column; gap: 1px; min-width: 0; cursor: text; }
.sfp-typeform .sfp-typehint { color: #9aa3b5; font-weight: 500; font-size: 12px; }
.sfp-typeform .sfp-typehint.sfp-typewarn { color: #ff8b82; }
.sfp-typeinput { box-sizing: border-box; width: 9em; min-height: 44px; padding: 6px 10px; border-radius: 8px; border: 1px solid #5a74b8; background: #12151c; color: #fff; font: 700 20px/1 ui-monospace, Consolas, monospace; letter-spacing: 0.08em; text-transform: none; }
.sfp-typeinput:focus { outline: 2px solid #e8c170; outline-offset: 1px; }
.sfp-typebtn { all: unset; box-sizing: border-box; min-height: 44px; min-width: 64px; padding: 0 14px; border-radius: 10px; display: grid; place-items: center; cursor: pointer; background: #263252; border: 1px solid #5a74b8; color: #fff; font-weight: 650; }
.sfp-typebtn.sfp-typedone { background: #e8c17033; border-color: #e8c170; }
.sfp-typeopen { pointer-events: auto; }
.sfp-typing .sfp-toasts { top: 72px; }
`;

const BAR_HTML = `
<form class="sfp-typeform" data-typebar-form autocomplete="off" hidden>
  <label><span data-typebar-label></span><input class="sfp-typeinput" data-typebar-input type="text" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="done"><span class="sfp-typehint" data-typebar-hint></span></label>
  <button type="submit" class="sfp-typebtn sfp-typedone">Done</button>
  <button type="button" class="sfp-typebtn" data-typebar-cancel>Cancel</button>
</form>
<button type="button" class="sfp-typebtn sfp-typeopen" data-typebar-open hidden></button>
`;

export interface TypeBarHooks {
  /** Gives the cleaned text to the game module; returns what it could not type. */
  send(text: string): string;
  /** Short messages on the picture. */
  say(text: string): void;
  /** Gives the keyboard back to the game (the picture's canvas), with the soft keyboard down. */
  focusGame(): void;
  /** For the page's log. */
  log(text: string): void;
}

/** The bar on the player's stage. `sync` is called a few times a second with the prompt (or null). */
export class TypeBar {
  readonly el: HTMLElement;
  readonly model = new BarModel();
  private readonly form: HTMLFormElement;
  private readonly input: HTMLInputElement;
  private readonly label: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly openBtn: HTMLButtonElement;
  private readonly stage: HTMLElement;
  private readonly hooks: TypeBarHooks;

  constructor(stage: HTMLElement, hooks: TypeBarHooks) {
    this.stage = stage;
    this.hooks = hooks;
    this.el = document.createElement("div");
    this.el.className = "sfp-typebar";
    this.el.hidden = true;
    this.el.innerHTML = BAR_HTML;
    stage.appendChild(this.el);
    const q = <T extends HTMLElement>(a: string) => this.el.querySelector(`[${a}]`) as T;
    this.form = q<HTMLFormElement>("data-typebar-form");
    this.input = q<HTMLInputElement>("data-typebar-input");
    this.label = q("data-typebar-label");
    this.hint = q("data-typebar-hint");
    this.openBtn = q<HTMLButtonElement>("data-typebar-open");
    // The stage's own pointer handling (touch pad, menu taps) must not see taps on the bar.
    for (const type of ["pointerdown", "pointerup", "click", "dblclick", "touchstart"])
      this.el.addEventListener(type, (e) => e.stopPropagation());
    this.form.addEventListener("submit", (e) => {
      e.preventDefault();
      this.done();
    });
    q("data-typebar-cancel").addEventListener("click", () => this.cancel());
    // A tap on the folded button is a user gesture: the focus it gives brings up the keyboard.
    this.openBtn.addEventListener("click", () => {
      this.model.reopen();
      this.draw(true);
      this.input.focus();
    });
    this.input.addEventListener("input", () => this.showHint());
    // Esc (and the app's Back once the keyboard is down, which the app sends as Esc) cancels the bar
    // rather than opening the player's menu; only while the bar is open.
    window.addEventListener(
      "keydown",
      (e) => {
        if (this.model.state !== "open" || e.key !== "Escape") return;
        e.preventDefault();
        e.stopImmediatePropagation();
        this.cancel();
      },
      true,
    );
  }

  /** True for an event from the bar itself: the player then leaves the key alone (it is typing). */
  owns(target: EventTarget | null): boolean {
    return target instanceof Node && this.el.contains(target);
  }

  get open(): boolean {
    return this.model.state === "open";
  }

  /** `wanted` false (the setting switched off, a keyboard-only PC) hides the bar at once. */
  sync(prompt: TypingPrompt | null, wanted = true): void {
    if (!this.model.update(prompt, wanted)) return;
    this.draw(true);
  }

  private draw(fresh: boolean): void {
    const { state, prompt } = this.model;
    const shown = state !== "hidden" && !!prompt;
    if (!shown && this.el.contains(document.activeElement)) this.release();
    this.el.hidden = !shown;
    this.stage.classList.toggle("sfp-typing", shown && state === "open");
    if (!shown || !prompt) return;
    this.form.hidden = state !== "open";
    this.openBtn.hidden = state !== "closed";
    this.openBtn.textContent = `Type: ${prompt.label}`;
    this.label.textContent = prompt.label;
    this.input.maxLength = prompt.maxLength;
    this.input.setAttribute("aria-label", prompt.label);
    if (prompt.kind === "amount") {
      this.input.inputMode = "decimal";
      this.input.setAttribute("autocapitalize", "off");
      this.input.placeholder = "0";
    } else {
      this.input.inputMode = "text";
      this.input.setAttribute("autocapitalize", /[a-z]/.test(prompt.chars) ? "words" : "characters");
      this.input.placeholder = "";
    }
    if (fresh && document.activeElement !== this.input) this.input.value = prompt.text;
    this.showHint();
  }

  private showHint(): void {
    const prompt = this.model.prompt;
    if (!prompt) return;
    const { dropped } = cleanTyped(prompt, this.input.value);
    this.hint.textContent = dropped ? droppedMessage(dropped) : (prompt.hint ?? "");
    this.hint.classList.toggle("sfp-typewarn", !!dropped);
  }

  /** Done (the button, Enter, or the keyboard's action key): the text goes to the game. */
  done(): void {
    const label = this.model.prompt?.label ?? "";
    const out = this.model.finish("done", this.input.value);
    if (!out.release) return;
    this.release();
    this.draw(false);
    let missed = out.dropped;
    try {
      missed += this.hooks.send(out.send ?? "");
    } catch (error) {
      this.hooks.log(`typing box: ${error instanceof Error ? error.message : String(error)}`);
    }
    this.hooks.log(`typing box: submitted to ${label}`);
    if (missed) this.hooks.say(droppedMessage(missed));
  }

  /** Cancel: nothing is sent. */
  cancel(): void {
    if (!this.model.finish("cancel", "").release) return;
    this.release();
    this.draw(false);
  }

  /** The soft keyboard down, and the keys back with the game. */
  private release(): void {
    this.input.blur();
    this.hooks.focusGame();
  }
}

/** True inside the Android app, which puts its bridge on `window`. */
export const hasAppBridge = (): boolean => {
  const bridge = (window as unknown as Record<string, unknown>)[APP_BRIDGE];
  return bridge !== null && typeof bridge === "object";
};
