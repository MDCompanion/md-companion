// The window that offers an older folder's saves: its words, and one plain page that shows them and
// gives back which button was pressed. It works by mouse, touch, keys and a controller. No Electron here.
import { NotBrought } from "./older.ts";
import type { Brought, Older } from "./older.ts";

export interface OlderView {
  title: string;
  lines: string[];
  /** Folders are shown apart, in `lines` as "> path". None: a message that waits for nothing. */
  buttons: string[];
}

const NO = "No, start fresh";

export function askView({ dir, places }: Older): OlderView {
  const what = { saves: "saves", settings: "settings", roms: "game files" };
  const keys = ["saves", "settings", "roms"] as const;
  const copied = keys.filter((key) => places[key].inside).map((key) => (key === "saves" ? "saves and play time" : what[key]));
  const lines = ["Older MD Companion folder", `> ${dir}`];
  if (copied.length > 0) lines.push(`This version can copy ${copied.join(", ")}. Originals stay in place.`);
  for (const key of keys)
    if (!places[key].inside) lines.push(`Keep this folder available. Both versions can use its ${what[key]}.`, `> ${places[key].dir}`);
  lines.push(
    "Bringing saves over may replace current settings and play time. Close this window to decide later.",
    "Start fresh skips older saves without asking again. To use them later, quit and unpack this version over the older folder.",
  );
  return { title: "Bring your saves over?", lines, buttons: ["Yes, bring them over", NO] };
}

export const copyingView = (done: number, all: number): OlderView => ({
  title: "Bringing your saves over",
  lines: [all > 0 ? `Copied ${done} of ${all} files.` : "Reading the older folder.", "Keep this window open."],
  buttons: [],
});

export const failedView = (error: unknown): OlderView => ({
  title: "Could not bring saves over",
  lines: [
    error instanceof NotBrought ? error.message : "Check access to both folders, then try again.",
    "The originals are still in place. Close to decide later. Start fresh skips older saves without asking again.",
  ],
  buttons: ["Try again", NO],
});

/** The copy is whole but a file could not be moved into place (another program holds it): no fresh start from here. */
export const stuckView = (): OlderView => ({
  title: "Could not finish setup",
  lines: ["The copy is ready. Close other apps using this folder, then choose Try again."],
  buttons: ["Try again"],
});

export function doneView({ places }: Older, { games, gamesStay, within }: Brought): OlderView {
  const lines = ["This version now uses your older settings, play time and any saves."];
  if (games > 0) lines.push(`${games} game file${games === 1 ? " was" : "s were"} copied too.`);
  if (gamesStay?.noRoom) lines.push("Too little space to copy game files. Keep this folder to play them.", `> ${gamesStay.dir}`);
  else if (within) lines.push("This version lies inside the older folder, so keep that folder.");
  else if (places.saves.inside && places.settings.inside)
    lines.push("Look at your games first. After that, MD Companion no longer needs the older folder.");
  return { title: "Setup complete", lines, buttons: ["Start MD Companion"] };
}

export const OLDER_PAGE = `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>MD Companion</title><style>
html,body{height:100%;margin:0;background:#0b0d12;color:#fff;font:22px/1.45 system-ui,"Segoe UI",sans-serif}
body{display:flex;overflow:auto}
main{margin:auto;padding:32px;max-width:900px;box-sizing:border-box}
h1{font-size:36px;margin:0 0 16px}
p{margin:0 0 16px}
.folder{padding:10px 14px;background:#182030;border-radius:8px;overflow-wrap:anywhere}
.buttons{display:flex;flex-wrap:wrap;gap:16px;margin-top:28px}
button{font:inherit;color:#fff;background:#182a44;border:2px solid #6c8be0;border-radius:8px;padding:12px 24px;cursor:pointer}
button:focus{background:#3a5bb8;outline:3px solid #fff;outline-offset:2px}
</style></head><body><main role="dialog" aria-live="polite"></main></body></html>`)}`;

/** The script that shows `view` in the page: its result is the number of the button pressed. */
export const showView = (view: OlderView): string => `(${pageScript.toString()})(${JSON.stringify(view)})`;

/** Runs in the page. Words go in as text only, so a folder's name is never read as HTML. */
function pageScript(view: OlderView): Promise<number> {
  const main = document.querySelector("main") as HTMLElement;
  const make = (tag: string, text: string, kind = "") => {
    const el = document.createElement(tag);
    el.textContent = text;
    el.className = kind;
    return el;
  };
  const lines = view.lines.map((line) => (line.startsWith("> ") ? make("p", line.slice(2), "folder") : make("p", line)));
  const buttons = view.buttons.map((text) => make("button", text) as HTMLButtonElement);
  const row = make("div", "", "buttons");
  row.append(...buttons);
  main.replaceChildren(make("h1", view.title), ...lines, row);
  if (buttons.length === 0) return Promise.resolve(-1);
  buttons[0].focus();
  return new Promise((answer) => {
    const over = new AbortController();
    const press = (at: number) => {
      over.abort();
      answer(at);
    };
    const step = (by: number) => {
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons[at < 0 ? 0 : (at + by + buttons.length) % buttons.length].focus();
    };
    for (const [at, button] of buttons.entries()) button.addEventListener("click", () => press(at), { signal: over.signal });
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowUp") step(-1);
        else if (event.key === "ArrowRight" || event.key === "ArrowDown") step(1);
      },
      { signal: over.signal },
    );
    // Back, forward or choose, once per press. What is already held down counts only after it is let go.
    const held = () => {
      const now = [false, false, false];
      for (const pad of navigator.getGamepads()) {
        if (!pad) continue;
        const down = (at: number) => pad.buttons[at]?.pressed === true;
        now[0] ||= down(12) || down(14) || pad.axes[0] < -0.5 || pad.axes[1] < -0.5;
        now[1] ||= down(13) || down(15) || pad.axes[0] > 0.5 || pad.axes[1] > 0.5;
        now[2] ||= down(0);
      }
      return now;
    };
    let before = [true, true, true];
    const poll = () => {
      if (over.signal.aborted) return;
      const now = held();
      const fresh = now.map((on, i) => on && !before[i]);
      before = now;
      if (fresh[0]) step(-1);
      if (fresh[1]) step(1);
      if (fresh[2]) (document.activeElement as HTMLElement | null)?.click();
      requestAnimationFrame(poll);
    };
    requestAnimationFrame(poll);
  });
}
