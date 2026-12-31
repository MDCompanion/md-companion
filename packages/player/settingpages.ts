import { CONSOLE_CHOICES, MESSAGES, OFF_ON, PANEL_RIGHT, PANELS, SCALING, SPRITES, UNEXPLORED, ZOOM, ZOOM_STEPS } from "./choices.ts";
import { padFor } from "./controls.ts";
import {
  effectChoices,
  effectHint,
  effectiveEffect,
  effectiveFilter,
  filterChoices,
  filterHint,
  SHAPES,
  STRENGTH_HINT,
  STRENGTHS,
} from "./filters.ts";
import { companionChoices, OVER_PAUSE_KEY, PANELS_PLACE, SECOND_SCREEN_KEY } from "./menu.ts";
import type { MenuChoice, MenuItem, MenuPage } from "./menu.ts";
import { REWIND_CHOICES } from "./rewind.ts";
import { CPU_SPEEDS, FAST_BUTTON, FAST_SPEEDS, GAME_SPEEDS } from "./speed.ts";
import { controllerFirst, touchOffered } from "./touch.ts";
import { tweakHint, tweakRows } from "./tweaks.ts";
import { LAYOUT_NAMES } from "./layouts.ts";
import { shownLayout } from "./layoutpage.ts";
import { isDocked } from "./layouts.ts";
import { pageHelpers } from "./pagekit.ts";
import type { PageView } from "./pagekit.ts";

/** Display starts with View and Zoom, followed by panels, picture settings and the game's own rows. */
export function displayPage(id: string, v: PageView): MenuPage {
  const { settings, presentMode } = v;
  const { choice, extraRows } = pageHelpers(v);
  // Filter and Screen effect: without WebGL only what CSS can do is offered, and a remembered
  // choice it cannot do is shown as what is actually drawn (the choice itself is kept).
  const mode = presentMode();
  const view = viewRows(v);
  // The layer can change this outside the menu. Read it the same way as the Single screen page.
  const pause = extraRows("single").find((row) => row.id === OVER_PAUSE_KEY)?.value;
  const picture: MenuItem[] = [
    {
      id: "filter",
      label: "Filter",
      kind: "choice",
      value: effectiveFilter(settings.filter, mode),
      choices: filterChoices(mode),
      hint: filterHint(settings.filter, mode),
    },
  ];
  if (mode === "gl") {
    const effect = effectiveEffect(settings.effect, mode);
    picture.push({
      id: "effect",
      label: "Screen effect",
      kind: "choice",
      value: effect,
      choices: effectChoices(mode),
      hint: effect === "none" ? "Choose Scanlines or CRT to adjust effect strength." : effectHint(effect),
    });
    // Always there, so the rows do not move under the pointer when an effect is switched on;
    // it cannot be chosen while there is no effect.
    picture.push({
      ...choice("strength", "Effect strength", STRENGTHS, STRENGTH_HINT),
      disabled: effect === "none",
    });
  }
  return {
    id,
    title: "Display",
    items: [
      ...view.top,
      // Zoom belongs to the bigger picture, so a game without one has no Zoom row.
      ...(v.wideAvailable
        ? [
            choice(
              "zoom",
              "Zoom",
              ZOOM,
              settings.view === "fill"
                ? `Lower the zoom to see more. Auto is ${v.autoZoomNow()}x on this screen.`
                : "Auto fits the picture using your Scaling setting.",
            ),
          ]
        : []),
      // Only for a game whose status display and boxes the player draws itself (WideViewRules.ownSizePieces).
      ...(v.state.wideView?.ownSizePieces
        ? [
            choice(
              "hudZoom",
              "Status and speech size",
              ZOOM,
              "Resize health, money and speech independently of Zoom. Auto adds one step to automatic Zoom.",
            ),
          ]
        : []),
      { ...secondRow(v), group: view.top.length ? "Screens and panels" : undefined },
      ...(v.extraSettings.some((e) => e.page === "single")
        ? [
            {
              id: "single",
              label: "Single screen",
              kind: "page" as const,
              detail: pause === "run" ? "Play with panels" : pause === "pause" ? "Pause with panels" : undefined,
              hint: "Panel shortcuts and pause options.",
            },
          ]
        : []),
      ...layoutRow(v),
      {
        id: "fullscreen",
        label: "Full screen",
        kind: "choice",
        value: document.fullscreenElement ? "on" : "off",
        choices: OFF_ON,
        hint: controllerFirst() ? "Use the whole screen." : "Press F11 or Alt+Enter, or double-click the game.",
        group: "Picture",
      },
      choice("scaling", "Scaling", SCALING, "Fit keeps the picture's shape. Choose Whole pixels for sharper edges with a possible border."),
      choice(
        "shape",
        "Pixel shape",
        SHAPES,
        "Choose As on a TV for round circles. Square pixels can look sharper but change the proportions.",
      ),
      ...picture,
      choice("sprites", "Sprite flicker", SPRITES, "Show all lifts the console's sprite limit and can reduce flicker in busy scenes."),
      choice(
        "evenScroll",
        "Even scrolling",
        OFF_ON,
        "Try this if scrolling stutters at 100% speed on a 60 Hz screen. Frames may appear slightly earlier. Speed and sound stay the same.",
      ),
      choice("messages", "On-screen messages", MESSAGES, "Hide notices like Autosaved. Problems always appear."),
      ...view.own,
    ],
  };
}

/** The Second screen row (Display): its page, greyed when the game has no panels to place. */
function secondRow(v: PageView): MenuItem {
  const { items } = secondPage("second", v);
  const panels = items.find((row) => row.id === PANELS_PLACE);
  const place = panels?.choices?.find((c) => c.value === panels.value);
  const auto = place?.value === "second";
  return {
    id: "second",
    label: "Second screen",
    kind: "page",
    detail: !items.length ? "No panels yet" : auto ? "Auto" : place?.label,
    disabled: !items.length,
    hint: auto ? "Auto uses the second screen when available." : panels ? "Choose where panels appear." : undefined,
  };
}

/** The Layout row (Display): its page, on a page that docks the game's panels beside it (PlayerPlace.layout). */
function layoutRow(v: PageView): MenuItem[] {
  const layout = v.place.layout;
  if (!layout || !v.state.companion) return [];
  const { offered } = layout.screen();
  const mode = v.settings.companion;
  // A column this screen's layouts do not include (a handheld's one column of every panel) is named as it is.
  const besides = isDocked(mode) && shownLayout(mode, offered) === "alone";
  // Nothing to choose and nothing to reset: one layout, no column, no row of the game's for that page.
  if (offered.length < 2 && !besides && !v.extraSettings.some((e) => e.page === "layout")) return [];
  return [
    {
      id: "layout",
      label: "Layout",
      kind: "page",
      detail: besides ? "Beside the game" : LAYOUT_NAMES[shownLayout(mode, offered)],
      hint: "Show the game alone or add panels beside it.",
    },
  ];
}

/** How much of the world is shown: View (`top`), and the game's own rows under its name (`own`, the page's last). */
function viewRows(v: PageView): { top: MenuItem[]; own: MenuItem[] } {
  const { state, settings, viewChoices, wideAvailable, hasWorldMap } = v;
  const { choice, extraRows, underGame } = pageHelpers(v);
  // The page around the player's own rows for this page (a dashboard beside the picture).
  const extra = extraRows("view");
  // View and Status bars belong to the bigger picture, which needs a game module's
  // rules; without them they are left out.
  const wideRows: MenuItem[] = wideAvailable
    ? [
        choice(
          "view",
          "View",
          viewChoices,
          settings.view === "original" ? "Show the original console picture." : "See more of the game. Menus stay centred.",
        ),
        // Only where the game's rules can keep parts of a map hidden until they have been seen.
        ...(state.wideView && state.wideView.showUnexplored !== undefined
          ? [choice("unexplored", "Unexplored areas", UNEXPLORED, "Shown reveals the surrounding map. Hidden blacks out unexplored areas.")]
          : []),
        // Only where the game's rules can move its status panel to the right edge.
        ...(state.wideView && state.wideView.panelAtRight !== undefined
          ? [choice("panelright", "Status bars", PANEL_RIGHT, "Move the bars to the right edge to see the map behind them.")]
          : []),
        // Only for games whose wide-view rules report when the party is on the world map.
        ...(hasWorldMap(state.wideView)
          ? [
              choice("worldZoom", "Auto zoom on world map", OFF_ON, "Use a separate zoom for the world map."),
              {
                ...choice("worldZoomLevel", "World map zoom", ZOOM_STEPS, "The zoom used on the world map. Your own Zoom is kept."),
                disabled: settings.worldZoom !== "on",
              },
            ]
          : []),
      ]
    : [];
  // Moving status bars to the edges is offered only by rules that do it.
  const panelRows: MenuItem[] =
    wideAvailable && state.wideView && state.wideView.movesPanels
      ? [choice("panels", "Status bars", PANELS, "Where the game's status bars and boxes go in widescreen.")]
      : [];
  // A game with no bigger picture shows it as the console did: only its own rows, if any.
  if (!wideAvailable) return { top: [], own: underGame(extra) };
  // View first; Unexplored areas, Status bars and the world map's zoom are the game's own.
  const [view, ...rest] = wideRows;
  return { top: [{ ...view, group: "How much you see" }], own: underGame([...rest, ...panelRows, ...extra]) };
}

/** The Tweaks row (Game): its page, greyed when the game has none. */
export function tweaksRow(v: PageView): MenuItem {
  const none = !tweakRows(v.houseRules, v.state.wideView?.aid).length;
  return {
    id: "house",
    label: "Tweaks",
    kind: "page",
    detail: none ? "None yet" : undefined,
    disabled: none,
    hint: "Changes to the original game, off by default.",
  };
}

export function tweaksPage(id: string, v: PageView): MenuPage {
  const { state, settings, houseRules, houseRefused, keyMap, padMap } = v;
  const touch = touchOffered() && settings.touch !== "off" && navigator.maxTouchPoints > 0;
  const by = controllerFirst() ? "pad" : touch ? "touch" : "keys";
  // A picture aid is a row too, with no rule of its own.
  const hintOf = (row: { id: string; hint: string }) => {
    const rule = houseRules.find((r) => `house.${r.id}` === row.id);
    return rule ? tweakHint(rule, keyMap, padMap, by) : row.hint;
  };
  const { choice, underGame } = pageHelpers(v);
  const rows = tweakRows(houseRules, state.wideView?.aid);
  if (!rows.length) return { id, title: "Tweaks", why: "This game has no Tweaks yet.", items: [] };
  return {
    id,
    title: "Tweaks",
    // A Tweak that cannot be switched on is a greyed row the focus skips: the page says why here.
    body: `<p>These change the original game. They are off by default.</p>${
      rows.some((row) => houseRefused.has(row.id.slice(6)))
        ? `<p>Not available for this version of the game: ${rows
            .filter((row) => houseRefused.has(row.id.slice(6)))
            .map((row) => row.label)
            .join(", ")}.</p>`
        : ""
    }`,
    items: underGame(
      rows.map((row) => ({
        ...choice(
          row.id,
          row.label,
          row.choices,
          houseRefused.has(row.id.slice(6)) ? "Not available for this version of the game." : hintOf(row),
        ),
        disabled: houseRefused.has(row.id.slice(6)),
      })),
    ),
  };
}

/**
 * The Speed and rewind row (Game): its page, with the game speed beside it. One row, so the Game
 * page fits a handheld's short screen (packages/games/test/menu-sections.test.ts sums it).
 */
export function speedRow(v: PageView): MenuItem {
  const speed = GAME_SPEEDS.find((c) => c.value === v.settings.gameSpeed);
  return {
    id: "speed",
    label: "Speed and rewind",
    kind: "page",
    detail: speed?.label,
    hint: "Set play speed, fast forward and how far you can rewind.",
  };
}

/** The Speed and rewind page (one step into Game): the two hold buttons' settings, game speed, skipping the opening. */
export function speedPage(id: string, v: PageView): MenuPage {
  const { game, padMap, keyOf } = v;
  const { choice } = pageHelpers(v);
  // A handheld names its buttons only: no keys, no Shift.
  const pad = controllerFirst();
  const button = (action: string) => padFor(action, padMap);
  const rewindHow = pad
    ? button("rewind")
      ? `Hold ${button("rewind")} to rewind`
      : ""
    : `Hold ${keyOf("rewind")}${button("rewind") ? ` (on a controller, ${button("rewind")})` : ""} to rewind`;
  const fastWhat = pad
    ? button("fast") || "the Fast forward button (none set: see Controls > Shortcuts)"
    : `${keyOf("fast")}${button("fast") ? ` or ${button("fast")}` : ""}`;
  const items: MenuItem[] = [
    choice(
      "rewind",
      "Rewind",
      REWIND_CHOICES,
      rewindHow ? `${rewindHow}. Release to resume.` : "Set a Rewind button in Controls > Shortcuts.",
    ),
    choice("gameSpeed", "Game speed", GAME_SPEEDS, "100% is normal speed. Other speeds mute the sound."),
    choice(
      "fastButton",
      "Fast forward mode",
      FAST_BUTTON,
      `Hold ${fastWhat} to run fast. In Steps, tap to cycle through 2x, 4x, 8x, 16x and normal. A long press${pad ? "" : ` or Shift+${keyOf("fast")}`} restores normal speed.${game.speedSteps ? " Steps is this game's default." : ""}`,
    ),
    choice(
      "fastSpeed",
      "Fast forward speed",
      FAST_SPEEDS,
      `Applies in Hold mode${pad ? "" : ` (Shift+${keyOf("fast")} keeps it on)`}. Fast forward mutes sound.`,
    ),
    // Only when the game module can tell when the title screen is ready.
    ...(game.titleReady
      ? [choice("skipOpening", "Skip the opening", OFF_ON, "Fast-forward the logos and intro to the title screen.")]
      : []),
  ];
  return { id, title: "Speed and rewind", items };
}

/** The console's rows (Advanced, under Console): the console's region and the processor's speed. */
export function systemRows(v: PageView): MenuItem[] {
  const { choice } = pageHelpers(v);
  return [
    {
      ...choice(
        "console",
        "Console region",
        CONSOLE_CHOICES,
        "Changing region resets the game. Auto uses 50 Hz for Europe and 60 Hz elsewhere.",
      ),
      group: "Console",
    },
    choice("cpuSpeed", "Processor speed", CPU_SPEEDS, "Raise above 100% to reduce slowdown in busy scenes. 100% is the original speed."),
  ];
}

/**
 * Second screen: where the panels go (one row for the companion's place and the Android app's
 * second screen), their theme, then the game's own panel rows.
 */
export function secondPage(id: string, v: PageView): MenuPage {
  const { state, settings, extraSettings, canOpenWindow, offersThird, keyOf } = v;
  const { choice, extraRows, underGame } = pageHelpers(v);
  const twoScreens = extraSettings.some((e) => e.key === SECOND_SCREEN_KEY);
  const places: MenuChoice[] = [
    { value: "hidden", label: "Hidden" },
    ...(state.companion ? companionChoices(canOpenWindow(), offersThird?.() ?? false).filter((c) => c.value !== "hidden") : []),
    ...(twoScreens ? [{ value: "second", label: "On the second screen" }] : []),
  ];
  const rows = extraRows("second").filter((r) => r.id !== SECOND_SCREEN_KEY);
  const common = rows.filter((r) => r.id.endsWith(".panelStyle"));
  const own = rows.filter((r) => !common.includes(r));
  if (places.length < 2 && !rows.length) return { id, title: "Second screen", why: "This game has no panels yet.", items: [] };
  const hints = [
    "Hidden shows just the game.",
    state.companion ? `Beside the game adds a column${controllerFirst() ? "" : ` (${keyOf("companion")} toggles it)`}.` : "",
    places.some((c) => c.value === "third") ? "Wide column stacks two panels and shrinks the game." : "",
    places.some((c) => c.value === "window") ? "Close a separate panel window to bring panels back." : "",
    twoScreens ? "The second screen shows panels, saves and Tweaks. On one screen this acts like Hidden." : "",
  ];
  return {
    id,
    title: "Second screen",
    items: [
      ...(places.length > 1
        ? [choice(PANELS_PLACE, "Panels", places, hints.filter(Boolean).join(" "))].map((r) => ({
            ...r,
            value: twoScreens && settings[SECOND_SCREEN_KEY] === "auto" ? "second" : settings.companion,
          }))
        : []),
      ...common,
      ...underGame(own),
    ],
  };
}
