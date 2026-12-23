// The page's link to the server and to the player: the running log, the test report, short
// messages on the picture, and every request to the server (with the one-copy-at-a-time guard
// and what happens when a save cannot be read).

import { folderBridge } from "./folders.ts";
import { NavRepeater, padNav } from "./controls.ts";
import { TestReport } from "./report.ts";
import type { PlayerState } from "./state.ts";
import { readOutcome } from "./tweaks.ts";
import type { Transport } from "./types.ts";

/** How long a short message stays on the picture. */
export const TOAST_MS = 3200;

/** A controller's name without the browser's details in brackets. */
export const padLabel = (pad: Gamepad) => pad.id.replace(/\s*\(.*$/, "");

/** A new playthrough tag: the time in hex, then a random part. */
export const newTag = () =>
  Date.now().toString(16).padStart(8, "0").slice(-8) +
  Math.floor(Math.random() * 0xffffff)
    .toString(16)
    .padStart(6, "0");

export interface SessionParts {
  state: PlayerState;
  request: Transport;
  logView: HTMLElement;
  toastsEl: HTMLElement;
  noticeEl: HTMLElement;
  noSaveEl: HTMLElement;
  withoutSaving?: () => void;
  /** What the page does once another copy has taken the game over (see `send`). */
  superseded: () => void;
}

export function playerSession({ state, request, logView, toastsEl, noticeEl, noSaveEl, superseded, withoutSaving }: SessionParts) {
  // A running record of what the page has seen (keys, controllers, focus, sizes, errors). It is
  // shown under the picture when Advanced > Log is on, and always sent to the server, which
  // appends it to local/logs, so a problem can be looked into after the fact. It never contains
  // game text.
  const logLines: string[] = [];
  let logQueue: string[] = [];
  const showLog = () => {
    logView.textContent = logLines.slice(-200).join("\n");
    logView.scrollTop = logView.scrollHeight;
  };
  const log = (text: string) => {
    const now = new Date(); // local time, as on the player's clock
    const line = `${now.toTimeString().slice(0, 8)}.${String(now.getMilliseconds()).padStart(3, "0")} f${state.machine ? state.machine.frame : 0} ${text}`;
    logLines.push(line);
    if (logLines.length > 400) logLines.shift();
    logQueue.push(line);
    if (!logView.hidden) showLog();
  };
  setInterval(() => {
    if (!logQueue.length) return;
    const body = logQueue.join("\n") + "\n";
    logQueue = [];
    if (state.superseded) return;
    void send("/log", { method: "POST", body }).catch(() => undefined);
  }, 1000);
  // The test report (report.ts; Advanced > Test report): kept in memory, saved only when asked.
  const report = new TestReport(() => performance.now());
  window.addEventListener("error", (e) => {
    log(`ERROR ${e.message} at ${(e.filename || "").split("/").pop()}:${e.lineno}`);
    report.error(
      "uncaught error",
      e.message,
      e.error instanceof Error ? e.error.stack : `at ${(e.filename || "").split("/").pop()}:${e.lineno}`,
    );
  });
  window.addEventListener("unhandledrejection", (e) => {
    const reason = (e as PromiseRejectionEvent).reason;
    log(`ERROR unhandled: ${String(reason)}`);
    report.error(
      "unhandled rejection",
      reason instanceof Error ? reason.message : String(reason),
      reason instanceof Error ? reason.stack : null,
    );
  });
  window.addEventListener("focus", () => log("window has focus"));
  document.addEventListener("visibilitychange", () => log(`page ${document.hidden ? "hidden (the game slows or stops)" : "visible"}`));
  log(`page started: ${location.pathname}${location.search} | ${navigator.userAgent}`);
  // Short messages on the picture ("Saved to slot 3"), in place of a line in a toolbar. Each
  // goes away by itself; a message that is repeated replaces its earlier copy.
  const say = (text: string, ms = TOAST_MS) => {
    log(`message: ${text}`);
    for (const old of Array.from(toastsEl.children)) if (old.textContent === text || toastsEl.children.length >= 3) old.remove();
    const toast = document.createElement("div");
    toast.className = "sfp-toast sfp-pill";
    toast.textContent = text;
    toastsEl.appendChild(toast);
    setTimeout(() => toast.classList.add("sfp-out"), ms);
    setTimeout(() => toast.remove(), ms + 450);
  };
  // The PC program's notes, said once: the earlier profile copied in, lines of its settings file skipped.
  for (const note of folderBridge()?.notes?.() ?? []) say(note, 8000);
  /** A message that stays in the middle of the picture until replaced: the game cannot go on. */
  const notice = (text: string) => {
    noticeEl.textContent = text;
    noticeEl.hidden = text === "";
  };
  const startFailed = (e: unknown) =>
    notice(`The game could not be started: ${e instanceof Error ? e.message : e}. Reload the page to try again.`);
  let saveWarned = false;
  const warnSave = () => {
    report.event("save failed");
    if (saveWarned) return;
    saveWarned = true;
    say("Could not save.");
  };
  let readWarned = false;
  const warnRead = () => {
    if (readWarned) return;
    readWarned = true;
    say("Could not read the map record. Trying again.");
  };
  const savedOk = () => {
    saveWarned = false;
  };
  /** A failed save that has said so itself: the next failure stays quiet. */
  const saveFailedSaid = () => {
    saveWarned = true;
  };
  window.addEventListener("gamepadconnected", (e) => {
    const pad = (e as GamepadEvent).gamepad;
    log(`controller connected: ${pad.id} (mapping "${pad.mapping || "non-standard"}", ${pad.buttons.length} buttons)`);
    say(`Controller connected: ${padLabel(pad)}`);
  });
  window.addEventListener("gamepaddisconnected", (e) => {
    log(`controller disconnected: ${(e as GamepadEvent).gamepad.id}`);
    say(`Controller disconnected: ${padLabel((e as GamepadEvent).gamepad)}`);
  });

  // One game at a time. The server gives each page that starts a new token and refuses the
  // older page's saves and reports from then on, so two copies (a second tab, a forgotten
  // window) can never write over each other's saves or mix their reports to the companion.
  /** This page's token from the server (set at power-on). */
  let owner = "";
  const unreadable = new Set<string>();
  const send = async (url: string, init: RequestInit): Promise<Response> => {
    if (unreadable.size && init.method !== "GET" && (url.startsWith("/save/") || url.startsWith("/companion/log")))
      return new Response(null, { status: 403 });
    const res = await request(url, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), "x-sf-owner": owner } });
    if (res.status === 409 && !state.superseded) {
      state.superseded = true;
      state.paused = true;
      superseded();
    }
    return res;
  };

  /** A file's bytes; null when there is none (204, or 404 for no ROM). A read that failed throws: it is not "nothing saved". */
  const fetchBytes = async (url: string): Promise<Uint8Array<ArrayBuffer> | null> => {
    const res = owner && url.startsWith("/save/") ? await send(url, { method: "GET" }) : await request(url);
    const outcome = readOutcome(res.status);
    if (outcome === "none") return null;
    if (outcome === "failed") throw new Error(`could not read ${url} (${res.status})`);
    return new Uint8Array(await res.arrayBuffer());
  };
  /** After a failed read: Try again, Play without saving or Back to games. Nothing is written meanwhile. */
  const askReadFailed = () =>
    new Promise<"retry" | "without" | "back">((done) => {
      const text = document.createElement("p");
      text.textContent = "This game's save could not be read. Nothing has been changed.";
      noticeEl.replaceChildren(text);
      for (const [id, label] of [
        ["retry", "Try again"],
        ["without", "Play without saving"],
        ["back", "Back to games"],
      ] as const) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        button.addEventListener("click", () => {
          answered = true;
          notice("");
          done(id);
        });
        noticeEl.append(button);
      }
      noticeEl.hidden = false;
      const buttons = Array.from(noticeEl.querySelectorAll("button"));
      buttons[0].focus();
      // A controller works it too: the D-pad or stick moves between the buttons, A presses one.
      // Its own loop, as the game's (which reads the pads) has not started yet at power-on.
      let answered = false;
      const steps = new NavRepeater();
      const padBits = () =>
        Array.from(navigator.getGamepads ? navigator.getGamepads() : []).reduce((bits, pad) => (pad ? bits | padNav(pad) : bits), 0);
      steps.reset(padBits()); // a button already down does not press one
      const poll = (now: number) => {
        if (answered) return;
        const at = Math.max(0, buttons.indexOf(document.activeElement as HTMLButtonElement));
        for (const action of steps.update(padBits(), now)) {
          if (action === "up" || action === "left") buttons[(at + buttons.length - 1) % buttons.length].focus();
          else if (action === "down" || action === "right") buttons[(at + 1) % buttons.length].focus();
          else if (action === "choose") buttons[at].click();
        }
        if (!answered) requestAnimationFrame(poll);
      };
      requestAnimationFrame(poll);
    });
  /** Reads a save file; null when nothing is saved there, or when the player chose to play without it. */
  const readSave = async (url: string): Promise<Uint8Array | null> => {
    for (;;) {
      if (unreadable.has(url)) return null;
      try {
        const bytes = await fetchBytes(url);
        if (bytes && url === "/save/tags" && !Array.isArray(JSON.parse(new TextDecoder().decode(bytes)))) throw new Error("Invalid tags");
        if (bytes && url === "/save/battery" && !bytes.length) throw new Error("Empty cartridge save");
        return bytes;
      } catch (e) {
        log(`${e}`);
        report.event(`save read failed: ${url}`);
        const choice = await askReadFailed();
        if (choice === "back") {
          location.href = "/?choose=1";
          return await new Promise<never>(() => {}); // the page is leaving
        }
        if (choice === "without") {
          unreadable.add(url);
          withoutSaving?.();
          noSaveEl.hidden = false;
        }
      }
    }
  };
  return {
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
    setOwner: (token: string) => {
      owner = token;
    },
    send,
    fetchBytes,
    unreadable,
    readSave,
  };
}
