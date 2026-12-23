// Returning from a panel-only view: backToGameTarget chooses the right way back on
// PC popups, inside the Android app (one-screen and two-screen), and in plain browser tabs, and
// the Android app wires both the bridge call and the Back button to return from a panel URL.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { backToGameTarget } from "../panelpage.ts";

test("PC popup with a live opener closes itself to return to the game window", () => {
  assert.deepEqual(
    backToGameTarget({ hasOpener: true, hasBridge: false, historyLength: 1, sameOriginReferrer: false, lastGame: "battletech" }),
    { kind: "close" },
  );
});

test("Android app (one-screen or two-screen) returns through the native bridge", () => {
  assert.deepEqual(
    backToGameTarget({ hasOpener: false, hasBridge: true, historyLength: 2, sameOriginReferrer: true, lastGame: "battletech" }),
    { kind: "bridge" },
  );
});

test("a browser tab that navigated here from the same origin steps back in history", () => {
  assert.deepEqual(
    backToGameTarget({ hasOpener: false, hasBridge: false, historyLength: 2, sameOriginReferrer: true, lastGame: "battletech" }),
    { kind: "history" },
  );
});

test("a panel-only tab with no opener, bridge or history opens the last game or the chooser", () => {
  assert.deepEqual(
    backToGameTarget({ hasOpener: false, hasBridge: false, historyLength: 1, sameOriginReferrer: false, lastGame: "battletech" }),
    { kind: "navigate", url: "/?play=battletech" },
  );
  assert.deepEqual(backToGameTarget({ hasOpener: false, hasBridge: false, historyLength: 1, sameOriginReferrer: false, lastGame: null }), {
    kind: "navigate",
    url: "/",
  });
  assert.deepEqual(
    backToGameTarget({ hasOpener: false, hasBridge: false, historyLength: 1, sameOriginReferrer: false, lastGame: "../bad" }),
    { kind: "navigate", url: "/" },
  );
});

test("Android app wires Back and the panel bridge to return MainActivity from a panel-only URL", () => {
  const dir = new URL("../../../apps/android/app/src/main/java/app/mdcompanion/", import.meta.url);
  const main = readFileSync(new URL("MainActivity.java", dir), "utf8");
  const second = readFileSync(new URL("SecondScreen.java", dir), "utf8");
  const pres = readFileSync(new URL("PanelPresentation.java", dir), "utf8");
  const act = readFileSync(new URL("PanelActivity.java", dir), "utf8");
  assert.match(main, /static boolean isPanelUrl\(/);
  assert.match(main, /void returnToGame\(/);
  assert.match(main, /public void backToGame\(/);
  assert.match(main, /handleBack\(\)/);
  assert.match(second, /static final class PanelBridge/);
  assert.match(pres, /new SecondScreen\.PanelBridge\(\)/);
  assert.match(act, /new SecondScreen\.PanelBridge\(\)/);
  assert.match(act, /SecondScreen\.returnToGame\(\)/);
});
