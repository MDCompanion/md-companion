import assert from "node:assert/strict";
import { test } from "node:test";
import { ALL_GAMES } from "../../games/index.ts";
import { NO_GAME } from "../../machine/src/game.ts";
import { playerSettings } from "../settings.ts";

test("View starts at Fill only with wide support and keeps each game's choice", () => {
  const wide = {
    ...NO_GAME,
    wideView() {
      throw new Error("reading settings must not start the game");
    },
  };
  const stored = new Map([["sfp.other.view", "original"]]);
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const storage = { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  try {
    const read = (game: typeof NO_GAME = wide, query = "", storagePrefix = "") =>
      playerSettings({ game, place: { storagePrefix }, query: new URLSearchParams(query) });
    for (const { game } of ALL_GAMES) {
      const settings = read(game).settings;
      assert.equal(settings.view, game.wideView ? (game.settingDefaults?.view ?? "fill") : "original", game.id);
      if (game.id === "starflight") assert.equal(settings.zoom, "4");
    }
    const first = read();
    assert.equal(first.settings.view, "fill");
    assert.equal(stored.size, 1);
    assert.equal(read(wide, "", "other.").settings.view, "original");
    assert.equal(read({ ...wide, settingDefaults: { view: "original" } }).settings.view, "original");
    first.remember("view", "original");
    assert.equal(read().settings.view, "original");
    assert.equal(read(wide, "view=fill").settings.view, "fill");
    assert.equal(read(wide, "view=640x416").settings.view, "640x416");
    assert.equal(read().settings.view, "original");
    first.remember("view", "fill");
    assert.equal(read(NO_GAME).settings.view, "original");
    assert.equal(read(NO_GAME, "view=640x416").settings.view, "original");
  } finally {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
