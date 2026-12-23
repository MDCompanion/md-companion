// What is only for one screen stays off while the panels show elsewhere: the dashboard beside the
// picture (margin.ts), and a game page opened after the panel page still hears that it is there (panelfeed.ts).

import { test } from "node:test";
import assert from "node:assert/strict";
import { marginBox, marginNow } from "../margin.ts";
import { greeter } from "../panelfeed.ts";
import type { PanelMessage } from "../panelchannel.ts";

test("the dashboard beside the picture is off while the panels show elsewhere", () => {
  // A 4:3 picture centred on a 1000 by 432 page leaves a 212-pixel bar at its left.
  const picture = { left: 212, top: 0, width: 576, height: 432 };
  assert.deepEqual(marginNow(true, false, false, {}, picture), marginBox(212, 0, 432));
  assert.notEqual(marginNow(true, false, false, {}, picture), null);
  assert.equal(marginNow(true, true, false, {}, picture), null, "panels on a second screen");
  assert.equal(marginNow(false, false, false, {}, picture), null, "turned off");
  assert.equal(marginNow(true, false, true, {}, picture), null, "menu open");
  assert.equal(marginNow(true, false, false, null, picture), null, "no views yet");
  assert.equal(marginNow(true, false, false, {}, undefined), null, "no picture");
});

test("the panel page says hello again to each game page first heard after it opened", () => {
  const sent: PanelMessage[] = [];
  const greet = greeter((m) => sent.push(m));
  const game = (session: string) =>
    ({ kind: "game", session, game: "g", title: "G", panels: true, ready: true, paused: false }) as PanelMessage;
  greet({ kind: "hello" });
  assert.equal(sent.length, 0);
  greet(game("a"));
  greet(game("a"));
  assert.deepEqual(sent, [{ kind: "hello" }], "once per game page");
  greet(game("b"));
  assert.equal(sent.length, 2, "a new game page (another game chosen) hears it too");
  greet(game("a"));
  greet(game("b"));
  assert.equal(sent.length, 2, "two game pages on one channel do not set off more hellos");
});

test("the squares and the dashboard follow the one rule", async () => {
  const { readFileSync } = await import("node:fs");
  const { showsTabs } = await import("../overlayer.ts");
  const boot = readFileSync(new URL("../boot.ts", import.meta.url), "utf8");
  assert.match(boot, /const shownElsewhere = \(\) =>\s+panelsElsewhere\(app, gamePage\.heardPanels\(\)\)/);
  assert.match(boot, /secondScreen: shownElsewhere,/);
  assert.match(boot, /elsewhere: shownElsewhere,/);
  // The Duo's top screen, 1920 by 1080 at a ratio of 2.5.
  assert.equal(showsTabs(768, 432, { on: true, second: false, touchPad: false }), true);
  assert.equal(showsTabs(768, 432, { on: true, second: true, touchPad: false }), false);
});
