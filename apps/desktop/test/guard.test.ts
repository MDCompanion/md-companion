import assert from "node:assert/strict";
import { isAbsolute, relative, resolve } from "node:path";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import {
  DECK_SIZE,
  allowFullscreen,
  trustedSender,
  deckWindowAsked,
  fileInside,
  handheldPage,
  onSomeScreen,
  onSteamDeck,
  panelPlace,
  panelWindowAllowed,
  staysInApp,
} from "../guard.ts";

const root = resolve("/desktop-www");

test("a file inside the build folder stays inside it", () => {
  const file = fileInside(root, "app://play/packages/standalone/boot.js");
  assert.equal(file, resolve(root, "packages", "standalone", "boot.js"));
  const back = relative(root, file!);
  assert.equal(back.startsWith("..") || isAbsolute(back), false);
});

test("the folder address is the page", () => {
  assert.equal(fileInside(root, "app://play/"), resolve(root, "index.html"));
  assert.equal(fileInside(root, "app://play"), resolve(root, "index.html"));
  assert.equal(fileInside(root, "app://play/index.html"), resolve(root, "index.html"));
});

test("a path that leaves the folder is refused", () => {
  const refused = [
    "app://play/../../secret",
    "app://play/foo/../../../secret",
    "app://play/%2e%2e/%2e%2e/secret",
    "app://play/%2E%2E/secret",
    "app://play/packages/%2e%2e/boot.js",
    "app://play/%252e%252e/secret",
    "app://play/C:/Windows/system.ini",
    "app://play//C:/Windows/system.ini",
    "app://play/packages\\..\\secret",
    "app://play/foo%5c..%5cbar",
    "app://play/foo%5Cbar",
    "file:///C:/Windows/system.ini",
    "app://other/index.html",
    "https://play/index.html",
  ];
  for (const url of refused) assert.equal(fileInside(root, url), null, url);
});

test("only the panel page may open a window", () => {
  assert.equal(panelWindowAllowed("app://play/?panels=1"), true);
  assert.equal(panelWindowAllowed("app://play/?panel=1"), true);
  assert.equal(panelWindowAllowed("app://play/index.html?panel=1&size=1280x960"), true);
  assert.equal(panelWindowAllowed("app://play/?panels=1&size=1280x960"), true);
  assert.equal(panelWindowAllowed("app://play/?play=phantasy-star-4"), false);
  assert.equal(panelWindowAllowed("app://play/?panels=2"), false);
  assert.equal(panelWindowAllowed("app://play/?panel=0"), false);
  assert.equal(panelWindowAllowed("app://other/?panels=1"), false);
  assert.equal(panelWindowAllowed("https://example/?panels=1"), false);
  assert.equal(panelWindowAllowed("file:///C:/x.html?panels=1"), false);
  assert.equal(panelWindowAllowed("not a url"), false);
});

test("the companion window uses the other display, or sits beside the game", () => {
  const main = { id: 1, x: 0, y: 0, width: 1920, height: 1080 };
  const side = { id: 2, x: 1920, y: 0, width: 1280, height: 800 };
  const game = { x: 100, y: 80, width: 1280, height: 800 };
  assert.deepEqual(panelPlace([main, side], 1, game), { x: 1920, y: 0, width: 1280, height: 800 });
  assert.deepEqual(panelPlace([main], 1, game), { x: 1392, y: 80, width: 1100, height: 800 });
});

test("navigation stays on the page origin", () => {
  assert.equal(staysInApp("app://play/?play=phantasy-star-4"), true);
  assert.equal(staysInApp("app://play/index.html"), true);
  assert.equal(staysInApp("https://example/"), false);
  assert.equal(staysInApp("app://other/"), false);
  assert.equal(staysInApp("file:///C:/Windows"), false);
});

test("a saved window place counts only while it is on a screen there is now", () => {
  const one = [{ x: 0, y: 0, width: 1920, height: 1040 }];
  assert.equal(onSomeScreen({ x: 100, y: 100, width: 1280, height: 800 }, one), true);
  // Where an unplugged second monitor was, and the place Windows gives a minimised window.
  assert.equal(onSomeScreen({ x: 2000, y: 100, width: 1280, height: 800 }, one), false);
  assert.equal(onSomeScreen({ x: -32000, y: -32000, width: 1280, height: 800 }, one), false);
  // Mostly off the left edge, but the title bar's right end still on screen.
  assert.equal(onSomeScreen({ x: -1100, y: 10, width: 1280, height: 800 }, one), true);
});

test("the Deck test window is asked for by its switch alone", () => {
  assert.equal(deckWindowAsked(["electron.exe", "--deck", "main.js"]), true);
  assert.equal(deckWindowAsked(["electron.exe", "--rom-folder=x", "main.js"]), false);
  assert.equal(deckWindowAsked(["electron.exe", "--deck=1", "main.js"]), false);
  assert.deepEqual(DECK_SIZE, { width: 1280, height: 800 });
});

test("a Steam Deck is known by Steam's own variable, and only when it says 1", () => {
  assert.equal(onSteamDeck({ SteamDeck: "1" }), true);
  assert.equal(onSteamDeck({ SteamDeck: "0" }), false);
  assert.equal(onSteamDeck({}), false);
});

test("desktop startup clears the dictionary list before opening the first window", () => {
  const source = readFileSync(new URL("../main.ts", import.meta.url), "utf8");
  const ready = source.indexOf("app.whenReady()");
  const opening = source.indexOf("new BrowserWindow(", ready);
  assert.ok(ready >= 0 && opening > ready);
  assert.match(source.slice(ready, opening), /session\.defaultSession\.setSpellCheckerLanguages\(\[\]\)/);
});

test("the handheld page carries the same mark as the handheld build, on the real page", () => {
  const page = readFileSync(resolve("packages", "standalone", "index.html"), "utf8");
  const marked = handheldPage(page);
  assert.ok(marked);
  assert.match(marked, /<html lang="en" data-defaults="handheld">/);
  assert.equal(marked.length - page.length, ' data-defaults="handheld"'.length);
  assert.equal(handheldPage("<html>"), null);
});

test("only an owned window's current top-level app document may call the desktop bridge", () => {
  for (const url of ["app://play/", "app://play/?play=game", "app://play/index.html?panels=1", "app://play/?launch=test"]) {
    const frame = { url };
    assert.ok(trustedSender(true, frame, frame));
    assert.equal(trustedSender(false, frame, frame), false);
    assert.equal(trustedSender(true, frame, null), false);
    assert.equal(trustedSender(true, frame, { url }), false);
  }
  for (const url of [
    "app://play:123/?panel=1",
    "app://user@play/?panel=1",
    "app://play/other?panel=1",
    "app://play/../?panel=1",
    "app://play//?panel=1",
    "about:blank",
    "https://play/?panel=1",
  ]) {
    const frame = { url };
    assert.equal(trustedSender(true, frame, frame), false, url);
    assert.equal(panelWindowAllowed(url), false, url);
    assert.equal(allowFullscreen("fullscreen", false, true, url), false, url);
  }
  assert.ok(allowFullscreen("fullscreen", false, true, "app://play/"));
  assert.equal(allowFullscreen("fullscreen", true, true, "app://play/"), false);
  assert.equal(allowFullscreen("fullscreen", false, false, "app://play/"), false);
  assert.equal(allowFullscreen("media", false, true, "app://play/"), false);
  assert.equal(allowFullscreen("fullscreen", false, true, undefined), false);
});
