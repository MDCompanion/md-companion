// The five panels drawn on the panel page's surface, through the page's own code: a saved position
// is run in the emulator and reported as the game page does (the module's watchers, the kit's feed,
// a work-RAM snapshot every fourth frame) to the page companion, its views go to PanelSurface with
// this game's page panels, and every tab is drawn into a small stand-in page (minidom.ts). Needs a
// ROM in the library and the saved states (local/states/shining-force-2, game data, never in the
// repository); without them it is skipped. Asserts on structure only.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CompanionFeed } from "../../../companion-kit/src/feed.ts";
import type { PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { localPath } from "../../shared/localdata.ts";
import { watch } from "../companion.ts";
import { openPageCompanion } from "../pagecompanion.ts";
import type { PageViews } from "../pagecompanion.ts";
import { atTitle } from "../scene.ts";
import { romFile } from "../tools/harness.ts";
import { El, installDom } from "./minidom.ts";

const STATES = localPath("states/shining-force-2");
const romPath = romFile();
const rom = romPath ? new Uint8Array(readFileSync(romPath)) : null;
const ready = rom !== null && ["explore_town", "battle2_start"].every((s) => existsSync(resolve(STATES, `${s}.state`)));
const skip = ready ? false : "needs the ROM and the saved states in local/states/shining-force-2";

installDom();
const { PanelSurface } = await import("../../../standalone/panelpage.ts");
const { pagePanels } = await import("../companion/pagepanels.ts");

function memoryStore(): PanelStore {
  const map = new Map<string, Uint8Array>();
  return {
    get: async (k) => map.get(k) ?? null,
    set: async (k, b) => void map.set(k, b.slice()),
    keys: async (p) => [...map.keys()].filter((k) => k.startsWith(p)).sort(),
  };
}

/** Runs a saved state for some frames (pressing C every `tap` frames if asked) and returns the page companion's views. */
async function viewsAt(state: string, frames: number, tap = 0): Promise<PageViews> {
  let clock = 1_000_000;
  const page = await openPageCompanion({ rom: rom!, store: memoryStore(), now: () => clock }, { session: state, later: null });
  const m = new Genesis(rom!, { battery: true, sound: false });
  m.restore(decodeState(new Uint8Array(readFileSync(resolve(STATES, `${state}.state`)))) as MachineState);
  const feed = new CompanionFeed(m, () => state, atTitle);
  const watchers = watch(m, feed);
  for (let i = 0; i < frames; i++) {
    m.setButtons(0, tap && i % tap < 3 ? buttonMask("C") : 0);
    m.runFrame();
    clock += 17;
    watchers.afterFrame();
    const events = feed.afterFrame();
    const ram = m.frame % 4 === 0 && !feed.settling ? m.ram.slice() : null;
    if (events.length || ram) page.take(m.frame, ram, events);
  }
  page.version!();
  const views = page.views();
  page.close!();
  return JSON.parse(JSON.stringify(views)) as PageViews;
}

/** The Duo's bottom screen (1280 x 960 at about 14 px a millimetre), tabs along the bottom. */
function surface() {
  const host = new El("div");
  const s = new PanelSurface(
    host as unknown as HTMLElement,
    ((id: string) => (id === "shining-force-2" ? pagePanels : undefined)) as never,
    { width: 1280, height: 960, mm: 14 },
    { nav: "tabs" },
  );
  const root = host.children[0];
  const body = root.children[0];
  const tab = (id: string) => root.all().find((b) => b.tagName === "BUTTON" && b.dataset.id === id);
  return { s, body, tab };
}

/** Draws every tab from these views and returns each tab's body; fails on a panel that could not be drawn. */
function drawAll(views: PageViews): Map<string, El> {
  const { s, body, tab } = surface();
  const errors: unknown[][] = [];
  const log = console.error;
  console.error = (...a: unknown[]) => void errors.push(a);
  const out = new Map<string, El>();
  try {
    s.update({ kind: "views", game: "shining-force-2", title: "Shining Force II", frame: 1, views });
    for (const p of pagePanels.panels) {
      const t = tab(p.id);
      assert.ok(t, `a tab for ${p.id}`);
      t.click();
      const text = body.text();
      assert.ok(!/could not be drawn/.test(text), `${p.id}: ${text.slice(0, 80)}`);
      assert.ok(body.querySelector(`#p-${p.id}`), `${p.id}: its section is on the surface`);
      out.set(p.id, body.querySelector(`#p-${p.id}`)!);
    }
  } finally {
    console.error = log;
  }
  assert.deepEqual(errors, [], "nothing was logged as an error");
  return out;
}

test("walking in the town: all five panels draw on the surface, the party and the map from the game", { skip }, async () => {
  const views = await viewsAt("explore_town", 240);
  assert.equal(views.scene, "walking");
  const drawn = drawAll(views);
  assert.ok(drawn.get("party")!.querySelectorAll("[data-member]").length >= 1, "a row or card per member");
  assert.ok(drawn.get("maps")!.querySelector(".mp-view"), "the map panel's frame");
  assert.ok(drawn.get("battle")!.text().length > 0, "the battle tab says something outside a battle");
});

test("in a battle on the world map: the battle panel shows whose turn is next", { skip }, async () => {
  // Through the battle's opening words to its first turns, by pressing C.
  const views = await viewsAt("battle2_start", 2400, 30);
  assert.equal(views.scene, "battle");
  assert.ok(views.live.battle, "a battle in the views");
  const drawn = drawAll(views);
  const battle = drawn.get("battle")!;
  assert.ok(battle.querySelector("canvas"), "the field's canvas");
  assert.ok(battle.querySelectorAll("[data-unit]").length >= 2, "the units still to move");
  assert.equal(drawn.get("party")!.querySelectorAll("[data-member]").length, 4, "the four members");
});
