// The menu's pages about the controls: the Controls page, its lists of keys and buttons to change,
// the full list, Help and the game's buttons on one page.

import { OFF_ON, TOUCH } from "./choices.ts";
import { controllerFirst, controllerOnly, touchOffered } from "./touch.ts";
import {
  CONSOLE_BUTTONS,
  controlsTable,
  keyLabel,
  PAD_BACK,
  PAD_STATE_LOAD,
  PAD_STATE_SAVE,
  padButtonLabel,
  padFor,
  SIX_BUTTON_EXTRAS,
  SLOT_KEY,
  stickFor,
  THREE_BUTTONS,
} from "./controls.ts";
import type { Button } from "../machine/src/genesis.ts";
import { quitAction, SECOND_SCREEN_KEY } from "./menu.ts";
import type { MenuPage } from "./menu.ts";
import { controlRows, esc, kbd, pageHelpers } from "./pagekit.ts";
import type { PageView } from "./pagekit.ts";

/** What each controller button does in this game, under the Controls page's rows, for a game that has the words (`buttonNames`). */
function buttonsHere(v: PageView): string {
  const names = v.game.buttonNames;
  const named = [...PLAY_BUTTONS, ...SIX_BUTTON_EXTRAS].filter((b) => names?.[b as Button]);
  if (!named.length) return "";
  const line = (b: string) =>
    `${kbd([padFor(b, v.padMap) || stickFor(b, v.game.rightStick) || "none"])}<span>${esc(names?.[b as Button] ?? "")}</span>`;
  const half = Math.ceil(named.length / 2);
  const cols = [named.slice(0, half), named.slice(half)].map((col) => `<div>${col.map(line).join("")}</div>`).join("");
  const what = controllerOnly() ? "The buttons" : "The controller's buttons";
  return `<div class="sfp-does"><b>${what} in ${esc(v.place.title ?? v.game.title)}</b><div class="sfp-doescols">${cols}</div></div>`;
}

export function controlsPage(id: string, v: PageView): MenuPage {
  const { game, menuSession, keyMap, padMap } = v;
  const { choice, underGame } = pageHelpers(v);
  const changed = !keyMap.isDefault() || !padMap.isDefault();
  return {
    id,
    title: "Controls",
    below: buttonsHere(v),
    items: [
      ...(touchOffered()
        ? [
            choice(
              "touch",
              "Touch buttons",
              TOUCH,
              "For all games. Auto hides buttons on Retroid Pocket Flip 2 and Duo. Elsewhere, using a controller hides them and a tap brings them back.",
            ),
          ]
        : []),
      ...(!game.menuInput?.typingOnly && menuSession?.typingPrompt && menuSession.typeText
        ? [
            choice(
              "typebar",
              menuSession.typed ? "Type with the on-screen keyboard" : "Type a name",
              OFF_ON,
              menuSession.typed
                ? "In the app, tap the top box to type a name or amount. Done enters it. Cancel sends nothing. Requires a touch screen."
                : "Type in the name box. Done enters the name with the game's buttons.",
            ),
          ]
        : []),
      {
        id: "controls-game",
        label: "Game buttons",
        kind: "page",
        hint: "Assign buttons to game actions.",
      },
      {
        id: "controls-player",
        label: "Shortcuts",
        kind: "page",
        hint: "Remap the menu, pause, fast forward, rewind and save states.",
      },
      {
        id: "reset-keys",
        label: "Reset to defaults",
        kind: "action",
        disabled: !changed,
        hint: changed ? "Restore all keys and controller buttons." : "Already using default controls.",
      },
      { id: "controls-list", label: "All controls", kind: "page", hint: "View current assignments." },
      ...underGame(game.menuInput && menuSession ? [choice("menuinput", game.menuInput.label, OFF_ON, game.menuInput.hint)] : []),
    ],
  };
}

/** The three-button pad's buttons, without and then with only its directions: on a handheld the directions come last. */
const DIRECTIONS = ["Up", "Down", "Left", "Right"];
const PLAY_BUTTONS = THREE_BUTTONS.filter((b) => !DIRECTIONS.includes(b));

export function bindingsPage(id: string, v: PageView): MenuPage {
  const { state, quickView, bindRow } = v;
  const actions =
    id === "controls-game"
      ? controllerOnly()
        ? [...PLAY_BUTTONS, ...SIX_BUTTON_EXTRAS, ...DIRECTIONS]
        : CONSOLE_BUTTONS
      : [
          "menu",
          "pause",
          "fast",
          "rewind",
          "save",
          "load",
          "fullscreen",
          ...(state.companion ? ["companion", "panelPrev", "panelNext"] : []),
          ...(quickView ? ["map"] : []),
        ];
  return {
    id,
    title: id === "controls-game" ? "Game buttons" : "Shortcuts",
    wide: true,
    items: [...actions.map(bindRow), { id: "back", label: "Back", kind: "action" }],
  };
}

/** What a controller-first device says for an action whose controller button has been cleared. */
const NO_BUTTON = "no button is set; pick one in Controls &gt; Shortcuts";

/**
 * How the fast forward key works in the mode chosen now (Hold or Steps), in words for Help and for
 * the list of controls: one description, so the two never disagree. `key` is the key's name as bound now.
 * With `pad` (the controller's button, on a handheld) no key is named:
 * a controller has no Shift, and in Hold mode nothing keeps it on. An empty `pad` there means the
 * button has been cleared.
 */
export function fastForwardHow(steps: boolean, key: string, pad?: string): string {
  const k = esc(key);
  if (pad === "") return NO_BUTTON;
  if (pad) {
    return steps
      ? `each press of ${esc(pad)} steps the speed up (2x, 4x, 8x, 16x, then normal); a long press goes back to normal`
      : `hold ${esc(pad)} to run fast`;
  }
  return steps
    ? `each press of ${k} steps the speed up (2x, 4x, 8x, 16x, then normal); a long press, or Shift+${k}, goes back to normal`
    : `hold ${k} to run fast, or press Shift+${k} to keep it on until pressed again`;
}

export function controlsListPage(id: string, v: PageView): MenuPage {
  const { game, settings, menuSession, keyOf } = v;
  const { controlsHtml } = pageHelpers(v);
  return {
    id,
    title: "All controls",
    wide: true,
    body: `${controlsHtml()}<p class="sfp-small">Fast forward · ${fastForwardHow(settings.fastButton === "steps", keyOf("fast"), controllerFirst() ? padFor("fast", v.padMap) : undefined)}. Set the mode and speed or enable rewind under Game &gt; Speed and rewind. ${controllerFirst() ? "" : "Alt+Enter or a double-click also toggles full screen. "}In menus, A selects and B goes back.</p>${game.menuInput && menuSession ? `<p class="sfp-small">${game.menuInput.controls}</p>` : ""}`,
    items: [{ id: "back", label: "Back", kind: "action" }],
  };
}

export function helpPage(id: string, v: PageView): MenuPage {
  const { game, state, place, wideAvailable, canOpenWindow, padMap, keyOf } = v;
  // The Android app and the PC program can close themselves; a browser page cannot.
  const inApp = !!quitAction();
  // A handheld has no keyboard to speak of: its Help names buttons only.
  const pad = controllerFirst();
  const oneScreen = v.extraSettings.some((e) => e.page === "single");
  const twoScreens = v.extraSettings.some((e) => e.key === SECOND_SCREEN_KEY);
  const column = (place.layout?.screen().offered.length ?? 0) > 1;
  const panels = [
    oneScreen
      ? `Press L2 + R2${pad ? "" : " or F9"} to open panels over the game. Set shortcuts and pause behaviour under Display &gt; Single screen.`
      : "",
    twoScreens ? "Panels use the second screen when available." : "",
    column
      ? `Use Display &gt; Layout for a side column${pad ? "" : ` (${esc(keyOf("companion"))} shows or hides it)`}${canOpenWindow() ? ". For a separate window, choose Display &gt; Second screen &gt; Panels &gt; In its own window" : ""}.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  const fastPad = pad ? padFor("fast", v.padMap) : undefined;
  const body = [
    `<p><b>Menu.</b> Press ${pad ? `${kbd(["Select", "Start"], " + ")}` : `${kbd(["Esc"])} or ${kbd(["Select", "Start"], " + ")} on a controller`} to pause and open the menu. Switch tabs with ${pad ? "L1 and R1" : `${kbd(["PgUp"])} and ${kbd(["PgDn"])} or L1 and R1`}. Go back with ${pad ? "B" : `${kbd(["Esc"])} or B`}. Find Change game${inApp ? " and Quit app" : ""} at the bottom. Look under the game's name for its own options.</p>`,
    `<p><b>Save states.</b> These are separate from the game's own saves. Game &gt; State slot selects one of 12 slots. Save state replaces that slot immediately. Load state returns to it. Look under Game for Undo when available.</p>`,
    `<p>${pad ? "" : `${kbd([keyOf("save")])} saves and ${kbd([keyOf("load")])} loads. Switch slots with ${kbd([keyLabel(SLOT_KEY)])} or ${kbd(["Shift", keyLabel(SLOT_KEY)], "+")}. `}Hold ${kbd([padButtonLabel(PAD_BACK)])} with ${kbd([padButtonLabel(PAD_STATE_SAVE)])} to save, ${kbd([padButtonLabel(PAD_STATE_LOAD)])} to load, or a direction (left or right) to change slots.</p>`,
    `<p>Browse slots under All states. Choose Autosave there to set the interval or load a recent state. On the title screen, open the menu to continue from the latest autosave.</p>`,
    `<p><b>Speed.</b> To fast forward, ${fastForwardHow(v.settings.fastButton === "steps", keyOf("fast"), fastPad)}. Use Game &gt; Speed and rewind to set both speeds, and choose Hold or Steps${game.titleReady ? " or skip the opening" : ""}.</p>`,
    `<p><b>Rewind.</b> ${
      pad && !padFor("rewind", padMap)
        ? "Enable rewind under Game &gt; Speed and rewind. Assign a button in Controls &gt; Shortcuts."
        : `Enable it under Game &gt; Speed and rewind. Hold ${
            pad
              ? `${padFor("rewind", padMap)}`
              : `${kbd([keyOf("rewind")])}${padFor("rewind", padMap) ? ` (or ${padFor("rewind", padMap)} on a controller)` : ""}`
          } to rewind. Release to play from that point.`
    }</p>`,
    wideAvailable
      ? `<p><b>Picture.</b> In Display &gt; View, choose Fill for a wider view or Original for the console picture. Lower the zoom to see more. Display also has pixel shape, filters and effects${pad ? "" : ` and full screen (${kbd(["F11"])})`}.</p>`
      : `<p><b>Picture.</b> Use Display to change scaling, pixel shape, filters and effects${pad ? "" : ` or switch to full screen (${kbd(["F11"])})`}.</p>`,
    state.companion ? `<p><b>Panels.</b> Choose where to show panels under Display &gt; Second screen. ${panels}</p>` : "",
    touchOffered()
      ? "<p><b>Touch.</b> Controls &gt; Touch buttons sets the on-screen pad and menu button. Auto hides both on Retroid Pocket Flip 2 and Duo. You can still tap panels and name boxes.</p>"
      : "",
    inApp ? "" : `<p><b>Sound</b> starts with your first key press, button press or tap.</p>`,
  ].join("");
  return {
    id,
    title: "Help",
    wide: true,
    body,
    items: [
      { id: "controls", label: "Controls", kind: "page", hint: "Remap keys and buttons, or see them all." },
      { id: "welcome", label: "The game's buttons", kind: "page" },
      { id: "back", label: "Back", kind: "action" },
    ],
  };
}

export function welcomePage(id: string, v: PageView): MenuPage {
  const { game, place, keyMap, padMap, wideAvailable } = v;
  const t = controlsTable(keyMap, padMap, game.buttonNames, !controllerFirst(), game.rightStick);
  // A handheld: the controller column only, and no Esc.
  const pad = controllerFirst();
  const rows = [...t.game, ...t.player.slice(0, 1)];
  const table = pad
    ? `<table><tr><th></th><th>Controller</th></tr>${rows.map((r) => `<tr><td>${esc(r.what)}</td><td>${esc(r.pad)}</td></tr>`).join("")}</table>`
    : `<table><tr><th></th><th>Keyboard</th><th>Controller</th></tr>${controlRows(rows)}</table>`;
  const opens = pad
    ? `${kbd(["Select", "Start"], " + ")} together open`
    : `${kbd(["Esc"])} (on a controller, ${kbd(["Select", "Start"], " + ")} together) opens`;
  const body = `<p>Game buttons</p>${table}<p>${game.buttonsHelp ? `${game.buttonsHelp} ` : ""}${opens} the menu. Find this page again under Advanced &gt; Help &gt; The game's buttons.${wideAvailable ? " Adjust the view under Display &gt; View." : ""}</p>`;
  return {
    id,
    title: `${place.title ?? game.title}: buttons`,
    wide: true,
    body,
    items: [{ id: "resume", label: "Back to the game", kind: "action" }],
  };
}
