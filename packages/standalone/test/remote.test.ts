// Commands from a panel page to its game page, the save shelf and the Tweaks,
// and following the game for Phantasy Star IV. A pretend player stands in for
// packages/player/player.ts; its saves go through the page's own routes (routes.ts) into a store
// in memory. Invented bytes only, no game data.

import { test } from "node:test";
import assert from "node:assert/strict";
import { GAMES } from "../../games/index.ts";
import { MODE, ROUTINE } from "../../games/phantasy-star-4/bot/read.ts";
import { sceneOf } from "../../games/phantasy-star-4/panels.ts";
import type { PanelViews } from "../../games/phantasy-star-4/panels.ts";
import { COMMANDS, readCommand, readMessage } from "../panelchannel.ts";
import type { GameMessage, PanelMessage, ResultMessage, TweakInfo } from "../panelchannel.ts";
import { FOLLOW_HOLD_MS, followedPanel } from "../panelpage.ts";
import {
  GameRemote,
  SessionFollower,
  choiceLabel,
  isSlotKey,
  keptSlots,
  newSession,
  nextChoice,
  pageOf,
  saveSlotFor,
  shelfOrder,
  watchedStore,
  whenSaved,
} from "../remote.ts";
import type { RemoteTarget } from "../remote.ts";
import { MemoryStore, answer } from "../routes.ts";

const GAME = { id: "phantasy-star-4", title: "Phantasy Star IV" };

/** A pretend player: saves and loads through the page's routes, as player.ts does with fetch. */
function pretendPlayer(store: MemoryStore) {
  const did: string[] = [];
  let paused = false;
  const tweaks: TweakInfo[] = [
    {
      id: "house.walking",
      label: "Walking speed",
      value: "off",
      refused: false,
      choices: [
        { value: "off", label: "Normal" },
        { value: "on", label: "Fast" },
      ],
    },
    {
      id: "house.encounters",
      label: "Random encounters",
      value: "off",
      refused: false,
      choices: [
        { value: "off", label: "Normal" },
        { value: "on", label: "Off" },
        { value: "half", label: "Half" },
      ],
    },
    {
      id: "house.rewards",
      label: "Battle rewards",
      value: "off",
      refused: true,
      choices: [
        { value: "off", label: "Normal" },
        { value: "on", label: "x2" },
      ],
    },
  ];
  const route = (method: string, path: string, body: Uint8Array | null = null) =>
    answer(store, GAME.id, { method, path, query: new URLSearchParams(), body });
  const target: RemoteTarget = {
    async saveState(slot) {
      did.push(`save ${slot}`);
      const a = await route("PUT", `/save/state${slot}`, new Uint8Array([1, 2, 3]));
      await route("PUT", `/save/thumb${slot}`, new Uint8Array([9]));
      return a?.status === 200;
    },
    async loadState(slot) {
      did.push(`load ${slot}`);
      const a = await route("GET", `/save/state${slot}`);
      return a?.status === 200;
    },
    paused: () => paused,
    setPaused(on) {
      if (paused === on) return false;
      paused = on;
      did.push(on ? "pause" : "resume");
      return true;
    },
    tweaks: () => tweaks.map((t) => ({ ...t })),
    setTweak(key, value) {
      const t = tweaks.find((r) => r.id === key);
      if (!t || t.refused || !t.choices.some((c) => c.value === value)) return false;
      t.value = value;
      did.push(`${key}=${value}`);
      return true;
    },
  };
  return { target, did };
}

function setup() {
  const store = new MemoryStore();
  let clock = 1_000_000;
  store.now = () => clock;
  const posted: PanelMessage[] = [];
  const remote = new GameRemote(GAME, "s1", (m) => posted.push(m), {
    panels: true,
    slots: () => keptSlots(store, GAME.id),
    now: () => clock,
  });
  const player = pretendPlayer(store);
  return { store, remote, posted, player, tick: (ms: number) => (clock += ms) };
}

const results = (posted: PanelMessage[]) => posted.filter((m): m is ResultMessage => m.kind === "result");
const states = (posted: PanelMessage[]) => posted.filter((m): m is GameMessage => m.kind === "game");

test("the commands are named once and checked; every message carries a session the channel keeps", () => {
  assert.deepEqual([...COMMANDS], ["load", "save", "pause", "resume", "tweak", "slot", "undo-load", "undo-save"]);
  assert.deepEqual(readCommand({ do: "slot", slot: 4 }), { do: "slot", slot: 4 });
  assert.deepEqual(readCommand({ do: "slot", slot: 11 }), { do: "slot", slot: 11 });
  assert.equal(readCommand({ do: "slot", slot: 12 }), null);
  assert.deepEqual(readCommand({ do: "undo-load" }), { do: "undo-load" });
  assert.deepEqual(readCommand({ do: "load", slot: 3 }), { do: "load", slot: 3 });
  assert.deepEqual(readCommand({ do: "pause", extra: 1 }), { do: "pause" });
  assert.equal(readCommand({ do: "load", slot: 12 }), null);
  assert.equal(readCommand({ do: "save", slot: 1.5 }), null);
  assert.equal(readCommand({ do: "poke", at: 0xff0000 }), null, "nothing writes the game's memory");
  assert.equal(readCommand({ do: "tweak", key: "house.walking" }), null);
  assert.deepEqual(readMessage({ kind: "command", session: "s1", id: 7, command: { do: "save", slot: 0 } }), {
    kind: "command",
    session: "s1",
    id: 7,
    command: { do: "save", slot: 0 },
  });
  assert.deepEqual(readMessage({ kind: "step", delta: -1, session: "s1" }), { kind: "step", delta: -1, session: "s1" });
  assert.equal(readMessage({ kind: "step", delta: 2 }), null, "a step is one panel either way");
  assert.equal(readMessage({ kind: "command", id: 7, command: { do: "save", slot: 0 } }), null, "a command names its game page");
  assert.equal(readMessage({ kind: "command", session: "s1", id: 7, command: { do: "jump" } }), null);
  assert.deepEqual(readMessage({ kind: "result", session: "s1", id: 7, ok: true, text: "Saved in slot 0." }), {
    kind: "result",
    session: "s1",
    id: 7,
    ok: true,
    text: "Saved in slot 0.",
  });
  const state = {
    kind: "game",
    session: "s1",
    game: GAME.id,
    title: GAME.title,
    panels: true,
    ready: true,
    paused: false,
    slots: [{ slot: 0, savedAt: 5, thumb: true }],
    tweaks: [],
  };
  assert.deepEqual(readMessage(state), state);
  assert.equal(readMessage({ ...state, slots: [{ slot: 12, savedAt: 5, thumb: true }] }), null);
  assert.deepEqual(readMessage({ kind: "views", game: GAME.id, title: GAME.title, frame: 1, views: {}, session: "s1" }), {
    kind: "views",
    game: GAME.id,
    title: GAME.title,
    frame: 1,
    views: {},
    session: "s1",
  });
  assert.deepEqual(readMessage({ kind: "act", game: GAME.id, action: 1, session: "s1" }), {
    kind: "act",
    game: GAME.id,
    action: 1,
    session: "s1",
  });
  assert.deepEqual(
    readMessage({ kind: "bye", game: GAME.id }),
    { kind: "bye", game: GAME.id },
    "a page from before sessions is still heard",
  );
  const a = newSession(() => 0.1);
  assert.match(a, /^[a-z0-9]{12}$/);
  assert.notEqual(newSession(), newSession());
});

test("the game page says hello back with its slots, pause and Tweaks, and obeys only its own session", async () => {
  const { remote, posted, player, store } = setup();
  await answer(store, GAME.id, { method: "PUT", path: "/save/state4", query: new URLSearchParams(), body: new Uint8Array([7]) });
  await remote.refreshSlots();
  let s = states(posted).at(-1)!;
  assert.equal(s.ready, false, "nothing can be obeyed before the player is mounted");
  assert.deepEqual(s.tweaks, []);
  await remote.receive({ kind: "command", session: "s1", id: 1, command: { do: "pause" } });
  assert.deepEqual(results(posted).at(-1), { kind: "result", session: "s1", id: 1, ok: false, text: "The game has not started yet." });
  remote.attach(player.target);
  posted.length = 0;
  await remote.receive({ kind: "hello" });
  s = states(posted).at(-1)!;
  assert.equal(s.session, "s1");
  assert.equal(s.ready, true);
  assert.equal(s.panels, true);
  assert.deepEqual(
    s.slots.filter((x) => x.savedAt !== null).map((x) => [x.slot, x.thumb]),
    [[4, false]],
  );
  assert.deepEqual(
    s.tweaks.map((t) => [t.id, t.value, t.refused]),
    [
      ["house.walking", "off", false],
      ["house.encounters", "off", false],
      ["house.rewards", "off", true],
    ],
  );
  // Another game tab's command: not this page's.
  posted.length = 0;
  await remote.receive({ kind: "command", session: "s2", id: 2, command: { do: "pause" } });
  assert.deepEqual(posted, []);
  assert.deepEqual(player.did, []);
  assert.equal(remote.counts.ignored, 1);
});

test("load, save, pause, resume and a Tweak go through the player's own paths and each says what came of it", async () => {
  const { remote, posted, player, tick } = setup();
  remote.attach(player.target);
  await remote.refreshSlots();
  const run = async (id: number, command: Parameters<typeof readCommand>[0]) => {
    await remote.receive({ kind: "command", session: "s1", id, command: readCommand(command)! });
    return results(posted).at(-1)!;
  };
  assert.deepEqual(await run(1, { do: "load", slot: 2 }), { kind: "result", session: "s1", id: 1, ok: false, text: "Slot 2 is empty" });
  assert.deepEqual(player.did, [], "an empty slot is not even asked for");
  tick(60_000);
  assert.equal((await run(2, { do: "save", slot: 2 })).text, "Saved to slot 2");
  const after = states(posted).at(-1)!;
  assert.deepEqual(
    after.slots.find((x) => x.slot === 2),
    { slot: 2, savedAt: 1_060_000, thumb: true },
    "the shelf is read again after a save",
  );
  assert.equal((await run(3, { do: "load", slot: 2 })).text, "Loaded slot 2");
  assert.equal((await run(4, { do: "pause" })).text, "Paused.");
  assert.equal(states(posted).at(-1)!.paused, true, "the new state follows at once");
  assert.equal((await run(5, { do: "pause" })).text, "Already paused.");
  assert.equal((await run(6, { do: "resume" })).text, "Playing.");
  assert.deepEqual(await run(7, { do: "tweak", key: "house.encounters", value: "half" }), {
    kind: "result",
    session: "s1",
    id: 7,
    ok: true,
    text: "Random encounters: Half.",
  });
  assert.equal(
    states(posted)
      .at(-1)!
      .tweaks.find((t) => t.id === "house.encounters")!.value,
    "half",
    "shown as the game page holds it",
  );
  assert.equal((await run(8, { do: "tweak", key: "house.rewards", value: "on" })).ok, false, "a refused tweak stays as the game came");
  assert.equal((await run(9, { do: "tweak", key: "house.walking", value: "turbo" })).text, "Walking speed: no such choice.");
  assert.equal((await run(10, { do: "tweak", key: "house.nothing", value: "on" })).ok, false);
  assert.deepEqual(player.did, ["save 2", "load 2", "pause", "resume", "house.encounters=half"]);
});

test("the game page posts its state when it changes and once a second, not on every look", () => {
  const { remote, posted, player, tick } = setup();
  remote.attach(player.target);
  posted.length = 0;
  remote.look();
  assert.equal(posted.length, 0, "nothing changed and under a second since the last");
  player.target.setPaused(true); // the pause key on the game page
  remote.look();
  assert.equal(states(posted).length, 1);
  tick(400);
  remote.look();
  assert.equal(states(posted).length, 1);
  tick(700);
  remote.look();
  assert.equal(states(posted).length, 2, "repeated after a second, for a panel page that missed it");
});

test("the shelf: kept slots newest first; Save takes the first empty slot, else asks to go over the oldest", async () => {
  const slots = [
    { slot: 0, savedAt: 300, thumb: true },
    { slot: 1, savedAt: null, thumb: false },
    { slot: 2, savedAt: 900, thumb: false },
    { slot: 3, savedAt: 100, thumb: true },
  ];
  assert.deepEqual(
    shelfOrder(slots).map((s) => s.slot),
    [2, 0, 3],
  );
  assert.deepEqual(saveSlotFor(slots), { slot: 1, over: null });
  const full = Array.from({ length: 12 }, (_, slot) => ({ slot, savedAt: 1000 - Math.abs(slot - 6) * 10, thumb: false }));
  assert.deepEqual(saveSlotFor(full), { slot: 0, over: 940 });
  assert.deepEqual(saveSlotFor([]), { slot: 0, over: null });
  // The page's slots are the menu's (routes.ts /save/slots), and a write to one is noticed.
  const store = new MemoryStore();
  const written: string[] = [];
  const watched = watchedStore(store, (k) => written.push(k));
  await answer(watched, GAME.id, { method: "PUT", path: "/save/state7", query: new URLSearchParams(), body: new Uint8Array([1]) });
  await answer(watched, GAME.id, { method: "PUT", path: "/save/auto", query: new URLSearchParams(), body: new Uint8Array([1]) });
  assert.deepEqual(
    written.filter((k) => isSlotKey(k, GAME.id)),
    ["save/phantasy-star-4/state7.bin"],
    "autosaves are not on the shelf",
  );
  assert.equal(isSlotKey("save/phantasy-star-4/thumb7.png", GAME.id), true);
  assert.equal(isSlotKey("save/phantasy-star-4/state11.bin", GAME.id), true);
  assert.equal(isSlotKey("save/phantasy-star-4/state12.bin", GAME.id), false);
  assert.equal(isSlotKey("save/sonic-1/state7.bin", GAME.id), false);
  const kept = await keptSlots(store, GAME.id);
  assert.equal(kept.length, 12);
  assert.deepEqual(
    kept.filter((s) => s.savedAt !== null).map((s) => s.slot),
    [7],
  );
});

test("a panel page follows one game page: a second tab is not heard until the first says bye or goes quiet", () => {
  let clock = 0;
  const f = new SessionFollower(3000, () => clock);
  assert.equal(f.take("a"), true);
  assert.equal(f.take("b"), false);
  clock += 2000;
  assert.equal(f.take("a"), true);
  clock += 2500;
  assert.equal(f.take("b"), false, "a was heard 2.5 s ago");
  clock += 1000;
  assert.equal(f.take("b"), true, "a has been quiet for 3.5 s");
  assert.equal(f.session, "b");
  assert.equal(f.drop("a"), false, "a bye from another page changes nothing");
  assert.equal(f.drop("b"), true);
  assert.equal(f.take("a"), true);
  assert.equal(f.take(undefined), true, "a page from before sessions is heard as before");
});

test("a Tweak steps through its choices; times, pages and following the game", () => {
  const t: TweakInfo = {
    id: "house.encounters",
    label: "Random encounters",
    value: "off",
    refused: false,
    choices: [
      { value: "off", label: "Normal" },
      { value: "on", label: "Off" },
      { value: "half", label: "Half" },
    ],
  };
  assert.equal(nextChoice(t), "on");
  assert.equal(nextChoice({ ...t, value: "on" }), "half");
  assert.equal(nextChoice({ ...t, value: "half" }), "off");
  assert.equal(choiceLabel({ ...t, value: "on" }), "Off");
  const now = new Date(2026, 11, 5, 15, 30).getTime();
  assert.equal(whenSaved(new Date(2026, 11, 5, 9, 5).getTime(), now), "09:05");
  assert.equal(whenSaved(new Date(2026, 11, 4, 23, 59).getTime(), now), "Yesterday 23:59");
  assert.equal(whenSaved(new Date(2026, 10, 30, 14, 2).getTime(), now), "30 Nov 14:02");
  assert.equal(whenSaved(new Date(2025, 10, 30, 14, 2).getTime(), now), "30 Nov 2025");
  const p = pageOf([1, 2, 3, 4, 5, 6, 7], 1, 3);
  assert.deepEqual([p.rows, p.page, p.pages, p.text], [[4, 5, 6], 1, 3, "4-6 of 7"]);
  assert.equal(pageOf([1, 2, 3, 4, 5, 6, 7], 9, 3).page, 2, "a page past the end shows the last");
  assert.equal(pageOf([1, 2], 0, 6).text, "2");
  // Following the game: the game's wish, unless a tab was picked by hand in the last minute.
  assert.equal(FOLLOW_HOLD_MS, 60_000);
  assert.equal(followedPanel("party", "map", -Infinity, 1000), "party");
  assert.equal(followedPanel("party", "party", -Infinity, 1000), null);
  assert.equal(followedPanel(null, "map", -Infinity, 1000), null);
  assert.equal(followedPanel("party", "saves", 10_000, 69_999), null);
  assert.equal(followedPanel("party", "saves", 10_000, 70_000), "party");
});

test("Phantasy Star IV follows the game: the map while walking, the battle in a battle", () => {
  const ram = new Uint8Array(0x10000);
  const set = (mode: number, routine: number) => {
    ram[MODE] = mode >> 8;
    ram[MODE + 1] = mode & 0xff;
    ram[ROUTINE] = routine >> 8;
    ram[ROUTINE + 1] = routine & 0xff;
    return sceneOf(ram);
  };
  assert.equal(set(12, 0), "walking");
  assert.equal(set(12, 20), "battle", "a battle starting over the map");
  assert.equal(set(16, 0), "battle");
  assert.equal(set(12, 12), "other", "a scripted scene");
  assert.equal(set(8, 0), "other", "a map loading");
  const panels = GAMES.find((g) => g.game.id === GAME.id)!.pagePanels!;
  const views = (scene: PanelViews["scene"]) => ({ party: [], area: {} as PanelViews["area"], scene });
  assert.equal(panels.follow!(views("walking")), "map");
  assert.equal(panels.follow!(views("battle")), "battle");
  assert.equal(panels.follow!(views("other")), null);
  const observe = panels.views!();
  set(16, 0);
  assert.equal((observe(ram, 0) as PanelViews).scene, "battle", "the scene travels with the views");
});

test("the current slot and undo: the game page says them, and the panel's slot and undo commands go through the player", async () => {
  const { remote, posted, player, store } = setup();
  let slot = "0";
  const can = { load: false, save: false };
  const t = player.target;
  t.stateSlot = () => slot;
  t.setStateSlot = (s) => ((slot = s), true);
  t.canUndo = () => ({ ...can });
  t.undoLoadState = async () => ((can.load = false), true);
  t.undoSaveState = async () => ((can.save = false), true);
  remote.attach(t);
  await answer(store, GAME.id, { method: "PUT", path: "/save/state3", query: new URLSearchParams(), body: new Uint8Array([1]) });
  await remote.refreshSlots();
  assert.equal(states(posted).at(-1)!.slot, 0);
  const run = async (id: number, command: Parameters<typeof readCommand>[0]) => {
    await remote.receive({ kind: "command", session: "s1", id, command: readCommand(command)! });
    return results(posted).at(-1)!;
  };
  assert.equal((await run(1, { do: "slot", slot: 3 })).text, "State slot 3");
  assert.equal(states(posted).at(-1)!.slot, 3, "the new slot follows at once");
  assert.equal((await run(2, { do: "slot", slot: 4 })).text, "State slot 4: Empty");
  assert.deepEqual(await run(3, { do: "undo-load" }), { kind: "result", session: "s1", id: 3, ok: false, text: "No load to undo" });
  can.load = can.save = true;
  remote.look(true);
  assert.deepEqual(states(posted).at(-1)!.undo, { load: true, save: true });
  assert.equal((await run(4, { do: "undo-load" })).text, "Load undone");
  assert.equal((await run(5, { do: "undo-save" })).text, "Save undone");
  assert.deepEqual(states(posted).at(-1)!.undo, { load: false, save: false });
  // A game message with them is read back; an older one without them still is.
  const m = states(posted).at(-1)!;
  assert.deepEqual(readMessage(JSON.parse(JSON.stringify(m))), m);
});
