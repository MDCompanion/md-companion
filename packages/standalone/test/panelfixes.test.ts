// A command that throws is answered and the next still runs,
// one at a time; follow-the-game waits while a question is open; the Tweaks panel for a Tweak only
// the menu adds (Gauntlet IV's picture aid); slot pictures let go when a slot is saved again or goes.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { PanelMessage, ResultMessage, SlotInfo } from "../panelchannel.ts";
import { FOLLOW_HOLD_MS, followedPanel, offersTweaks } from "../panelpage.ts";
import { pictureName, prunePictures, savesIdle, savesLayout, tweaksIdle } from "../kitpanels.ts";
import { readFileSync } from "node:fs";
import type { GameMessage } from "../panelchannel.ts";
import { GameRemote, failedText } from "../remote.ts";
import type { RemoteTarget } from "../remote.ts";

const GAME = { id: "gauntlet-4", title: "Gauntlet IV" };
const results = (posted: PanelMessage[]) => posted.filter((m): m is ResultMessage => m.kind === "result");

/** A player whose save and load take a while (and may throw), logging when each starts and ends. */
function slowPlayer(log: string[], fail: Set<string>) {
  const wait = () => new Promise((r) => setTimeout(r, 5));
  const target: RemoteTarget = {
    async saveState(slot) {
      log.push(`save ${slot} start`);
      await wait();
      if (fail.has("save")) throw new Error("store away");
      log.push(`save ${slot} end`);
      return true;
    },
    async loadState(slot) {
      log.push(`load ${slot} start`);
      await wait();
      if (fail.has("load")) throw new Error("bad state");
      log.push(`load ${slot} end`);
      return true;
    },
    paused: () => false,
    setPaused: () => false,
    tweaks: () => [],
    setTweak: () => false,
  };
  return target;
}

const slots: SlotInfo[] = [{ slot: 2, savedAt: 5, thumb: true }];

test("a delayed panel command cannot overwrite a slot after the player changed selection", async () => {
  const log: string[] = [];
  const posted: PanelMessage[] = [];
  const remote = new GameRemote(GAME, "s1", (m) => posted.push(m), { slots: async () => slots });
  await remote.refreshSlots();
  remote.attach({ ...slowPlayer(log, new Set()), stateSlot: () => "1" });
  await remote.receive({ kind: "command", session: "s1", id: 1, command: { do: "save", slot: 2 } });
  assert.equal(results(posted)[0].ok, false);
  assert.deepEqual(log, []);
});

test("a save or load that throws is answered as a failure in plain words, and nothing is left unhandled", async () => {
  const posted: PanelMessage[] = [];
  const log: string[] = [];
  const remote = new GameRemote(GAME, "s1", (m) => posted.push(m), { slots: async () => slots });
  await remote.refreshSlots();
  remote.attach(slowPlayer(log, new Set(["save", "load"])));
  await remote.receive({ kind: "command", session: "s1", id: 1, command: { do: "save", slot: 3 } });
  await remote.receive({ kind: "command", session: "s1", id: 2, command: { do: "load", slot: 2 } });
  assert.deepEqual(
    results(posted).map((r) => [r.id, r.ok, r.text]),
    [
      [1, false, "Could not save the state. Check free space, then try again."],
      [2, false, "Could not load slot 2"],
    ],
  );
  assert.deepEqual(remote.counts, { obeyed: 0, refused: 2, ignored: 0 });
  assert.equal(failedText({ do: "pause" }), "The game could not do that just now.");
});

test("commands run one at a time in the order they came: a save and a load never interleave", async () => {
  const posted: PanelMessage[] = [];
  const log: string[] = [];
  const remote = new GameRemote(GAME, "s1", (m) => posted.push(m), { slots: async () => slots });
  await remote.refreshSlots();
  remote.attach(slowPlayer(log, new Set()));
  // Both sent at once, as the page does (`void remote.receive(m)`).
  const a = remote.receive({ kind: "command", session: "s1", id: 1, command: { do: "save", slot: 3 } });
  const b = remote.receive({ kind: "command", session: "s1", id: 2, command: { do: "load", slot: 2 } });
  await Promise.all([a, b]);
  assert.deepEqual(log, ["save 3 start", "save 3 end", "load 2 start", "load 2 end"]);
  assert.deepEqual(
    results(posted).map((r) => [r.id, r.ok]),
    [
      [1, true],
      [2, true],
    ],
  );
});

test("following the game waits while a question is open on the panel shown", () => {
  assert.equal(followedPanel("fight", "saves", -Infinity, 1000, FOLLOW_HOLD_MS, true), null);
  assert.equal(followedPanel("fight", "saves", -Infinity, 1000, FOLLOW_HOLD_MS, false), "fight");
  // A touch or key in the layer counts as a pick by hand: 60 s.
  assert.equal(followedPanel("fight", "saves", 10_000, 69_999), null);
});

test("the Tweaks panel comes for any Tweak the game page's menu offers, a picture aid included", () => {
  const state = { game: GAME.id, tweaks: [{ id: "house.exitpointer", label: "Exit pointer", value: "off", refused: false, choices: [] }] };
  assert.equal(offersTweaks(false, null, GAME.id), false, "before the game page is heard: the module's word");
  assert.equal(offersTweaks(true, null, GAME.id), true);
  assert.equal(offersTweaks(false, state, GAME.id), true, "Gauntlet IV has no house rules, only the aid");
  assert.equal(offersTweaks(false, { ...state, tweaks: [] }, GAME.id), false);
  assert.equal(offersTweaks(false, state, "phantasy-star-4"), false, "another game's state says nothing");
});

test("a slot's picture is let go when the slot is saved again or goes, and kept while it stays", () => {
  const revoked: string[] = [];
  const pictures = new Map<string, string | null>([
    [pictureName("g", { slot: 1, savedAt: 10, thumb: true }), "blob:1"],
    [pictureName("g", { slot: 2, savedAt: 20, thumb: true }), "blob:2"],
    [pictureName("g", { slot: 3, savedAt: 30, thumb: true }), null],
  ]);
  // Slot 1 saved again (new time), slot 2 kept, slot 3 gone while its picture was still being read.
  const live = new Set([pictureName("g", { slot: 1, savedAt: 11, thumb: true }), pictureName("g", { slot: 2, savedAt: 20, thumb: true })]);
  prunePictures(pictures, live, (u) => revoked.push(u));
  assert.deepEqual(revoked, ["blob:1"]);
  assert.deepEqual([...pictures.keys()], ["g/2/20"]);
  prunePictures(pictures, new Set(), (u) => revoked.push(u));
  assert.deepEqual(revoked, ["blob:1", "blob:2"]);
  assert.equal(pictures.size, 0);
});

test("the Saves and Tweaks pages say nothing once the game runs; their other words stay", () => {
  const running: GameMessage = {
    kind: "game",
    session: "s",
    game: GAME.id,
    title: GAME.title,
    panels: false,
    ready: true,
    paused: false,
    slots,
    tweaks: [],
  };
  const tweak = { id: "walking", label: "Walking speed", value: "off", choices: [], refused: false };
  assert.equal(savesIdle(running, true), "");
  assert.equal(savesIdle(running, false), "◀ and ▶ change the slot");
  assert.equal(savesIdle(null, true), "Waiting for the game");
  assert.equal(savesIdle({ ...running, ready: false }, true), "The game is starting");
  assert.equal(tweaksIdle({ ...running, tweaks: [tweak] }), "");
  assert.equal(tweaksIdle(running), "This game has no Tweaks.");
  assert.equal(tweaksIdle(null), "Waiting for the game");
  assert.equal(tweaksIdle({ ...running, ready: false }), "The game is starting");
  // Every game shares these pages: their code holds neither hint.
  const source = readFileSync(new URL("../kitpanels.ts", import.meta.url), "utf8");
  assert.ok(!source.includes("Touch a slot") && !source.includes("Touch a Tweak"));
});

test("the Saves page's line takes no room when empty, and the slots take it", () => {
  // The Duo's bottom screen: about 154 by 105 units of 3.61 CSS pixels inside the panel.
  const size = { width: 557, height: 380, mm: 3.61 };
  for (const undo of [false, true]) {
    const said = savesLayout(size, undo, true);
    const quiet = savesLayout(size, undo, false);
    // With a line, 28.5 units go to the bars and line, 39.5 with the undo bar.
    const room = size.height - (undo ? 39.5 : 28.5) * size.mm + size.mm;
    assert.equal(said.rows, Math.floor(room / ((said.cell + 1) * size.mm)));
    assert.ok(quiet.cell > said.cell || quiet.rows > said.rows, "the freed room goes to the slots");
    assert.ok(quiet.rows * (quiet.cell + 1) * size.mm <= size.height - (undo ? 33.5 : 22.5) * size.mm + size.mm, "and the rows still fit");
  }
  assert.equal(savesLayout(size, false, false).columns, 3);
  assert.equal(savesLayout(size, false, false, 2).columns, 2, "fewer columns when the words need them");
  assert.equal(savesLayout(size, false, false, 1).columns, 1);
  assert.ok(savesLayout(size, false, false, 1).rows >= 1);
});

test("slots that page grow into the room a missing row would leave, no wider than without the bars", () => {
  // Two columns of slots in a framed panel: five of six rows fit under the undo bar.
  const size = { width: 540, height: 340, mm: 3.61 };
  const tall = savesLayout(size, false, false, 2);
  const paged = savesLayout(size, true, false, 2);
  assert.ok(paged.rows < 6, "the slots page");
  assert.ok(paged.cell > 10.5 && paged.cell <= tall.cell, "taller than the least, no taller than the columns were chosen in");
  assert.ok(paged.rows * (paged.cell + 1) * size.mm <= size.height - 33.5 * size.mm + size.mm, "and the rows still fit");
});

test("a shorter save list gives its pictures more room without losing the selected page", () => {
  const size = { width: 540, height: 340, mm: 3.61 };
  const full = savesLayout(size, true, false, 2);
  const short = savesLayout(size, true, false, 2, 6);
  assert.ok(short.cell > full.cell);
  assert.ok(short.rows * short.columns >= 6);
  assert.equal(savesLayout(size, false, false, 3, 2).columns, 2);
});
