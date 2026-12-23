// The player's menu and input mapping, as far as they are plain logic (menu.ts,
// controls.ts), and the server routes the menu's Save and Load pages rely on.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CONSOLE_BUTTONS,
  KEY_DEFAULTS,
  NavRepeater,
  NAV_BACK,
  NAV_CHOOSE,
  NAV_CLOSE,
  NAV_DOWN,
  NAV_LEFT,
  NAV_PREV,
  NAV_UP,
  PAD_DEFAULTS,
  SystemButtons,
  controlsTable,
  keyLabel,
  keysFor,
  padButtons,
  padNav,
} from "../controls.ts";

// The default tables, by key code and by button number.
const KEYS: Record<string, string> = Object.fromEntries(
  CONSOLE_BUTTONS.flatMap((button) => KEY_DEFAULTS[button].filter((code) => code !== "").map((code) => [code, button])),
);
const PAD_BUTTONS: Record<number, string> = Object.fromEntries(
  CONSOLE_BUTTONS.filter((button) => PAD_DEFAULTS[button][0] !== "").map((button) => [Number(PAD_DEFAULTS[button][0]), button]),
);
const PAD_FAST = Number(PAD_DEFAULTS.fast[0]);
const PAD_REWIND = Number(PAD_DEFAULTS.rewind[0]);
const REWIND_KEY = KEY_DEFAULTS.rewind[0];
import type { PadLike } from "../controls.ts";
import { MenuNav, choiceLabel, oneOf, savedWhen, stepChoice } from "../menu.ts";
import type { MenuItem } from "../menu.ts";
import { createPlayRoutes } from "../routes.ts";
import { saveGames } from "./savegames.ts";
import {
  CPU_DEFAULT,
  CPU_SPEEDS,
  FAST_BUTTON,
  FAST_DEFAULT,
  FAST_SPEEDS,
  FAST_STEPS,
  FramePacer,
  GAME_DEFAULT,
  GAME_SPEEDS,
  currentSpeed,
  nextStep,
  prevStep,
  soundPlays,
  speedLabel,
} from "../speed.ts";
import { buttonMask } from "../../machine/src/index.ts";

/** A controller with these buttons down and the left stick at (x, y). */
function pad(buttons: number[], x = 0, y = 0): PadLike {
  return { buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: buttons.includes(i) })), axes: [x, y, 0, 0] };
}

test("the keyboard gives every console button, and Enter is Start", () => {
  for (const button of ["Up", "Down", "Left", "Right", "A", "B", "C", "Start"]) assert.ok(keysFor(button).length > 0, button);
  assert.deepEqual(keysFor("A"), ["Z", "A", "Space"]);
  assert.deepEqual(keysFor("Start"), ["Enter"]);
  assert.equal(KEYS.KeyZ, "A");
  assert.equal(keyLabel("ArrowLeft"), "←");
  // Every name is one the machine knows.
  for (const name of Object.values(KEYS)) assert.ok(buttonMask(name) > 0);
  for (const name of Object.values(PAD_BUTTONS)) assert.ok(buttonMask(name) > 0);
});

test("a controller's buttons and left stick become console buttons", () => {
  assert.deepEqual(padButtons(pad([])), []);
  assert.deepEqual(padButtons(pad([2, 0, 1, 9])), ["A", "B", "C", "Start"]);
  assert.deepEqual(padButtons(pad([12, 15])), ["Up", "Right"]);
  assert.deepEqual(padButtons(pad([], -0.9, 0.9)), ["Down", "Left"]);
  assert.deepEqual(padButtons(pad([], 0.4, -0.4)), [], "a stick near the middle is not a direction");
  // The shoulder and the middle buttons are the player's own, not the console's.
  assert.deepEqual(padButtons(pad([5, 8, 16])), []);
  // A controller with fewer buttons than the standard layout is read without error.
  assert.deepEqual(padButtons({ buttons: [{ pressed: true }], axes: [] }), ["B"]);
});

test("in the menu a controller's A chooses, B goes back, Start closes", () => {
  assert.equal(padNav(pad([0])), NAV_CHOOSE);
  assert.equal(padNav(pad([1])), NAV_BACK);
  assert.equal(padNav(pad([9])), NAV_CLOSE);
  assert.equal(padNav(pad([12], -1, 0)), NAV_UP | NAV_LEFT);
  assert.equal(padNav(pad([2])), 0, "X is the console's A, but not the menu's");
});

test("a held direction steps once, waits, then repeats; choose acts once per press", () => {
  const r = new NavRepeater(400, 100);
  assert.deepEqual(r.update(NAV_DOWN, 0), ["down"]);
  assert.deepEqual(r.update(NAV_DOWN, 16), []);
  assert.deepEqual(r.update(NAV_DOWN, 399), []);
  assert.deepEqual(r.update(NAV_DOWN, 400), ["down"]);
  assert.deepEqual(r.update(NAV_DOWN, 450), []);
  assert.deepEqual(r.update(NAV_DOWN, 500), ["down"]);
  assert.deepEqual(r.update(0, 510), []);
  assert.deepEqual(r.update(NAV_DOWN, 520), ["down"], "let go and pressed again: at once");
  assert.deepEqual(r.update(NAV_CHOOSE, 600), ["choose"]);
  assert.deepEqual(r.update(NAV_CHOOSE, 2000), [], "choose does not repeat");
  assert.deepEqual(r.update(NAV_CHOOSE | NAV_UP, 2010), ["up"]);
});

test("what is held when the menu opens does nothing until it is let go", () => {
  const r = new NavRepeater();
  r.reset(NAV_CLOSE | NAV_CHOOSE); // the buttons that opened the menu are still down
  assert.deepEqual(r.update(NAV_CLOSE | NAV_CHOOSE, 0), []);
  assert.deepEqual(r.update(NAV_CLOSE | NAV_DOWN, 10), ["down"]);
  assert.deepEqual(r.update(0, 20), []);
  assert.deepEqual(r.update(NAV_CLOSE, 30), ["close"]);
});

test("View/Back alone is a tap on release; with Start it is the menu and not a tap", () => {
  const s = new SystemButtons();
  const none = { menu: false, tap: false, hideStart: false };
  assert.deepEqual(s.update(false, false, false), none);
  // A tap of View/Back: nothing while down (but Start is kept from the game), a tap when let go.
  assert.deepEqual(s.update(true, false, false), { menu: false, tap: false, hideStart: true });
  assert.deepEqual(s.update(false, false, false), { menu: false, tap: true, hideStart: false });
  // View/Back, then Start as well: the menu, once.
  s.update(true, false, false);
  assert.deepEqual(s.update(true, true, false), { menu: true, tap: false, hideStart: true });
  assert.deepEqual(s.update(true, true, false), { menu: false, tap: false, hideStart: true });
  // Letting View/Back go first is not also a tap, and Start stays hidden until it too is let go.
  assert.deepEqual(s.update(false, true, false), { menu: false, tap: false, hideStart: true });
  assert.deepEqual(s.update(false, false, false), none);
  // Start alone goes to the game.
  assert.deepEqual(s.update(false, true, false), none);
  // Start first, then View/Back: the menu, and Start hidden from then on.
  assert.deepEqual(s.update(true, true, false), { menu: true, tap: false, hideStart: true });
  s.update(false, false, false);
  // Guide: the menu, once per press.
  assert.equal(s.update(false, false, true).menu, true);
  assert.equal(s.update(false, false, true).menu, false);
});

test("the controls table lists every console button with its keys and controller button", () => {
  const table = controlsTable();
  assert.deepEqual(
    table.game.map((row) => row.what),
    ["D-pad", "A", "B", "C", "Start"],
  );
  assert.deepEqual(
    table.game.map((row) => row.pad),
    ["D-pad or left stick", "X", "A", "B", "Start"],
  );
  for (const row of [...table.game, ...table.player]) assert.ok(row.keys.length > 0 && row.pad.length > 0, row.what);
  const keyOf = (what: string) => table.player.find((row) => row.what === what)!.keys;
  assert.deepEqual(
    [keyOf("Menu"), keyOf("Pause"), keyOf("Fast forward"), keyOf("Save state"), keyOf("Load state"), keyOf("Full screen")],
    [["Esc"], ["P"], ["Tab"], ["F5"], ["F8"], ["F11"]],
  );
  // Rewind mirrors fast forward: Backspace held, the left shoulder held.
  const rewind = table.player.find((row) => row.what === "Rewind")!;
  assert.deepEqual(rewind.keys, ["Backspace"]);
  assert.equal(rewind.pad, "Left shoulder (hold)");
});

test("the rewind key and button are the player's own: they never reach the game and clash with nothing", () => {
  assert.equal(KEYS[REWIND_KEY], undefined, "Backspace is not a console button");
  assert.equal(PAD_BUTTONS[PAD_REWIND], undefined);
  assert.deepEqual(padButtons(pad([PAD_REWIND])), []);
  assert.equal(padNav(pad([PAD_REWIND])), NAV_PREV, "in the menu it is L1: the section before");
  assert.notEqual(PAD_REWIND, PAD_FAST);
});

const rows = (...specs: string[]): MenuItem[] =>
  specs.map((spec) => ({ id: spec.replace("!", ""), label: spec, kind: "action", disabled: spec.endsWith("!") }));

test("the focus starts on the first row that can be chosen and moves round the ends, past disabled rows", () => {
  const nav = new MenuNav();
  assert.equal(nav.isOpen, false);
  assert.equal(nav.focusIndex(rows("a")), -1, "closed: nothing has the focus");
  nav.open("main");
  const items = rows("a!", "b", "c!", "d");
  assert.equal(nav.focusIndex(items), 1);
  assert.equal(nav.move(items, 1), 3);
  assert.equal(nav.move(items, 1), 1, "round the bottom, past the disabled first row");
  assert.equal(nav.move(items, -1), 3);
  nav.setFocus("d");
  assert.equal(nav.focusIndex(items), 3);
  assert.equal(nav.move(rows("a!", "b!"), 1), -1, "nothing to choose");
});

test("the focus follows a row by its id when the page is built again", () => {
  const nav = new MenuNav();
  nav.open("load");
  nav.setFocus("slot3");
  assert.equal(nav.focusIndex(rows("slot0", "slot3")), 1);
  assert.equal(nav.focusIndex(rows("slot3", "slot0")), 0);
  // The row has gone, or can no longer be chosen: the first that can.
  assert.equal(nav.focusIndex(rows("slot0!", "slot3!", "slot5")), 2);
});

test("going into a page and back returns to the row that was left; back from the first page closes", () => {
  const nav = new MenuNav();
  nav.open("main");
  const main = rows("resume", "save", "display");
  nav.move(main, 1);
  nav.move(main, 1);
  nav.push("display");
  assert.equal(nav.page, "display");
  assert.equal(nav.depth, 2);
  assert.equal(nav.focusIndex(rows("view", "zoom")), 0);
  nav.push("confirm", "cancel");
  assert.equal(nav.focusIndex(rows("yes", "cancel")), 1, "a page can open with a given row in focus");
  assert.equal(nav.back(), true);
  assert.equal(nav.back(), true);
  assert.equal(nav.page, "main");
  assert.equal(nav.focusIndex(main), 2);
  assert.equal(nav.back(), false);
  assert.equal(nav.isOpen, false);
  assert.equal(nav.page, null);
});

test("a setting steps through its choices: stopping at the ends, or round them", () => {
  const item: MenuItem = {
    id: "volume",
    label: "Sound",
    kind: "choice",
    value: "0.5",
    choices: [
      { value: "0", label: "Off" },
      { value: "0.25", label: "Quiet" },
      { value: "0.5", label: "Normal" },
      { value: "1", label: "Loud" },
    ],
  };
  assert.equal(choiceLabel(item), "Normal");
  assert.equal(stepChoice(item, 1, false), "1");
  assert.equal(stepChoice(item, -1, false), "0.25");
  assert.equal(stepChoice({ ...item, value: "1" }, 1, false), "1");
  assert.equal(stepChoice({ ...item, value: "1" }, 1, true), "0");
  assert.equal(stepChoice({ ...item, value: "0" }, -1, false), "0");
  assert.equal(stepChoice({ ...item, value: "0" }, -1, true), "1");
  assert.equal(stepChoice({ ...item, value: "nonsense" }, 1, false), "0.25", "an unknown value counts as the first");
  assert.equal(stepChoice({ id: "x", label: "x", kind: "choice", value: "v" }, 1, true), "v");
});

test("a remembered setting is used only if it is one of those allowed", () => {
  assert.equal(oneOf("whole", ["fit", "whole"], "fit"), "whole");
  assert.equal(oneOf("huge", ["fit", "whole"], "fit"), "fit");
  assert.equal(oneOf(null, ["fit", "whole"], "fit"), "fit");
  assert.equal(oneOf(undefined, ["fit", "whole"], "fit"), "fit");
});

test("a slot says when it was saved", () => {
  const now = new Date(2026, 10, 29, 15, 0);
  const at = (...parts: [number, number, number, number, number]) => new Date(...parts).getTime();
  assert.equal(savedWhen(null, now), "Empty");
  assert.equal(savedWhen(at(2026, 10, 29, 9, 5), now), "Today 09:05");
  assert.equal(savedWhen(at(2026, 10, 28, 23, 59), now), "Yesterday 23:59");
  assert.equal(savedWhen(at(2026, 10, 3, 21, 10), now), "3 Nov 21:10");
  assert.equal(savedWhen(at(2025, 11, 31, 8, 0), now), "31 Dec 2025 08:00");
});

test("every speed setting starts at normal speed, with fast forward at 8x", () => {
  const value = (choices: { value: string }[], v: string) => choices.find((c) => c.value === v);
  assert.equal(Number(FAST_DEFAULT), 8, "fast forward is 8x");
  assert.equal(Number(GAME_DEFAULT), 1);
  assert.equal(Number(CPU_DEFAULT), 1);
  assert.ok(value(FAST_SPEEDS, FAST_DEFAULT) && value(GAME_SPEEDS, GAME_DEFAULT) && value(CPU_SPEEDS, CPU_DEFAULT));
  assert.deepEqual(
    FAST_SPEEDS.map((c) => c.label),
    ["2x", "4x", "8x", "16x"],
  );
  assert.deepEqual(
    GAME_SPEEDS.map((c) => c.label),
    ["50%", "75%", "100%", "125%", "150%", "200%"],
  );
  assert.deepEqual(
    CPU_SPEEDS.map((c) => c.label),
    ["100%", "150%", "200%"],
  );
  // A remembered value that is no longer offered falls back to the default.
  assert.equal(
    oneOf(
      "32",
      FAST_SPEEDS.map((c) => c.value),
      FAST_DEFAULT,
    ),
    "8",
  );
});

test("fast forward replaces the steady speed while it is on; sound plays only at 100%", () => {
  assert.equal(currentSpeed(false, 8, 1), 1);
  assert.equal(currentSpeed(true, 8, 1), 8);
  assert.equal(currentSpeed(true, 2, 1.5), 2);
  assert.equal(currentSpeed(false, 16, 0.75), 0.75);
  assert.equal(soundPlays(1), true);
  for (const speed of [0.5, 0.75, 1.25, 2, 8]) assert.equal(soundPlays(speed), false, String(speed));
});

test("the fast-forward button on Steps: a press a step, 2x to 16x, then normal; the badge owns up when the device falls short", () => {
  assert.deepEqual(
    FAST_BUTTON.map((c) => c.value),
    ["hold", "steps"],
  );
  const seen: number[] = [];
  let speed = 1;
  for (let i = 0; i < 6; i++) seen.push((speed = nextStep(speed)));
  assert.deepEqual(seen, [2, 4, 8, 16, 1, 2]);
  assert.equal(nextStep(3), 1, "a speed not on the list goes back to normal");
  assert.equal(FAST_STEPS[FAST_STEPS.length - 1], 16);
  const down: number[] = [];
  for (let v = 16; v > 1; ) down.push((v = prevStep(v)));
  assert.deepEqual(down, [8, 4, 2, 1], "the rewind button on Steps steps down to normal");
  assert.equal(prevStep(1), 1, "at normal speed it stays normal (the button rewinds there)");
  assert.equal(speedLabel(16, NaN), "16x");
  assert.equal(speedLabel(16, 14.5), "16x");
  assert.equal(speedLabel(16, 9.2), "16x (this device keeps up at 9x)");
  assert.equal(speedLabel(2, 0.4), "2x (this device keeps up at 1x)");
});

test("the pacer turns real time into frames, carrying the remainder", () => {
  const frame = 1000 / 60;
  // At 100%, one display frame of time is one game frame.
  const p = new FramePacer();
  const at100 = Array.from({ length: 60 }, () => p.due(frame, 1, frame));
  assert.equal(
    at100.reduce((a, b) => a + b, 0),
    60,
  );
  // At 75%, three game frames for every four display frames, evenly.
  const q = new FramePacer();
  const at75 = Array.from({ length: 8 }, () => q.due(frame, 0.75, frame));
  assert.deepEqual(at75, [0, 1, 1, 1, 0, 1, 1, 1]);
  // At 50%, every other display frame.
  const h = new FramePacer();
  assert.deepEqual(
    Array.from({ length: 4 }, () => h.due(frame, 0.5, frame)),
    [0, 1, 0, 1],
  );
  // At 8x, eight a frame.
  assert.equal(new FramePacer().due(frame, 8, frame), 8);
  // A long gap (the tab was hidden) is not caught up in a burst: at most four frames' worth per
  // unit of speed, and what is left over beyond that is dropped.
  const g = new FramePacer();
  assert.equal(g.due(250, 1, frame), 4);
  assert.equal(g.owed, 0);
  assert.equal(new FramePacer().due(250, 16, frame), 64);
});

test("the server lists which state slots are used, and keeps a picture with each", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sfc-play-"));
  const routes = createPlayRoutes(null, dir);
  const server = createServer(async (req, res) => {
    if (!(await routes(req, res, new URL(req.url ?? "/", "http://127.0.0.1")))) {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    type Slot = { slot: number; savedAt: number | null; thumb: boolean };
    let slots = (await (await fetch(`${base}/save/slots`)).json()) as Slot[];
    assert.equal(slots.length, 12);
    assert.ok(slots.every((s, i) => s.slot === i && s.savedAt === null && !s.thumb));

    const before = Date.now();
    assert.equal((await fetch(`${base}/save/state3`, { method: "PUT", body: new Uint8Array([1, 2, 3]) })).status, 200);
    assert.equal((await fetch(`${base}/save/thumb3`, { method: "PUT", body: new Uint8Array([0x89, 0x50]) })).status, 200);
    // A picture without a state does not make a slot used.
    await fetch(`${base}/save/thumb7`, { method: "PUT", body: new Uint8Array([0x89, 0x50]) });
    slots = (await (await fetch(`${base}/save/slots`)).json()) as Slot[];
    assert.deepEqual(
      slots.filter((s) => s.savedAt !== null).map((s) => s.slot),
      [3],
    );
    assert.equal(slots[3].thumb, true);
    assert.equal(slots[7].thumb, false);
    assert.ok(Math.abs(slots[3].savedAt! - before) < 60000);

    const picture = await fetch(`${base}/save/thumb3`);
    assert.equal(picture.headers.get("content-type"), "image/png");
    assert.deepEqual(new Uint8Array(await picture.arrayBuffer()), new Uint8Array([0x89, 0x50]));
    assert.deepEqual(new Uint8Array(await (await fetch(`${base}/save/state3`)).arrayBuffer()), new Uint8Array([1, 2, 3]));
    assert.equal((await fetch(`${base}/save/state4`)).status, 204, "an empty slot answers with nothing");

    // The page's scripts are served as plain JavaScript, each at its own path in the repository.
    for (const name of [
      "player/player",
      "player/menu",
      "player/controls",
      "player/audio",
      "player/speed",
      "machine/src/genesis",
      "machine/src/game",
      "companion-kit/src/feed",
      "games/phantasy-star-4/module",
    ]) {
      const script = await fetch(base + "/packages/" + name + ".ts");
      assert.equal(script.status, 200, name);
      assert.match(script.headers.get("content-type") ?? "", /javascript/);
      assert.doesNotMatch(await script.text(), /^\s*(export )?interface /m, name + ": types are stripped");
    }
    // Tests and command-line tools are not the page's, and nothing outside packages/ is served.
    assert.equal((await fetch(base + "/packages/player/test/player-ui.test.ts")).status, 404);
    assert.equal((await fetch(base + "/packages/machine/src/cli/run.ts")).status, 404);
    assert.equal((await fetch(base + "/packages/../package.json")).status, 404);
    // The page is told which game module goes with the ROM (the plain player when there is none).
    const chosen = await (await fetch(base + "/game.js")).text();
    assert.match(chosen, /^export \{ \w+ as game \} from "\/packages\/[a-z0-9/-]+\.ts";\nexport const place = \{.*\};\n$/);
  } finally {
    await new Promise((done) => server.close(done));
  }
});

test("the server keeps one file of what the wide view's rules keep beside the cartridge's save memory", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sfc-play-"));
  const routes = createPlayRoutes(null, dir, saveGames);
  const server = createServer(async (req, res) => void (await routes(req, res, new URL(req.url ?? "/", "http://127.0.0.1"))));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    assert.equal((await fetch(`${base}/save/viewcart`)).status, 204, "nothing kept yet");
    const text = JSON.stringify({ version: 1, snapshots: [{ key: "0123abcd", slot: 1, record: "1;3:48:32:0,5" }] });
    assert.equal((await fetch(`${base}/save/viewcart`, { method: "PUT", body: new TextEncoder().encode(text) })).status, 200);
    const back = await fetch(`${base}/save/viewcart`);
    assert.equal(back.status, 200);
    assert.equal(await back.text(), text);
    assert.ok(existsSync(join(dir, "view-cartridge.json")));
  } finally {
    await new Promise((done) => server.close(done));
  }
});

test("one game at a time: a page with an older token cannot save", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sfc-play-"));
  const routes = createPlayRoutes(null, dir);
  const server = createServer(async (req, res) => void (await routes(req, res, new URL(req.url ?? "/", "http://127.0.0.1"))));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const first = (await (await fetch(`${base}/native/hello`)).json()) as { owner: string };
    const second = (await (await fetch(`${base}/native/hello`)).json()) as { owner: string };
    assert.notEqual(first.owner, second.owner);
    const put = (owner: string) =>
      fetch(`${base}/save/state0`, { method: "PUT", body: new Uint8Array([9]), headers: { "x-sf-owner": owner } });
    assert.equal((await put(first.owner)).status, 409);
    assert.equal((await put(second.owner)).status, 200);
    // Reading is never refused: the Load page of an older copy can still list the slots.
    assert.equal((await fetch(`${base}/save/slots`, { headers: { "x-sf-owner": first.owner } })).status, 200);
  } finally {
    await new Promise((done) => server.close(done));
  }
});

import { PAD_BACK as BACK, newPadMap as freshPadMap, padButtonLabel as buttonLabel } from "../controls.ts";
import { pausedText } from "../speedcontrol.ts";

test("View/Back is the menu's button by default; Pause has none; moving Menu leaves Select with Start and Guide", () => {
  const pads = freshPadMap();
  assert.deepEqual(pads.get("menu"), [String(BACK)]);
  assert.deepEqual(pads.get("pause"), [""]);
  const menuPad = (map: typeof pads) => controlsTable(undefined, map).player.find((row) => row.what === "Menu")!.pad;
  assert.equal(menuPad(pads), `${buttonLabel(String(BACK))}, ${buttonLabel("16")}`);
  // Menu moved onto A's button: A does not get Select (a reserved code), and the table still names the fixed ways.
  assert.equal(pads.rebind("menu", 0, "2").ok, true);
  assert.deepEqual(pads.get("menu"), ["2"]);
  assert.deepEqual(pads.get("A"), [""]);
  assert.match(menuPad(pads), /with Start/);
  // A stored binding stays; the rest follows the defaults.
  const stored = freshPadMap();
  stored.load(JSON.stringify({ menu: ["5"], pause: ["6"] }));
  assert.deepEqual([stored.get("menu"), stored.get("pause")], [["5"], ["6"]]);
});

test("the pause notice names how to resume on the device in use", () => {
  assert.equal(pausedText("keys", "P", ""), "Paused · P to resume");
  assert.equal(pausedText("pad", "P", "Y"), "Paused · Y to resume");
  assert.equal(pausedText("pad", "P", ""), "Paused · Tap to resume");
  assert.equal(pausedText("pointer", "P", "Y"), "Paused · Tap to resume");
});

test("on a handheld the pause notice never names a key, and a pause the panels hold says how to go back", () => {
  // A handheld whose last input looked like a key (the starting value, or a simulated button).
  assert.equal(pausedText("keys", "P", "", true), "Paused · Tap to resume");
  assert.equal(pausedText("keys", "P", "Y", true), "Paused · Y to resume");
  // Controller only, no touch screen and no pause button: nothing it cannot do.
  assert.equal(pausedText("pad", "P", "", true, false, false), "Paused");
  assert.equal(pausedText("pad", "P", "", false, false, false), "Paused");
  for (const device of ["keys", "pad", "pointer"] as const) assert.equal(pausedText(device, "P", "Y", true, true), "Paused · B goes back");
  assert.equal(pausedText("keys", "P", "", false, true), "Paused · Esc goes back");
  assert.equal(pausedText("pad", "P", "", false, true), "Paused · B goes back");
  assert.equal(pausedText("pointer", "P", "", false, true), "Paused");
});
