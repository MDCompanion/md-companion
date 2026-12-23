// The menu's pages about the controls: the Controls page, its lists of keys and buttons to change,
// the full list, Help and the first visit's welcome.

import { OFF_ON, TOUCH } from "./choices.ts";
import { controllerFirst, touchOffered } from "./touch.ts";
import {
  CONSOLE_BUTTONS,
  controlsTable,
  keyLabel,
  PAD_BACK,
  PAD_STATE_LOAD,
  PAD_STATE_SAVE,
  padButtonLabel,
  padFor,
  SLOT_KEY,
} from "./controls.ts";
import { quitAction, SECOND_SCREEN_KEY } from "./menu.ts";
import type { MenuPage } from "./menu.ts";
import { controlRows, esc, kbd, pageHelpers } from "./pagekit.ts";
import type { PageView } from "./pagekit.ts";

export function controlsPage(id: string, v: PageView): MenuPage {
  const { game, menuSession, keyMap, padMap } = v;
  const { choice, underGame } = pageHelpers(v);
  const changed = !keyMap.isDefault() || !padMap.isDefault();
  return {
    id,
    title: "Controls",
    items: [
      ...(touchOffered()
        ? [
            choice(
              "touch",
              "Touch buttons",
              TOUCH,
              "Auto: always hidden on Retroid Pocket Flip 2 and Duo. Elsewhere, hidden while a controller is in use, and a tap on the screen shows them. All games.",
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
                ? "On: where the game asks for a name or an amount, tap the box at the top to type it with the device's keyboard. Done enters it; Cancel sends nothing. Touch screens and the app only."
                : "On the naming screen, choose the box to type a name. Done enters it with the game's buttons.",
            ),
          ]
        : []),
      {
        id: "controls-game",
        label: "Game buttons",
        kind: "page",
        hint: "Remap the Mega Drive pad's buttons.",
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
        hint: changed ? "Put every key and button back to its default." : "Every key and button is at its default.",
      },
      { id: "controls-list", label: "All controls", kind: "page", hint: "Every control at a glance." },
      ...underGame(game.menuInput && menuSession ? [choice("menuinput", game.menuInput.label, OFF_ON, game.menuInput.hint)] : []),
    ],
  };
}

export function bindingsPage(id: string, v: PageView): MenuPage {
  const { state, quickView, bindRow } = v;
  const actions =
    id === "controls-game"
      ? CONSOLE_BUTTONS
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

/** An action's controller button as named in a sentence ("the right shoulder"), or "" when it has none. */
const padNamed = (v: PageView, action: string) => {
  const label = padFor(action, v.padMap);
  return label ? v.padThe(label) : "";
};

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
    body: `${controlsHtml()}<p class="sfp-small">Fast forward: ${fastForwardHow(settings.fastButton === "steps", keyOf("fast"), controllerFirst() ? padNamed(v, "fast") : undefined)}. Its mode (Hold or Steps) and speed are under Game &gt; Speed and rewind, where Rewind is turned on. ${controllerFirst() ? "" : "Full screen: also Alt+Enter, or a double click on the game. "}In menus a controller's A chooses and B goes back.</p>${game.menuInput && menuSession ? `<p class="sfp-small">${game.menuInput.controls}</p>` : ""}`,
    items: [{ id: "back", label: "Back", kind: "action" }],
  };
}

export function helpPage(id: string, v: PageView): MenuPage {
  const { game, state, place, wideAvailable, canOpenWindow, padMap, keyOf, padThe } = v;
  // The Android app and the PC program can close themselves; a browser page cannot.
  const inApp = !!quitAction();
  // A handheld has no keyboard to speak of: its Help names buttons only.
  const pad = controllerFirst();
  const oneScreen = v.extraSettings.some((e) => e.page === "single");
  const twoScreens = v.extraSettings.some((e) => e.key === SECOND_SCREEN_KEY);
  const column = (place.layout?.screen().offered.length ?? 0) > 1;
  const panels = [
    oneScreen
      ? `On one screen, both triggers together (L2 + R2)${pad ? "" : " or F9"} open them over the game; Display &gt; Single screen sets their shortcuts and whether the game pauses meanwhile.`
      : "",
    twoScreens ? "On a device with two screens they are on the second one." : "",
    column
      ? `Display &gt; Layout puts them in a column beside the game${pad ? "" : ` (${esc(keyOf("companion"))} shows or hides it)`}${canOpenWindow() ? "; Display &gt; Second screen &gt; Panels &gt; In its own window gives them a window" : ""}.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  const fastPad = pad ? padNamed(v, "fast") : undefined;
  const body = [
    `<p><b>The menu.</b> ${pad ? `${kbd(["Select", "Start"], " + ")} together open it and pause the game` : `${kbd(["Esc"])}, or ${kbd(["Select", "Start"], " + ")} together on a controller, opens it and pauses the game`}. It has four tabs: Game, Display, Controls and Advanced; ${pad ? "L1 and R1" : `${kbd(["PgUp"])} and ${kbd(["PgDn"])} (L1 and R1 on a controller)`} change the tab, and ${pad ? "B" : `${kbd(["Esc"])} (B)`} goes back. The bottom bar has Change game${inApp ? " and Quit app" : ""}. A game's own options are at the end of a page, under its name.</p>`,
    `<p><b>Saving.</b> The game's own saves work as on the console. Save states are extra: Game &gt; Save state and Load state use the current slot (one of twelve), State slot changes it, and All states shows every slot. While playing, ${pad ? "" : `${kbd([keyOf("save")])} saves, ${kbd([keyOf("load")])} loads and ${kbd([keyLabel(SLOT_KEY)])} changes the slot (${kbd(["Shift", keyLabel(SLOT_KEY)], "+")} goes back); on a controller, `}hold ${kbd([padButtonLabel(PAD_BACK)])} with ${kbd([padButtonLabel(PAD_STATE_SAVE)])} to save, ${kbd([padButtonLabel(PAD_STATE_LOAD)])} to load, or left and right to change the slot. Saving and loading happen at once. Undo under Game reverses the last one. Autosave also makes a save state every few minutes (All states &gt; Autosave), and on the title screen the menu offers to continue from the latest.</p>`,
    `<p><b>Speed.</b> Fast forward: ${fastForwardHow(v.settings.fastButton === "steps", keyOf("fast"), fastPad)}. Game &gt; Speed and rewind sets the mode (Hold or Steps), how fast it goes and the normal game speed${game.titleReady ? ", and can skip the opening" : ""}.</p>`,
    `<p><b>Rewind.</b> ${
      pad && !padFor("rewind", padMap)
        ? "Turned on under Game &gt; Speed and rewind. No button is set for it: pick one in Controls &gt; Shortcuts."
        : `Turned on under Game &gt; Speed and rewind, ${
            pad
              ? `${padThe(padFor("rewind", padMap))} held`
              : `${kbd([keyOf("rewind")])} held${padFor("rewind", padMap) ? ` (on a controller, ${padThe(padFor("rewind", padMap))})` : ""}`
          } runs the game backwards; let go to play on from that moment.`
    }</p>`,
    wideAvailable
      ? `<p><b>Picture.</b> Display &gt; View: Fill shows more of the map around you, and Original is the console's own image. Zoom sets how big each game pixel is, so a lower Zoom shows more. Display also has the pixel shape, filters and screen effects such as scanlines${pad ? "" : `, and full screen (${kbd(["F11"])})`}.</p>`
      : `<p><b>Picture.</b> The game is shown as the console drew it, as big as the window allows. Display has the scaling, the pixel shape, filters and screen effects such as scanlines${pad ? "" : `, and full screen (${kbd(["F11"])})`}.</p>`,
    state.companion ? `<p><b>Panels.</b> Maps, status and more, filled in as you play from what you have seen. ${panels}</p>` : "",
    touchOffered()
      ? "<p><b>Touch.</b> Controls &gt; Touch buttons shows or hides the on-screen pad and menu button. Auto keeps them hidden on Retroid Pocket Flip 2 and Duo; panels and name boxes still take taps.</p>"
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
      { id: "welcome", label: "Show the welcome screen", kind: "page" },
      { id: "back", label: "Back", kind: "action" },
    ],
  };
}

export function welcomePage(id: string, v: PageView): MenuPage {
  const { game, place, keyMap, padMap, wideAvailable } = v;
  const t = controlsTable(keyMap, padMap);
  // A handheld: the controller column only, and no Esc.
  const pad = controllerFirst();
  const rows = [...t.game, ...t.player.slice(0, 1)];
  const table = pad
    ? `<table><tr><th></th><th>Controller</th></tr>${rows.map((r) => `<tr><td>${esc(r.what)}</td><td>${esc(r.pad)}</td></tr>`).join("")}</table>`
    : `<table><tr><th></th><th>Keyboard</th><th>Controller</th></tr>${controlRows(rows)}</table>`;
  const opens = pad
    ? `${kbd(["Select", "Start"], " + ")} together open`
    : `${kbd(["Esc"])} (on a controller, ${kbd(["Select", "Start"], " + ")} together) opens`;
  const body = `<p>The game's buttons:</p>${table}<p>${game.buttonsHelp ? `${game.buttonsHelp} ` : ""}${opens} the menu at any time: save states, display, sound, controls, and this page again under Advanced &gt; Help.${wideAvailable ? " Display &gt; View sets how much of the map you see." : ""}</p>`;
  return {
    id,
    title: `Welcome to ${place.title ?? game.title}`,
    wide: true,
    body,
    items: [{ id: "resume", label: "Start playing", kind: "action" }],
  };
}
