// The panels on the page surface (the Duo's bottom screen):
// following the game by scene, the "Last time" recap shared by both pages, the map's
// opening zoom on the handheld's surface, and tab names that fit.
// Pure parts only, invented data: no DOM, no game data.

import { test } from "node:test";
import assert from "node:assert/strict";
import { followedPanel, FOLLOW_HOLD_MS } from "../../../standalone/panelpage.ts";
import type { LiveView, PanelView } from "../panels.ts";
import { openPageCompanion, panelFor, sceneOf } from "../pagecompanion.ts";
import type { PageViews } from "../pagecompanion.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import { battleName } from "../romdata.ts";
import { RECAP_AFTER_MS, recapDue, recapHtml, recapKey } from "../companion/ui.ts";
import { BIG_MIN_SQUARE_MM, BIG_START_SQUARE_MM, bigStartZoom, centreOn, SQUARE_PX } from "../companion/panels/mapview.ts";

const live = (scene: string, battle = false): Pick<LiveView, "scene" | "battle"> => ({
  scene,
  battle: battle ? ({} as LiveView["battle"]) : null,
});

test("the scene from the live view, and the panel that suits it", () => {
  assert.equal(sceneOf(live("exploring")), "walking");
  assert.equal(sceneOf(live("conversation")), "walking");
  assert.equal(sceneOf(live("scripted")), "walking");
  assert.equal(sceneOf(live("battle-map (moving) [ally]")), "battle");
  assert.equal(sceneOf(live("battle-map [enemy]")), "battle");
  assert.equal(sceneOf(live("battle-scene")), "battle");
  assert.equal(sceneOf(live("transition", true)), "battle", "a battle on record wins over the scene");
  assert.equal(sceneOf(live("menu (field menu)")), "menu");
  assert.equal(sceneOf(live("church (menu)")), "menu");
  assert.equal(sceneOf(live("shop (buy list)")), "shop");
  for (const s of ["transition", "title", "file-select (text)", "opening", "unknown", ""]) assert.equal(sceneOf(live(s)), null, s);
  assert.equal(sceneOf(null), null);
  assert.deepEqual(
    ["walking", "battle", "menu", "shop", null].map((s) => panelFor(s as never)),
    ["maps", "battle", "party", "items", null],
  );
});

test("the page surface follows the game unless a tab was picked by hand in the last minute", () => {
  const views = (scene: PageViews["scene"]) => ({ scene }) as PageViews;
  const follow = pagePanels.follow!;
  assert.equal(follow(views("battle")), "battle");
  assert.equal(follow(views("walking")), "maps");
  assert.equal(follow(views(null)), null);
  assert.equal(follow({} as PageViews), null, "views from an older game page have no scene");
  const now = 1_000_000;
  assert.equal(followedPanel(follow(views("battle")), "maps", -Infinity, now), "battle");
  assert.equal(followedPanel(follow(views("battle")), "journal", now - 30_000, now), null, "picked 30 s ago: held");
  assert.equal(
    followedPanel(follow(views("battle")), "journal", now - FOLLOW_HOLD_MS - 1, now),
    "battle",
    "a minute later it follows again",
  );
  for (const p of pagePanels.panels) assert.ok(pagePanels.panels.some((q) => q.id === panelFor("battle")) && p.id.length > 0);
});

test("the views carry the scene only while the game is delivering", async () => {
  const map = new Map<string, Uint8Array>();
  const store = {
    get: async (k: string) => map.get(k) ?? null,
    set: async (k: string, b: Uint8Array) => void map.set(k, b),
    keys: async () => [],
  };
  let clock = Date.parse("2026-12-05T10:00:00Z");
  const page = await openPageCompanion({ rom: new Uint8Array(0x400), store, now: () => clock }, { session: "s1", later: null });
  page.take(5, null, [{ frame: 5, kind: "scene", fields: { kind: "exploring", detail: "" }, data: new Uint8Array(0) }]);
  page.version!();
  const views = page.views();
  assert.equal(views.live.connected, true);
  assert.equal(views.scene, sceneOf(views.live));
  clock += 10_000;
  page.version!();
  assert.equal(page.views().scene, null, "no deliveries for 10 s: nothing to follow");
});

test("the five panels' tab names fit beside Saves: six letters at most", () => {
  const titles = pagePanels.panels.map((p) => p.title);
  assert.deepEqual(titles, ["Map", "Battle", "Force", "Items", "Log"]);
  assert.ok(titles.every((t) => t.length <= 6));
});

const recap = {
  from: "2026-12-05T08:00:00Z",
  to: "2026-12-05T08:40:00Z",
  awayMs: 2 * RECAP_AFTER_MS,
  maps: [3],
  battles: [{ battleIndex: 1, result: "won" }],
  levels: [{ member: 0, level: 2 }],
  joined: [1],
  lines: 2,
  saves: 1,
  lastLines: [2],
};

test("Last time: due after an hour away until closed, and the same card on both pages", () => {
  const view = { playthrough: "tagA", recap } as Pick<PanelView, "playthrough" | "recap">;
  assert.equal(recapKey(view), "tagA@2026-12-05T08:40:00Z");
  assert.equal(recapDue(view, null), true);
  assert.equal(recapDue(view, recapKey(view)), false, "closed: not again");
  assert.equal(recapDue({ ...view, recap: { ...recap, awayMs: RECAP_AFTER_MS - 1 } }, null), false, "under an hour away");
  assert.equal(recapDue({ playthrough: "tagA", recap: null }, null), false);
  assert.equal(recapKey(null), "");
  const html = recapHtml(
    recap,
    { member: (i) => `Member ${i}`, mapLabel: (m) => `Map ${m}`, speaker: (p) => `Portrait ${p}` },
    [{ seq: 2, speaker: 4, text: "a<b>\nc", kind: "dialogue", map: 3, battle: null, frame: 1, message: 1 } as never],
    Date.parse("2026-12-05T09:00:00Z"),
  );
  assert.match(html, /<h2>Last time/);
  for (const part of [
    `Battles: ${battleName(1)} (won)`,
    "Joined: Member 1",
    "Levels: Member 0 to 2",
    "Places: Map 3",
    "Saved the game 1 time<",
    "2 lines of text read",
    "<b>Portrait 4:</b> a&lt;b&gt; c",
  ])
    assert.ok(html.includes(part), part);
});

test("a large map opens close up on the party on the handheld's surface; a small one fits whole", () => {
  const mm = 13.9;
  const tiny = (BIG_MIN_SQUARE_MM * mm) / SQUARE_PX / 2;
  assert.equal(bigStartZoom(tiny, mm, true), (BIG_START_SQUARE_MM * mm) / SQUARE_PX);
  assert.equal(bigStartZoom(tiny, mm, false), null, "no party on it: the whole map");
  assert.equal(bigStartZoom((3 * mm) / SQUARE_PX, mm, true), null, "squares already 3 units at the fit");
  assert.equal(bigStartZoom(tiny, 0, true), null, "no surface size known (the PC page)");
  assert.deepEqual(centreOn({ z: 2, tx: 0, ty: 0 }, 100, 50, 400, 300), { z: 2, tx: 0, ty: 50 });
});
