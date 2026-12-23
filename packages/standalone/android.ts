// The Android app's hook into the page (apps/android). Plain, tested in Node.
//
// The app puts a bridge object on the game page's window (MainActivity.Bridge, under BRIDGE). With
// it, the player's menu gets two rows the app acts on: Display > Second screen > Panels (Auto or Off, Off
// by default; shown as its "On the second screen" value) and Advanced > Second screen way (Presentation or Activity, for testing on
// the handheld). Without it (a desktop browser, the PC program) nothing is added and nothing
// changes. The panels on the second screen are the panel page, `/?panel=1&size=WxH&mm=N`, in a
// WebView of the same app and origin, so the panel channel and the saves are shared.

import type { ExtraSetting } from "../player/player.ts";
import { SECOND_SCREEN_KEY } from "../player/menu.ts";
import { TABS_SETTING } from "./overlayer.ts";

/** The name the app's bridge has on the game page's window (written here and in MainActivity.java). */
export const BRIDGE = "megadriveApp";

/** What the app's bridge offers (MainActivity.Bridge). */
export interface AndroidApp {
  secondScreen(mode: string): void;
  secondScreenWay(way: string): void;
  secondScreenStatus(): string;
  /** The second screen's edge check, "on" or "off". Missing in apps built before it. */
  secondScreenEdgeCheck?(value: string): void;
  /** True while the panels are up on another screen. Missing in apps built before it. */
  panelsShown?(): boolean;
  /** True when the device has a second display for the panels, switched on or asleep. Missing in apps built before it. */
  secondDisplay?(): boolean;
  /** The screen refresh the app asks for on its windows, "60" or "device". Missing in apps built before it. */
  refreshRate?(value: string): void;
  /** What each window asked for and the rate it runs at, for checks. */
  refreshRateStatus?(): string;
  appVersion?(): string;
  quitApp?(): void;
}

export const SECOND_SCREEN = [
  { value: "auto", label: "Auto" },
  { value: "off", label: "Off" },
];
/** The Second screen row's value when nothing is stored (an app too old to say, or storage refused); the first open stores Auto where the device has a second display (firstOpen). */
export const SECOND_SCREEN_DEFAULT = "off";

export const SECOND_SCREEN_WAY = [
  { value: "presentation", label: "Presentation" },
  { value: "activity", label: "Activity" },
];
export const SECOND_SCREEN_WAY_DEFAULT = "presentation";

export const SECOND_SCREEN_EDGE_CHECK = [
  { value: "off", label: "Off" },
  { value: "on", label: "On" },
];

/** The app's bridge on this page, or null when the page is not inside the Android app. */
export function androidApp(scope: object = globalThis): AndroidApp | null {
  const app = (scope as Record<string, unknown>)[BRIDGE] as Partial<AndroidApp> | undefined;
  if (
    !app ||
    typeof app.secondScreen !== "function" ||
    typeof app.secondScreenWay !== "function" ||
    typeof app.secondScreenStatus !== "function"
  )
    return null;
  return app as AndroidApp;
}

/**
 * The one rule for "the panels show on another screen", so what is only for one screen (the squares,
 * the dashboard beside the picture) stays off. Inside the app its own word decides, from the moment the
 * page starts and again whenever the second screen comes or goes; elsewhere (another window, the Duo
 * preview), whether a panel page has said hello. An app too old to say falls back on the hello.
 */
export function panelsElsewhere(app: AndroidApp | null, heardPanels: boolean): boolean {
  if (typeof app?.panelsShown !== "function") return heardPanels;
  try {
    return app.panelsShown() === true;
  } catch {
    return heardPanels;
  }
}

/**
 * The one rule for "a second display is there", for the first-open defaults: only the Android app can
 * say, from the displays Android lists when the page starts (DisplayRule.hasSecond). A browser and the
 * PC program count as one display here: there the panels reach another monitor only in the window the
 * player opens from the menu, never by themselves. Null: an app too old to say, so nothing is decided.
 */
export function secondDisplay(app: AndroidApp | null): boolean | null {
  if (!app) return false;
  if (typeof app.secondDisplay !== "function") return null;
  try {
    return app.secondDisplay() === true;
  } catch {
    return null;
  }
}

/** Android can report a second display. The desktop shell marks the Steam Deck's page as handheld. */
export function singleTriggerDevice(app: AndroidApp | null, handheld: boolean): boolean {
  return app ? secondDisplay(app) === false : handheld;
}

/** Where the player keeps the Second screen row: its key under the player's "sfp." (player/settings.ts). */
export const SECOND_SCREEN_SETTING = `sfp.${SECOND_SCREEN_KEY}`;

/**
 * The squares' first value, as the first open stores it: Off only where the device has a second display
 * and the panels go there (the second screen stored Auto); On everywhere else.
 */
export function firstSquares(second: boolean | null, secondScreen: string | null): "on" | "off" {
  return second === true && secondScreen === "auto" ? "off" : "on";
}

/**
 * The end of the squares row's hint: what the first value was on this device and why, said only where
 * the Android app answered; a browser and the PC program cannot count displays, so nothing is said there.
 */
export function firstSquaresNote(app: boolean, second: boolean | null, first: "on" | "off"): string {
  if (!app || second === null) return "";
  if (first === "off") return " Squares start Off here: the panels are on the second screen.";
  return second ? " Squares start On here: the panels are not on the second screen." : " Squares start On here: one screen.";
}

/**
 * The first open: where nothing is stored yet, stores the second screen and the squares as the rule
 * gives them, so neither changes by itself when a screen later comes or goes. With a second display
 * the panels go there (Auto) and the squares are Off; with one, the squares are On. A choice already
 * stored is never changed, and the squares stay On where the player chose the second screen Off.
 * `app` says whether the Second screen row exists here (the Android app). Returns the keys written.
 */
export function firstOpen(
  get: (key: string) => string | null,
  set: (key: string, value: string) => void,
  second: boolean | null,
  app: boolean,
): string[] {
  if (second === null) return [];
  const written: string[] = [];
  const put = (key: string, value: string) => {
    if (get(key) !== null) return;
    set(key, value);
    written.push(key);
  };
  if (app) put(SECOND_SCREEN_SETTING, second ? "auto" : "off");
  put(TABS_SETTING, firstSquares(second, get(SECOND_SCREEN_SETTING)));
  return written;
}

/** What the app says it is doing, as one sentence; nothing when it cannot say. */
function statusOf(app: AndroidApp): string {
  try {
    const s = String(app.secondScreenStatus() ?? "").trim();
    return s ? ` Now: ${s}` : "";
  } catch {
    return "";
  }
}

/** Calls the app, never letting a failure there stop the menu. */
function tell(fn: () => void): void {
  try {
    fn();
  } catch (e) {
    console.warn(`second screen: the app did not take the setting (${e})`);
  }
}

/**
 * The menu rows for the second screen, kept by the player as "sfp.secondScreenWay" and
 * "sfp.secondScreen". The way comes first, so the app hears it before Auto shows anything.
 */
export function secondScreenSettings(app: AndroidApp): ExtraSetting[] {
  return [
    {
      key: "secondScreenWay",
      page: "advanced",
      label: "Second screen way",
      choices: SECOND_SCREEN_WAY,
      normal: SECOND_SCREEN_WAY_DEFAULT,
      hint: () =>
        `Debug: how the panels reach the second screen. Presentation: a window that never takes the controller (Activity if Android refuses). Activity: a second part of the app.${statusOf(app)}`,
      changed: (value) => tell(() => app.secondScreenWay(value)),
    },
    // Only in an app that has the check; told before the panels show, so they come up once.
    ...(typeof app.secondScreenEdgeCheck === "function"
      ? [
          {
            key: "secondScreenEdgeCheck",
            page: "advanced" as const,
            label: "Second screen edge check",
            choices: SECOND_SCREEN_EDGE_CHECK,
            normal: "off",
            hint: () =>
              "Debug: colour each layer of the second screen to find a gap at an edge. A pink line all round: no gap. Else the colour names what stops short: green the page, blue the web view, yellow room for an Android bar, red the window.",
            changed: (value: string) => tell(() => app.secondScreenEdgeCheck?.(value)),
          },
        ]
      : []),
    {
      key: "secondScreen",
      page: "second",
      label: "Second screen",
      choices: SECOND_SCREEN,
      normal: SECOND_SCREEN_DEFAULT,
      hint: () =>
        `Auto: panels, saves and Tweaks on the smaller screen when there are two; they pause while it is off. Off: one screen only.${statusOf(app)}`,
      changed: (value) => tell(() => app.secondScreen(value)),
    },
  ];
}

export const REFRESH_RATE = [
  { value: "60", label: "60 Hz" },
  { value: "device", label: "Device default" },
];

/**
 * Display > View "Screen refresh", in an app that offers it: 60 Hz (the default) asks each of the
 * app's windows for its screen's 60 Hz mode where there is one; Device default leaves the rate to
 * the device (120 Hz on a screen set to that). The game's own speed is unchanged either way.
 */
export function refreshRateSettings(app: AndroidApp): ExtraSetting[] {
  if (typeof app.refreshRate !== "function") return [];
  return [
    {
      key: "refreshRate",
      page: "view",
      label: "Screen refresh",
      choices: REFRESH_RATE,
      normal: "60",
      hint: () => "Ask for 60 Hz or let your device choose. Game speed stays the same.",
      changed: (value) => tell(() => app.refreshRate?.(value)),
    },
  ];
}
