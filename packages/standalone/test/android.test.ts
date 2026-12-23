// The Android app's hook into the page (android.ts): the second
// screen's rows exist only inside the app, start at Off and Presentation, and pass each
// value to the app's bridge. The display rule itself is checked in apps/android/test.

import { test, type TestContext } from "node:test";
import { playerSettings } from "../../player/settings.ts";
import { NO_GAME } from "../../machine/src/game.ts";
import { buttonMask } from "../../machine/src/genesis.ts";
import { nativeController, touchControls } from "../../player/touch.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BRIDGE,
  SECOND_SCREEN,
  SECOND_SCREEN_DEFAULT,
  SECOND_SCREEN_SETTING,
  SECOND_SCREEN_WAY_DEFAULT,
  androidApp,
  firstOpen,
  firstSquares,
  firstSquaresNote,
  panelsElsewhere,
  secondDisplay,
  secondScreenSettings,
  refreshRateSettings,
  singleTriggerDevice,
} from "../android.ts";
import type { AndroidApp } from "../android.ts";
import { TABS_SETTING, showsTabs } from "../overlayer.ts";

function fakeApp(status = "No second screen found on this device, so nothing is shown."): AndroidApp & { said: string[] } {
  const said: string[] = [];
  return {
    said,
    secondScreen: (mode) => void said.push(`mode ${mode}`),
    secondScreenWay: (way) => void said.push(`way ${way}`),
    secondScreenStatus: () => status,
  };
}

test("the rows are there only inside the Android app", () => {
  assert.equal(androidApp({}), null);
  assert.equal(androidApp({ [BRIDGE]: { secondScreen() {} } }), null, "a bridge without every call is not the app's");
  const app = fakeApp();
  assert.equal(androidApp({ [BRIDGE]: app }), app);
});

test("Second screen is Off and the way Presentation until the player chooses", () => {
  assert.equal(SECOND_SCREEN_DEFAULT, "off");
  assert.equal(SECOND_SCREEN_WAY_DEFAULT, "presentation");
  assert.deepEqual(
    SECOND_SCREEN.map((c) => c.label),
    ["Auto", "Off"],
  );
  const rows = secondScreenSettings(fakeApp());
  const screen = rows.find((r) => r.key === "secondScreen")!;
  const way = rows.find((r) => r.key === "secondScreenWay")!;
  assert.equal(screen.page, "second");
  assert.equal(screen.label, "Second screen");
  assert.equal(screen.normal, "off");
  assert.equal(way.page, "advanced");
  assert.equal(way.normal, "presentation");
  assert.deepEqual(
    way.choices.map((c) => c.value),
    ["presentation", "activity"],
  );
  // The way is told first, so Auto never shows the panels one way and then the other.
  assert.equal(rows[0].key, "secondScreenWay");
});

test("each value goes to the app, and the line says what the app is doing", () => {
  const app = fakeApp("The panels are on display 4 (1280 x 960, about 91 x 68 mm), as a Presentation.");
  const rows = secondScreenSettings(app);
  for (const row of rows) row.changed(row.normal);
  rows[1].changed("auto");
  rows[0].changed("activity");
  assert.deepEqual(app.said, ["way presentation", "mode off", "mode auto", "way activity"]);
  assert.match(rows[1].hint(), /Now: The panels are on display 4/);
  assert.match(rows[0].hint(), /Now: The panels are on display 4/);
});

test("a failing bridge never stops the menu", () => {
  const broken: AndroidApp = {
    secondScreen: () => {
      throw new Error("gone");
    },
    secondScreenWay: () => {
      throw new Error("gone");
    },
    secondScreenStatus: () => {
      throw new Error("gone");
    },
  };
  const warn = console.warn;
  console.warn = () => {};
  try {
    const rows = secondScreenSettings(broken);
    for (const row of rows) assert.doesNotThrow(() => row.changed("auto"));
    assert.doesNotMatch(rows[1].hint(), /Now:/);
  } finally {
    console.warn = warn;
  }
});

test("the edge check is a Diagnostics row, off until chosen, only in an app that has it, and told before the panels show", () => {
  assert.equal(
    secondScreenSettings(fakeApp()).some((r) => r.key === "secondScreenEdgeCheck"),
    false,
    "an app built before the check",
  );
  const said: string[] = [];
  const rows = secondScreenSettings({ ...fakeApp(), secondScreenEdgeCheck: (value) => void said.push(value) });
  assert.deepEqual(
    rows.map((r) => r.key),
    ["secondScreenWay", "secondScreenEdgeCheck", "secondScreen"],
  );
  const row = rows[1];
  assert.equal(row.page, "advanced");
  assert.equal(row.normal, "off");
  row.changed("on");
  assert.deepEqual(said, ["on"]);
  // The colours the row's line names are the ones the page and the app draw.
  const java = (name: string) =>
    readFileSync(new URL(`../../../apps/android/app/src/main/java/app/mdcompanion/${name}.java`, import.meta.url), "utf8");
  assert.match(java("MainActivity"), /public void secondScreenEdgeCheck\(/);
  assert.match(java("SecondScreen"), /public String edgeReport\(/);
  assert.match(java("SecondScreen"), /"&fit=1" \+ \(edgeCheck \? "&edges=1" : ""\)/);
  const window = java("PanelWindow");
  assert.match(window, /CHECK_WINDOW = 0xFFFF0000/, "red");
  assert.match(window, /CHECK_BAR_ROOM = 0xFFFFD000/, "yellow");
  assert.match(window, /CHECK_WEB = 0xFF0060FF/, "blue");
  assert.match(window, /new ColorDrawable\(check \? CHECK_WINDOW : Color\.BLACK\)/, "black behind the page in ordinary use");
  for (const colour of ["pink", "green", "blue", "yellow", "red"]) assert.match(row.hint(), new RegExp(colour));
});

test("the bridge's name is the same in the page and in the app", () => {
  const java = readFileSync(new URL("../../../apps/android/app/src/main/java/app/mdcompanion/MainActivity.java", import.meta.url), "utf8");
  assert.match(java, new RegExp(`BRIDGE = "${BRIDGE}"`));
  for (const call of ["secondScreen", "secondScreenWay", "secondScreenStatus", "panelsShown", "secondDisplay", "quitApp"])
    assert.match(java, new RegExp(`public \\w+ ${call}\\(`));
});

test("inside the app its word on the second screen decides, from the start; elsewhere the hello", () => {
  const app = fakeApp();
  assert.equal(panelsElsewhere(null, false), false, "one screen, no panel page");
  assert.equal(panelsElsewhere(null, true), true, "another window or the Duo preview said hello");
  assert.equal(panelsElsewhere(app, true), true, "an app too old to say: the hello");
  let shown = true;
  const duo = { ...app, panelsShown: () => shown };
  assert.equal(panelsElsewhere(duo, false), true, "up before any hello");
  shown = false;
  assert.equal(panelsElsewhere(duo, true), false, "the second screen off: one screen again, whatever was heard");
  const broken = {
    ...app,
    panelsShown: () => {
      throw new Error("gone");
    },
  };
  assert.equal(panelsElsewhere(broken, true), true);
});

/** A page's storage for firstOpen: a plain map, with what was there before. */
function storage(before: Record<string, string> = {}) {
  const kept = new Map(Object.entries(before));
  return { kept, get: (k: string) => kept.get(k) ?? null, set: (k: string, v: string) => void kept.set(k, v) };
}

test("a second display: only the app can say; a browser and the PC program are one display; an older app cannot say", () => {
  assert.equal(secondDisplay(null), false, "a browser or the PC program");
  assert.equal(secondDisplay(fakeApp()), null, "an app built before it");
  assert.equal(secondDisplay({ ...fakeApp(), secondDisplay: () => true }), true);
  assert.equal(secondDisplay({ ...fakeApp(), secondDisplay: () => false }), false);
  const broken = {
    ...fakeApp(),
    secondDisplay: (): boolean => {
      throw new Error("gone");
    },
  };
  assert.equal(secondDisplay(broken), null);
});

test("the first open stores the squares and the second screen from the displays, once", () => {
  assert.equal(SECOND_SCREEN_SETTING, "sfp.secondScreen", "the player's own key for the Second screen row");
  // The Duo, fresh: the panels go on the bottom screen and the squares are off.
  const duo = storage();
  assert.deepEqual(firstOpen(duo.get, duo.set, true, true), [SECOND_SCREEN_SETTING, TABS_SETTING]);
  assert.equal(duo.kept.get(SECOND_SCREEN_SETTING), "auto");
  assert.equal(duo.kept.get(TABS_SETTING), "off");
  // A phone with one screen: the second screen off, the squares on.
  const phone = storage();
  firstOpen(phone.get, phone.set, false, true);
  assert.equal(phone.kept.get(SECOND_SCREEN_SETTING), "off");
  assert.equal(phone.kept.get(TABS_SETTING), "on");
  // A browser or the PC program: only the squares, on; no Second screen row to store.
  const pc = storage();
  assert.deepEqual(firstOpen(pc.get, pc.set, false, false), [TABS_SETTING]);
  assert.equal(pc.kept.get(TABS_SETTING), "on");
  // An app too old to say: nothing stored, the old defaults stand.
  const old = storage();
  assert.deepEqual(firstOpen(old.get, old.set, null, true), []);
});

test("a stored choice is never changed, whatever the displays later", () => {
  // First opened with one display, later run with two: the squares stay on; the second screen stays off.
  const one = storage();
  firstOpen(one.get, one.set, false, true);
  assert.deepEqual(firstOpen(one.get, one.set, true, true), []);
  assert.equal(one.kept.get(TABS_SETTING), "on");
  assert.equal(one.kept.get(SECOND_SCREEN_SETTING), "off");
  // First opened with two, later with one: the squares stay off.
  const two = storage();
  firstOpen(two.get, two.set, true, true);
  assert.deepEqual(firstOpen(two.get, two.set, false, true), []);
  assert.equal(two.kept.get(TABS_SETTING), "off");
  // An earlier version's player who chose the squares off, or on: kept.
  for (const v of ["on", "off"]) {
    const kept = storage({ [TABS_SETTING]: v });
    firstOpen(kept.get, kept.set, v === "on", true);
    assert.equal(kept.kept.get(TABS_SETTING), v);
  }
  // A player who never touched the squares in an earlier version counts as first open.
  const upgrade = storage({ [SECOND_SCREEN_SETTING]: "auto" });
  assert.deepEqual(firstOpen(upgrade.get, upgrade.set, true, true), [TABS_SETTING]);
  assert.equal(upgrade.kept.get(TABS_SETTING), "off");
  // The second screen already chosen Off: the panels stay here, so the squares are on.
  const chosenOff = storage({ [SECOND_SCREEN_SETTING]: "off" });
  firstOpen(chosenOff.get, chosenOff.set, true, true);
  assert.equal(chosenOff.kept.get(SECOND_SCREEN_SETTING), "off");
  assert.equal(chosenOff.kept.get(TABS_SETTING), "on");
  // Import writes the saves file's settings over these; the next start keeps what was imported.
  const imported = storage({ [TABS_SETTING]: "on", [SECOND_SCREEN_SETTING]: "auto" });
  assert.deepEqual(firstOpen(imported.get, imported.set, true, true), []);
  assert.equal(imported.kept.get(TABS_SETTING), "on");
});

test("the squares still hide while the panels show on the second screen, and on 4:3 or with the touch pad", () => {
  // Whatever was stored: an imported On on the Duo stays hidden while its bottom screen shows the panels.
  assert.equal(showsTabs(1920, 1080, { on: true, second: true, touchPad: false }), false);
  assert.equal(showsTabs(1024, 768, { on: true, second: false, touchPad: false }), false);
  assert.equal(showsTabs(1920, 1080, { on: true, second: false, touchPad: true }), false);
  assert.equal(showsTabs(1920, 1080, { on: true, second: false, touchPad: false }), true);
});

test("the squares row's default and hint are the value the first open stored", () => {
  /** What the row shows after a first open: its default and the end of its hint, as boot.ts takes them. */
  const row = (second: boolean | null, app: boolean, before: Record<string, string> = {}) => {
    const s = storage(before);
    firstOpen(s.get, s.set, second, app);
    const first = firstSquares(second, s.get(SECOND_SCREEN_SETTING));
    return { stored: s.get(TABS_SETTING), normal: first, note: firstSquaresNote(app, second, first) };
  };
  // A PC with two monitors or a browser: the display check cannot count them, so the hint says nothing of "this device".
  const pc = row(false, false);
  assert.equal(pc.normal, "on");
  assert.equal(pc.stored, "on");
  assert.equal(pc.note, "");
  // A Duo whose player chose the panels beside the game and never touched the squares: stored On, shown On.
  const beside = row(true, true, { [SECOND_SCREEN_SETTING]: "off" });
  assert.equal(beside.stored, "on");
  assert.equal(beside.normal, "on");
  assert.match(beside.note, /^ Squares start On here/);
  // A fresh Duo: Off, and the hint says why; a phone: On, one screen; an app too old to say: nothing said.
  const duo = row(true, true);
  assert.equal(duo.stored, "off");
  assert.equal(duo.normal, "off");
  assert.match(duo.note, /^ Squares start Off here: the panels are on the second screen/);
  assert.equal(row(false, true).note, " Squares start On here: one screen.");
  assert.equal(row(null, true).note, "");
  assert.equal(row(null, true).normal, "on");
});

test("the native controller hint is optional and fails back to touch", () => {
  assert.equal(nativeController({}), false);
  assert.equal(nativeController({ [BRIDGE]: {} }), false);
  assert.equal(nativeController({ [BRIDGE]: { controllerPresent: () => true } }), true);
  assert.equal(nativeController({ [BRIDGE]: { controllerPresent: () => false } }), false);
  assert.equal(
    nativeController({
      [BRIDGE]: {
        controllerPresent: () => {
          throw new Error("unavailable");
        },
      },
    }),
    false,
  );
});

test("one trigger opens panels on the Deck and single-screen Android only", () => {
  assert.equal(singleTriggerDevice(null, true), true);
  assert.equal(singleTriggerDevice(null, false), false);
  assert.equal(singleTriggerDevice({ ...fakeApp(), secondDisplay: () => false }, true), true);
  assert.equal(singleTriggerDevice({ ...fakeApp(), secondDisplay: () => true }, true), false);
  assert.equal(singleTriggerDevice(fakeApp(), true), false);
});

function touchPage(t: TestContext, app: object, settings: { touch: string }, connected: () => boolean) {
  const stage = new EventTarget();
  const events = new EventTarget();
  Object.assign(globalThis, { window: events, [BRIDGE]: app });
  Object.assign(navigator, { maxTouchPoints: 1, getGamepads: () => (connected() ? [{ connected: true }] : []) });
  t.after(() => {
    for (const key of ["window", BRIDGE]) Reflect.deleteProperty(globalThis, key);
    for (const key of ["maxTouchPoints", "getGamepads"]) Reflect.deleteProperty(navigator, key);
  });
  const el = Object.assign(new EventTarget(), {
    hidden: true,
    style: { setProperty() {} },
    classList: { toggle() {} },
    querySelector: (): object => el,
    querySelectorAll: () => [],
    contains: () => true,
    closest: () => el,
    getAttribute: () => "A",
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 960, bottom: 540, width: 960, height: 540 }),
  });
  Object.assign(stage, { getBoundingClientRect: el.getBoundingClientRect });
  const ui = touchControls({ game: {}, settings, part: () => el, stage, root: el, surface: () => el } as unknown as Parameters<
    typeof touchControls
  >[0]);
  const touch = () => stage.dispatchEvent(Object.assign(new Event("pointerdown"), { pointerType: "touch" }));
  return { events, ui, touch };
}

test("Auto polls Android once per device change and lets a finger override a phantom pad", (t) => {
  let calls = 0;
  let connected = false;
  const settings = { touch: "auto" };
  const app = {
    controllerPresent: () => {
      calls++;
      return true;
    },
  };
  const { events, ui, touch } = touchPage(t, app, settings, () => connected);
  assert.equal(ui.el.hidden, true);
  for (let i = 0; i < 60; i++) ui.sync();
  assert.equal(calls, 1);
  touch();
  ui.sync();
  assert.equal(ui.el.hidden, false);
  assert.equal(calls, 1);
  events.dispatchEvent(new Event("controllerchange"));
  assert.equal(calls, 2);
  assert.equal(ui.el.hidden, true);
  connected = true;
  touch();
  assert.equal(ui.el.hidden, true);
  settings.touch = "on";
  ui.sync();
  assert.equal(ui.el.hidden, false);
  settings.touch = "off";
  connected = false;
  touch();
  assert.equal(ui.el.hidden, true);
  assert.equal(calls, 2);
});

test("Auto stays hidden on a handheld before input, across taps, typing, resume and game changes", (t) => {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    },
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "localStorage");
  });
  let connected = false;
  const app = { builtInController: () => true, controllerPresent: () => false };
  const launch = (storagePrefix: string, bridge = app) => {
    const { settings, remember } = playerSettings({ game: NO_GAME, place: { storagePrefix }, query: new URLSearchParams() });
    return { ...touchPage(t, bridge, { touch: settings.touch }, () => connected), settings, remember };
  };
  const { ui, touch, events, remember } = launch("first.");
  assert.equal(ui.el.hidden, true);
  touch();
  assert.equal(ui.sawTouch(), true);
  assert.equal(ui.el.hidden, true);
  connected = true;
  events.dispatchEvent(new Event("gamepadconnected"));
  touch();
  assert.equal(ui.el.hidden, true);
  connected = false;
  events.dispatchEvent(new Event("gamepaddisconnected"));
  ui.noteKey();
  touch();
  events.dispatchEvent(new Event("controllerchange"));
  touch();
  assert.equal(ui.el.hidden, true);
  assert.equal(launch("second.").ui.el.hidden, true);
  remember("touch", "on");
  const forced = launch("third.").ui;
  assert.equal(forced.el.hidden, false);
  forced.el.dispatchEvent(Object.assign(new Event("pointerdown"), { pointerId: 1 }));
  assert.equal(forced.mask(), buttonMask("A"));
  forced.el.dispatchEvent(Object.assign(new Event("pointerup"), { pointerId: 1 }));
  assert.equal(forced.mask(), 0);
  remember("touch", "off");
  const handheld = launch("first.");
  assert.equal(handheld.settings.touch, "off");
  assert.equal(handheld.ui.el.hidden, true);
  const phone = { builtInController: () => false, controllerPresent: () => false };
  const off = launch("second.", phone);
  assert.equal(off.settings.touch, "off");
  off.touch();
  assert.equal(off.ui.el.hidden, true);
  off.remember("touch", "auto");
  const auto = launch("third.", { ...phone, controllerPresent: () => true });
  assert.equal(auto.settings.touch, "auto");
  assert.equal(auto.ui.el.hidden, true);
  auto.touch();
  assert.equal(auto.ui.el.hidden, false);
});

test("PC and Deck do not show the virtual pad even with a saved On", (t) => {
  Object.assign(globalThis, { desktop: {} });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "desktop");
  });
  const { ui, touch } = touchPage(t, {}, { touch: "on" }, () => false);
  touch();
  assert.equal(ui.el.hidden, true);
  assert.equal(ui.sawTouch(), true);
});

test("Screen refresh: only in an app that offers it, 60 Hz first, each choice told to the app", () => {
  assert.deepEqual(refreshRateSettings(fakeApp()), [], "an app built before it has no row");
  const said: string[] = [];
  const app = { ...fakeApp(), refreshRate: (v: string) => void said.push(v) };
  const [row] = refreshRateSettings(app);
  assert.equal(row.page, "view");
  assert.equal(row.normal, "60");
  assert.deepEqual(
    row.choices.map((c) => c.value),
    ["60", "device"],
  );
  row.changed("device");
  row.changed("60");
  assert.deepEqual(said, ["device", "60"]);
});
